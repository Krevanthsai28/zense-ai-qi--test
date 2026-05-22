from __future__ import annotations

import json
import os
import random
import shlex
import shutil
import subprocess
from dataclasses import dataclass
from time import perf_counter, sleep
from typing import Any, Dict, Optional
from uuid import uuid4

import requests

from security_framework.internal_logging import trace_event

# Set AZURE_SSL_VERIFY=false in agents/.env when behind a corporate SSL inspection
# proxy (e.g. ZScaler, Zensar VPN) whose internal CA is not in certifi's bundle.
_SSL_VERIFY: bool = os.getenv("AZURE_SSL_VERIFY", "true").strip().lower() not in ("false", "0", "no")


DEFAULT_BASE_URLS = {
    "openai": "https://api.openai.com/v1",
    "azure": "",          # Set via AZURE_OPENAI_ENDPOINT or frontend config
    "azure_foundry": "",  # Set via AZURE_OPENAI_ENDPOINT or frontend config
    "grok": "https://api.x.ai/v1",
    "claude": "https://api.anthropic.com/v1",
    "copilot_cli": "",
    "ollama_cli": "",
}

DEFAULT_MODELS = {
    "openai": "gpt-4o-mini",
    "azure": "",          # Set via AZURE_OPENAI_MODEL or frontend config
    "azure_foundry": "",  # Set via AZURE_OPENAI_MODEL or frontend config
    "grok": "grok-3-mini",
    "claude": "claude-3-5-haiku-latest",
    "copilot_cli": "",
    "ollama_cli": "qwen2.5-coder:7b",
}

DEFAULT_TIMEOUT_SECONDS = 45
PROVIDER_TIMEOUT_SECONDS = {
    "openai": 45,
    "azure": 60,
    "azure_foundry": 90,
    "grok": 45,
    "claude": 60,
    "copilot_cli": 120,
    "ollama_cli": 420,
    "none": 45,
}

PROVIDER_MODEL_OPTIONS = {
    "openai": [
        "gpt-4o-mini",
        "gpt-5.1",
        "gpt-5-mini",
        "gpt-4.1",
        "gpt-5.4",
    ],
    "azure": [
        "Llama-3.3-70B-Instruct",
        "gpt-5.4-mini",
        "gpt-5.4-nano",
        "claude-sonnet-4-5",
        "claude-sonnet-4-6",
        "claude-opus-4-6",
    ],
    "grok": [
        "grok-3-mini",
        "grok-3-fast",
        "grok-2-latest",
    ],
    "claude": [
        "claude-3-5-haiku-latest",
        "claude-3-7-sonnet-latest",
        "claude-sonnet-4-20250514",
        "claude-opus-4-1-20250805",
    ],
    "copilot_cli": [],
    "ollama_cli": [
        "qwen2.5-coder:7b",
        "qwen2.5-coder:14b",
        "llama3.1:8b",
        "llama3.1:70b",
        "mistral:7b",
        "phi4:14b",
    ],
}

# Keep defaults aligned with dropdown options shown in the UI.
for _provider, _default_model in DEFAULT_MODELS.items():
    if _default_model and _default_model not in PROVIDER_MODEL_OPTIONS.setdefault(_provider, []):
        PROVIDER_MODEL_OPTIONS[_provider].append(_default_model)

PROVIDER_ALIASES = {
    "openai": "openai",
    "azure": "azure",
    "azure_openai": "azure",
    "azure-foundry": "azure_foundry",
    "azure_foundry": "azure_foundry",
    "grok": "grok",
    "claude": "claude",
    "copilot_cli": "copilot_cli",
    "copilot": "copilot_cli",
    "github_copilot": "copilot_cli",
    "gh_copilot": "copilot_cli",
    "ollama_cli": "ollama_cli",
    "ollama_run": "ollama_cli",
    "ollama_local": "ollama_cli",
    "none": "none",
    "": "none",
}


def default_timeout_for_provider(provider: str) -> int:
    normalized = PROVIDER_ALIASES.get(provider.strip().lower(), provider.strip().lower())
    return PROVIDER_TIMEOUT_SECONDS.get(normalized, DEFAULT_TIMEOUT_SECONDS)


def resolve_timeout_seconds(provider: str, requested_timeout: Any) -> int:
    default_timeout = default_timeout_for_provider(provider)
    if requested_timeout is None:
        return default_timeout

    try:
        value = int(str(requested_timeout).strip())
    except (TypeError, ValueError):
        return default_timeout

    if value <= 0:
        return default_timeout
    return value


@dataclass
class LlmConfig:
    provider: str = "none"
    model: str = ""
    api_key: str = ""
    base_url: str = ""
    timeout_seconds: int = DEFAULT_TIMEOUT_SECONDS
    temperature: float = 0.1
    max_retries: int = 4
    retry_backoff_seconds: float = 1.0
    retry_max_backoff_seconds: float = 20.0

    @property
    def normalized_provider(self) -> str:
        return PROVIDER_ALIASES.get(self.provider.strip().lower(), self.provider.strip().lower())

    @property
    def enabled(self) -> bool:
        provider = self.normalized_provider
        if provider in {"none", ""}:
            return False
        placeholder_values = {"your_real_api_key_here", "replace_me", "changeme", "dummy", "none"}
        key = (self.api_key or "").strip().lower()
        key_is_placeholder = key in placeholder_values
        if provider in {"azure", "azure_foundry"}:
            return bool(self.base_url and self.api_key) and not key_is_placeholder
        if provider == "copilot_cli":
            command = (self.base_url or os.getenv("COPILOT_CLI_CMD", "")).strip()
            if command:
                return True
            return bool(shutil.which("copilot") or shutil.which("gh"))
        if provider == "ollama_cli":
            command = (self.base_url or os.getenv("OLLAMA_CLI_CMD", "")).strip()
            if command:
                return True
            return bool(shutil.which("ollama"))
        return bool(self.model and self.api_key) and not key_is_placeholder

    @classmethod
    def from_env(cls) -> "LlmConfig":
        provider = os.getenv("LLM_PROVIDER", "").strip().lower()
        if not provider:
            if os.getenv("AZURE_OPENAI_ENDPOINT") and os.getenv("AZURE_OPENAI_API_KEY"):
                provider = "azure"
            elif os.getenv("OPENAI_API_KEY"):
                provider = "openai"
            elif os.getenv("GROK_API_KEY"):
                provider = "grok"
            elif os.getenv("CLAUDE_API_KEY"):
                provider = "claude"
            elif os.getenv("COPILOT_CLI_CMD"):
                provider = "copilot_cli"
            elif os.getenv("OLLAMA_CLI_CMD") or os.getenv("OLLAMA_MODEL"):
                provider = "ollama_cli"
            else:
                provider = "none"

        provider = PROVIDER_ALIASES.get(provider, provider)

        if provider in ("azure", "azure_foundry"):
            api_key = os.getenv("LLM_API_KEY") or os.getenv("AZURE_OPENAI_API_KEY", "")
            base_url = os.getenv("LLM_BASE_URL") or os.getenv("AZURE_OPENAI_ENDPOINT", "")
            model = (
                os.getenv("LLM_MODEL")
                or os.getenv("AZURE_OPENAI_MODEL")
                or os.getenv("AZURE_OPENAI_DEPLOYMENT", "")
            )
        elif provider == "openai":
            api_key = os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY", "")
            base_url = os.getenv("LLM_BASE_URL") or os.getenv("OPENAI_BASE_URL", DEFAULT_BASE_URLS["openai"])
            model = os.getenv("LLM_MODEL") or os.getenv("OPENAI_MODEL", DEFAULT_MODELS["openai"])
        elif provider == "grok":
            api_key = os.getenv("LLM_API_KEY") or os.getenv("GROK_API_KEY", "")
            base_url = (
                os.getenv("LLM_BASE_URL")
                or os.getenv("GROK_BASE_URL")
                or DEFAULT_BASE_URLS["grok"]
            )
            model = os.getenv("LLM_MODEL") or os.getenv("GROK_MODEL") or DEFAULT_MODELS["grok"]
        elif provider == "claude":
            api_key = os.getenv("LLM_API_KEY") or os.getenv("CLAUDE_API_KEY", "")
            base_url = os.getenv("LLM_BASE_URL") or os.getenv("CLAUDE_BASE_URL") or DEFAULT_BASE_URLS["claude"]
            model = (
                os.getenv("LLM_MODEL")
                or os.getenv("CLAUDE_MODEL")
                or DEFAULT_MODELS["claude"]
            )
        elif provider == "copilot_cli":
            api_key = ""
            base_url = os.getenv("LLM_BASE_URL") or os.getenv("COPILOT_CLI_CMD", "")
            model = os.getenv("LLM_MODEL") or os.getenv("COPILOT_CLI_MODEL", DEFAULT_MODELS["copilot_cli"])
        elif provider == "ollama_cli":
            api_key = ""
            base_url = os.getenv("LLM_BASE_URL") or os.getenv("OLLAMA_CLI_CMD", "")
            model = os.getenv("LLM_MODEL") or os.getenv("OLLAMA_MODEL", DEFAULT_MODELS["ollama_cli"])
        else:
            api_key = ""
            base_url = ""
            model = ""

        timeout = resolve_timeout_seconds(provider, os.getenv("LLM_TIMEOUT_SECONDS"))
        max_retries = int(os.getenv("LLM_MAX_RETRIES", "4"))
        retry_backoff_seconds = float(os.getenv("LLM_RETRY_BACKOFF_SECONDS", "1.0"))
        retry_max_backoff_seconds = float(os.getenv("LLM_RETRY_MAX_BACKOFF_SECONDS", "20.0"))
        return cls(
            provider=provider,
            model=model,
            api_key=api_key,
            base_url=base_url,
            timeout_seconds=timeout,
            max_retries=max(0, max_retries),
            retry_backoff_seconds=max(0.1, retry_backoff_seconds),
            retry_max_backoff_seconds=max(0.1, retry_max_backoff_seconds),
        )

    def safe_dict(self) -> Dict[str, Any]:
        return {
            "provider": self.normalized_provider,
            "model": self.model,
            "base_url": self.base_url,
            "enabled": self.enabled,
            "timeout_seconds": self.timeout_seconds,
            "max_retries": self.max_retries,
            "retry_backoff_seconds": self.retry_backoff_seconds,
            "retry_max_backoff_seconds": self.retry_max_backoff_seconds,
        }


class LlmClient:
    def __init__(self, config: Optional[LlmConfig] = None) -> None:
        self.config = config or LlmConfig.from_env()

    @classmethod
    def from_env(cls) -> "LlmClient":
        return cls(LlmConfig.from_env())

    @property
    def is_enabled(self) -> bool:
        return self.config.enabled

    def _should_retry_status(self, status_code: int) -> bool:
        return status_code in {429, 500, 502, 503, 504}

    def _retry_after_seconds(self, response: Optional[requests.Response]) -> Optional[float]:
        if response is None:
            return None
        retry_after = response.headers.get("Retry-After", "").strip()
        if not retry_after:
            return None
        try:
            return max(0.0, float(retry_after))
        except ValueError:
            return None

    def _wait_before_retry(
        self,
        *,
        endpoint: str,
        attempt: int,
        status_code: Optional[int],
        retry_after: Optional[float] = None,
    ) -> None:
        backoff = min(
            self.config.retry_max_backoff_seconds,
            self.config.retry_backoff_seconds * (2 ** max(attempt - 1, 0)),
        )
        wait_seconds = retry_after if retry_after is not None else backoff
        jitter = random.uniform(0.0, min(0.4, wait_seconds * 0.25))
        wait_seconds = round(wait_seconds + jitter, 3)
        trace_event(
            "llm_retry_wait",
            {
                "provider": self.config.normalized_provider,
                "model": self.config.model,
                "endpoint": endpoint,
                "attempt": attempt,
                "status_code": status_code,
                "wait_seconds": wait_seconds,
                "retry_after_seconds": retry_after,
            },
        )
        sleep(wait_seconds)

    def _post_with_retries(
        self,
        *,
        endpoint: str,
        headers: Dict[str, str],
        payload: Dict[str, Any],
        allow_response_format_fallback: bool = False,
    ) -> requests.Response:
        total_attempts = self.config.max_retries + 1
        last_error: Optional[Exception] = None
        last_status: Optional[int] = None

        for attempt in range(1, total_attempts + 1):
            try:
                response = requests.post(
                    endpoint,
                    headers=headers,
                    json=payload,
                    timeout=self.config.timeout_seconds,
                    verify=_SSL_VERIFY,
                )
                last_status = response.status_code

                # Some OpenAI-style endpoints reject response_format; retry once without it.
                if (
                    response.status_code >= 400
                    and allow_response_format_fallback
                    and "response_format" in payload
                    and response.status_code != 429
                ):
                    fallback_payload = dict(payload)
                    fallback_payload.pop("response_format", None)
                    response = requests.post(
                        endpoint,
                        headers=headers,
                        json=fallback_payload,
                        timeout=self.config.timeout_seconds,
                        verify=_SSL_VERIFY,
                    )
                    last_status = response.status_code
                    if response.status_code < 400:
                        return response

                if response.status_code < 400:
                    return response

                if self._should_retry_status(response.status_code) and attempt < total_attempts:
                    self._wait_before_retry(
                        endpoint=endpoint,
                        attempt=attempt,
                        status_code=response.status_code,
                        retry_after=self._retry_after_seconds(response),
                    )
                    continue

                response.raise_for_status()
                return response
            except requests.RequestException as exc:
                last_error = exc
                response = getattr(exc, "response", None)
                status_code = response.status_code if response is not None else None
                last_status = status_code
                if attempt < total_attempts:
                    self._wait_before_retry(
                        endpoint=endpoint,
                        attempt=attempt,
                        status_code=status_code,
                        retry_after=self._retry_after_seconds(response),
                    )
                    continue
                break

        if last_status == 429:
            raise RuntimeError(
                f"Rate limited by {self.config.normalized_provider} after {total_attempts} attempts. "
                "Retry later or reduce request volume/tokens."
            )
        if last_error:
            raise RuntimeError(str(last_error)) from last_error
        raise RuntimeError(
            f"LLM request failed for provider {self.config.normalized_provider} after {total_attempts} attempts."
        )

    def _azure(self, system_prompt: str, user_prompt: str, temperature: float, max_tokens: int) -> str:
        """Azure AI Foundry / Azure OpenAI — handles all endpoint styles.

        Routing:
          - ``services.ai.azure.com`` base → Azure AI Foundry (per-model-family routing)
            - ``claude-*`` models → Anthropic Messages API
            - All others → Chat Completions API
          - ``openai.azure.com/openai/v1`` → serverless OpenAI-compatible
          - ``openai.azure.com`` (no /v1) → standard deployment-in-path Azure OpenAI
        """
        # Strip query string first, then trailing slash
        base = self.config.base_url.split("?")[0].rstrip("/")
        api_key = self.config.api_key
        model = self.config.model

        # ── Azure OpenAI (cognitiveservices.azure.com) — GPT Responses API ──────
        if "cognitiveservices.azure.com" in base:
            # Strip path suffix to get clean base
            for suffix in ("/openai/responses", "/openai/v1", "/openai/deployments"):
                if base.endswith(suffix):
                    base = base[: -len(suffix)].rstrip("/")
            endpoint = f"{base}/openai/responses?api-version=2025-04-01-preview"
            headers: Dict[str, str] = {
                "Content-Type": "application/json",
                "api-key": api_key,
            }
            payload: Dict[str, Any] = {
                "model": model,
                "input": [
                    {"role": "user", "content": f"{system_prompt}\n\n{user_prompt}"},
                ],
                "temperature": temperature,
                "max_output_tokens": max_tokens,
            }
            response = self._post_with_retries(
                endpoint=endpoint,
                headers=headers,
                payload=payload,
            )
            body = response.json()
            # Parse Responses API format: output[0].content[0].text
            for item in body.get("output", []):
                if item.get("type") == "message":
                    for part in item.get("content", []):
                        if part.get("type") in ("output_text", "text"):
                            return part.get("text", "")
            # Fallback to choices format
            choices = body.get("choices", [])
            if choices:
                return choices[0]["message"]["content"]
            return ""

        # ── Azure AI Foundry (services.ai.azure.com) ──────────────────────────
        if "services.ai.azure.com" in base:
            # Strip any model-specific path suffix to get the bare base
            for suffix in ("/anthropic/v1/messages", "/models/chat/completions", "/openai/v1"):
                if base.endswith(suffix):
                    base = base[: -len(suffix)].rstrip("/")

            if model and model.lower().startswith("claude-"):
                # Anthropic Messages API format
                endpoint = f"{base}/anthropic/v1/messages"
                headers: Dict[str, str] = {
                    "Content-Type": "application/json",
                    "api-key": api_key,
                    "anthropic-version": "2023-06-01",
                }
                payload: Dict[str, Any] = {
                    "model": model,
                    "system": system_prompt,
                    "messages": [{"role": "user", "content": user_prompt}],
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                }
                response = self._post_with_retries(
                    endpoint=endpoint,
                    headers=headers,
                    payload=payload,
                )
                body = response.json()
                parts = body.get("content", [])
                return "\n".join(p.get("text", "") for p in parts if p.get("type") == "text")
            else:
                # Chat Completions format for all other models
                endpoint = f"{base}/models/chat/completions"
                headers = {
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {api_key}",
                }
                # Newer models (gpt-4o, gpt-5.*, o1-*, o3-*) require max_completion_tokens
                model_lower = model.lower()
                token_key = "max_completion_tokens" if any(x in model_lower for x in ["gpt-4o", "gpt-5", "o1-", "o3-"]) else "max_tokens"
                payload = {
                    "model": model,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": temperature,
                    token_key: max_tokens,
                    "response_format": {"type": "json_object"},
                }
                response = self._post_with_retries(
                    endpoint=endpoint,
                    headers=headers,
                    payload=payload,
                    allow_response_format_fallback=True,
                )
                body = response.json()
                return body["choices"][0]["message"]["content"]

        # ── Legacy Azure OpenAI (openai.azure.com) ────────────────────────────
        is_serverless = "/openai/v1" in base or "/models" in base

        if is_serverless:
            # Azure AI Foundry serverless
            for suffix in ("/chat/completions", "/models"):
                if base.endswith(suffix):
                    base = base[: -len(suffix)]
            endpoint = f"{base}/chat/completions"
            headers = {
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            }
            payload = {
                "model": model,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "temperature": temperature,
                "max_completion_tokens": max_tokens,
                "response_format": {"type": "json_object"},
            }
        else:
            # Standard Azure OpenAI — deployment in URL path
            api_version = os.getenv("AZURE_OPENAI_API_VERSION", "2024-12-01-preview")
            deployment = model or os.getenv("AZURE_OPENAI_DEPLOYMENT", "gpt-4o")
            endpoint = f"{base}/openai/deployments/{deployment}/chat/completions?api-version={api_version}"
            headers = {
                "Content-Type": "application/json",
                "api-key": api_key,
            }
            payload = {
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "temperature": temperature,
                "max_tokens": max_tokens,
                "response_format": {"type": "json_object"},
            }

        response = self._post_with_retries(
            endpoint=endpoint,
            headers=headers,
            payload=payload,
            allow_response_format_fallback=True,
        )
        body = response.json()
        return body["choices"][0]["message"]["content"]

    def _openai_like(self, system_prompt: str, user_prompt: str, temperature: float, max_tokens: int) -> str:
        endpoint = f"{self.config.base_url.rstrip('/')}/chat/completions"
        headers = {"Content-Type": "application/json"}
        if self.config.api_key:
            headers["Authorization"] = f"Bearer {self.config.api_key}"

        payload: Dict[str, Any] = {
            "model": self.config.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": temperature,
            "max_tokens": max_tokens,
            "response_format": {"type": "json_object"},
        }

        response = self._post_with_retries(
            endpoint=endpoint,
            headers=headers,
            payload=payload,
            allow_response_format_fallback=True,
        )
        body = response.json()
        return body["choices"][0]["message"]["content"]

    def _claude(self, system_prompt: str, user_prompt: str, temperature: float, max_tokens: int) -> str:
        endpoint = f"{self.config.base_url.rstrip('/')}/messages"
        headers = {
            "Content-Type": "application/json",
            "x-api-key": self.config.api_key,
            "anthropic-version": "2023-06-01",
        }
        payload = {
            "model": self.config.model,
            "system": system_prompt,
            "messages": [{"role": "user", "content": user_prompt}],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        response = self._post_with_retries(
            endpoint=endpoint,
            headers=headers,
            payload=payload,
        )
        body = response.json()
        parts = body.get("content", [])
        text_parts = [part.get("text", "") for part in parts if part.get("type") == "text"]
        return "\n".join(text_parts)

    def _copilot_command(self, prompt: str) -> list[str]:
        configured = (self.config.base_url or os.getenv("COPILOT_CLI_CMD", "")).strip()
        injected_prompt = False
        if configured:
            command = [part.replace("{prompt}", prompt) for part in shlex.split(configured)]
            injected_prompt = "{prompt}" in configured
        elif shutil.which("copilot"):
            command = ["copilot"]
        elif shutil.which("gh"):
            command = ["gh", "copilot"]
        else:
            raise RuntimeError(
                "Copilot CLI not found. Install `copilot` or configure COPILOT_CLI_CMD/LLM_BASE_URL."
            )

        if self.config.model and "--model" not in command:
            command.extend(["--model", self.config.model])
        if not injected_prompt:
            command.extend(["-p", prompt])
        return command

    def _copilot_cli(self, system_prompt: str, user_prompt: str, max_tokens: int) -> str:
        prompt = (
            f"{system_prompt}\n\n{user_prompt}\n\n"
            f"Return only valid JSON. Keep output concise and within {max_tokens} tokens."
        )
        command = self._copilot_command(prompt)
        proc = subprocess.run(  # noqa: S603
            command,  # noqa: S607
            capture_output=True,
            text=True,
            timeout=self.config.timeout_seconds,
        )
        if proc.returncode != 0:
            error_text = (proc.stderr or proc.stdout or "").strip()
            raise RuntimeError(error_text or f"Copilot CLI failed with exit code {proc.returncode}")
        output = (proc.stdout or "").strip()
        if not output:
            raise RuntimeError("Copilot CLI returned empty output")
        return output

    def _ollama_command(self, prompt: str) -> list[str]:
        configured = (self.config.base_url or os.getenv("OLLAMA_CLI_CMD", "")).strip()
        if configured:
            model_value = self.config.model or os.getenv("OLLAMA_MODEL", DEFAULT_MODELS["ollama_cli"])
            injected_prompt = "{prompt}" in configured
            command = [
                part.replace("{model}", model_value).replace("{prompt}", prompt)
                for part in shlex.split(configured)
            ]
            if not injected_prompt:
                command.append(prompt)
            return command

        model_name = self.config.model or os.getenv("OLLAMA_MODEL", DEFAULT_MODELS["ollama_cli"])
        command = ["ollama", "run", model_name, prompt]
        return command

    def _ollama_cli(self, system_prompt: str, user_prompt: str, max_tokens: int) -> str:
        prompt = (
            f"{system_prompt}\n\n{user_prompt}\n\n"
            f"Return only valid JSON. Keep output concise and within {max_tokens} tokens."
        )
        command = self._ollama_command(prompt)
        proc = subprocess.run(  # noqa: S603
            command,  # noqa: S607
            capture_output=True,
            text=True,
            timeout=self.config.timeout_seconds,
        )
        if proc.returncode != 0:
            error_text = (proc.stderr or proc.stdout or "").strip()
            raise RuntimeError(error_text or f"Ollama CLI failed with exit code {proc.returncode}")
        output = (proc.stdout or "").strip()
        if not output:
            raise RuntimeError("Ollama CLI returned empty output")
        return output

    def _parse_json(self, text: str) -> Dict[str, Any]:
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            stripped = text.strip()
            start = stripped.find("{")
            end = stripped.rfind("}")
            if start >= 0 and end > start:
                candidate = stripped[start : end + 1]
                try:
                    return json.loads(candidate)
                except json.JSONDecodeError:
                    pass
            return {"_raw": text}

    def generate_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        temperature: Optional[float] = None,
        max_tokens: int = 1000,
    ) -> Dict[str, Any]:
        if temperature is None:
            temperature = self.config.temperature
        call_id = f"LLM_{uuid4().hex[:12].upper()}"
        if not self.is_enabled:
            trace_event(
                "llm_call_skipped",
                {
                    "call_id": call_id,
                    "provider": self.config.normalized_provider,
                    "model": self.config.model,
                    "reason": "client_not_enabled",
                },
            )
            raise RuntimeError("LLM client not enabled. Configure provider/model/key first.")

        provider = self.config.normalized_provider
        started = perf_counter()
        raw_text = ""
        trace_event(
            "llm_request",
            {
                "call_id": call_id,
                "provider": provider,
                "model": self.config.model,
                "base_url": self.config.base_url,
                "timeout_seconds": self.config.timeout_seconds,
                "temperature": temperature,
                "max_tokens": max_tokens,
                "system_prompt": system_prompt,
                "user_prompt": user_prompt,
            },
        )
        try:
            if provider in ("azure", "azure_foundry"):
                raw_text = self._azure(system_prompt, user_prompt, temperature, max_tokens)
            elif provider in {"openai", "grok"}:
                raw_text = self._openai_like(system_prompt, user_prompt, temperature, max_tokens)
            elif provider == "claude":
                raw_text = self._claude(system_prompt, user_prompt, temperature, max_tokens)
            elif provider == "copilot_cli":
                raw_text = self._copilot_cli(system_prompt, user_prompt, max_tokens)
            elif provider == "ollama_cli":
                raw_text = self._ollama_cli(system_prompt, user_prompt, max_tokens)
            else:
                raise ValueError(f"Unsupported LLM provider: {provider}")
        except Exception as exc:  # noqa: BLE001
            duration_ms = round((perf_counter() - started) * 1000, 2)
            trace_event(
                "llm_response",
                {
                    "call_id": call_id,
                    "provider": provider,
                    "model": self.config.model,
                    "duration_ms": duration_ms,
                    "status": "error",
                    "error": str(exc),
                    "raw_response": raw_text,
                },
            )
            return {"_error": str(exc), "_provider": provider}

        parsed = self._parse_json(raw_text)
        duration_ms = round((perf_counter() - started) * 1000, 2)
        trace_event(
            "llm_response",
            {
                "call_id": call_id,
                "provider": provider,
                "model": self.config.model,
                "duration_ms": duration_ms,
                "status": "ok",
                "raw_response": raw_text,
                "parsed_response": parsed,
            },
        )
        parsed.setdefault("_provider", provider)
        parsed.setdefault("_model", self.config.model)
        return parsed
