"""
LLM Client — Multi-Provider
Supports: Anthropic Claude, OpenAI, GitHub Copilot (OpenAI-compatible),
          Ollama (local), Azure OpenAI

Shared by Layer 2 (extraction) and Layer 5b (explainability narrative).

Usage:
    from layer2.llm_client import LLMClient, LLMNotConfiguredError

    client = LLMClient(provider="anthropic", api_key="sk-ant-...", model="claude-sonnet-4-20250514")
    result = client.test_connection()
    text   = client.call(system_prompt, user_prompt)
"""

from __future__ import annotations
import json
import os
import re
import ssl
from typing import Optional

# Set AZURE_SSL_VERIFY=false in agents/.env when behind a corporate SSL inspection
# proxy (e.g. ZScaler, Zensar VPN) whose internal CA is not in certifi's bundle.
_SSL_VERIFY: bool = os.getenv("AZURE_SSL_VERIFY", "true").strip().lower() not in ("false", "0", "no")


class LLMNotConfiguredError(RuntimeError):
    """Raised when the LLM is called without a valid provider/key."""
    pass


# ── Model context window limits ──────────────────────────────────────────────
MODEL_CONTEXT_LIMITS = {
    "gpt-5.4-mini": 128_000, "gpt-5.4-nano": 64_000, "gpt-5": 128_000,
    "gpt-4o": 128_000, "gpt-4o-mini": 128_000, "gpt-4-turbo": 128_000, "gpt-4": 8_192,
    "claude-sonnet-4": 200_000, "claude-opus-4": 200_000, "claude-haiku-4": 200_000,
    "claude-3.5-sonnet": 200_000, "claude-3-opus": 200_000,
    "llama-3.3-70b": 128_000, "llama3.3": 128_000,  # covers llama3.3:70b (Ollama format)
    "llama3.2": 128_000, "llama3.1": 128_000, "llama3": 128_000,
    "mistral": 32_000, "mixtral": 32_000, "qwen2.5": 128_000,
    "gemini-2.5": 1_000_000, "gemini-2.0": 1_000_000,
    "default": 32_000,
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
    default_max: int = 4096,
    min_tokens: int = 512,
    safety_buffer: int = 512,
) -> int:
    """Calculate optimal max_tokens based on input size and model context limit."""
    context_limit = _get_model_context_limit(model)
    input_tokens = _estimate_tokens(prompt)
    available_output = context_limit - input_tokens - safety_buffer
    
    # Scale for performance analysis: larger inputs may need more output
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
        print(f"   [DYNAMIC TOKENS] input~{input_tokens}, context={context_limit}, default={default_max}, dynamic={dynamic_max}")
    return dynamic_max


# ── Provider catalogue ────────────────────────────────────────────────────────

PROVIDERS = {
    "google": {
        "label":       "Google Gemini",
        "icon":        "🔴",
        "models":      [
            "gemini-2.5-flash",
            "gemini-2.5-pro",
            "gemini-2.0-flash",
        ],
        "key_placeholder": "AIza...",
        "key_env":     "GOOGLE_API_KEY",
        "key_help":    "Get your key at aistudio.google.com → API Keys",
        # Google's OpenAI-compatible endpoint
        "base_url":    "https://generativelanguage.googleapis.com/v1beta/openai/",
    },
    "anthropic": {
        "label":       "Anthropic Claude",
        "icon":        "🟣",
        "models":      [
            "claude-sonnet-4-20250514",
            "claude-opus-4-20250514",
            "claude-haiku-4-5-20251001",
        ],
        "key_placeholder": "sk-ant-api03-...",
        "key_env":     "ANTHROPIC_API_KEY",
        "key_help":    "Get your key at console.anthropic.com → API Keys",
    },
    "openai": {
        "label":       "OpenAI",
        "icon":        "🟢",
        "models":      [
            "gpt-4o",
            "gpt-4o-mini",
            "gpt-4-turbo",
            "gpt-3.5-turbo",
        ],
        "key_placeholder": "sk-...",
        "key_env":     "OPENAI_API_KEY",
        "key_help":    "Get your key at platform.openai.com → API Keys",
    },
    "github_copilot": {
        "label":       "GitHub Copilot",
        "icon":        "⚫",
        "models":      [
            "gpt-4o",
            "gpt-4o-mini",
            "o1-mini",
            "o3-mini",
        ],
        "key_placeholder": "ghp_... or Bearer token",
        "key_env":     "GITHUB_TOKEN",
        "key_help":    "Use your GitHub Personal Access Token with Copilot access",
        "base_url":    "https://models.inference.ai.azure.com",
    },
    "ollama": {
        "label":       "Ollama (Local)",
        "icon":        "🦙",
        "models":      [
            "llama3.2",
            "llama3.1",
            "mistral",
            "mixtral",
            "gemma2",
            "qwen2.5",
            "phi3",
        ],
        "key_placeholder": "not required for local Ollama",
        "key_env":     "",
        "key_help":    "No API key needed — Ollama runs locally. Make sure `ollama serve` is running.",
        "base_url":    "http://localhost:11434",
    },
    "azure_openai": {
        "label":       "Azure OpenAI",
        "icon":        "🔵",
        "models":      [
            "gpt-4o",
            "gpt-4",
            "gpt-35-turbo",
        ],
        "key_placeholder": "Azure API key",
        "key_env":     "AZURE_OPENAI_API_KEY",
        "key_help":    "Azure OpenAI key from Azure Portal. Also set AZURE_OPENAI_ENDPOINT.",
    },
    "azure_foundry": {
        "label":       "Azure AI Foundry",
        "icon":        "🔵",
        "models":      [
            "gpt-4o",
            "claude-sonnet-4-20250514",
            "claude-opus-4-20250514",
            "claude-haiku-4-5-20251001",
        ],
        "key_placeholder": "Azure API key",
        "key_env":     "AZURE_OPENAI_API_KEY",
        "key_help":    "Azure AI Foundry key. Also set AZURE_OPENAI_ENDPOINT.",
    },
}


# ── LLMClient ─────────────────────────────────────────────────────────────────

class LLMClient:
    """
    Unified LLM client — wraps Anthropic, OpenAI-compatible, and Ollama APIs.

    provider: one of  anthropic | openai | github_copilot | ollama | azure_openai
    api_key:  provider API key (empty string for Ollama)
    model:    model name as recognised by the provider
    """

    def __init__(
        self,
        provider:    str = "",
        api_key:     str = "",
        model:       str = "",
        base_url:    str = "",
        api_version: str = "",
    ):
        from config.settings import (
            ANTHROPIC_API_KEY, ANTHROPIC_MODEL,
            LLM_MAX_TOKENS, LLM_TEMPERATURE,
        )

        self._provider     = (provider or os.environ.get("LLM_PROVIDER", "anthropic")).lower()
        self._max_tokens   = LLM_MAX_TOKENS
        self._temperature  = LLM_TEMPERATURE
        self._client       = None
        self._api_version  = api_version or os.environ.get("OPENAI_API_VERSION", "")

        pinfo = PROVIDERS.get(self._provider, {})

        # Resolve API key
        env_key = pinfo.get("key_env", "")
        self._key = api_key or (os.environ.get(env_key, "") if env_key else "")

        # Resolve model
        default_model = (
            ANTHROPIC_MODEL if self._provider == "anthropic"
            else (pinfo.get("models") or [""])[0]
        )
        self._model = model or os.environ.get("LLM_MODEL", default_model)

        # Resolve base URL
        self._base_url = base_url or pinfo.get("base_url", "")

        # Build client
        self._init_client()

    # ── Public properties ──────────────────────────────────────────────────────

    @property
    def model(self) -> str:
        return self._model

    # ── Client initialisation ─────────────────────────────────────────────────

    def _init_client(self):
        p = self._provider

        if p == "google":
            # Google Gemini via its OpenAI-compatible REST endpoint.
            # No google-genai SDK required — the openai package suffices.
            try:
                import openai as _oai
                # Re-resolve key from env in case _apply_llm_env already set it
                if not self._key:
                    self._key = os.environ.get("GOOGLE_API_KEY", "")
                base = self._base_url or "https://generativelanguage.googleapis.com/v1beta/openai/"
                self._client = _oai.OpenAI(
                    api_key=self._key or "none",
                    base_url=base,
                )
            except ImportError:
                pass

        elif p == "anthropic":
            try:
                import anthropic as _ant
                if self._key:
                    self._client = _ant.Anthropic(api_key=self._key)
            except ImportError:
                pass

        elif p in ("openai", "github_copilot", "azure_openai"):
            try:
                import openai as _oai
                kwargs = {"api_key": self._key or "none"}
                if p == "azure_openai":
                    endpoint = os.environ.get("AZURE_OPENAI_ENDPOINT", self._base_url) or ""
                    # Decide which client to use:
                    #   • Azure AI Foundry serverless (.services.ai.azure.com)
                    #   • Azure AI Foundry via OpenAI resource (/openai/v1/ path suffix)
                    #     → both use a plain openai.OpenAI client with base_url
                    #   • Standard Azure OpenAI (bare .openai.azure.com host, no extra path)
                    #     → use AzureOpenAI with azure_endpoint
                    from urllib.parse import urlparse as _urlparse  # noqa: PLC0415
                    _parsed = _urlparse(endpoint)
                    _path = (_parsed.path or "").rstrip("/")
                    _is_foundry = (
                        ".services.ai.azure.com" in endpoint
                        or bool(_path)  # endpoint already has a path component
                    )
                    if _is_foundry:
                        # Use as an OpenAI-compatible base URL directly
                        self._client = _oai.OpenAI(
                            api_key=self._key or "none",
                            base_url=endpoint,
                        )
                    else:
                        if endpoint:
                            kwargs["azure_endpoint"] = endpoint
                        kwargs["api_version"] = self._api_version or "2024-12-01-preview"
                        self._client = _oai.AzureOpenAI(**kwargs)
                else:
                    if self._base_url:
                        kwargs["base_url"] = self._base_url
                    self._client = _oai.OpenAI(**kwargs)
            except ImportError:
                pass

        elif p in ("azure_foundry", "azure-foundry"):
            # Azure AI Foundry — will use direct HTTP for Claude, OpenAI SDK for GPT
            self._azure_foundry_endpoint = os.environ.get("AZURE_OPENAI_ENDPOINT", self._base_url) or ""
            # For GPT models, initialize OpenAI client for fallback
            if not self._model.lower().startswith("claude-"):
                try:
                    import openai as _oai
                    # For GPT in Foundry with cognitiveservices, we'll use direct HTTP in call()
                    # For GPT in Foundry with services.ai.azure.com, use SDK
                    if ".services.ai.azure.com" in self._azure_foundry_endpoint:
                        base = self._azure_foundry_endpoint.split("?")[0].rstrip("/")
                        # Strip known suffixes
                        for suffix in ["/models/chat/completions", "/openai/v1", "/chat/completions"]:
                            if base.endswith(suffix):
                                base = base[: -len(suffix)].rstrip("/")
                        self._client = _oai.OpenAI(
                            api_key=self._key or "none",
                            base_url=base + "/models",
                        )
                except ImportError:
                    pass

        elif p == "ollama":
            # Ollama uses OpenAI-compatible REST — no key required
            try:
                import openai as _oai
                base = self._base_url or "http://localhost:11434"
                self._client = _oai.OpenAI(
                    api_key="ollama",
                    base_url=f"{base}/v1",
                )
            except ImportError:
                pass

    # ── Public API ────────────────────────────────────────────────────────────

    def is_available(self) -> bool:
        """True when client is initialised and (for keyed providers) a key is set."""
        # Azure Foundry uses direct HTTP, doesn't need SDK client for Claude
        if self._provider in ("azure_foundry", "azure-foundry"):
            return bool(self._key and getattr(self, "_azure_foundry_endpoint", ""))
        if self._client is None:
            return False
        if self._provider == "ollama":
            return True          # no key required
        return bool(self._key)

    def test_connection(self) -> dict:
        """
        Fire a minimal ping to the provider.
        Returns {"ok": bool, "provider": str, "model": str, "message": str}
        """
        base = {
            "provider": PROVIDERS.get(self._provider, {}).get("label", self._provider),
            "model":    self._model,
        }

        # Azure Foundry: handle specially
        if self._provider in ("azure_foundry", "azure-foundry"):
            if not self._key or not getattr(self, "_azure_foundry_endpoint", ""):
                return {**base, "ok": False,
                        "message": "API key and endpoint are required but not set."}
            try:
                self.call("You are a helpful assistant.", "Reply with: pong", max_tokens=10)
                return {**base, "ok": True,
                        "message": f"Connected — Azure AI Foundry / {self._model} responded OK."}
            except Exception as e:
                return {**base, "ok": False, "message": str(e)}

        if self._client is None:
            pkg = _missing_package(self._provider)
            return {**base, "ok": False,
                    "message": f"SDK not installed. Run: pip install {pkg}"}

        if self._provider != "ollama" and not self._key:
            return {**base, "ok": False,
                    "message": "API key is required but not set."}

        try:
            if self._provider == "anthropic":
                import anthropic as _ant
                self._client.messages.create(
                    model=self._model,
                    max_tokens=10,
                    messages=[{"role": "user", "content": "ping"}],
                )
            else:
                # OpenAI-compatible (openai / github_copilot / ollama / azure_openai)
                self._client.chat.completions.create(
                    model=self._model,
                    max_tokens=10,
                    messages=[{"role": "user", "content": "ping"}],
                )
            return {**base, "ok": True,
                    "message": f"Connected — {PROVIDERS.get(self._provider,{}).get('label',self._provider)} / {self._model} responded OK."}
        except Exception as e:
            return {**base, "ok": False, "message": str(e)}

    def call(self, system_prompt: str, user_prompt: str, max_tokens: int = 0) -> str:
        """Call the LLM and return the text response. Raises LLMNotConfiguredError if not ready."""
        if not self.is_available():
            raise LLMNotConfiguredError(
                f"LLM not configured. Provider: {self._provider}. "
                "Check your API key and that the SDK is installed."
            )
        
        # Calculate dynamic max_tokens based on input size
        combined_prompt = f"{system_prompt}\n\n{user_prompt}"
        mt = max_tokens or calculate_dynamic_max_tokens(
            prompt=combined_prompt,
            model=self._model,
            default_max=self._max_tokens,
        )

        # Handle Azure AI Foundry with proper Claude routing
        if self._provider in ("azure_foundry", "azure-foundry"):
            return self._call_azure_foundry(system_prompt, user_prompt, mt)

        try:
            if self._provider == "anthropic":
                resp = self._client.messages.create(
                    model=self._model,
                    max_tokens=mt,
                    temperature=self._temperature,
                    system=system_prompt,
                    messages=[{"role": "user", "content": user_prompt}],
                )
                return resp.content[0].text.strip()
            elif self._provider == "google":
                # Gemini 2.5 models (Flash and Pro) spend thinking tokens first,
                # silently consuming the max_tokens budget before writing any output.
                # The OpenAI-compatible endpoint does not expose thinking_config controls,
                # so the only reliable fix is to request a large enough ceiling so
                # thinking tokens cannot crowd out the actual response.
                # Gemini 2.5 Flash max output = 65,536 tokens.
                effective_mt = mt
                if "gemini-2.5" in self._model.lower():
                    effective_mt = min(max(mt, 16_000), 65_536)
                resp = self._client.chat.completions.create(
                    model=self._model,
                    max_tokens=effective_mt,
                    temperature=self._temperature,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user",   "content": user_prompt},
                    ],
                )
                return resp.choices[0].message.content.strip()
            else:
                # Generic OpenAI-compatible (openai, github_copilot, ollama, azure_openai)
                # Newer models (gpt-5+, o-series) prefer max_completion_tokens over max_tokens.
                extra_kwargs: dict = {}
                model_lower = self._model.lower()
                is_new_model = any(x in model_lower for x in ("gpt-5", "o1", "o3", "o4"))
                if is_new_model:
                    extra_kwargs["max_completion_tokens"] = mt
                else:
                    extra_kwargs["max_tokens"] = mt
                # gpt-5+ / o-series models may reject temperature — omit it for those
                if not is_new_model:
                    extra_kwargs["temperature"] = self._temperature
                resp = self._client.chat.completions.create(
                    model=self._model,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user",   "content": user_prompt},
                    ],
                    **extra_kwargs,
                )
                content = resp.choices[0].message.content
                if content is None:
                    # Newer models may return None content (reasoning refusal / content filter)
                    print(f"   [LLM WARNING] {self._model} returned None content — finish_reason={resp.choices[0].finish_reason}")
                    return ""
                return content.strip()
        except Exception as e:
            msg = str(e)
            if self._provider == "azure_openai" and "404" in msg:
                raise LLMNotConfiguredError(
                    f"LLM call failed ({self._provider}): Azure resource not found (404). "
                    "Check that your endpoint URL and deployment name are correct in Integrations → Azure AI Foundry. "
                    f"Endpoint used: {self._base_url!r}, Model/deployment: {self._model!r}. "
                    f"Original error: {e}"
                ) from e
            raise LLMNotConfiguredError(f"LLM call failed ({self._provider}): {e}") from e

    def _call_azure_foundry(self, system_prompt: str, user_prompt: str, max_tokens: int) -> str:
        """
        Call Azure AI Foundry with proper routing:
          - cognitiveservices.azure.com → GPT Responses API
          - services.ai.azure.com + claude-* → Anthropic Messages API
          - services.ai.azure.com + other → Chat Completions API
        """
        import urllib.request
        import urllib.error

        if _SSL_VERIFY:
            import certifi
            _ssl_ctx = ssl.create_default_context(cafile=certifi.where())
        else:
            _ssl_ctx = ssl._create_unverified_context()

        endpoint = self._azure_foundry_endpoint
        # Clean base URL
        base = endpoint.split("?")[0].rstrip("/")
        suffixes = [
            "/anthropic/v1/messages",
            "/models/chat/completions",
            "/openai/responses",
            "/openai/v1/chat/completions",
            "/openai/v1",
            "/openai/deployments",
            "/chat/completions",
        ]
        for suffix in suffixes:
            if base.endswith(suffix):
                base = base[: -len(suffix)].rstrip("/")
        # Strip deployment name if present
        import re as _re
        base = _re.sub(r"/openai/deployments/[^/]+$", "", base)

        # Route based on endpoint domain and model family
        if "cognitiveservices.azure.com" in base:
            # Azure OpenAI (GPT) — Responses API
            url = f"{base}/openai/responses?api-version=2025-04-01-preview"
            headers = {"Content-Type": "application/json", "api-key": self._key}
            payload = {
                "model": self._model,
                "input": [{"role": "user", "content": f"{system_prompt}\n\n{user_prompt}"}],
                "temperature": self._temperature,
                "max_output_tokens": max_tokens,
            }

            req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers=headers, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=600, context=_ssl_ctx) as resp:
                    data = json.loads(resp.read().decode())
            except urllib.error.HTTPError as e:
                body = e.read().decode()[:500]
                raise LLMNotConfiguredError(f"Azure GPT API error {e.code}: {body}") from e

            # Parse Responses API format
            for item in data.get("output", []):
                if item.get("type") == "message":
                    for part in item.get("content", []):
                        if part.get("type") in ("output_text", "text"):
                            return (part.get("text") or "").strip()
            # Fallback to choices format
            if data.get("choices"):
                return (data["choices"][0].get("message", {}).get("content") or "").strip()
            return ""

        elif self._model.lower().startswith("claude-"):
            # Azure AI Foundry + Claude → Anthropic Messages API
            url = f"{base}/anthropic/v1/messages"
            headers = {
                "Content-Type": "application/json",
                "x-api-key": self._key,  # Claude uses x-api-key, not api-key
                "anthropic-version": "2023-06-01",
            }
            payload = {
                "model": self._model,
                "system": system_prompt,
                "messages": [{"role": "user", "content": user_prompt}],
                "temperature": self._temperature,
                "max_tokens": max_tokens,
            }

            req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers=headers, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=600, context=_ssl_ctx) as resp:
                    data = json.loads(resp.read().decode())
            except urllib.error.HTTPError as e:
                body = e.read().decode()[:500]
                raise LLMNotConfiguredError(f"Azure Claude API error {e.code}: {body}") from e

            parts = [b.get("text", "") for b in data.get("content", []) if b.get("type") == "text"]
            return "\n".join(parts).strip()

        else:
            # Azure AI Foundry + other models → Chat Completions API
            url = f"{base}/models/chat/completions"
            headers = {
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self._key}",
            }
            # Newer models (gpt-4o, gpt-5.*, o1-*, o3-*) require max_completion_tokens
            model_lower = self._model.lower()
            token_key = "max_completion_tokens" if any(x in model_lower for x in ["gpt-4o", "gpt-5", "o1-", "o3-"]) else "max_tokens"
            payload = {
                "model": self._model,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "temperature": self._temperature,
                token_key: max_tokens,
            }

            req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers=headers, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=600, context=_ssl_ctx) as resp:
                    data = json.loads(resp.read().decode())
            except urllib.error.HTTPError as e:
                body = e.read().decode()[:500]
                raise LLMNotConfiguredError(f"Azure ChatCompletions API error {e.code}: {body}") from e

            return (data.get("choices", [{}])[0].get("message", {}).get("content") or "").strip()

    def call_json(self, system_prompt: str, user_prompt: str, max_tokens: int = 0) -> list | dict:
        """Call the LLM expecting a JSON response. Returns parsed object."""
        raw = self.call(system_prompt, user_prompt, max_tokens=max_tokens or self._max_tokens)
        raw = re.sub(r"^```(?:json)?\s*", "", raw.strip())
        raw = re.sub(r"\s*```$",           "", raw.strip())
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return []


# ── Helpers ───────────────────────────────────────────────────────────────────

def _missing_package(provider: str) -> str:
    return {
        "google":        "openai",   # uses OpenAI SDK with Gemini-compatible base_url
        "anthropic":     "anthropic",
        "openai":        "openai",
        "github_copilot":"openai",
        "azure_openai":  "openai",
        "azure_foundry": "openai",  # uses urllib, but suggest openai for GPT fallback
        "azure-foundry": "openai",
        "ollama":        "openai",
    }.get(provider, "anthropic")
