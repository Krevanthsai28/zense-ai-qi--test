from __future__ import annotations
import json
import os
import random
import re
import ssl
import time
import certifi
from urllib import request, error
from typing import Any

# Set AZURE_SSL_VERIFY=false in agents/.env when behind a corporate SSL inspection
# proxy (e.g. ZScaler, Zensar VPN) whose internal CA is not in certifi's bundle.
_SSL_VERIFY: bool = os.getenv("AZURE_SSL_VERIFY", "true").strip().lower() not in ("false", "0", "no")

def _make_ssl_context() -> ssl.SSLContext:
    """Return a verified SSL context normally; unverified when AZURE_SSL_VERIFY=false."""
    if not _SSL_VERIFY:
        return ssl._create_unverified_context()  # noqa: SLF001
    return ssl.create_default_context(cafile=certifi.where())


class ContentFilterError(ValueError):
    """Raised when the LLM provider's content/safety filter blocks a response.

    This is a deterministic rejection — retrying the same prompt will always
    be blocked.  Callers should fall back to offline generation or skip the
    affected item rather than retrying.
    """


# ── Model context window limits ──────────────────────────────────
# Maximum context tokens for each model family (input + output combined).
MODEL_CONTEXT_LIMITS = {
    # GPT-5.4 series (OpenAI + Azure AI Foundry)
    "gpt-5.4":          1_050_000,
    "gpt-5.4-pro":      1_050_000,
    "gpt-5.4-mini":     400_000,
    "gpt-5.4-nano":     128_000,
    "gpt-5":            128_000,
    # GPT-4 series
    "gpt-4o":           128_000,
    "gpt-4o-mini":      128_000,
    "gpt-4-turbo":      128_000,
    "gpt-4":            8_192,
    # Claude series (Azure AI Foundry)
    "claude-sonnet-4":  200_000,
    "claude-opus-4":    200_000,
    "claude-3.5-sonnet":200_000,
    # Llama series
    "llama-3.3-70b":    128_000,
    "llama3:8b":        8_192,
    # Gemini series
    "gemini-2.5":       1_000_000,
    "gemini-2.0":       1_000_000,
    "gemini-3":         1_000_000,
    # Default fallback
    "default":          8_192,
}


def _get_model_context_limit(model: str) -> int:
    """Get the context window limit for a model."""
    model_lower = model.lower()
    # Try exact match first
    if model_lower in MODEL_CONTEXT_LIMITS:
        return MODEL_CONTEXT_LIMITS[model_lower]
    # Try prefix matching
    for key, limit in MODEL_CONTEXT_LIMITS.items():
        if key != "default" and model_lower.startswith(key):
            return limit
    # Try partial matching for model families
    for key, limit in MODEL_CONTEXT_LIMITS.items():
        if key != "default" and key in model_lower:
            return limit
    return MODEL_CONTEXT_LIMITS.get("default", 8_192)


def _estimate_input_tokens(text: str) -> int:
    """Estimate the number of tokens in text (~4 chars per token)."""
    return int(len(text) / 4.0)


def calculate_dynamic_max_tokens(
    prompt: str,
    model: str,
    default_max: int = 16384,
    min_tokens: int = 1024,
    safety_buffer: int = 1024,
) -> int:
    """Calculate optimal max_tokens dynamically based on input size.
    
    For CaseGeni test case generation:
    - Small inputs: Use default max (efficient)
    - Large inputs: Scale up to use available context space
    - Never exceed model limits or go below minimum
    
    Args:
        prompt: The combined system + user prompt text
        model: Model name (for context limit lookup)
        default_max: Default max_tokens to use (typically 16384)
        min_tokens: Minimum output tokens to request (default: 1024)
        safety_buffer: Reserved tokens for overhead (default: 1024)
    
    Returns:
        Optimal max_tokens value for this request
    """
    # Get model's context window limit
    context_limit = _get_model_context_limit(model)
    
    # Estimate input token count
    input_tokens = _estimate_input_tokens(prompt)
    
    # Calculate available space for output
    available_output = context_limit - input_tokens - safety_buffer
    
    # For test generation, larger inputs (more stories) → more test cases → need more output
    # Scale factor: 1.0 base + 0.3 for every 10K input tokens (up to 2x)
    scale_factor = min(2.0, 1.0 + (input_tokens / 10_000) * 0.3)
    scaled_default = int(default_max * scale_factor)
    
    # Determine final max_tokens
    if available_output > scaled_default * 1.5:
        # Plenty of room — use scaled default
        dynamic_max = scaled_default
    elif available_output > min_tokens:
        # Limited room — use what's available
        dynamic_max = available_output
    else:
        # Very tight — use minimum
        dynamic_max = min_tokens
    
    # Final bounds: at least min_tokens, at most 32K (API limits)
    dynamic_max = max(min_tokens, min(dynamic_max, 32_768))
    
    # Log significant adjustments
    if dynamic_max != default_max:
        print(f"   [DYNAMIC TOKENS] input~{input_tokens}, context={context_limit}, "
              f"default={default_max}, dynamic_max={dynamic_max}")
    
    return dynamic_max


class LLMClient:
    def __init__(self, model: str, api_key: str, base_url: str, temperature: float = 0.2, max_tokens: int = 16384, timeout: int = 300, use_json_format: bool = True, **kwargs):
        self.model = model
        self.api_key = api_key
        self.base_url = (base_url or "").rstrip("/")
        self.temperature = temperature
        self.max_tokens = max_tokens
        self._default_max_tokens = max_tokens  # Save original for dynamic calc
        self.timeout = timeout
        # Some local models (Ollama, LM Studio) may not support the
        # response_format={"type":"json_object"} parameter. Set this to
        # False for those providers; the client will then rely on prompt
        # instructions + the built-in JSON extractor instead.
        self.use_json_format = use_json_format
        # Azure AI Foundry support — serverless vs standard auth and token params
        self.provider = kwargs.get("provider", "google")
        self.is_serverless = kwargs.get("is_serverless", False)
        self.auth_header = kwargs.get("auth_header", "Authorization")
        self.auth_value = kwargs.get("auth_value", f"Bearer {api_key}")
        self.token_key = kwargs.get("token_key", "max_tokens")
        # Auto-detect max_completion_tokens for OpenAI reasoning/frontier models
        # (gpt-5.x, o1, o3, o4-mini) when not explicitly set by the caller.
        if self.token_key == "max_tokens" and self.provider == "openai":
            _ml = self.model.lower()
            if "gpt-5." in _ml or any(x in _ml for x in ("o1", "o3", "o4-mini", "o1-mini", "o3-mini")):
                self.token_key = "max_completion_tokens"
        self.api_version = kwargs.get("api_version", "")
        # Enable dynamic token calculation (can be disabled via kwarg)
        self.enable_dynamic_tokens = kwargs.get("enable_dynamic_tokens", True)

    def _get_dynamic_max_tokens(self, prompt: str) -> int:
        """Calculate dynamic max_tokens based on input size if enabled."""
        if not self.enable_dynamic_tokens:
            return self.max_tokens
        return calculate_dynamic_max_tokens(
            prompt=prompt,
            model=self.model,
            default_max=self._default_max_tokens,
        )

    def is_configured(self) -> bool:
        # api_key is optional for local providers (Ollama, LM Studio).
        # A placeholder value such as "ollama" or "local" is accepted.
        return bool(self.model and self.base_url)

    def _extract_text_content(self, raw: dict) -> tuple[str, str]:
        try:
            choice = raw["choices"][0]
            message = choice["message"]
            content = message.get("content", "")
            finish_reason = choice.get("finish_reason", "") or ""
        except Exception as exc:
            raise ValueError(f"Unexpected LLM response format: {raw}") from exc
        if isinstance(content, str):
            return content, finish_reason
        if isinstance(content, list):
            parts = []
            for item in content:
                if isinstance(item, dict) and item.get("type") in {"text", "output_text"}:
                    parts.append(item.get("text", ""))
                else:
                    parts.append(str(item))
            return "".join(parts), finish_reason
        if isinstance(content, (dict, list)):
            return json.dumps(content, ensure_ascii=False), finish_reason
        return str(content), finish_reason

    def _strip_code_fences(self, text: str) -> str:
        text = (text or "").strip()
        if text.startswith("```"):
            text = re.sub(r"^```(?:json)?\s*", "", text)
            text = re.sub(r"\s*```$", "", text)
        return text.strip()

    def _extract_balanced_json(self, text: str) -> str:
        text = self._strip_code_fences(text)
        if not text:
            return text

        # 1. If the text is already valid JSON, return immediately.
        first_char = text.lstrip()[:1]
        if first_char in ('{', '['):
            try:
                json.loads(text)
                return text
            except Exception:
                pass

        # 2. Attempt truncated-JSON repair first. This preserves the
        #    outermost object (e.g. {"test_cases":[...]}) by finding the
        #    last cleanly-closed array element and sealing open brackets.
        #    Without this, the balanced-extraction loop (step 3) would
        #    match the first complete *sub-object* instead.
        repaired = self._repair_truncated_json(text)
        if repaired:
            return repaired

        # 3. Try to find a fully balanced JSON block (handles prefix text
        #    before the JSON, e.g. "Here is the result: {...}").
        starts = [i for i, ch in enumerate(text) if ch in '{[']
        for start in starts:
            stack = []
            in_string = False
            escape = False
            for i in range(start, len(text)):
                ch = text[i]
                if in_string:
                    if escape:
                        escape = False
                    elif ch == '\\':
                        escape = True
                    elif ch == '"':
                        in_string = False
                    continue
                if ch == '"':
                    in_string = True
                elif ch in '{[':
                    stack.append(ch)
                elif ch in '}]':
                    if not stack:
                        break
                    open_ch = stack.pop()
                    if (open_ch, ch) not in {('{', '}'), ('[', ']')}:
                        break
                    if not stack:
                        candidate = text[start:i + 1]
                        try:
                            json.loads(candidate)
                            return candidate
                        except Exception:
                            break

        return text

    def _repair_truncated_json(self, text: str) -> str | None:
        """Attempt to recover usable data from truncated LLM JSON responses.

        Strategy:
        1. Find where the JSON starts.
        2. Walk the string tracking brace/bracket depth, noting positions
           where top-level array elements close cleanly.
        3. Truncate at the last cleanly-closed array element.
        4. Close any remaining open brackets/braces.
        5. Validate with json.loads.
        """
        text = self._strip_code_fences(text)
        if not text:
            return None

        # Locate the JSON start
        json_start = -1
        for i, ch in enumerate(text):
            if ch in '{[':
                json_start = i
                break
        if json_start < 0:
            return None

        # Walk the string, tracking nesting and recording the end position
        # of each cleanly-closed element inside a top-level array value.
        stack: list[str] = []          # open brackets/braces
        in_string = False
        escape = False
        last_clean_end = -1            # position after the last clean array element
        depth_at_array = -1            # stack depth when we entered the main array

        for i in range(json_start, len(text)):
            ch = text[i]

            # ── String tracking ──
            if in_string:
                if escape:
                    escape = False
                elif ch == '\\':
                    escape = True
                elif ch == '"':
                    in_string = False
                continue
            if ch == '"':
                in_string = True
                continue

            # ── Structural characters ──
            if ch in '{[':
                # When we first enter an array at depth 1 (the value of the
                # top-level key like "test_cases"), note the depth so we can
                # track its direct children.
                if ch == '[' and depth_at_array < 0 and len(stack) >= 1:
                    depth_at_array = len(stack)
                stack.append(ch)
            elif ch in '}]':
                if not stack:
                    break
                open_ch = stack.pop()
                if (open_ch, ch) not in {('{', '}'), ('[', ']')}:
                    break
                # If we just closed a direct child of the tracked array, mark it.
                if depth_at_array >= 0 and len(stack) == depth_at_array + 1:
                    last_clean_end = i + 1
                # Fully closed — the whole thing parsed
                if not stack:
                    candidate = text[json_start:i + 1]
                    try:
                        json.loads(candidate)
                        return candidate
                    except Exception:
                        break

        # ── Truncation recovery ──
        if last_clean_end > json_start:
            # Trim back to the last cleanly-closed array element, strip any
            # trailing comma/whitespace, then close remaining open brackets.
            trimmed = text[json_start:last_clean_end].rstrip()
            if trimmed.endswith(','):
                trimmed = trimmed[:-1]

            # Re-scan to figure out which brackets are still open
            scan_stack: list[str] = []
            scan_in_string = False
            scan_escape = False
            for ch in trimmed:
                if scan_in_string:
                    if scan_escape:
                        scan_escape = False
                    elif ch == '\\':
                        scan_escape = True
                    elif ch == '"':
                        scan_in_string = False
                    continue
                if ch == '"':
                    scan_in_string = True
                elif ch in '{[':
                    scan_stack.append(ch)
                elif ch in '}]':
                    if scan_stack:
                        scan_stack.pop()

            # Close open brackets in reverse order
            closers = {'[': ']', '{': '}'}
            suffix = ''.join(closers[b] for b in reversed(scan_stack))
            repaired = trimmed + suffix

            try:
                json.loads(repaired)
                print(f"[LLMClient] Repaired truncated JSON — recovered {last_clean_end - json_start} chars of content.")
                return repaired
            except Exception:
                pass

        return None

    # HTTP status codes that are safe to retry (transient errors)
    _RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}
    _MAX_RETRIES = 5
    _INITIAL_BACKOFF = 3   # seconds — base for exponential backoff
    _MAX_BACKOFF    = 60   # seconds — cap so we don't wait forever
    _JITTER_MAX     = 5    # seconds — random jitter added to each wait
    # Finish reasons that indicate the response was permanently blocked — retrying
    # the same prompt is pointless because the filter is deterministic.
    _BLOCKED_FINISH_REASONS = {"content_filter", "safety", "recitation"}
    # Finish reasons that may be transient and worth retrying
    _TRANSIENT_FINISH_REASONS = {"error"}

    def _generate_claude(self, system_prompt: str, user_prompt: str) -> str:
        """Direct Anthropic Claude Messages API call (api.anthropic.com)."""
        import urllib.request as _ur
        import ssl as _ssl

        ssl_ctx = _ssl.create_default_context(cafile=certifi.where()) if _SSL_VERIFY else _ssl._create_unverified_context()  # noqa: SLF001

        url = f"{self.base_url}/messages"
        combined_prompt = f"{system_prompt}\n\n{user_prompt}"
        dynamic_max = self._get_dynamic_max_tokens(combined_prompt)

        hdrs = {
            "Content-Type": "application/json",
            "x-api-key": self.api_key,
            "anthropic-version": "2023-06-01",
        }
        body = {
            "model": self.model,
            "system": system_prompt + "\n\nIMPORTANT: Your entire response must be valid JSON only, with no markdown fences or extra text.",
            "messages": [{"role": "user", "content": user_prompt}],
            "temperature": self.temperature,
            "max_tokens": dynamic_max,
        }

        print(
            f"\n[LLM CALL] provider=claude (Anthropic Messages API)  model={self.model}\n"
            f"           url={url}\n"
            f"           temperature={self.temperature}  max_tokens={dynamic_max}  timeout={self.timeout}s"
        )

        last_exc: Exception | None = None
        for attempt in range(self._MAX_RETRIES + 1):
            req = _ur.Request(url, data=json.dumps(body).encode(), headers=hdrs, method="POST")
            try:
                with _ur.urlopen(req, timeout=self.timeout, context=ssl_ctx) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                    parts = [b["text"] for b in data.get("content", []) if b.get("type") == "text"]
                    return "\n".join(parts)
            except error.HTTPError as exc:
                last_exc = exc
                if exc.code in (429, 529) and attempt < self._MAX_RETRIES:
                    wait = min(self._INITIAL_BACKOFF * (2 ** attempt), self._MAX_BACKOFF)
                    wait += random.uniform(0, self._JITTER_MAX)
                    print(f"[LLMClient] Claude {exc.code} on attempt {attempt + 1}, retrying in {wait:.1f}s...")
                    time.sleep(wait)
                    continue
                body_text = exc.read().decode("utf-8", errors="ignore")
                raise RuntimeError(f"Anthropic API error (HTTP {exc.code}): {body_text[:800]}") from exc
            except Exception as exc:
                raise RuntimeError(f"Anthropic request failed: {exc}") from exc

        raise RuntimeError(f"Anthropic request failed after {self._MAX_RETRIES + 1} attempts: {last_exc}")

    def _generate_foundry(self, system_prompt: str, user_prompt: str) -> str:
        """Azure AI Foundry / Azure OpenAI with automatic per-endpoint routing.

        ┌─────────────────────────────────────────────────────────────┐
        │ cognitiveservices.azure.com → GPT Responses API             │
        │ services.ai.azure.com + claude-* → Anthropic Messages API   │
        │ services.ai.azure.com + other   → Chat Completions API      │
        └─────────────────────────────────────────────────────────────┘
        """
        import urllib.request as _ur
        import ssl as _ssl

        # Strip query string then known path suffixes → clean base URL
        raw_base = self.base_url.split("?")[0].rstrip("/")
        for suffix in (
            "/anthropic/v1/messages",
            "/models/chat/completions",
            "/openai/responses",
            "/openai/v1/chat/completions",
            "/openai/v1",
            "/openai/deployments",
        ):
            if raw_base.endswith(suffix):
                raw_base = raw_base[: -len(suffix)].rstrip("/")
        base = raw_base

        ssl_ctx = _ssl.create_default_context(cafile=certifi.where()) if _SSL_VERIFY else _ssl._create_unverified_context()  # noqa: SLF001

        def _post(url: str, hdrs: dict, body: dict) -> dict:
            req = _ur.Request(url, data=json.dumps(body).encode(), headers=hdrs, method="POST")
            last_exc: Exception | None = None
            for attempt in range(self._MAX_RETRIES + 1):
                try:
                    with _ur.urlopen(req, timeout=self.timeout, context=ssl_ctx) as resp:
                        return json.loads(resp.read().decode("utf-8"))
                except Exception as exc:
                    last_exc = exc
                    if attempt < self._MAX_RETRIES:
                        time.sleep(self._INITIAL_BACKOFF * (2 ** attempt))
            raise RuntimeError(f"Azure request failed after {self._MAX_RETRIES + 1} attempts: {last_exc}") from last_exc

        # Calculate dynamic max_tokens based on input size
        combined_prompt = f"{system_prompt}\n\n{user_prompt}"
        dynamic_max = self._get_dynamic_max_tokens(combined_prompt)

        # ── cognitiveservices.azure.com → Azure OpenAI Responses API (GPT) ──
        if "cognitiveservices.azure.com" in base:
            url = f"{base}/openai/responses?api-version=2025-04-01-preview"
            hdrs = {"Content-Type": "application/json", "api-key": self.api_key}
            body: dict = {
                "model": self.model,
                "input": [{"role": "user", "content": combined_prompt}],
                "temperature": self.temperature,
                "max_output_tokens": dynamic_max,
            }
            print(
                f"\n[LLM CALL] provider=azure_foundry (GPT-Responses)  model={self.model}\n"
                f"           url={url}\n"
                f"           temperature={self.temperature}  max_output_tokens={dynamic_max}  timeout={self.timeout}s"
            )
            raw = _post(url, hdrs, body)
            # Parse Responses API format: output[0].content[0].text
            for item in raw.get("output", []):
                if item.get("type") == "message":
                    for part in item.get("content", []):
                        if part.get("type") in ("output_text", "text"):
                            return part.get("text", "")
            # Fallback to choices format (compatibility layer)
            if raw.get("choices"):
                return raw["choices"][0]["message"]["content"]
            return ""

        # ── services.ai.azure.com + claude-* → Anthropic Messages API ────────
        if self.model.lower().startswith("claude-"):
            url = f"{base}/anthropic/v1/messages"
            hdrs = {
                "Content-Type": "application/json",
                "x-api-key": self.api_key,  # Azure Anthropic uses x-api-key, not api-key
                "anthropic-version": "2023-06-01",
            }
            body = {
                "model": self.model,
                "system": system_prompt,
                "messages": [{"role": "user", "content": user_prompt}],
                "temperature": self.temperature,
                "max_tokens": dynamic_max,
            }
            print(
                f"\n[LLM CALL] provider=azure_foundry (Claude/Anthropic)  model={self.model}\n"
                f"           url={url}\n"
                f"           temperature={self.temperature}  max_tokens={dynamic_max}  timeout={self.timeout}s"
            )
            raw = _post(url, hdrs, body)
            parts = [b["text"] for b in raw.get("content", []) if b.get("type") == "text"]
            return "\n".join(parts)

        # ── services.ai.azure.com + other models → Chat Completions API ───────
        url = f"{base}/models/chat/completions"
        hdrs = {"Content-Type": "application/json", "Authorization": f"Bearer {self.api_key}"}
        # Use max_completion_tokens for newer models (gpt-4o, gpt-5, o1, o3), max_tokens for older
        model_lower = self.model.lower()
        token_key = "max_completion_tokens" if any(x in model_lower for x in ["gpt-4o", "gpt-5", "o1-", "o3-"]) else "max_tokens"
        
        # Llama models don't support response_format json_object - use prompt-based JSON enforcement
        is_llama = "llama" in model_lower
        # Reasoning models (gpt-5*, o1-*, o3-*) reject any temperature != 1.0 with
        # HTTP 400. Force 1.0 for those models regardless of what the caller asked
        # for — sampling temperature is irrelevant anyway because reasoning models
        # already collapse to deterministic-ish output via internal reasoning.
        is_reasoning_model = token_key == "max_completion_tokens" and "gpt-4o" not in model_lower
        effective_temperature = 1.0 if is_reasoning_model else self.temperature
        body = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system_prompt + ("\n\nIMPORTANT: Your entire response must be valid JSON only, with no markdown fences or extra text." if is_llama else "")},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": effective_temperature,
            token_key: dynamic_max,
        }
        # Only add response_format for non-Llama models (GPT, etc.)
        if not is_llama:
            body["response_format"] = {"type": "json_object"}

        # Reasoning models (gpt-5*, o1-*, o3-*) accept reasoning_effort. Default to
        # "low" so the model doesn't burn the full max_completion_tokens budget on
        # internal reasoning tokens — for CaseGeni's structured JSON outputs this
        # is plenty and cuts per-call latency 3–5×. Override with env var if needed.
        is_reasoning_model = token_key == "max_completion_tokens" and "gpt-4o" not in model_lower
        if is_reasoning_model:
            effort = os.getenv("CASEGENI_REASONING_EFFORT", "low").strip().lower()
            if effort in {"minimal", "low", "medium", "high"}:
                body["reasoning_effort"] = effort

        print(
            f"\n[LLM CALL] provider=azure_foundry (ChatCompletions)  model={self.model}\n"
            f"           url={url}\n"
            f"           temperature={effective_temperature}{' (forced for reasoning model)' if is_reasoning_model and effective_temperature != self.temperature else ''}  {token_key}={dynamic_max}"
            f"  json_mode={not is_llama}"
            f"{'  reasoning_effort=' + body['reasoning_effort'] if 'reasoning_effort' in body else ''}"
            f"  timeout={self.timeout}s"
        )
        raw = _post(url, hdrs, body)
        
        # Debug: Print raw response structure for troubleshooting
        if not raw.get("choices"):
            error_msg = raw.get("error", {}).get("message", f"Unknown error - no choices in response. Raw: {str(raw)[:500]}")
            raise RuntimeError(f"Azure Foundry API error: {error_msg}")
        
        choice = raw["choices"][0]
        message = choice.get("message", {})
        content = message.get("content")
        
        # Check for content filter or other issues
        finish_reason = choice.get("finish_reason", "")
        if content is None:
            # Debug: log the full choice for troubleshooting
            print(f"[CaseGeni] WARNING: Empty content in response. Choice: {choice}")
            if finish_reason == "content_filter":
                raise ContentFilterError("Azure Foundry content filter blocked the response. Try rephrasing the input.")
            elif finish_reason == "length":
                raise RuntimeError("Azure Foundry response was truncated due to length limits.")
            else:
                raise RuntimeError(f"Azure Foundry returned empty content (finish_reason={finish_reason}, choice={choice})")
        
        return content

    def generate_json(self, system_prompt: str, user_prompt: str) -> Any:
        if not self.is_configured():
            raise ValueError("LLM is not configured.")

        # ── Azure AI Foundry: route by model family ──
        if self.provider == "azure_foundry":
            raw = self._generate_foundry(system_prompt, user_prompt)
            json_text = self._extract_balanced_json(raw)
            try:
                return json.loads(json_text)
            except json.JSONDecodeError:
                repaired = self._repair_truncated_json(raw)
                if repaired:
                    return json.loads(repaired)
                raise ValueError(
                    f"Azure AI Foundry returned non-JSON response (model={self.model}): {json_text[:400]}"
                )

        # ── Anthropic Claude (direct API) ──
        if self.provider == "claude":
            raw = self._generate_claude(system_prompt, user_prompt)
            json_text = self._extract_balanced_json(raw)
            try:
                return json.loads(json_text)
            except json.JSONDecodeError:
                repaired = self._repair_truncated_json(raw)
                if repaired:
                    return json.loads(repaired)
                raise ValueError(
                    f"Anthropic Claude returned non-JSON response (model={self.model}): {json_text[:400]}"
                )

        # When use_json_format is False (e.g. Ollama/LM Studio without
        # native JSON-mode support) we skip the response_format key and
        # instead reinforce JSON output via the system prompt.
        effective_system = system_prompt
        if not self.use_json_format:
            if "json" not in system_prompt.lower():
                effective_system = system_prompt + "\n\nIMPORTANT: Your entire response must be valid JSON only, with no markdown fences or extra text."
        
        # Calculate dynamic max_tokens based on input size
        combined_prompt = f"{effective_system}\n\n{user_prompt}"
        dynamic_max = self._get_dynamic_max_tokens(combined_prompt)
        
        payload: dict = {
            "model": self.model,
            "temperature": self.temperature,
            self.token_key: dynamic_max,
            "messages": [
                {"role": "system", "content": effective_system},
                {"role": "user", "content": user_prompt},
            ],
        }
        if self.use_json_format:
            payload["response_format"] = {"type": "json_object"}

        payload_bytes = json.dumps(payload).encode("utf-8")
        ssl_ctx = _make_ssl_context()
        last_exc: Exception | None = None

        # Build URL — append api-version for standard (non-serverless) Azure
        url = f"{self.base_url}/chat/completions"
        if self.provider == "azure" and not self.is_serverless and self.api_version:
            url += f"?api-version={self.api_version}"

        # ── Pre-call log ─────────────────────────────────────────────────────
        print(
            f"\n[LLM CALL] provider={self.provider}  model={self.model}\n"
            f"           url={url}\n"
            f"           temperature={self.temperature}  {self.token_key}={dynamic_max}"
            f"  json_mode={self.use_json_format}  timeout={self.timeout}s"
        )

        for attempt in range(self._MAX_RETRIES + 1):
            req = request.Request(
                url,
                data=payload_bytes,
                headers={
                    "Content-Type": "application/json",
                    self.auth_header: self.auth_value,
                },
                method="POST",
            )
            try:
                with request.urlopen(req, timeout=self.timeout, context=ssl_ctx) as resp:
                    raw = json.loads(resp.read().decode("utf-8"))
            except error.HTTPError as exc:
                body = exc.read().decode("utf-8", errors="ignore")
                last_exc = RuntimeError(f"LLM HTTP error {exc.code}: {body[:800]}")
                last_exc.__cause__ = exc
                if exc.code in self._RETRYABLE_STATUS_CODES and attempt < self._MAX_RETRIES:
                    wait = min(self._INITIAL_BACKOFF * (2 ** attempt), self._MAX_BACKOFF)
                    wait += random.uniform(0, self._JITTER_MAX)
                    print(f"[LLMClient] {exc.code} on attempt {attempt + 1}/{self._MAX_RETRIES + 1}, retrying in {wait:.1f}s...")
                    time.sleep(wait)
                    continue
                raise last_exc from exc
            except Exception as exc:
                raise RuntimeError(f"LLM request failed: {exc}") from exc

            # ── Validate that the response contains usable content ──
            content, finish_reason = self._extract_text_content(raw)
            content_stripped = (content or "").strip()

            # ── Deterministic content-filter / safety blocks — do NOT retry ──
            # These are prompt-level blocks; the same input will always be
            # rejected so retrying just wastes time and quota.
            if finish_reason in self._BLOCKED_FINISH_REASONS:
                raise ContentFilterError(
                    f"LLM response was blocked by the provider's content/safety "
                    f"filter (finish_reason={finish_reason}, model={self.model}). "
                    f"The input may contain terms that trigger automatic filtering."
                )

            # ── Empty / transient-error responses — retry if attempts remain ──
            if not content_stripped or finish_reason in self._TRANSIENT_FINISH_REASONS:
                reason = finish_reason or "unknown"
                print(f"[LLMClient] Empty/error response (finish_reason={reason}) on attempt {attempt + 1}/{self._MAX_RETRIES + 1}.")
                if attempt < self._MAX_RETRIES:
                    wait = min(self._INITIAL_BACKOFF * (2 ** attempt), self._MAX_BACKOFF)
                    wait += random.uniform(0, self._JITTER_MAX)
                    print(f"[LLMClient] Retrying in {wait:.1f}s...")
                    time.sleep(wait)
                    continue
                raise ValueError(
                    f"LLM returned empty content after {self._MAX_RETRIES + 1} attempts "
                    f"(finish_reason={reason}, model={self.model}). The model may be "
                    f"overloaded or the prompt may be too large for the context window."
                )

            break  # we have usable content
        else:
            raise last_exc or RuntimeError("LLM request failed after retries")

        json_text = self._extract_balanced_json(content)
        try:
            return json.loads(json_text)
        except Exception as exc:
            # _extract_balanced_json already attempts repair, but as a final
            # safety net try repairing the *original* content again — this
            # covers edge-cases where the extractor returned raw text but
            # repair was not attempted on the right slice.
            repaired = self._repair_truncated_json(content)
            if repaired:
                try:
                    parsed = json.loads(repaired)
                    print(f"[LLMClient] Recovered partial JSON from {finish_reason or 'unknown'} finish_reason.")
                    return parsed
                except Exception:
                    pass
            hint = ""
            if finish_reason == "length":
                hint = " Output was truncated (finish_reason=length) and could not be auto-repaired."
            elif json_text and json_text.lstrip()[:1] in ('{', '['):
                hint = " Response looks like partial JSON that could not be auto-repaired."
            preview = json_text[:800] if json_text.strip() else content[:800]
            raise ValueError(f"LLM returned non-JSON content (finish_reason={finish_reason or 'unknown'}, model={self.model}): {preview}.{hint}") from exc
