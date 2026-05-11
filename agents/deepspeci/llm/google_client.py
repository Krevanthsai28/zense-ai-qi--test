"""Google Gemini client for DeepSpeci.

Uses the official `google-genai` SDK (v1+), which replaces the deprecated
`google-generativeai` package. Activated when LLM_PROVIDER=google is set.

All public functions mirror ollama_client.py signatures so model_adapter.py
can swap providers without any agent-level changes.
"""

import logging
import os
import threading
import time
from typing import Optional

_logger = logging.getLogger(__name__)

# ── Per-request API key override (thread-local) ───────────────────
# Routes set this at the start of each pipeline thread so the client
# uses the frontend-supplied key rather than the .env fallback.
_thread_local = threading.local()


def set_google_api_key(api_key: str) -> None:
    """Set the Google API key for the current pipeline thread."""
    _thread_local.api_key = (api_key or "").strip()


def _effective_api_key() -> str:
    """Return thread-local key if set, otherwise fall back to env var."""
    return getattr(_thread_local, "api_key", "") or os.getenv("GOOGLE_API_KEY", "")


class ModelOverloadedError(Exception):
    """Raised when the API returns 503 / quota exhausted / rate limit.

    model_adapter.py catches this to trigger immediate model failover
    without retrying the same model.
    """
    pass

try:
    from google import genai
    from google.genai import types as genai_types
    _GENAI_AVAILABLE = True
except ImportError:
    _GENAI_AVAILABLE = False

from config.model_config import GOOGLE_MODEL

# ── Defaults ─────────────────────────────────────────────────────
_DEFAULT_MAX_OUTPUT_TOKENS = 16384  # Gemini 2.5+ supports up to 65 536

# Minimum output tokens for Google.
# With thinking disabled, we don't need the high floor that was required
# when thinking tokens consumed part of max_output_tokens.
_MIN_OUTPUT_TOKENS = 1024

# Disable thinking (thinking_budget=0) for fast tasks.
# Enable thinking for quality-critical tasks where deeper reasoning improves output.
# Thinking adds ~10-30s latency per call but produces better results for complex tasks.
_DISABLE_THINKING_GLOBALLY = False

# Tasks where thinking should be ENABLED (quality-critical, benefit from reasoning)
_THINKING_TASKS = {
    "story_refinement",
    "ambiguity_detection",
    "conflict_detection",
    "testability_analysis",
    "acceptance_criteria",
    "critique_and_refine",
    "golden_checklist",
    "quality_gate_evaluation",
}

# Tasks where thinking should be DISABLED (fast, deterministic, structured)
# Everything NOT in _THINKING_TASKS gets thinking disabled.
_THINKING_BUDGET = 8192  # token budget for thinking-enabled tasks

# ── Safety settings — permissive for business/technical content ──
_SAFETY_SETTINGS = [
    {"category": "HARM_CATEGORY_HARASSMENT",        "threshold": "BLOCK_NONE"},
    {"category": "HARM_CATEGORY_HATE_SPEECH",        "threshold": "BLOCK_NONE"},
    {"category": "HARM_CATEGORY_SEXUALLY_EXPLICIT",  "threshold": "BLOCK_NONE"},
    {"category": "HARM_CATEGORY_DANGEROUS_CONTENT",  "threshold": "BLOCK_NONE"},
]

# ── Per-key client cache (thread-local) ──────────────────────────
# Each thread caches clients by API key so we don't recreate them on
# every call, but different keys (or different threads) get separate
# clients — no shared mutable state across concurrent requests.

def _get_client() -> "genai.Client":
    """Return a google.genai Client for the current request's API key."""
    if not _GENAI_AVAILABLE:
        raise ImportError(
            "google-genai is not installed. "
            "Run: pip install google-genai"
        )

    api_key = _effective_api_key()
    if not api_key:
        raise EnvironmentError(
            "No Google API key configured. Set GOOGLE_API_KEY in agents/.env "
            "or add a Gemini API key in the Integrations page."
        )

    # Cache by key within this thread
    cache: dict = getattr(_thread_local, "client_cache", {})
    if api_key not in cache:
        cache[api_key] = genai.Client(api_key=api_key)
        _thread_local.client_cache = cache
    return cache[api_key]


def generate_response(
    prompt: str,
    model: str = None,
    temperature: float = 0.1,
    num_predict: int = None,   # mirrors Ollama param → max_output_tokens
    num_ctx: int = None,       # mirrors Ollama param — ignored (Gemini manages ctx)
    task: str = None,          # task name for thinking-mode optimisation
    json_mode: bool = False,   # force structured JSON output via response_mime_type
) -> str:
    """Call Google Gemini and return the response text.

    Args:
        prompt:      Full prompt string.
        model:       Gemini model ID (e.g. "gemini-2.5-flash").
                     Defaults to GOOGLE_MODEL env var.
        temperature: 0.0–2.0 (Gemini range). Kept low (0.1) for deterministic JSON.
        num_predict: Max output tokens (maps to max_output_tokens).
                     A floor of _MIN_OUTPUT_TOKENS is enforced so Gemini 2.5
                     thinking overhead doesn't truncate the actual response.
        num_ctx:     Ignored — Gemini manages its own 1M-token context window.
        task:        Task name (used to decide whether to disable thinking).

    Returns:
        Response text string. On failure, returns a string starting with "Error:".
    """
    resolved_model = model or GOOGLE_MODEL
    # Enforce a minimum floor for safety (avoids truncation on small Ollama limits)
    raw_max = num_predict or _DEFAULT_MAX_OUTPUT_TOKENS
    max_tokens = max(raw_max, _MIN_OUTPUT_TOKENS)

    # Selective thinking: enable for quality-critical tasks, disable for fast tasks.
    disable_thinking = task not in _THINKING_TASKS if task else True
    thinking_config = (
        genai_types.ThinkingConfig(thinking_budget=0)
        if disable_thinking
        else genai_types.ThinkingConfig(thinking_budget=_THINKING_BUDGET)
    )

    # ── LLM API call logging ─────────────────────────────────────────
    _api_url = f"https://generativelanguage.googleapis.com/v1beta/models/{resolved_model}:generateContent"
    _logger.info("[Google Gemini] ========================================")
    _logger.info("[Google Gemini] URL: %s", _api_url)
    _logger.info("[Google Gemini] Config: model=%s | task=%s | temperature=%s | max_output_tokens=%s | top_p=0.9 | thinking=%s | json_mode=%s | prompt_len=%d chars",
                 resolved_model, task or '-', temperature, max_tokens,
                 'off(budget=0)' if disable_thinking else f'on(budget={_THINKING_BUDGET})',
                 'on' if json_mode else 'off', len(prompt))
    _logger.info("[Google Gemini] ========================================")

    try:
        client = _get_client()

        config = genai_types.GenerateContentConfig(
            temperature=temperature,
            max_output_tokens=max_tokens,
            top_p=0.9,  # Standard value for balanced quality/consistency
            thinking_config=thinking_config,
            response_mime_type="application/json" if json_mode else None,
            safety_settings=[
                genai_types.SafetySetting(
                    category=s["category"],
                    threshold=s["threshold"],
                )
                for s in _SAFETY_SETTINGS
            ],
        )

        t0 = time.time()
        response = client.models.generate_content(
            model=resolved_model,
            contents=prompt,
            config=config,
        )
        elapsed = time.time() - t0

        # Handle blocked / empty candidates
        if not response.candidates:
            _logger.warning("[Google Gemini] No candidates returned — prompt may have been blocked")
            return "Error: Gemini returned no candidates — prompt may have been blocked"

        # Check finish reason for truncation
        candidate = response.candidates[0]
        finish_reason = getattr(candidate, 'finish_reason', None)
        if finish_reason:
            finish_str = str(finish_reason).upper()
            if 'MAX_TOKENS' in finish_str or 'LENGTH' in finish_str:
                _logger.warning("[Google Gemini] Response TRUNCATED (finish_reason=%s) — increase max_output_tokens", finish_str)
            elif 'SAFETY' in finish_str:
                _logger.warning("[Google Gemini] Response blocked by SAFETY filter (finish_reason=%s)", finish_str)
                return "Error: Response blocked by safety filter"
            elif 'STOP' not in finish_str and 'END' not in finish_str:
                _logger.info("[Google Gemini] finish_reason=%s", finish_str)

        text = response.text or ""
        if not text.strip():
            _logger.warning("[Google Gemini] Empty text in response")
            return "Error: Gemini returned empty text"

        _logger.info("[Google Gemini] %s responded in %.1fs — response_len=%d | finish_reason=%s", 
                     resolved_model, elapsed, len(text), finish_reason or 'unknown')
        return text

    except Exception as exc:
        exc_str = str(exc).lower()
        # Detect 503 / overloaded / quota / rate-limit → raise specific error
        # so model_adapter can do immediate failover (no retry on same model)
        _overload_patterns = [
            "503", "overloaded", "resource has been exhausted",
            "rate limit", "quota exceeded", "service unavailable",
            "too many requests", "429",
        ]
        if any(p in exc_str for p in _overload_patterns):
            _logger.warning("[Google Gemini] MODEL OVERLOADED (%s): %s", resolved_model, exc)
            raise ModelOverloadedError(f"{resolved_model}: {exc}")

        _logger.error("[Google Gemini] API Error: %s", exc)
        return f"Error communicating with Google Gemini: {str(exc)}"


def list_available_models() -> list[str]:
    """Return supported Gemini model IDs (short names, no 'models/' prefix)."""
    from config.model_config import SUPPORTED_GOOGLE_MODELS
    return list(SUPPORTED_GOOGLE_MODELS)


# ── LangChain-compatible wrapper ──────────────────────────────────

class GoogleLLMWrapper:
    """LangChain-compatible wrapper for Google Gemini.

    Mirrors OllamaLLMWrapper so callers are provider-agnostic.
    """

    def __init__(self, model_name: str = None):
        self.model_name = model_name or GOOGLE_MODEL

    def invoke(self, prompt: str) -> str:
        return generate_response(prompt, model=self.model_name)

    def __call__(self, prompt: str) -> str:
        return self.invoke(prompt)
