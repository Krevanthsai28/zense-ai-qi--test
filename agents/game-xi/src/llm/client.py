"""LLM client for Game-Xi — provider-aware OpenAI-compatible client."""
from __future__ import annotations

import json
import logging
import os
import re
import ssl
import time
import certifi
from urllib import request, error
from typing import Any

log = logging.getLogger("game-xi.llm")

# Set AZURE_SSL_VERIFY=false in agents/.env when behind a corporate SSL inspection
# proxy (e.g. ZScaler, Zensar VPN) whose internal CA is not in certifi's bundle.
_SSL_VERIFY: bool = os.getenv("AZURE_SSL_VERIFY", "true").strip().lower() not in ("false", "0", "no")


# ── Model context window limits ──────────────────────────────────────────────
MODEL_CONTEXT_LIMITS = {
    "gpt-5.4-mini": 128_000, "gpt-5.4-nano": 64_000, "gpt-5": 128_000,
    "gpt-4o": 128_000, "gpt-4o-mini": 128_000, "gpt-4-turbo": 128_000, "gpt-4": 8_192,
    "claude-sonnet-4": 200_000, "claude-opus-4": 200_000, "claude-3.5-sonnet": 200_000,
    "llama-3.3-70b": 128_000, "llama3:8b": 8_192,
    "gemini-2.5": 1_000_000, "gemini-2.0": 1_000_000,
    "default": 8_192,
}


def _get_model_context_limit(model: str) -> int:
    """Get context window limit for a model."""
    model_lower = model.lower()
    for key, limit in MODEL_CONTEXT_LIMITS.items():
        if key != "default" and (model_lower == key or model_lower.startswith(key) or key in model_lower):
            return limit
    return MODEL_CONTEXT_LIMITS["default"]


def _estimate_tokens(text: str) -> int:
    """Estimate token count (~4 chars per token)."""
    return int(len(text) / 4.0)


def calculate_dynamic_max_tokens(
    prompt: str,
    model: str,
    default_max: int = 8192,
    min_tokens: int = 512,
    safety_buffer: int = 512,
) -> int:
    """Calculate optimal max_tokens based on input size and model context limit."""
    context_limit = _get_model_context_limit(model)
    input_tokens = _estimate_tokens(prompt)
    available_output = context_limit - input_tokens - safety_buffer
    
    # Scale for game content: larger inputs need more output space
    scale_factor = min(2.0, 1.0 + (input_tokens / 15_000) * 0.3)
    scaled_default = int(default_max * scale_factor)
    
    if available_output > scaled_default * 1.5:
        dynamic_max = scaled_default
    elif available_output > min_tokens:
        dynamic_max = available_output
    else:
        dynamic_max = min_tokens
    
    dynamic_max = max(min_tokens, min(dynamic_max, 32_768))
    
    if dynamic_max != default_max:
        log.info("[DYNAMIC TOKENS] input~%d, context=%d, default=%d, dynamic=%d",
                 input_tokens, context_limit, default_max, dynamic_max)
    return dynamic_max


class LLMClient:
    """Thin wrapper around the OpenAI-compatible chat/completions endpoint.

    Supports Google Gemini, Azure AI Foundry, OpenAI, Claude, and others.
    Azure AI Foundry routes automatically based on model family:
      - cognitiveservices.azure.com → GPT Responses API
      - services.ai.azure.com + claude-* → Anthropic Messages API
      - services.ai.azure.com + other → Chat Completions API
    """

    # HTTP status codes that are safe to retry (transient errors)
    _RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}
    _MAX_RETRIES = 3
    _INITIAL_BACKOFF = 2  # seconds

    def __init__(
        self,
        model: str,
        api_key: str,
        base_url: str,
        temperature: float = 0.3,
        max_tokens: int = 8192,
        timeout: int = 300,
        use_json_format: bool = True,
        *,
        provider: str = "google",
        auth_header: str = "Authorization",
        auth_prefix: str = "Bearer ",
        token_key: str = "max_tokens",
        api_version: str = "",
    ):
        self.model = model
        self.api_key = api_key
        self.base_url = (base_url or "").rstrip("/")
        self.temperature = temperature
        self.max_tokens = max_tokens
        self._default_max_tokens = max_tokens  # Save for dynamic calculation
        self.timeout = timeout
        self.use_json_format = use_json_format
        self.provider = provider
        self.auth_header = auth_header
        self.auth_prefix = auth_prefix
        self.auth_value = f"{auth_prefix}{api_key}"
        self.token_key = token_key
        self.api_version = api_version
        self._call_count = 0
        self.enable_dynamic_tokens = True  # Enable dynamic token calculation

    def _get_dynamic_max_tokens(self, prompt: str) -> int:
        """Calculate dynamic max_tokens based on input size if enabled."""
        if not self.enable_dynamic_tokens:
            return self.max_tokens
        return calculate_dynamic_max_tokens(
            prompt=prompt,
            model=self.model,
            default_max=self._default_max_tokens,
        )

        log.info(
            "LLMClient initialised — provider=%s model=%s base_url=%s api_version=%s",
            provider, model, self.base_url, api_version or "(none)",
        )

    def is_configured(self) -> bool:
        ok = bool(self.model and self.api_key and self.base_url)
        if not ok:
            log.warning(
                "LLMClient NOT configured — model=%s api_key=%s base_url=%s",
                bool(self.model), bool(self.api_key), bool(self.base_url),
            )
        return ok

    def _post_with_retry(self, url: str, headers: dict, body: dict) -> dict:
        """POST with exponential backoff retry for transient errors."""
        ctx = (
            ssl.create_default_context(cafile=certifi.where())
            if _SSL_VERIFY
            else ssl._create_unverified_context()
        )
        data = json.dumps(body).encode("utf-8")
        req = request.Request(url, data=data, headers=headers, method="POST")
        
        last_exc: Exception | None = None
        for attempt in range(self._MAX_RETRIES + 1):
            try:
                with request.urlopen(req, timeout=self.timeout, context=ctx) as resp:
                    return json.loads(resp.read().decode("utf-8"))
            except error.HTTPError as exc:
                body_text = exc.read().decode("utf-8", errors="replace")
                last_exc = RuntimeError(f"LLM request failed ({exc.code}): {body_text[:500]}")
                if exc.code in self._RETRYABLE_STATUS_CODES and attempt < self._MAX_RETRIES:
                    wait = self._INITIAL_BACKOFF * (2 ** attempt)
                    log.warning("[retry %d/%d] HTTP %d, waiting %ds...", attempt + 1, self._MAX_RETRIES, exc.code, wait)
                    time.sleep(wait)
                    continue
                raise last_exc from exc
            except Exception as exc:
                last_exc = exc
                if attempt < self._MAX_RETRIES:
                    wait = self._INITIAL_BACKOFF * (2 ** attempt)
                    log.warning("[retry %d/%d] %s, waiting %ds...", attempt + 1, self._MAX_RETRIES, exc, wait)
                    time.sleep(wait)
                    continue
                raise RuntimeError(f"LLM request failed after {self._MAX_RETRIES + 1} attempts: {exc}") from exc
        raise RuntimeError(f"LLM request failed: {last_exc}") from last_exc

    def _chat_azure_foundry(self, system_prompt: str, user_prompt: str) -> str:
        """Azure AI Foundry with automatic per-endpoint routing.

        Routes based on endpoint domain and model family:
        - cognitiveservices.azure.com → GPT Responses API
        - services.ai.azure.com + claude-* → Anthropic Messages API
        - services.ai.azure.com + other → Chat Completions API
        """
        # Strip query string and known path suffixes → clean base URL
        raw_base = self.base_url.split("?")[0].rstrip("/")
        for suffix in (
            "/anthropic/v1/messages",
            "/models/chat/completions",
            "/openai/responses",
            "/openai/v1/chat/completions",
            "/openai/v1",
            "/openai/deployments",
            "/chat/completions",
        ):
            if raw_base.endswith(suffix):
                raw_base = raw_base[: -len(suffix)].rstrip("/")
        base = raw_base

        # Calculate dynamic max_tokens based on input size
        combined_prompt = f"{system_prompt}\n\n{user_prompt}"
        dynamic_max = self._get_dynamic_max_tokens(combined_prompt)

        # ── cognitiveservices.azure.com → Azure OpenAI Responses API (GPT) ──
        if "cognitiveservices.azure.com" in base:
            url = f"{base}/openai/responses?api-version=2025-04-01-preview"
            headers = {"Content-Type": "application/json", "api-key": self.api_key}
            body: dict = {
                "model": self.model,
                "input": [{"role": "user", "content": combined_prompt}],
                "temperature": self.temperature,
                "max_output_tokens": dynamic_max,
            }
            log.info("[GameXi] Foundry/GPT-Responses POST %s model=%s max_tokens=%d", url, self.model, dynamic_max)
            raw = self._post_with_retry(url, headers, body)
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
            headers = {
                "Content-Type": "application/json",
                "x-api-key": self.api_key,  # Azure Anthropic uses x-api-key
                "anthropic-version": "2023-06-01",
            }
            body = {
                "model": self.model,
                "system": system_prompt,
                "messages": [{"role": "user", "content": user_prompt}],
                "temperature": self.temperature,
                "max_tokens": dynamic_max,
            }
            log.info("[GameXi] Foundry/Claude POST %s model=%s max_tokens=%d", url, self.model, dynamic_max)
            raw = self._post_with_retry(url, headers, body)
            parts = [b["text"] for b in raw.get("content", []) if b.get("type") == "text"]
            return "\n".join(parts)

        # ── services.ai.azure.com + other models → Chat Completions API ───────
        url = f"{base}/models/chat/completions"
        headers = {"Content-Type": "application/json", "Authorization": f"Bearer {self.api_key}"}
        # Use max_completion_tokens for newer models (gpt-4o, gpt-5, etc.), max_tokens for older
        token_param = "max_completion_tokens" if any(x in self.model.lower() for x in ["gpt-4o", "gpt-5", "o1", "o3"]) else "max_tokens"
        body = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": self.temperature,
            token_param: dynamic_max,
        }
        if self.use_json_format:
            body["response_format"] = {"type": "json_object"}
        log.info("[GameXi] Foundry/ChatCompletions POST %s model=%s max_tokens=%d", url, self.model, dynamic_max)
        raw = self._post_with_retry(url, headers, body)
        return raw["choices"][0]["message"]["content"]

    def chat(self, system_prompt: str, user_prompt: str) -> str:
        """Send a chat completion request and return the text content."""
        self._call_count += 1
        call_id = self._call_count
        t0 = time.time()

        # ── Azure AI Foundry: route by model family ──
        if self.provider in ("azure-foundry", "azure_foundry"):
            log.info("[call#%d] Azure Foundry | model=%s", call_id, self.model)
            try:
                content = self._chat_azure_foundry(system_prompt, user_prompt)
                log.info("[call#%d] OK in %.1fs", call_id, time.time() - t0)
                return self._extract_json(content) if self.use_json_format else content
            except Exception as exc:
                log.error("[call#%d] FAILED in %.1fs: %s", call_id, time.time() - t0, exc)
                raise

        # ── Direct Anthropic Claude (api.anthropic.com) ──
        if self.provider == "claude":
            url = f"{self.base_url}/messages"
            combined_prompt = f"{system_prompt}\n\n{user_prompt}"
            dynamic_max = self._get_dynamic_max_tokens(combined_prompt)
            headers = {
                "Content-Type": "application/json",
                "x-api-key": self.api_key,
                "anthropic-version": "2023-06-01",
            }
            body_claude: dict = {
                "model": self.model,
                "system": system_prompt + ("\n\nIMPORTANT: Your entire response must be valid JSON only, with no markdown fences or extra text." if self.use_json_format else ""),
                "messages": [{"role": "user", "content": user_prompt}],
                "temperature": self.temperature,
                "max_tokens": dynamic_max,
            }
            log.info("[call#%d] POST %s | model=%s provider=claude", call_id, url, self.model)
            try:
                raw = self._post_with_retry(url, headers, body_claude)
                parts = [b["text"] for b in raw.get("content", []) if b.get("type") == "text"]
                content = "\n".join(parts)
                log.info("[call#%d] OK in %.1fs", call_id, time.time() - t0)
                return self._extract_json(content) if self.use_json_format else content
            except Exception as exc:
                log.error("[call#%d] FAILED in %.1fs: %s", call_id, time.time() - t0, exc)
                raise

        # ── Standard OpenAI-compatible path ──
        url = f"{self.base_url}/chat/completions"
        if self.api_version:
            url = f"{url}?api-version={self.api_version}"
        body: dict[str, Any] = {
            "model": self.model,
            "temperature": self.temperature,
            self.token_key: self.max_tokens,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        if self.use_json_format:
            body["response_format"] = {"type": "json_object"}

        headers = {
            "Content-Type": "application/json",
            self.auth_header: self.auth_value,
        }

        log.info(
            "[call#%d] POST %s | model=%s provider=%s temp=%.1f",
            call_id, url, self.model, self.provider, self.temperature,
        )

        try:
            raw = self._post_with_retry(url, headers, body)
        except Exception as exc:
            log.error("[call#%d] FAILED in %.1fs: %s", call_id, time.time() - t0, exc)
            raise

        elapsed = time.time() - t0
        usage = raw.get("usage", {})
        log.info(
            "[call#%d] OK in %.1fs — tokens: prompt=%s completion=%s total=%s",
            call_id, elapsed,
            usage.get("prompt_tokens", "?"),
            usage.get("completion_tokens", "?"),
            usage.get("total_tokens", "?"),
        )

        content = raw["choices"][0]["message"]["content"]
        return self._extract_json(content) if self.use_json_format else content

    def _extract_json(self, text: str) -> str:
        """Strip code fences, extract balanced JSON, and repair truncation."""
        text = (text or "").strip()
        if text.startswith("```"):
            text = re.sub(r"^```(?:json)?\s*", "", text)
            text = re.sub(r"\s*```$", "", text)
        text = text.strip()

        if not text:
            return text

        # 1. If text is already valid JSON, return immediately
        try:
            json.loads(text)
            return text
        except json.JSONDecodeError:
            pass

        # 2. Try truncation repair first (preserves outermost structure)
        repaired = self._repair_truncated_json(text)
        if repaired:
            return repaired

        # 3. Try to find a balanced JSON block (handles prefix text)
        extracted = self._extract_balanced_json(text)
        if extracted:
            return extracted

        return text

    def _repair_truncated_json(self, text: str) -> str | None:
        """Repair truncated JSON by finding last complete array element."""
        # Locate JSON start
        json_start = -1
        for i, ch in enumerate(text):
            if ch in '{[':
                json_start = i
                break
        if json_start < 0:
            return None

        # Track nesting and find last cleanly-closed array element
        stack: list[str] = []
        in_string = False
        escape = False
        last_clean_end = -1
        depth_at_array = -1

        for i in range(json_start, len(text)):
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
                continue

            if ch in '{[':
                if ch == '[' and depth_at_array < 0 and len(stack) >= 1:
                    depth_at_array = len(stack)
                stack.append(ch)
            elif ch in '}]':
                if not stack:
                    break
                open_ch = stack.pop()
                if (open_ch, ch) not in {('{', '}'), ('[', ']')}:
                    break
                # If we closed a direct child of the tracked array
                if depth_at_array >= 0 and len(stack) == depth_at_array + 1:
                    last_clean_end = i + 1
                # Fully closed
                if not stack:
                    candidate = text[json_start:i + 1]
                    try:
                        json.loads(candidate)
                        return candidate
                    except Exception:
                        break

        # Truncation recovery
        if last_clean_end > json_start:
            trimmed = text[json_start:last_clean_end].rstrip()
            if trimmed.endswith(','):
                trimmed = trimmed[:-1]

            # Re-scan for open brackets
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

            closers = {'[': ']', '{': '}'}
            suffix = ''.join(closers[b] for b in reversed(scan_stack))
            repaired = trimmed + suffix

            try:
                json.loads(repaired)
                log.warning("[LLMClient] Repaired truncated JSON — recovered %d chars", last_clean_end - json_start)
                return repaired
            except Exception:
                pass

        return None

    def _extract_balanced_json(self, text: str) -> str | None:
        """Extract a complete JSON object/array from text with prefix."""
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
        return None

    def chat_json(self, system_prompt: str, user_prompt: str) -> Any:
        """Chat and parse the response as JSON with truncation recovery."""
        raw = self.chat(system_prompt, user_prompt)
        try:
            return json.loads(raw)
        except json.JSONDecodeError as exc:
            # One more attempt at repair
            repaired = self._repair_truncated_json(raw)
            if repaired:
                return json.loads(repaired)
            log.error("JSON parse failed even after repair: %s", exc)
            raise

    def __repr__(self) -> str:
        return (
            f"LLMClient(provider={self.provider!r}, model={self.model!r}, "
            f"base_url={self.base_url!r})"
        )
