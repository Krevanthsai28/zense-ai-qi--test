"""Anthropic (Claude) client for DeepSpeci.

Calls the Anthropic Messages API at https://api.anthropic.com/v1/messages.
Uses ``requests`` (already in requirements.txt) — no extra SDK needed.

All public functions mirror the signatures of openai_client.py /
google_client.py so model_adapter.py can swap providers transparently.
"""

from __future__ import annotations

import logging
import os
import threading
import time
from typing import Optional

_logger = logging.getLogger(__name__)

# ── Per-request API key override (thread-local) ───────────────────
_thread_local = threading.local()

_BASE_URL = "https://api.anthropic.com/v1/messages"
_ANTHROPIC_VERSION = "2023-06-01"
_DEFAULT_MAX_TOKENS = 8192
_DEFAULT_TIMEOUT = 120
_MAX_RETRIES = 3
_RETRY_BACKOFF = [10, 20, 40]

_SSL_VERIFY: bool = os.getenv("AZURE_SSL_VERIFY", "true").strip().lower() not in ("false", "0", "no")


class AnthropicOverloadedError(Exception):
    """Raised on HTTP 429 or 529 to trigger model failover in model_adapter."""


def set_anthropic_api_key(api_key: str) -> None:
    """Set the Anthropic API key for the current pipeline thread."""
    _thread_local.api_key = (api_key or "").strip()


def _effective_api_key() -> str:
    """Return thread-local key if set, otherwise fall back to env var."""
    return (
        getattr(_thread_local, "api_key", "")
        or os.getenv("ANTHROPIC_API_KEY", "")
        or os.getenv("CLAUDE_API_KEY", "")
    )


def generate_response(
    prompt: str,
    model: str = "claude-sonnet-4-20250514",
    temperature: float = 1.0,
    num_predict: int | None = None,
    **kwargs,
) -> str:
    """Call the Anthropic Messages API and return the response text.

    Args:
        prompt: The user prompt to send.
        model: Anthropic model name (e.g. ``"claude-opus-4-6"``, ``"claude-sonnet-4-20250514"``).
        temperature: Sampling temperature (0–1.0 for Claude models).
        num_predict: Max output tokens (defaults to _DEFAULT_MAX_TOKENS).

    Returns:
        The model's response text.

    Raises:
        AnthropicOverloadedError: On HTTP 429 or 529.
        RuntimeError: After all retries are exhausted.
    """
    import requests

    api_key = _effective_api_key()
    if not api_key:
        raise EnvironmentError(
            "Anthropic API key is not configured. "
            "Connect Claude in the Integrations page or set ANTHROPIC_API_KEY in agents/.env."
        )

    max_tokens = num_predict or _DEFAULT_MAX_TOKENS
    # Clamp temperature to Claude's range [0, 1]
    temperature = max(0.0, min(1.0, temperature))

    headers = {
        "Content-Type": "application/json",
        "x-api-key": api_key,
        "anthropic-version": _ANTHROPIC_VERSION,
    }

    body = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": max_tokens,
        "temperature": temperature,
    }

    last_error: Exception | None = None
    for attempt in range(_MAX_RETRIES):
        try:
            resp = requests.post(
                _BASE_URL,
                headers=headers,
                json=body,
                timeout=_DEFAULT_TIMEOUT,
                verify=_SSL_VERIFY,
            )

            if resp.status_code == 200:
                data = resp.json()
                # Parse Messages API response: content[0].text
                parts = [
                    block["text"]
                    for block in data.get("content", [])
                    if block.get("type") == "text"
                ]
                return "\n".join(parts) if parts else ""

            # Rate limited or overloaded
            if resp.status_code in (429, 529):
                if attempt == _MAX_RETRIES - 1:
                    raise AnthropicOverloadedError(
                        f"Anthropic rate-limited/overloaded (HTTP {resp.status_code}) after {_MAX_RETRIES} attempts"
                    )
                wait = _RETRY_BACKOFF[attempt] if attempt < len(_RETRY_BACKOFF) else 40
                _logger.warning(
                    f"Anthropic {resp.status_code} — retrying in {wait}s (attempt {attempt + 1}/{_MAX_RETRIES})"
                )
                time.sleep(wait)
                continue

            # Other errors
            error_detail = ""
            try:
                err_data = resp.json()
                error_detail = err_data.get("error", {}).get("message", resp.text[:200])
            except Exception:
                error_detail = resp.text[:200]

            raise RuntimeError(
                f"Anthropic API error (HTTP {resp.status_code}): {error_detail}"
            )

        except AnthropicOverloadedError:
            raise
        except RuntimeError:
            raise
        except Exception as e:
            last_error = e
            if attempt < _MAX_RETRIES - 1:
                wait = _RETRY_BACKOFF[attempt]
                _logger.warning(f"Anthropic request failed: {e} — retrying in {wait}s")
                time.sleep(wait)
            else:
                raise RuntimeError(
                    f"Anthropic request failed after {_MAX_RETRIES} attempts: {last_error}"
                ) from last_error

    raise RuntimeError(f"Anthropic request failed after {_MAX_RETRIES} attempts: {last_error}")
