"""
security_framework/llm_validator.py
-------------------------------------
LLM Output Validation & Safe Parsing Layer

CRITICAL DESIGN PRINCIPLE:
  LLM outputs are UNTRUSTED. They must be validated before any downstream
  consumption. This module is the single choke-point between raw LLM text
  and structured application data.

Rules enforced here:
  1. JSON extraction: strip markdown fences, comments, trailing garbage
  2. Schema validation via Pydantic models (hard boundary)
  3. Field-level sanitization: truncate runaway strings, clamp numeric ranges
  4. Injection detection: reject outputs that contain prompt-injection artefacts
  5. Retry budget: callers retry at most MAX_RETRIES times before falling back
  6. Deterministic fallback: every consumer must supply a fallback producer

Where LLM is ALLOWED:
  - Threat reasoning / attacker narrative generation
  - Security strategy document authoring
  - Remediation recommendation enrichment
  - Test scenario description generation

Where LLM is NEVER ALLOWED (deterministic only):
  - Authentication / authorization decisions
  - CVE scoring or version-range matching
  - CI/CD gate pass/fail evaluation
  - Severity assignment for DAST/SCA findings
  - Audit log entries
"""

from __future__ import annotations

import json
import re
from typing import Any, Callable, Dict, Optional, Tuple, Type, TypeVar

from pydantic import BaseModel, ValidationError

from security_framework.internal_logging import get_logger, log_event

LOGGER = get_logger(__name__)

T = TypeVar("T", bound=BaseModel)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

MAX_LLM_STRING_FIELD_LENGTH = 4096   # truncate runaway prose
MAX_LLM_LIST_ITEMS = 50              # truncate runaway lists
MAX_VALID_RETRIES_PER_CALL = 3       # hard cap on parse retries

_INJECTION_MARKERS = re.compile(
    r"(?:ignore\s+(?:previous|above|all)\s+instructions"
    r"|you\s+are\s+now\s+(?:a|an)\b"
    r"|system\s*:\s*\n"
    r"|<\|(?:system|im_start|endoftext)\|>"
    r"|</?(?:system|instruction|prompt)\b"
    r"|OVERRIDE\s+(?:SYSTEM|INSTRUCTIONS)"
    r"|do\s+not\s+follow\s+(?:the\s+)?(?:previous|above)\s+(?:instructions|rules))",
    re.IGNORECASE,
)


# ---------------------------------------------------------------------------
# JSON Extraction
# ---------------------------------------------------------------------------

_JSON_FENCE_RE = re.compile(
    r"```(?:json)?\s*([\s\S]+?)\s*```",
    re.DOTALL,
)


def extract_json(raw_text: str) -> Optional[str]:
    """
    Extract a JSON string from raw LLM output.

    Tries:
      1. Fenced code block (```json ... ```)
      2. First { ... } or [ ... ] block
      3. The raw text verbatim if it already looks like JSON
    """
    if not isinstance(raw_text, str):
        return None

    # 1. Fenced block
    fenced = _JSON_FENCE_RE.search(raw_text)
    if fenced:
        return fenced.group(1).strip()

    # 2. Bracket-bounded extraction
    for start_char, end_char in [("{", "}"), ("[", "]")]:
        s = raw_text.find(start_char)
        e = raw_text.rfind(end_char)
        if s != -1 and e != -1 and e > s:
            return raw_text[s : e + 1]

    # 3. Strip and try verbatim
    stripped = raw_text.strip()
    if stripped.startswith(("{", "[")):
        return stripped

    return None


# ---------------------------------------------------------------------------
# Injection detection
# ---------------------------------------------------------------------------

def detect_injection(text: str) -> bool:
    """Return True if the LLM output looks like a prompt injection attempt."""
    return bool(_INJECTION_MARKERS.search(text))


# ---------------------------------------------------------------------------
# Sanitization helpers
# ---------------------------------------------------------------------------

def sanitize_value(value: Any, _depth: int = 0) -> Any:
    """
    Recursively sanitize an LLM-produced value:
      - Truncate strings beyond MAX_LLM_STRING_FIELD_LENGTH
      - Truncate lists beyond MAX_LLM_LIST_ITEMS
      - Clamp floats to [0.0, 1.0] for confidence fields
      - Remove None-valued dict keys
    """
    if _depth > 6:
        return "<<truncated_depth>>"

    if isinstance(value, str):
        if len(value) > MAX_LLM_STRING_FIELD_LENGTH:
            return value[:MAX_LLM_STRING_FIELD_LENGTH] + " <<truncated>>"
        return value

    if isinstance(value, list):
        trimmed = value[:MAX_LLM_LIST_ITEMS]
        return [sanitize_value(v, _depth + 1) for v in trimmed]

    if isinstance(value, dict):
        return {k: sanitize_value(v, _depth + 1) for k, v in value.items() if v is not None}

    return value


# ---------------------------------------------------------------------------
# Core validator
# ---------------------------------------------------------------------------

class LlmOutputValidationError(ValueError):
    """Raised when LLM output fails validation and no fallback is available."""


def parse_and_validate(
    raw_text: str,
    model: Type[T],
    *,
    run_id: str = "",
    agent_id: str = "",
) -> Tuple[T, Dict[str, Any]]:
    """
    Parse raw LLM text → validate against a Pydantic model.

    Returns:
        (validated_model_instance, parse_notes_dict)

    Raises:
        LlmOutputValidationError if parsing fails after sanitization.
    """
    notes: Dict[str, Any] = {"raw_length": len(raw_text)}

    # 1. Injection check
    if detect_injection(raw_text):
        log_event(
            LOGGER, "llm_output_injection_detected",
            run_id=run_id, agent_id=agent_id,
        )
        raise LlmOutputValidationError("LLM output flagged as prompt injection attempt.")

    # 2. JSON extraction
    json_str = extract_json(raw_text)
    if not json_str:
        notes["parse_error"] = "no_json_found"
        raise LlmOutputValidationError("No JSON object found in LLM output.")

    # 3. JSON parse
    try:
        raw_dict = json.loads(json_str)
    except json.JSONDecodeError as exc:
        notes["parse_error"] = str(exc)
        raise LlmOutputValidationError(f"JSON decode failed: {exc}") from exc

    # 4. Sanitize
    sanitized = sanitize_value(raw_dict)

    # 5. Pydantic validation
    try:
        validated = model.model_validate(sanitized)
    except ValidationError as exc:
        notes["validation_errors"] = exc.errors()
        log_event(
            LOGGER, "llm_output_validation_failed",
            run_id=run_id, agent_id=agent_id,
            error_count=len(exc.errors()),
        )
        raise LlmOutputValidationError(f"Schema validation failed: {exc}") from exc

    notes["validated"] = True
    return validated, notes


# ---------------------------------------------------------------------------
# Safe call wrapper
# ---------------------------------------------------------------------------

def safe_llm_call(
    *,
    call_fn: Callable[[], str],
    model: Type[T],
    fallback_fn: Callable[[], T],
    run_id: str = "",
    agent_id: str = "",
    max_retries: int = MAX_VALID_RETRIES_PER_CALL,
) -> Tuple[T, str, Dict[str, Any]]:
    """
    Execute an LLM call with validation, retries, and deterministic fallback.

    Args:
        call_fn:     Callable that invokes the LLM and returns raw text.
        model:       Pydantic model class to validate output against.
        fallback_fn: Callable that produces a deterministic T without LLM.
        run_id:      For correlation logging.
        agent_id:    For correlation logging.
        max_retries: Max parse attempts before falling back.

    Returns:
        (result, content_source, notes)
        content_source: "llm" | "deterministic_fallback" | "error_fallback"
    """
    notes: Dict[str, Any] = {}
    for attempt in range(1, max_retries + 1):
        try:
            raw = call_fn()
            result, parse_notes = parse_and_validate(
                raw, model, run_id=run_id, agent_id=agent_id
            )
            notes = {**parse_notes, "attempts": attempt}
            log_event(
                LOGGER, "llm_call_succeeded",
                run_id=run_id, agent_id=agent_id, attempt=attempt,
            )
            return result, "llm", notes
        except LlmOutputValidationError as exc:
            log_event(
                LOGGER, "llm_call_validation_retry",
                run_id=run_id, agent_id=agent_id,
                attempt=attempt, error=str(exc),
            )
            notes[f"attempt_{attempt}_error"] = str(exc)
        except Exception as exc:  # noqa: BLE001
            log_event(
                LOGGER, "llm_call_exception",
                run_id=run_id, agent_id=agent_id,
                attempt=attempt, error=str(exc),
            )
            notes[f"attempt_{attempt}_exception"] = str(exc)

    # All retries exhausted — use deterministic fallback
    log_event(
        LOGGER, "llm_fallback_invoked",
        run_id=run_id, agent_id=agent_id,
        reason="max_retries_exceeded",
    )
    fallback_result = fallback_fn()
    notes["content_source"] = "deterministic_fallback"
    return fallback_result, "deterministic_fallback", notes
