"""
Layer 2 — Gap Analyzer
Validates extraction completeness across all categories.
Produces a gap report showing what was found, what is partial, and what is missing.
This report feeds into Layer 3b (Assumption Management Engine) in the full pipeline.
"""
from __future__ import annotations

import json
import os
from typing import Any, Dict, Optional
from config.settings import OUTPUT_DIR, EXTRACTION_CATEGORIES


# Minimum expected items per category to consider it "complete"
MINIMUM_EXPECTED = {
    "user_roles": 1,
    "journeys": 1,
    "transactions": 3,
    "dependencies": 1,
    "volumetrics": 2,
    "nfrs": 2,
    "assumptions": 1,
}

# Required fields per category (what downstream layers need)
REQUIRED_FIELDS = {
    "user_roles": ["name", "description"],
    "journeys": ["name", "steps"],
    "transactions": ["name", "type"],
    "dependencies": ["name", "purpose"],
    "volumetrics": ["metric", "value"],
    "nfrs": ["requirement", "target"],
    "assumptions": ["assumption", "source"],
}


def _count_items(data: Any) -> int:
    """Count extracted items from various data shapes."""
    if isinstance(data, list):
        return len(data)
    elif isinstance(data, dict):
        if data.get("parse_error"):
            return 0
        # Could be a dict of lists or a single object
        for v in data.values():
            if isinstance(v, list):
                return len(v)
        return 1 if data else 0
    return 0


def _assess_quality(result: Dict) -> str:
    """Assess extraction quality for a single category."""
    status = result.get("status", "UNKNOWN")
    if status == "NO_DATA":
        return "RED"

    data = result.get("data", [])
    item_count = _count_items(data)
    category = result.get("category", "")
    min_expected = MINIMUM_EXPECTED.get(category, 1)
    relevance = result.get("avg_relevance", 0)

    if item_count == 0:
        return "RED"
    elif item_count < min_expected or relevance < 0.3:
        return "AMBER"
    else:
        return "GREEN"


def _recommend_action(quality: str, category: str) -> str:
    """Recommend next action based on gap quality."""
    if quality == "GREEN":
        return "Pass to structured output. Data sufficient for downstream processing."
    elif quality == "AMBER":
        return (
            f"Partial data found for {category}. "
            f"Flag for manual review. Apply benchmark defaults for missing values. "
            f"Route to Assumption Management Engine with provenance marked as 'partial extraction'."
        )
    else:  # RED
        return (
            f"No usable data found for {category}. "
            f"Route to Assumption Management Engine. "
            f"Apply benchmark defaults (labelled). Flag as mandatory user input required."
        )


def analyze_gaps(extraction_results: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
    """
    Run completeness validation across all extraction categories.

    Returns a gap report with status per category and recommended actions.
    This report is the critical handoff to the Assumption Management Engine.
    """
    gap_report = {
        "summary": {
            "total_categories": len(EXTRACTION_CATEGORIES),
            "green": 0,
            "amber": 0,
            "red": 0,
            "overall_completeness": "UNKNOWN",
        },
        "categories": {},
    }

    for category in EXTRACTION_CATEGORIES:
        result = extraction_results.get(category, {"status": "NOT_RUN", "data": []})

        quality = _assess_quality(result)
        item_count = _count_items(result.get("data", []))

        gap_report["categories"][category] = {
            "quality": quality,
            "items_extracted": item_count,
            "minimum_expected": MINIMUM_EXPECTED.get(category, 1),
            "chunks_retrieved": result.get("chunks_retrieved", 0),
            "avg_relevance": result.get("avg_relevance", 0),
            "source_sections": result.get("source_sections", []),
            "action": _recommend_action(quality, category),
        }

        # Update summary counts
        gap_report["summary"][quality.lower()] = gap_report["summary"].get(quality.lower(), 0) + 1

    # Determine overall completeness
    green = gap_report["summary"]["green"]
    amber = gap_report["summary"]["amber"]
    red = gap_report["summary"]["red"]
    total = gap_report["summary"]["total_categories"]

    if red == 0 and amber == 0:
        gap_report["summary"]["overall_completeness"] = "COMPLETE"
    elif red == 0:
        gap_report["summary"]["overall_completeness"] = "PARTIAL — review AMBER categories"
    elif red <= 2:
        gap_report["summary"]["overall_completeness"] = "GAPS FOUND — benchmark defaults needed for RED categories"
    else:
        gap_report["summary"]["overall_completeness"] = "INSUFFICIENT — BRD lacks critical information, user input required"

    gap_report["summary"]["completeness_score"] = round(
        (green * 1.0 + amber * 0.5 + red * 0.0) / max(total, 1) * 100, 1
    )

    return gap_report


def save_gap_report(gap_report: Dict[str, Any], output_dir: Optional[str] = None) -> str:
    """Save gap report to output directory."""
    _out = output_dir or OUTPUT_DIR
    os.makedirs(_out, exist_ok=True)
    filepath = os.path.join(_out, "gap_analysis.json")
    with open(filepath, "w", encoding="utf-8") as f:
        json.dump(gap_report, f, indent=2, ensure_ascii=False)
    return filepath
