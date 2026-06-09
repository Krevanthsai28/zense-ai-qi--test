from __future__ import annotations

import json
import os
import random
import re
import shlex
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from time import perf_counter, sleep
from typing import Any, Dict, Optional
from uuid import uuid4

import requests

from security_framework.internal_logging import get_logger, log_event, trace_event

_LLM_LOGGER = get_logger("llm")

_SHELL_META_RE = re.compile(r"[;`|&$(){}\[\]<>!\\]")


DEFAULT_BASE_URLS = {
    "openai": "https://api.openai.com/v1",
    "groq": "https://api.groq.com/openai/v1",
    "openai_compatible": "",
    "anthropic": "https://api.anthropic.com/v1",
    "gemini": "https://generativelanguage.googleapis.com/v1beta",
    "copilot_cli": "",
    "ollama_cli": "",
}

DEFAULT_MODELS = {
    "openai": "gpt-4o-mini",
    "groq": "llama-3.1-8b-instant",
    "openai_compatible": "gpt-4o-mini",
    "anthropic": "claude-3-5-haiku-latest",
    "gemini": "gemini-1.5-flash",
    "copilot_cli": "",
    "ollama_cli": "gemma3:12b",
}

PROVIDER_MODEL_OPTIONS = {
    "openai": [
        "gpt-4o-mini",
        "gpt-5.1",
        "gpt-5-mini",
        "gpt-4.1",
        "gpt-5.4",
    ],
    "groq": [
        "llama-3.1-8b-instant",
        "openai/gpt-oss-20b",
        "llama-3.3-70b-versatile",
        "openai/gpt-oss-120b",
    ],
    "anthropic": [
        "claude-3-5-haiku-latest",
        "claude-3-7-sonnet-latest",
        "claude-sonnet-4-20250514",
        "claude-opus-4-1-20250805",
    ],
    "gemini": [
        "gemini-1.5-flash",
        "gemini-2.5-flash-lite",
        "gemini-2.5-flash",
        "gemini-2.5-pro",
    ],
    "openai_compatible": [
        "llama3.1",
        "qwen2.5",
        "mistral-nemo",
    ],
    "copilot_cli": [],
    "ollama_cli": [
        # ── Gemma 3 (Google) ──────────────────────────────────────────
        "gemma3:12b",           # Best all-round local model (8.1 GB, 128K ctx, vision)
        "gemma3:4b",            # Lightweight Gemma – fast on 8 GB RAM (3.3 GB)
        "gemma3:27b",           # Highest Gemma quality (needs 32 GB+ RAM, 17 GB)
        "gemma3:12b-it-qat",    # QAT quantised – near BF16 quality, ~3× smaller
        "gemma3:4b-it-qat",     # QAT quantised 4B – best quality/speed on 8 GB
        # ── Qwen 3.5 / 2.5 (Alibaba) ─────────────────────────────────
        "qwen3.5:latest",       # Already installed – strong reasoning & coding
        "qwen2.5-coder:7b",     # Code-focused, already installed
        "qwen2.5-coder:14b",
        # ── Llama (Meta) ──────────────────────────────────────────────
        "llama3.1:8b",          # Already installed – well-tested general purpose
        "llama3.1:70b",
        # ── Mistral / Phi ─────────────────────────────────────────────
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
    "groq": "groq",
    "mistral": "openai_compatible",
    "together": "openai_compatible",
    "openrouter": "openai_compatible",
    "ollama": "openai_compatible",
    "vllm": "openai_compatible",
    "anthropic": "anthropic",
    "claude": "anthropic",
    "gemini": "gemini",
    "google": "gemini",
    "azure-foundry": "azure_foundry",
    "azure_foundry": "azure_foundry",
    "azure-openai": "azure_foundry",
    "azure_openai": "azure_foundry",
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


@dataclass
class LlmConfig:
    provider: str = "none"
    model: str = ""
    api_key: str = ""
    base_url: str = ""
    timeout_seconds: int = 45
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
        if provider == "openai_compatible":
            # For local/self-hosted gateways, api_key may not be required.
            return bool(self.model and self.base_url) and (not self.api_key or not key_is_placeholder)
        if provider == "azure_foundry":
            # Azure Foundry requires model + api_key + base_url (the deployment endpoint).
            return bool(self.model and self.api_key and self.base_url) and not key_is_placeholder
        return bool(self.model and self.api_key) and not key_is_placeholder

    @classmethod
    def from_env(cls) -> "LlmConfig":
        provider = os.getenv("LLM_PROVIDER", "").strip().lower()
        if not provider:
            if os.getenv("OPENAI_API_KEY"):
                provider = "openai"
            elif os.getenv("GROQ_API_KEY"):
                provider = "groq"
            elif os.getenv("ANTHROPIC_API_KEY"):
                provider = "anthropic"
            elif os.getenv("GEMINI_API_KEY"):
                provider = "gemini"
            elif os.getenv("COPILOT_CLI_CMD"):
                provider = "copilot_cli"
            elif os.getenv("OLLAMA_CLI_CMD") or os.getenv("OLLAMA_MODEL"):
                provider = "ollama_cli"
            elif os.getenv("OPENAI_COMPATIBLE_BASE_URL"):
                provider = "openai_compatible"
            else:
                provider = "none"

        provider = PROVIDER_ALIASES.get(provider, provider)

        if provider == "openai":
            api_key = os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY", "")
            base_url = os.getenv("LLM_BASE_URL") or os.getenv("OPENAI_BASE_URL", DEFAULT_BASE_URLS["openai"])
            model = os.getenv("LLM_MODEL") or os.getenv("OPENAI_MODEL", DEFAULT_MODELS["openai"])
        elif provider == "groq":
            api_key = os.getenv("LLM_API_KEY") or os.getenv("GROQ_API_KEY", "")
            base_url = os.getenv("LLM_BASE_URL") or os.getenv("GROQ_BASE_URL", DEFAULT_BASE_URLS["groq"])
            model = os.getenv("LLM_MODEL") or os.getenv("GROQ_MODEL", DEFAULT_MODELS["groq"])
        elif provider == "anthropic":
            api_key = os.getenv("LLM_API_KEY") or os.getenv("ANTHROPIC_API_KEY", "")
            base_url = os.getenv("LLM_BASE_URL") or DEFAULT_BASE_URLS["anthropic"]
            model = os.getenv("LLM_MODEL") or os.getenv("ANTHROPIC_MODEL", DEFAULT_MODELS["anthropic"])
        elif provider == "gemini":
            api_key = os.getenv("LLM_API_KEY") or os.getenv("GEMINI_API_KEY", "")
            base_url = os.getenv("LLM_BASE_URL") or DEFAULT_BASE_URLS["gemini"]
            model = os.getenv("LLM_MODEL") or os.getenv("GEMINI_MODEL", DEFAULT_MODELS["gemini"])
        elif provider == "openai_compatible":
            api_key = os.getenv("LLM_API_KEY") or os.getenv("OPENAI_COMPATIBLE_API_KEY", "")
            base_url = (
                os.getenv("LLM_BASE_URL")
                or os.getenv("OPENAI_COMPATIBLE_BASE_URL")
                or "http://localhost:11434/v1"
            )
            model = os.getenv("LLM_MODEL") or os.getenv("OPENAI_COMPATIBLE_MODEL", DEFAULT_MODELS["openai_compatible"])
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

        timeout = int(os.getenv("LLM_TIMEOUT_SECONDS", "45"))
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

    def _retry_after_seconds(self, response: requests.Response | None) -> float | None:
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
        status_code: int | None,
        retry_after: float | None = None,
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
        last_error: Exception | None = None
        last_status: int | None = None

        for attempt in range(1, total_attempts + 1):
            try:
                response = requests.post(
                    endpoint,
                    headers=headers,
                    json=payload,
                    timeout=self.config.timeout_seconds,
                )
                last_status = response.status_code

                # Some OpenAI-compatible providers reject response_format; retry once without it.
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
                # Don't retry client errors (4xx except 429) — they won't self-resolve.
                if status_code is not None and not self._should_retry_status(status_code):
                    break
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
            # Include response body for better diagnostics
            err_response = getattr(last_error, "response", None)
            detail = ""
            if err_response is not None:
                try:
                    detail = f" — {err_response.text[:500]}"
                except Exception:
                    pass
            raise RuntimeError(f"{last_error}{detail}") from last_error
        raise RuntimeError(
            f"LLM request failed for provider {self.config.normalized_provider} after {total_attempts} attempts."
        )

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

    def _anthropic(self, system_prompt: str, user_prompt: str, temperature: float, max_tokens: int) -> str:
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

    def _gemini(self, system_prompt: str, user_prompt: str, temperature: float, max_tokens: int) -> str:
        endpoint = (
            f"{self.config.base_url.rstrip('/')}/models/{self.config.model}:generateContent"
            f"?key={self.config.api_key}"
        )
        payload = {
            "contents": [{"parts": [{"text": f"{system_prompt}\n\n{user_prompt}"}]}],
            "generationConfig": {
                "temperature": temperature,
                "maxOutputTokens": max_tokens,
                "responseMimeType": "application/json",
            },
        }
        response = self._post_with_retries(
            endpoint=endpoint,
            headers={"Content-Type": "application/json"},
            payload=payload,
        )
        body = response.json()
        candidates = body.get("candidates", [])
        if not candidates:
            raise ValueError("Gemini response has no candidates")
        parts = candidates[0].get("content", {}).get("parts", [])
        text_parts = [part.get("text", "") for part in parts if "text" in part]
        return "\n".join(text_parts)

    def _azure_foundry(self, system_prompt: str, user_prompt: str, temperature: float, max_tokens: int) -> str:
        """Azure AI Foundry — routes by endpoint domain and model family.

        - cognitiveservices.azure.com  → Azure OpenAI Responses API
        - services.ai.azure.com + claude-*  → Anthropic Messages API
        - services.ai.azure.com + other     → Chat Completions API
        """
        raw_base = self.config.base_url.split("?")[0].rstrip("/")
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

        # ── cognitiveservices.azure.com → Azure OpenAI Responses API ──
        if "cognitiveservices.azure.com" in base:
            endpoint = f"{base}/openai/responses?api-version=2025-04-01-preview"
            headers = {"Content-Type": "application/json", "api-key": self.config.api_key}
            payload: Dict[str, Any] = {
                "model": self.config.model,
                "input": [{"role": "user", "content": f"{system_prompt}\n\n{user_prompt}"}],
                "temperature": temperature,
                "max_output_tokens": max_tokens,
            }
            response = self._post_with_retries(endpoint=endpoint, headers=headers, payload=payload)
            body = response.json()
            for item in body.get("output", []):
                if item.get("type") == "message":
                    for part in item.get("content", []):
                        if part.get("type") in ("output_text", "text"):
                            return part.get("text", "")
            if body.get("choices"):
                return body["choices"][0]["message"]["content"]
            return ""

        # ── claude-* model → Anthropic Messages API ──
        if self.config.model.lower().startswith("claude"):
            endpoint = f"{base}/anthropic/v1/messages"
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
            response = self._post_with_retries(endpoint=endpoint, headers=headers, payload=payload)
            body = response.json()
            parts = [b["text"] for b in body.get("content", []) if b.get("type") == "text"]
            return "\n".join(parts)

        # ── Other models → Chat Completions API ──
        endpoint = f"{base}/models/chat/completions"
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {self.config.api_key}",
            "api-key": self.config.api_key,
        }
        # Newer models (gpt-4o, gpt-5, o-series) use max_completion_tokens
        needs_new_param = any(
            tag in self.config.model.lower()
            for tag in ("gpt-4o", "gpt-5", "o1", "o3")
        )
        token_key = "max_completion_tokens" if needs_new_param else "max_tokens"
        payload = {
            "model": self.config.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": temperature,
            token_key: max_tokens,
            "response_format": {"type": "json_object"},
        }
        response = self._post_with_retries(
            endpoint=endpoint, headers=headers, payload=payload,
            allow_response_format_fallback=True,
        )
        body = response.json()
        return body["choices"][0]["message"]["content"]

    @staticmethod
    def _sanitize_prompt_for_cli(prompt: str) -> str:
        return _SHELL_META_RE.sub("", prompt)

    def _copilot_command(self, prompt: str) -> list[str]:
        safe_prompt = self._sanitize_prompt_for_cli(prompt)
        configured = (self.config.base_url or os.getenv("COPILOT_CLI_CMD", "")).strip()
        injected_prompt = False
        if configured:
            command = [part.replace("{prompt}", safe_prompt) for part in shlex.split(configured)]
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
            command.extend(["-p", safe_prompt])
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
        safe_prompt = self._sanitize_prompt_for_cli(prompt)
        configured = (self.config.base_url or os.getenv("OLLAMA_CLI_CMD", "")).strip()
        if configured:
            model_value = self.config.model or os.getenv("OLLAMA_MODEL", DEFAULT_MODELS["ollama_cli"])
            injected_prompt = "{prompt}" in configured
            command = [
                part.replace("{model}", model_value).replace("{prompt}", safe_prompt)
                for part in shlex.split(configured)
            ]
            if not injected_prompt:
                command.append(safe_prompt)
            return command

        model_name = self.config.model or os.getenv("OLLAMA_MODEL", DEFAULT_MODELS["ollama_cli"])
        command = ["ollama", "run", model_name, safe_prompt]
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
        temperature: float = 0.1,
        max_tokens: int = 1000,
    ) -> Dict[str, Any]:
        call_id = f"LLM_{uuid4().hex[:12].upper()}"
        if not self.is_enabled:
            log_event(
                _LLM_LOGGER, "llm_call_skipped",
                call_id=call_id, provider=self.config.normalized_provider,
                model=self.config.model, reason="client_not_enabled",
            )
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
        log_event(
            _LLM_LOGGER, "llm_request",
            call_id=call_id, provider=provider, model=self.config.model,
            api_key_present=bool(self.config.api_key),
            temperature=temperature, max_tokens=max_tokens,
        )
        trace_event(
            "llm_request",
            {
                "call_id": call_id,
                "provider": provider,
                "model": self.config.model,
                "api_key_present": bool(self.config.api_key),
                "timeout_seconds": self.config.timeout_seconds,
                "temperature": temperature,
                "max_tokens": max_tokens,
                "system_prompt_length": len(system_prompt),
                "user_prompt_length": len(user_prompt),
            },
        )
        try:
            if provider in {"openai", "groq", "openai_compatible"}:
                raw_text = self._openai_like(system_prompt, user_prompt, temperature, max_tokens)
            elif provider == "anthropic":
                raw_text = self._anthropic(system_prompt, user_prompt, temperature, max_tokens)
            elif provider == "gemini":
                raw_text = self._gemini(system_prompt, user_prompt, temperature, max_tokens)
            elif provider == "azure_foundry":
                raw_text = self._azure_foundry(system_prompt, user_prompt, temperature, max_tokens)
            elif provider == "copilot_cli":
                raw_text = self._copilot_cli(system_prompt, user_prompt, max_tokens)
            elif provider == "ollama_cli":
                raw_text = self._ollama_cli(system_prompt, user_prompt, max_tokens)
            else:
                raise ValueError(f"Unsupported LLM provider: {provider}")
        except Exception as exc:  # noqa: BLE001
            duration_ms = round((perf_counter() - started) * 1000, 2)
            log_event(
                _LLM_LOGGER, "llm_response_error",
                call_id=call_id, provider=provider, model=self.config.model,
                duration_ms=duration_ms, error=str(exc),
            )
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
        log_event(
            _LLM_LOGGER, "llm_response_ok",
            call_id=call_id, provider=provider, model=self.config.model,
            duration_ms=duration_ms, response_length=len(raw_text),
        )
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
