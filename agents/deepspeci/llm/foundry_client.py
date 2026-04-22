"""Azure AI Foundry client for DeepSpeci.

Handles all three Azure AI endpoint styles automatically based on the
domain and path in the configured endpoint URL:

  ┌─────────────────────────────────────────────────────────────────┐
  │ Domain                          │ API Used               │ For  │
  ├─────────────────────────────────┼────────────────────────┼──────┤
  │ *.services.ai.azure.com         │ Anthropic Messages API │Claude│
  │ *.services.ai.azure.com         │ /models/chat/complet.  │Rest  │
  │ *.cognitiveservices.azure.com   │ /openai/responses      │GPT   │
  └─────────────────────────────────┴────────────────────────┴──────┘

No extra SDK dependency — uses ``requests`` which is already installed.
"""

from __future__ import annotations

import os
import time

import os

import requests

_DEFAULT_MAX_TOKENS = 8192  # Increased for complex generation tasks
_DEFAULT_TIMEOUT = 90  # Increased for large outputs
_MAX_RETRIES = 2
_GPT_API_VERSION = "2025-04-01-preview"

# Set AZURE_SSL_VERIFY=false in agents/.env when behind a corporate SSL inspection
# proxy (e.g. ZScaler, Zensar VPN) whose internal CA is not in certifi's bundle.
_SSL_VERIFY: bool = os.getenv("AZURE_SSL_VERIFY", "true").strip().lower() not in ("false", "0", "no")

# ── Public exceptions for failover/handling in model_adapter ─────────────────

class FoundryOverloadedError(Exception):
    """Raised on HTTP 429 / 503 to trigger model failover."""


class ModelNotDeployedError(Exception):
    """Raised when the selected model is not deployed in Azure AI Foundry."""
    def __init__(self, model: str, message: str = None):
        self.model = model
        super().__init__(
            message or f"Model '{model}' is not deployed in your Azure AI Foundry resource. "
            f"Please deploy this model in Azure AI Foundry, or select a different model from the QI Foundary capability settings."
        )


# ── Endpoint classification ─────────────────────────────────────────

def _strip_query(url: str) -> str:
    """Remove any ?query=... suffix from a URL."""
    return url.split("?")[0]


def _is_gpt_model(model: str) -> bool:
    """Return True for OpenAI GPT models."""
    return (model or "").lower().startswith("gpt-")


def _is_claude(model: str) -> bool:
    """Return True when *model* is an Anthropic Claude model."""
    return (model or "").lower().startswith("claude-")


def _is_cognitiveservices_endpoint(endpoint: str) -> bool:
    """Return True for cognitiveservices.azure.com (Azure OpenAI GPT endpoint)."""
    return "cognitiveservices.azure.com" in endpoint


def _is_services_endpoint(endpoint: str) -> bool:
    """Return True for services.ai.azure.com (Azure AI Foundry multi-model endpoint)."""
    return "services.ai.azure.com" in endpoint


def _strip_to_base(endpoint: str) -> str:
    """Remove model-specific path suffixes and query strings, returning the bare base URL."""
    base = _strip_query(endpoint).rstrip("/")
    for suffix in (
        "/anthropic/v1/messages",
        "/models/chat/completions",
        "/openai/responses",
        "/openai/v1/chat/completions",
        "/openai/v1",
        "/openai/deployments",
    ):
        if base.endswith(suffix):
            base = base[: -len(suffix)].rstrip("/")
    return base


# ── HTTP helper ─────────────────────────────────────────────────────

def _post_with_retry(url: str, headers: dict, payload: dict, parser, model: str = None) -> str:
    """POST with exponential backoff; raises appropriate error based on status code.
    
    Raises:
        ModelNotDeployedError: HTTP 404 with DeploymentNotFound error code
        FoundryOverloadedError: HTTP 429 / 503
        RuntimeError: Other errors after all retries exhausted
    """
    last_err: Exception | None = None
    for attempt in range(_MAX_RETRIES + 1):
        try:
            resp = requests.post(url, headers=headers, json=payload, timeout=_DEFAULT_TIMEOUT, verify=_SSL_VERIFY)
            
            # ── Check for model not deployed (404 with DeploymentNotFound) ──
            if resp.status_code == 404:
                try:
                    error_body = resp.json()
                    error_code = error_body.get("error", {}).get("code", "")
                    if error_code == "DeploymentNotFound":
                        raise ModelNotDeployedError(model or "(unknown)")
                except (ValueError, KeyError):
                    pass  # Not JSON or unexpected format, let it fall through
            
            # ── Rate limiting (retry with backoff) ──
            if resp.status_code in (429, 503):
                print(f"   [Foundry] Rate limited ({resp.status_code}), attempt {attempt + 1}/{_MAX_RETRIES + 1}")
                if attempt < _MAX_RETRIES:
                    time.sleep(2 ** attempt)
                    continue
                raise FoundryOverloadedError(
                    f"Azure rate-limited (HTTP {resp.status_code}). "
                    "Retry later or check your quota."
                )
            
            # ── Log other errors ──
            if resp.status_code >= 400:
                error_text = resp.text[:300] if resp.text else "(empty)"
                print(f"   [Foundry] HTTP {resp.status_code}: {error_text}")
            
            resp.raise_for_status()
            
            # Parse successful response
            raw_json = resp.json()
            return parser(raw_json)
        except (FoundryOverloadedError, ModelNotDeployedError):
            raise
        except requests.RequestException as exc:
            last_err = exc
            if attempt < _MAX_RETRIES:
                time.sleep(2 ** attempt)
                continue
    raise RuntimeError(
        f"Azure Foundry: all {_MAX_RETRIES + 1} attempts failed — {last_err}"
    ) from last_err


# ── Per-endpoint-style callers ──────────────────────────────────────

def _call_gpt_responses(
    base: str, api_key: str, model: str, prompt: str, temperature: float, max_tokens: int
) -> str:
    """Call GPT models via Azure OpenAI Responses API (cognitiveservices.azure.com).

    Endpoint: POST {base}/openai/responses?api-version=2025-04-01-preview
    Auth:     api-key header
    Format:   { model, input: [{role, content}], temperature, max_output_tokens }
    """
    url = f"{base}/openai/responses?api-version={_GPT_API_VERSION}"
    headers = {
        "Content-Type": "application/json",
        "api-key": api_key,
    }
    payload = {
        "model": model,
        "input": [{"role": "user", "content": prompt}],
        "temperature": temperature,
        "max_output_tokens": max_tokens,
    }
    print(f"   [Foundry/GPT] POST {url}  model={model}  prompt_len={len(prompt)}")

    def _parse(data: dict) -> str:
        # Try Responses API format: output[0].content[0].text
        for item in data.get("output", []):
            if item.get("type") == "message":
                for part in item.get("content", []):
                    if part.get("type") in ("output_text", "text"):
                        text = part.get("text", "")
                        print(f"   [Foundry/GPT] [OK] {len(text)} chars")
                        return text
        
        # Fallback: try choices format (Chat Completions compat)
        choices = data.get("choices", [])
        if choices:
            content = choices[0].get("message", {}).get("content", "")
            finish_reason = choices[0].get("finish_reason", "unknown")
            
            # Check for truncation due to token limits
            if finish_reason == "length":
                print(f"   [Foundry/GPT] ⚠️ OUTPUT TRUNCATED (finish_reason='length') - increase max_tokens!")
            elif finish_reason not in ("stop", "unknown"):
                print(f"   [Foundry/GPT] ⚠️ Unusual finish_reason: {finish_reason}")
            
            print(f"   [Foundry/GPT] [OK] {len(content)} chars (via choices, finish_reason={finish_reason})")
            return content
        
        # Nothing found
        print(f"   [Foundry/GPT] ⚠️ Could not extract text! Keys: {list(data.keys())}")
        return f"Error: Could not extract text from GPT response. Keys: {list(data.keys())}"

    return _post_with_retry(url, headers, payload, _parse, model=model)


def _call_anthropic(
    base: str, api_key: str, model: str, prompt: str, temperature: float, max_tokens: int
) -> str:
    """Call Claude via Azure AI Foundry Anthropic Messages API endpoint."""
    url = f"{base}/anthropic/v1/messages"
    headers = {
        "Content-Type": "application/json",
        "x-api-key": api_key,  # Azure Anthropic uses x-api-key, not api-key
        "anthropic-version": "2023-06-01",
    }
    payload = {
        "model": model,
        "max_tokens": max_tokens,
        "temperature": temperature,
        "messages": [{"role": "user", "content": prompt}],
    }
    print(f"   [Foundry/Claude] POST {url}  model={model}  prompt_len={len(prompt)}")

    def _parse(data: dict) -> str:
        # Check for error in response
        if "error" in data:
            error_msg = data.get("error", {})
            print(f"   [Foundry/Claude] ERROR: {error_msg}")
            return f"Error: {error_msg}"
        
        # Try content array format
        content = data.get("content", [])
        
        parts = []
        for item in content:
            if item.get("type") == "text":
                parts.append(item.get("text", ""))
        
        if parts:
            result = "\n".join(parts)
            print(f"   [Foundry/Claude] [OK] {len(result)} chars")
            return result
        
        # Nothing found - log full response
        import json
        print(f"   [Foundry/Claude] ⚠️ Could not extract text! Keys: {list(data.keys())}")
        return f"Error: Could not extract text from Claude response. Keys: {list(data.keys())}"

    return _post_with_retry(url, headers, payload, _parse, model=model)


def _call_chat_completions(
    base: str, api_key: str, model: str, prompt: str, temperature: float, max_tokens: int
) -> str:
    """Call non-Claude, non-GPT models via Azure AI Foundry Chat Completions endpoint."""
    url = f"{base}/models/chat/completions"
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {api_key}",
    }
    # Use max_completion_tokens for newer models (gpt-4o, gpt-5, o1, o3), max_tokens for older
    model_lower = model.lower()
    token_key = "max_completion_tokens" if any(x in model_lower for x in ["gpt-4o", "gpt-5", "o1-", "o3-"]) else "max_tokens"
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": temperature,
        token_key: max_tokens,
    }
    print(f"   [Foundry/Other] POST {url}  model={model}  prompt_len={len(prompt)}")

    def _parse(data: dict) -> str:
        # Try choices format (standard OpenAI-compatible)
        choices = data.get("choices", [])
        if choices:
            content = choices[0].get("message", {}).get("content", "")
            print(f"   [Foundry/Other] [OK] {len(content)} chars")
            return content
        
        # Nothing found
        print(f"   [Foundry/Other] ⚠️ Could not extract text! Keys: {list(data.keys())}")
        return f"Error: Could not extract text from response. Keys: {list(data.keys())}"

    return _post_with_retry(url, headers, payload, _parse, model=model)


# ── Public API ──────────────────────────────────────────────────────

def generate_response(
    prompt: str,
    *,
    model: str | None = None,
    endpoint: str | None = None,
    api_key: str | None = None,
    temperature: float = 0.1,
    num_predict: int | None = None,
    **kwargs,
) -> str:
    """Call Azure AI Foundry / Azure OpenAI and return the response text.

    Routing by endpoint domain + model family:

      cognitiveservices.azure.com (any model)
          → Azure OpenAI Responses API  (gpt-5.4, gpt-4o, …)

      services.ai.azure.com + claude-* model
          → Anthropic Messages API

      services.ai.azure.com + other model
          → Azure AI Foundry Chat Completions API  (Llama, Mistral, Grok, …)
    """
    _endpoint = (endpoint or os.getenv("AZURE_OPENAI_ENDPOINT", "")).rstrip("/")
    _api_key   = api_key or os.getenv("AZURE_OPENAI_API_KEY", "")
    _model     = model or os.getenv("AZURE_OPENAI_MODEL", "")
    _max_tok   = num_predict or _DEFAULT_MAX_TOKENS

    if not _endpoint:
        raise EnvironmentError(
            "Azure endpoint is not configured. "
            "Add it to agents/.env or connect Azure AI Foundry in the Integrations page."
        )
    if not _api_key:
        raise EnvironmentError(
            "Azure API key is not configured. "
            "Add it to agents/.env or connect Azure AI Foundry in the Integrations page."
        )

    base = _strip_to_base(_endpoint)

    # ── Auto-switch endpoint domain based on model family ──────────
    # GPT models MUST use cognitiveservices.azure.com
    # Claude/Llama/etc. MUST use services.ai.azure.com
    if _is_gpt_model(_model):
        if "services.ai.azure.com" in base:
            # User provided services endpoint but selected GPT model → switch to cognitive
            base = base.replace("services.ai.azure.com", "cognitiveservices.azure.com")
            print(f"   [Foundry] Auto-switched to cognitiveservices endpoint for GPT model: {base}")
        return _call_gpt_responses(base, _api_key, _model, prompt, temperature, _max_tok)

    # Non-GPT models need services.ai.azure.com
    if "cognitiveservices.azure.com" in base:
        # User provided cognitive endpoint but selected non-GPT model → switch to services
        base = base.replace("cognitiveservices.azure.com", "services.ai.azure.com")
        print(f"   [Foundry] Auto-switched to services endpoint for non-GPT model: {base}")

    # services.ai.azure.com → route by model family
    if _is_claude(_model):
        return _call_anthropic(base, _api_key, _model, prompt, temperature, _max_tok)

    return _call_chat_completions(base, _api_key, _model, prompt, temperature, _max_tok)


def list_available_models() -> list[str]:
    """Return the configured Azure model name (from env)."""
    model = os.getenv("AZURE_OPENAI_MODEL", "")
    return [model] if model else []
