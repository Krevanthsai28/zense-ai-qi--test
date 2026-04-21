"""Baseline Adapter — loads evaluation frameworks from baseline.ts.

This module dynamically reads the TypeScript baseline file and extracts
structured evaluation definitions (INVEST, CLEAR+SMART, WHO/WHAT/WHY/WORTH,
USQS Enterprise). baseline.ts is the SINGLE SOURCE OF TRUTH for these
frameworks — nothing is duplicated here.

Public API:
    get_baseline_path()         → str
    load_evaluation_frameworks() → dict
    get_invest_criteria()       → list[str]
    get_clear_smart_criteria()  → list[str]
    get_who_what_why_criteria() → list[str]
    get_usqs_criteria()         → dict
    get_usqs_score_labels()     → dict
"""

import os
import re
import logging
from typing import Optional

logger = logging.getLogger(__name__)

# Resolve baseline.ts path relative to the deepspeci root (two levels up from agents/)
_DEEPSPECI_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_BASELINE_FILENAME = "baseline.ts"

# Module-level cache
_cached_frameworks: Optional[dict] = None


def get_baseline_path() -> str:
    """Return the absolute path to baseline.ts. Never hardcoded externally."""
    return os.path.join(_DEEPSPECI_ROOT, _BASELINE_FILENAME)


def _read_baseline_file() -> str:
    """Read baseline.ts content. Raises FileNotFoundError if missing."""
    path = get_baseline_path()
    if not os.path.isfile(path):
        raise FileNotFoundError(f"Baseline file not found: {path}")
    with open(path, "r", encoding="utf-8") as f:
        return f.read()


def _parse_invest_criteria(content: str) -> list:
    """Extract INVEST criteria from the golden_checklist definition."""
    # Match: criteria: ["Independent", "Negotiable", ...]
    match = re.search(
        r'golden_checklist:\s*\{[^}]*criteria:\s*\[([^\]]+)\]',
        content, re.DOTALL
    )
    if not match:
        logger.warning("[BaselineAdapter] Could not parse INVEST criteria from baseline.ts")
        return ["Independent", "Negotiable", "Valuable", "Estimable", "Small", "Testable"]
    raw = match.group(1)
    return [s.strip().strip('"').strip("'") for s in raw.split(",") if s.strip()]


def _parse_clear_smart_criteria(content: str) -> list:
    """Extract CLEAR+SMART criteria."""
    match = re.search(
        r'clear_smart:\s*\{[^}]*criteria:\s*\[([^\]]+)\]',
        content, re.DOTALL
    )
    if not match:
        logger.warning("[BaselineAdapter] Could not parse CLEAR+SMART criteria from baseline.ts")
        return ["Concise", "Language", "Estimable", "Achievable", "Relevant"]
    raw = match.group(1)
    return [s.strip().strip('"').strip("'") for s in raw.split(",") if s.strip()]


def _parse_who_what_why_criteria(content: str) -> list:
    """Extract WHO/WHAT/WHY/WORTH criteria."""
    match = re.search(
        r'who_what_why_worth:\s*\{[^}]*criteria:\s*\[([^\]]+)\]',
        content, re.DOTALL
    )
    if not match:
        logger.warning("[BaselineAdapter] Could not parse WHO/WHAT/WHY/WORTH criteria from baseline.ts")
        return [
            "WHO (Clear persona)",
            "WHAT (Specific functionality)",
            "WHY (Business justification)",
            "WORTH (Value proposition)",
        ]
    raw = match.group(1)
    return [s.strip().strip('"').strip("'") for s in raw.split(",") if s.strip()]


def _parse_usqs_criteria(content: str) -> dict:
    """Extract USQS Enterprise criteria and score labels."""
    criteria_match = re.search(
        r'usqs_enterprise:\s*\{[^}]*criteria:\s*\[([^\]]+)\]',
        content, re.DOTALL
    )
    criteria = ["Value", "Clarity", "Feasibility", "Testability", "Alignment"]
    if criteria_match:
        raw = criteria_match.group(1)
        criteria = [s.strip().strip('"').strip("'") for s in raw.split(",") if s.strip()]

    # Parse score interpretation labels
    labels = {
        "26-30": "Gold - Sprint Ready",
        "21-25": "Silver - Minor Refinement Needed",
        "16-20": "Bronze - Significant Work Required",
        "0-15": "Red - Complete Rewrite Required",
    }
    label_matches = re.findall(
        r'"(\d+-\d+)":\s*"([^"]+)"',
        content
    )
    if label_matches:
        labels = {k: v for k, v in label_matches}

    return {
        "criteria": criteria,
        "max_score_per_criterion": 6,
        "total_max": 30,
        "score_labels": labels,
    }


def load_evaluation_frameworks() -> dict:
    """Load all evaluation frameworks from baseline.ts.

    Returns a structured dict with all four frameworks extracted
    from the single source of truth.
    """
    global _cached_frameworks
    if _cached_frameworks is not None:
        return _cached_frameworks

    try:
        content = _read_baseline_file()
    except FileNotFoundError as e:
        logger.error("[BaselineAdapter] %s", e)
        # Return sensible defaults so pipeline doesn't crash
        _cached_frameworks = _fallback_frameworks()
        return _cached_frameworks

    _cached_frameworks = {
        "invest": {
            "name": "Golden Checklist (INVEST)",
            "criteria": _parse_invest_criteria(content),
            "scoring": "Pass / Warning / Fail with detailed reasoning",
        },
        "clear_smart": {
            "name": "CLEAR + SMART Criteria",
            "criteria": _parse_clear_smart_criteria(content),
            "scoring": "Pass / Warning / Fail with contextual business reasoning",
        },
        "who_what_why_worth": {
            "name": "WHO/WHAT/WHY/WORTH Framework",
            "criteria": _parse_who_what_why_criteria(content),
            "scoring": "Each element must be explicitly identified and evaluated",
        },
        "usqs_enterprise": _parse_usqs_criteria(content),
    }

    logger.info("[BaselineAdapter] Loaded %d frameworks from %s",
                len(_cached_frameworks), get_baseline_path())
    return _cached_frameworks


def _fallback_frameworks() -> dict:
    """Hardcoded fallback if baseline.ts is missing. Should never be needed."""
    return {
        "invest": {
            "name": "Golden Checklist (INVEST)",
            "criteria": ["Independent", "Negotiable", "Valuable", "Estimable", "Small", "Testable"],
            "scoring": "Pass / Warning / Fail",
        },
        "clear_smart": {
            "name": "CLEAR + SMART Criteria",
            "criteria": ["Concise", "Language", "Estimable", "Achievable", "Relevant"],
            "scoring": "Pass / Warning / Fail",
        },
        "who_what_why_worth": {
            "name": "WHO/WHAT/WHY/WORTH Framework",
            "criteria": ["WHO (Clear persona)", "WHAT (Specific functionality)",
                         "WHY (Business justification)", "WORTH (Value proposition)"],
            "scoring": "Each element explicitly evaluated",
        },
        "usqs_enterprise": {
            "criteria": ["Value", "Clarity", "Feasibility", "Testability", "Alignment"],
            "max_score_per_criterion": 6,
            "total_max": 30,
            "score_labels": {
                "26-30": "Gold - Sprint Ready",
                "21-25": "Silver - Minor Refinement Needed",
                "16-20": "Bronze - Significant Work Required",
                "0-15": "Red - Complete Rewrite Required",
            },
        },
    }


def reload():
    """Force re-read of baseline.ts (useful after edits or in tests)."""
    global _cached_frameworks
    _cached_frameworks = None
    return load_evaluation_frameworks()


# ── Convenience getters ──────────────────────────────────────────

def get_invest_criteria() -> list:
    """Return INVEST criteria list: ['Independent', 'Negotiable', ...]"""
    return load_evaluation_frameworks()["invest"]["criteria"]


def get_clear_smart_criteria() -> list:
    """Return CLEAR+SMART criteria list."""
    return load_evaluation_frameworks()["clear_smart"]["criteria"]


def get_who_what_why_criteria() -> list:
    """Return WHO/WHAT/WHY/WORTH criteria list."""
    return load_evaluation_frameworks()["who_what_why_worth"]["criteria"]


def get_usqs_criteria() -> dict:
    """Return USQS enterprise config with criteria, max scores, and labels."""
    return load_evaluation_frameworks()["usqs_enterprise"]


def get_usqs_score_labels() -> dict:
    """Return USQS score-to-label mapping."""
    return get_usqs_criteria()["score_labels"]
