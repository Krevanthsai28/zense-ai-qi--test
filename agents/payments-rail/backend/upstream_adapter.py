"""Shape adapters between DeepSpeci / CaseGeni and the Payments Rail
internal representation.

Pure functions only — no I/O.
"""
from __future__ import annotations

import re
from typing import Any


# ─── DeepSpeci ────────────────────────────────────────────────────────────────


def deepspeci_stories_to_text(stories: list[dict[str, Any]]) -> str:
    """Format DeepSpeci user stories as a plain-text block suitable for
    feeding into CaseGeni's ``text`` input.
    """
    if not stories:
        return ""
    parts: list[str] = []
    for s in stories:
        title = s.get("title") or s.get("story_id") or "Story"
        description = s.get("description") or ""
        criteria = s.get("acceptance_criteria") or []
        block = [f"### {title}"]
        if description:
            block.append(description.strip())
        if criteria:
            block.append("\nAcceptance Criteria:")
            for c in criteria:
                block.append(f"- {c}")
        parts.append("\n".join(block))
    return "\n\n".join(parts)


_ROLE_RE = re.compile(r"as\s+an?\s+([^,\.]+?)(?:,|\.|$)", re.IGNORECASE)
_WANT_RE = re.compile(r"i\s+want\s+(?:to\s+)?([^,\.]+?)(?:,|\.|$)", re.IGNORECASE)
_SO_RE = re.compile(r"so\s+that\s+([^\.]+?)(?:\.|$)", re.IGNORECASE)


def deepspeci_story_to_payments_rail(story: dict[str, Any]) -> dict[str, Any]:
    """Convert a DeepSpeci ``user_stories[]`` item to the Payments Rail
    ``user_story`` shape.

    DeepSpeci's ``description`` is typically an "As a X, I want Y, So that Z"
    sentence — we parse it back into structured fields. If parsing fails we
    fall back to sensible defaults.
    """
    raw_desc = (story.get("description") or "").strip()
    role = _match(_ROLE_RE, raw_desc) or "Retail banking customer"
    want = _match(_WANT_RE, raw_desc) or raw_desc or "to execute the payment flow"
    so = _match(_SO_RE, raw_desc) or "the obligation is settled while remaining compliant"
    return {
        "id": story.get("story_id") or "PR-US-001",
        "title": story.get("title") or "Payment flow",
        "as_a": role.strip(),
        "i_want": want.strip(),
        "so_that": so.strip(),
        "acceptance_criteria": list(story.get("acceptance_criteria") or []),
    }


def _match(pattern: re.Pattern[str], text: str) -> str | None:
    if not text:
        return None
    m = pattern.search(text)
    return m.group(1).strip() if m else None


# ─── CaseGeni ─────────────────────────────────────────────────────────────────


# CaseGeni scenario_type → Payments Rail category
_SCENARIO_TYPE_MAP: dict[str, str] = {
    "Positive": "happy_path",
    "Negative": "negative",
    "Edge Case": "boundary",
    "Exception Handling": "negative",
    "Security": "regulatory",
    "Compatibility": "operational",
    "Performance": "operational",
}


def map_scenario_type(t: str) -> str:
    return _SCENARIO_TYPE_MAP.get(t or "", "happy_path")


_GIVEN_PREFIX = re.compile(r"^\s*given\b[:\s\-]*", re.IGNORECASE)
_WHEN_PREFIX = re.compile(r"^\s*when\b[:\s\-]*", re.IGNORECASE)
_THEN_PREFIX = re.compile(r"^\s*then\b[:\s\-]*", re.IGNORECASE)


def extract_gwt_from_steps(
    steps: list[str],
    preconditions: list[str] | None,
    expected_result: str,
) -> tuple[str, str, str]:
    """Best-effort Given/When/Then extraction from CaseGeni's numbered
    ``steps``. CaseGeni tends to emit either explicit ``Given/When/Then``
    prefixes or a numbered procedural list.

    Returns (given, when, then) strings, each non-empty.
    """
    given_parts: list[str] = []
    when_parts: list[str] = []
    then_parts: list[str] = []

    has_prefix = False
    for step in steps or []:
        s = step.strip()
        if not s:
            continue
        if _GIVEN_PREFIX.match(s):
            given_parts.append(_GIVEN_PREFIX.sub("", s).strip())
            has_prefix = True
        elif _WHEN_PREFIX.match(s):
            when_parts.append(_WHEN_PREFIX.sub("", s).strip())
            has_prefix = True
        elif _THEN_PREFIX.match(s):
            then_parts.append(_THEN_PREFIX.sub("", s).strip())
            has_prefix = True
        else:
            when_parts.append(s)

    if not has_prefix:
        # No explicit GWT prefixes — treat preconditions as Given and steps
        # as When.
        given_parts = [p.strip() for p in (preconditions or []) if p and p.strip()]
        when_parts = [s.strip() for s in (steps or []) if s and s.strip()]

    given = "; ".join(given_parts) or "the user is authenticated and on the payment screen"
    when = "; ".join(when_parts) or "the user submits the payment"
    then = "; ".join(then_parts) or (expected_result or "").strip() or \
        "the payment is processed and a confirmation is displayed"
    return given, when, then


def casegeni_tc_to_scenario(
    tc: dict[str, Any],
    context: dict[str, list[str]],
    fallback_rail: str,
    fallback_region: str,
    sequence: int,
) -> dict[str, Any]:
    """Convert a CaseGeni ``test_case`` to a Payments Rail scenario skeleton.

    The result is fed through the LLM enrichment step and guardrails just
    like rule-driven skeletons, so we only need to produce the shared
    skeleton shape (no rule references).
    """
    scenario_id = f"PR-CG-{sequence:03d}"
    category = map_scenario_type(tc.get("scenario_type") or "")
    given, when, then = extract_gwt_from_steps(
        tc.get("steps") or [],
        tc.get("preconditions"),
        tc.get("expected_result") or "",
    )
    rails = context.get("rails") or []
    regions = context.get("regions") or []
    rail = rails[0] if rails else fallback_rail
    region = regions[0] if regions else fallback_region
    title = tc.get("title") or f"Test case {tc.get('test_case_id') or scenario_id}"
    tags = list(tc.get("tags") or [])
    if rail and rail not in tags:
        tags.insert(0, rail)
    if region and region not in tags:
        tags.append(region)

    return {
        "scenario_id": scenario_id,
        "title": title,
        "category": category,
        "rail": rail,
        "region": region,
        "tags": tags,
        "given": given,
        "when": when,
        "then": then,
        "rule_references": [],
        "citations": [],
        "source_basis": ["CaseGeni"],
        "upstream_story_id": tc.get("story_id"),
        "upstream_test_case_id": tc.get("test_case_id"),
        "casegeni_priority": tc.get("priority"),
        "casegeni_scenario_type": tc.get("scenario_type"),
    }


def casegeni_test_cases_to_scenarios(
    test_cases: list[dict[str, Any]],
    context: dict[str, list[str]],
    fallback_rail: str = "EFT",
    fallback_region: str = "SA",
) -> list[dict[str, Any]]:
    """Bulk convert all CaseGeni test cases to Payments Rail scenarios."""
    return [
        casegeni_tc_to_scenario(tc, context, fallback_rail, fallback_region, idx + 1)
        for idx, tc in enumerate(test_cases or [])
    ]


# ─── Utility helpers ─────────────────────────────────────────────────────────


def pick_primary_story(stories: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Return the first DeepSpeci story converted to Payments Rail shape,
    or ``None`` if the list is empty.
    """
    if not stories:
        return None
    return deepspeci_story_to_payments_rail(stories[0])


def stories_for_chat_context(stories: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Trim DeepSpeci stories to the minimum fields needed by the chat
    refinement LLM prompt.
    """
    return [
        {
            "story_id": s.get("story_id"),
            "title": s.get("title"),
            "description": s.get("description"),
            "acceptance_criteria": list(s.get("acceptance_criteria") or [])[:6],
        }
        for s in stories or []
    ]
