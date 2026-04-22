"""Azure AI Foundry / Azure OpenAI client for DeepSpeci.

Activated when LLM_PROVIDER=azure is set in .env, or when llm_provider=azure
is sent from the frontend (thread-local override via model_adapter).

Azure OpenAI uses the OpenAI-compatible chat completions API:
  POST https://{resource}.openai.azure.com/openai/deployments/{deployment}/chat/completions?api-version={version}
  Header: api-key: <key>

All public functions mirror google_client.py / ollama_client.py signatures so
model_adapter.py can swap providers without agent-level changes.
"""

import os
import time

import requests

from config.model_config import (
    AZURE_OPENAI_ENDPOINT,
    AZURE_OPENAI_API_KEY,
    AZURE_OPENAI_DEPLOYMENT,
    AZURE_OPENAI_MODEL,
    AZURE_OPENAI_API_VERSION,
)

_DEFAULT_MAX_OUTPUT_TOKENS = 8192  # Increased for complex generation tasks
_DEFAULT_TIMEOUT = 90  # Increased for large outputs
_MAX_RETRIES = 2

# Set AZURE_SSL_VERIFY=false in agents/.env when behind a corporate SSL inspection
# proxy (e.g. ZScaler, Zensar VPN) whose internal CA is not in certifi's bundle.
_SSL_VERIFY: bool = os.getenv("AZURE_SSL_VERIFY", "true").strip().lower() not in ("false", "0", "no")


class AzureOverloadedError(Exception):
    """Raised on 429 / 503 to trigger model failover in model_adapter."""
    pass


# ── Thread-local config helpers (set by model_adapter.set_azure_config) ──
# These are read per-call so each request thread uses the right credentials.

def _resolve(thread_val, env_key: str, config_default: str) -> str:
    """Return the first truthy value: thread-local → env var → config default."""
    return thread_val or os.getenv(env_key, config_default) or config_default


def generate_response(
    prompt: str,
    *,
    model: str = None,
    endpoint: str = None,
    deployment: str = None,
    api_key: str = None,
    api_version: str = None,
    temperature: float = 0.1,
    num_predict: int = None,
    **kwargs,
) -> str:
    """Call Azure OpenAI chat completions and return the response text.

    Supports two endpoint formats:
    1. Azure AI Foundry (serverless): https://<resource>.openai.azure.com/openai/v1/
       → Uses: {endpoint}/chat/completions (no deployment in path)
       → Model passed in request body
    2. Standard Azure OpenAI: https://<resource>.openai.azure.com/
       → Uses: {endpoint}/openai/deployments/{deployment}/chat/completions?api-version=...
    """
    _endpoint = (_resolve(endpoint, "AZURE_OPENAI_ENDPOINT", AZURE_OPENAI_ENDPOINT)).rstrip("/")
    _api_key   = _resolve(api_key,   "AZURE_OPENAI_API_KEY",     AZURE_OPENAI_API_KEY)
    _deploy    = _resolve(deployment, "AZURE_OPENAI_DEPLOYMENT",  AZURE_OPENAI_DEPLOYMENT) or model or "gpt-4o"
    _version   = _resolve(api_version, "AZURE_OPENAI_API_VERSION", AZURE_OPENAI_API_VERSION)
    _max_tok   = num_predict or _DEFAULT_MAX_OUTPUT_TOKENS

    if not _endpoint:
        raise EnvironmentError(
            "AZURE_OPENAI_ENDPOINT is not set. "
            "Add it to agents/.env or connect Azure AI Foundry in the Integrations page."
        )
    if not _api_key:
        raise EnvironmentError(
            "AZURE_OPENAI_API_KEY is not set. "
            "Add it to agents/.env or connect Azure AI Foundry in the Integrations page."
        )

    # Detect Azure AI Foundry serverless format (endpoint already contains /openai/v1 or /models)
    is_foundry_serverless = "/openai/v1" in _endpoint or "/models" in _endpoint

    if is_foundry_serverless:
        # Azure AI Foundry serverless endpoint — model goes in request body, not URL path
        # Normalise: strip any trailing /chat/completions or /models already in endpoint
        base = _endpoint
        for suffix in ("/chat/completions", "/models"):
            if base.endswith(suffix):
                base = base[: -len(suffix)]
        url = f"{base}/chat/completions"
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {_api_key}",
        }
        payload = {
            "model": _deploy,   # model name in body for serverless
            "messages": [{"role": "user", "content": prompt}],
            "temperature": temperature,
            "max_completion_tokens": _max_tok,  # Azure AI Foundry uses max_completion_tokens
        }
    else:
        # Standard Azure OpenAI — deployment in URL path
        url = f"{_endpoint}/openai/deployments/{_deploy}/chat/completions?api-version={_version}"
        headers = {
            "Content-Type": "application/json",
            "api-key": _api_key,
        }
        payload = {
            "messages": [{"role": "user", "content": prompt}],
            "temperature": temperature,
            "max_tokens": _max_tok,
        }

    print(f"   [Azure] ========================================")
    print(f"   [Azure] URL={url}")
    print(f"   [Azure] Deployment={_deploy}, Foundry_serverless={is_foundry_serverless}")
    print(f"   [Azure] Prompt length: {len(prompt)} chars")

    last_err = None
    for attempt in range(_MAX_RETRIES + 1):
        try:
            resp = requests.post(url, headers=headers, json=payload, timeout=_DEFAULT_TIMEOUT, verify=_SSL_VERIFY)
            print(f"   [Azure] HTTP {resp.status_code}")
            if resp.status_code in (429, 503):
                if attempt < _MAX_RETRIES:
                    time.sleep(2 ** attempt)
                    continue
                raise AzureOverloadedError(
                    f"Azure OpenAI rate-limited (HTTP {resp.status_code}). "
                    "Retry later or check your quota."
                )
            if resp.status_code >= 400:
                error_text = resp.text[:500] if resp.text else "(empty)"
                print(f"   [Azure] Error response: {error_text}")
            resp.raise_for_status()
            data = resp.json()
            print(f"   [Azure] Response structure: {list(data.keys())}")
            
            # Try to extract content
            choices = data.get("choices", [])
            if choices:
                content = choices[0].get("message", {}).get("content", "")
                finish_reason = choices[0].get("finish_reason", "unknown")
                
                # Check for truncation due to token limits
                if finish_reason == "length":
                    print(f"   [Azure] ⚠️ OUTPUT TRUNCATED (finish_reason='length') - increase max_tokens!")
                elif finish_reason != "stop":
                    print(f"   [Azure] ⚠️ Unusual finish_reason: {finish_reason}")
                
                if content:
                    print(f"   [Azure] [OK] Found content ({len(content)} chars, finish_reason={finish_reason})")
                    return content
                else:
                    print(f"   [Azure] ⚠️ Content is empty!")
            
            # Nothing found
            import json
            print(f"   [Azure] ⚠️ Could not extract text! Full response:")
            print(f"   {json.dumps(data, indent=2)[:1000]}")
            return f"Error: Could not extract text from Azure response. Keys: {list(data.keys())}"
        except AzureOverloadedError:
            raise
        except requests.RequestException as exc:
            last_err = exc
            print(f"   [Azure] Request error (attempt {attempt + 1}): {exc}")
            if attempt < _MAX_RETRIES:
                time.sleep(2 ** attempt)
                continue

    raise RuntimeError(f"Azure OpenAI: all {_MAX_RETRIES + 1} attempts failed — {last_err}") from last_err


def list_available_models() -> list:
    """Return the configured Azure deployment model name (from env / config)."""
    model = os.getenv("AZURE_OPENAI_MODEL", AZURE_OPENAI_MODEL)
    return [model] if model else ["gpt-4o"]
