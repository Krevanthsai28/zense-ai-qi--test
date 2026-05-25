"""
Historical Trend Service — tracks compliance scores and analysis results across runs.

Feature 6: Provides trend data for the dashboard showing compliance score evolution,
deviation counts, and component match rates over time.
"""
import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from app.core.paths import STORAGE_DIR, run_dir
logger = logging.getLogger(__name__)

TRENDS_FILE = STORAGE_DIR / "trends" / "trend_data.json"


def _ensure_trends_file() -> dict:
    """Load or initialize the trends data file."""
    TRENDS_FILE.parent.mkdir(parents=True, exist_ok=True)
    if TRENDS_FILE.exists():
        try:
            return json.loads(TRENDS_FILE.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            pass
    return {"entries": [], "pages": {}}


def _save_trends(data: dict) -> None:
    """Persist trends data to disk."""
    TRENDS_FILE.parent.mkdir(parents=True, exist_ok=True)
    TRENDS_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def record_analysis_result(run_id: str, analysis: dict, run_meta: Optional[dict] = None) -> None:
    """
    Record a completed AI analysis result for trend tracking.
    Called after run_full_analysis() completes.

    ``run_meta`` is an optional dict with keys: label, targetUrl, figmaFileKey, figmaNodeId.
    Passed by the caller so we don't need an async DB call here.
    """
    meta = run_meta or {}
    trends = _ensure_trends_file()

    entry = {
        "runId": run_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "label": meta.get("label", ""),
        "targetUrl": meta.get("targetUrl", ""),
        "figmaFileKey": meta.get("figmaFileKey", ""),
        "figmaNodeId": meta.get("figmaNodeId", ""),
    }

    # Extract scores from analysis
    compliance = analysis.get("compliance")
    if compliance:
        entry["complianceScore"] = compliance.get("overallScore", 0)
        entry["complianceGrade"] = compliance.get("grade", "—")
        categories = compliance.get("categories", [])
        entry["categoryScores"] = {
            cat.get("name", ""): cat.get("score", 0) for cat in categories
        }

    narration = analysis.get("narration")
    if narration:
        entry["deviationCount"] = narration.get("deviationCount", 0)
        entry["overallFidelity"] = narration.get("overallFidelity", 0)
        entry["severity"] = narration.get("severity", "unknown")

    components = analysis.get("components")
    if components:
        entry["componentScore"] = components.get("overallComponentScore", 0)
        entry["matchedComponents"] = components.get("matchedCount", 0)
        entry["totalComponents"] = components.get("totalComponents", 0)

    tokens = analysis.get("designTokens")
    if tokens and isinstance(tokens, dict):
        summary = tokens.get("summary", {})
        entry["tokenCoverage"] = summary.get("tokenCoverage", 0)
        entry["driftSeverity"] = summary.get("driftSeverity", "unknown")

    accessibility = analysis.get("accessibility")
    if accessibility:
        entry["accessibilityScore"] = accessibility.get("overallScore", 0)
        entry["accessibilityLevel"] = accessibility.get("level", "unknown")

    trends["entries"].append(entry)

    # Track per-page trends (by targetUrl + nodeId)
    page_key = f"{meta.get('targetUrl', '')}|{meta.get('figmaNodeId', '')}"
    if page_key not in trends["pages"]:
        trends["pages"][page_key] = {
            "targetUrl": meta.get("targetUrl", ""),
            "figmaNodeId": meta.get("figmaNodeId", ""),
            "label": meta.get("label", "") or meta.get("figmaFileKey", ""),
            "history": [],
        }

    trends["pages"][page_key]["history"].append({
        "runId": run_id,
        "timestamp": entry["timestamp"],
        "complianceScore": entry.get("complianceScore"),
        "overallFidelity": entry.get("overallFidelity"),
        "componentScore": entry.get("componentScore"),
        "accessibilityScore": entry.get("accessibilityScore"),
        "deviationCount": entry.get("deviationCount"),
    })

    _save_trends(trends)
    logger.info("Recorded trend entry for run %s (compliance=%s)", run_id, entry.get("complianceScore"))


def get_trends_overview() -> dict:
    """
    Get overall trend data for the dashboard.
    Returns summary stats and recent history.
    """
    trends = _ensure_trends_file()
    entries = trends.get("entries", [])
    pages = trends.get("pages", {})

    if not entries:
        return {
            "totalRuns": 0,
            "latestScore": None,
            "scoreHistory": [],
            "pages": [],
            "averageScores": {},
        }

    # Last 50 entries for the chart
    recent = entries[-50:]

    # Calculate averages
    scores = [e.get("complianceScore") for e in entries if e.get("complianceScore") is not None]
    fidelity = [e.get("overallFidelity") for e in entries if e.get("overallFidelity") is not None]
    a11y = [e.get("accessibilityScore") for e in entries if e.get("accessibilityScore") is not None]

    return {
        "totalRuns": len(entries),
        "latestScore": entries[-1].get("complianceScore") if entries else None,
        "latestGrade": entries[-1].get("complianceGrade") if entries else None,
        "scoreHistory": [
            {
                "runId": e.get("runId"),
                "timestamp": e.get("timestamp"),
                "complianceScore": e.get("complianceScore"),
                "overallFidelity": e.get("overallFidelity"),
                "componentScore": e.get("componentScore"),
                "accessibilityScore": e.get("accessibilityScore"),
                "deviationCount": e.get("deviationCount"),
                "label": e.get("label"),
            }
            for e in recent
        ],
        "pages": [
            {
                "pageKey": key,
                "targetUrl": page.get("targetUrl"),
                "label": page.get("label"),
                "runCount": len(page.get("history", [])),
                "latestScore": page["history"][-1].get("complianceScore") if page.get("history") else None,
                "trend": _calculate_trend(page.get("history", [])),
            }
            for key, page in pages.items()
        ],
        "averageScores": {
            "compliance": round(sum(scores) / len(scores), 1) if scores else None,
            "fidelity": round(sum(fidelity) / len(fidelity), 1) if fidelity else None,
            "accessibility": round(sum(a11y) / len(a11y), 1) if a11y else None,
        },
    }


def get_page_trend(target_url: str, node_id: str) -> dict:
    """Get trend history for a specific page."""
    trends = _ensure_trends_file()
    page_key = f"{target_url}|{node_id}"
    page = trends.get("pages", {}).get(page_key)

    if not page:
        return {"found": False, "history": []}

    return {
        "found": True,
        "targetUrl": page.get("targetUrl"),
        "label": page.get("label"),
        "history": page.get("history", []),
        "trend": _calculate_trend(page.get("history", [])),
    }


def _calculate_trend(history: list[dict]) -> str:
    """Calculate trend direction from history (improving/declining/stable)."""
    if len(history) < 2:
        return "insufficient_data"

    recent_scores = [
        h.get("complianceScore")
        for h in history[-5:]
        if h.get("complianceScore") is not None
    ]

    if len(recent_scores) < 2:
        return "insufficient_data"

    diff = recent_scores[-1] - recent_scores[0]
    if diff > 5:
        return "improving"
    elif diff < -5:
        return "declining"
    return "stable"
