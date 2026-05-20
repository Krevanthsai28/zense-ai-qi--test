"""OpenAI client for DeepSpeci.

Calls the OpenAI Chat Completions API at https://api.openai.com/v1.
Uses ``requests`` (already in requirements.txt) — no extra SDK needed.

All public functions mirror the signatures of google_client.py /
ollama_client.py so model_adapter.py can swap providers transparently.
"""

from __future__ import annotations

import logging
import os
import threading
import time
from typing import Optional

_logger = logging.getLogger(__name__)

# ── Per-request API key override (thread-local) ───────────────────
# routes.py sets this at the start of each pipeline thread so the
# client uses the frontend-supplied key rather than the .env fallback.
_thread_local = threading.local()

_BASE_URL = "https://api.openai.com/v1"
_DEFAULT_MAX_TOKENS = 8192
_DEFAULT_TIMEOUT = 120
_MAX_RETRIES = 3
# Backoff delays (seconds) per retry attempt for 429s: 10s, 20s, 40s
_RETRY_BACKOFF = [10, 20, 40]

# Set AZURE_SSL_VERIFY=false in agents/.env when behind a corporate SSL
# inspection proxy whose CA is not in certifi's bundle.
_SSL_VERIFY: bool = os.getenv("AZURE_SSL_VERIFY", "true").strip().lower() not in ("false", "0", "no")


class OpenAIOverloadedError(Exception):
    """Raised on HTTP 429 to trigger model failover in model_adapter."""


def set_openai_api_key(api_key: str) -> None:
    """Set the OpenAI API key for the current pipeline thread."""
    _thread_local.api_key = (api_key or "").strip()


def _effective_api_key() -> str:
    """Return thread-local key if set, otherwise fall back to env var."""
    return getattr(_thread_local, "api_key", "") or os.getenv("OPENAI_API_KEY", "")


def generate_response(
    prompt: str,
    model: str = "gpt-4o",
    temperature: float = 1.0,
    num_predict: int | None = None,
    **kwargs,
) -> str:
    """Call the OpenAI Chat Completions API and return the response text.

    Args:
        prompt: The user prompt to send.
        model: OpenAI model name (e.g. ``"gpt-4o"``, ``"gpt-4-turbo"``).
        temperature: Sampling temperature (0–2.0 for GPT models).
        num_predict: Max output tokens (defaults to _DEFAULT_MAX_TOKENS).

    Returns:
        The model's response text.

    Raises:
        OpenAIOverloadedError: On HTTP 429.
        RuntimeError: After all retries are exhausted.
    """
    import requests

    api_key = _effective_api_key()
    if not api_key:
        raise EnvironmentError(
            "OpenAI API key is not configured. "
            "Connect OpenAI in the Integrations page or set OPENAI_API_KEY in agents/.env."
        )

    max_tokens = num_predict or _DEFAULT_MAX_TOKENS
    url = f"{_BASE_URL}/chat/completions"

    model_lower = model.lower()
    # Pure o-series models don't accept temperature
    is_reasoning = any(x in model_lower for x in ("o1", "o3", "o4-mini", "o1-mini", "o3-mini"))
    # GPT-5.4+ series uses max_completion_tokens (but still accepts temperature)
    uses_completion_tokens = is_reasoning or "gpt-5." in model_lower
    token_key = "max_completion_tokens" if uses_completion_tokens else "max_tokens"

    payload: dict = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        token_key: max_tokens,
    }
    if not is_reasoning:
        payload["temperature"] = temperature

    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {api_key}",
    }

    last_err: Exception | None = None
    for attempt in range(_MAX_RETRIES + 1):
        try:
            resp = requests.post(
                url,
                headers=headers,
                json=payload,
                timeout=_DEFAULT_TIMEOUT,
                verify=_SSL_VERIFY,
            )

            if resp.status_code == 429:
                _logger.warning("[OpenAI] Rate limited (429), attempt %d/%d", attempt + 1, _MAX_RETRIES + 1)
                if attempt < _MAX_RETRIES:
                    # Honour Retry-After header when present; fall back to exponential backoff
                    retry_after = resp.headers.get("Retry-After") or resp.headers.get("x-ratelimit-reset-requests")
                    try:
                        wait = float(retry_after) if retry_after else _RETRY_BACKOFF[attempt]
                    except (TypeError, ValueError):
                        wait = _RETRY_BACKOFF[attempt]
                    _logger.warning("[OpenAI] Waiting %.0fs before retry %d", wait, attempt + 2)
                    time.sleep(wait)
                    continue
                raise OpenAIOverloadedError(
                    "OpenAI rate-limited (HTTP 429). Retry later or check your quota."
                )

            if resp.status_code == 401:
                raise RuntimeError(
                    "OpenAI authentication failed (HTTP 401). "
                    "Check your API key in Integrations → OpenAI."
                )

            if resp.status_code >= 400:
                error_text = resp.text[:300] if resp.text else "(empty)"
                _logger.error("[OpenAI] HTTP %d: %s", resp.status_code, error_text)

            resp.raise_for_status()
            data = resp.json()

            choices = data.get("choices", [])
            if not choices:
                return f"Error: OpenAI returned no choices. Keys: {list(data.keys())}"

            content = choices[0].get("message", {}).get("content") or ""
            finish_reason = choices[0].get("finish_reason", "")
            if finish_reason == "length":
                _logger.warning("[OpenAI] Output truncated (finish_reason='length') — increase max_tokens")

            _logger.info("[OpenAI] OK — %d chars, finish_reason=%s", len(content), finish_reason)
            return content

        except (OpenAIOverloadedError, RuntimeError, EnvironmentError):
            raise
        except requests.RequestException as exc:
            last_err = exc
            if attempt < _MAX_RETRIES:
                time.sleep(_RETRY_BACKOFF[attempt])
                continue

    raise RuntimeError(
        f"OpenAI: all {_MAX_RETRIES + 1} attempts failed — {last_err}"
    ) from last_err


def list_available_models() -> list[str]:
    """Return the available OpenAI models (static list — no API call needed)."""
    return [
        "gpt-5.4", "gpt-5.4-mini", "gpt-5.4-nano",
        "gpt-4o", "gpt-4o-mini", "gpt-4-turbo", "gpt-3.5-turbo",
    ]
