"""A4 — Runtime Analyzer: extensible hooks for CV, audio, and log analysis."""
from __future__ import annotations

from typing import Any

from src.agents.base import AgentBase


class A4RuntimeAnalyzer(AgentBase):
    """Analyze runtime signals — screenshots, audio cues, logs.

    Phase 1: stub implementations that report "requires_human_review".
    Phase 3: real CV/audio hooks will be plugged in here.
    """

    def __init__(self, **kwargs: Any):
        super().__init__("A4 — Runtime Analyzer", **kwargs)

    def execute(self, state: dict[str, Any]) -> dict[str, Any]:
        self.emit_progress("Analyzing runtime signals…", 60, "Checking available signals")

        screenshots = state.get("screenshots", [])
        runtime_logs = state.get("runtime_logs", "")
        active_rules = state.get("active_rules", [])

        runtime_findings: list[dict[str, Any]] = []

        # Identify rules that need runtime validation
        runtime_rules = [
            r for r in active_rules
            if r["automation_method"] in ("cv_analysis", "log_analysis", "audio_analysis")
        ]

        # Screenshot analysis stubs
        if screenshots:
            for rule in runtime_rules:
                if rule["automation_method"] == "cv_analysis":
                    runtime_findings.append({
                        "rule_id": rule["id"],
                        "source": "screenshot",
                        "status": "stub",
                        "confidence": 0.0,
                        "requires_human": True,
                        "note": f"CV analysis stub for: {rule['title']}. "
                                f"{len(screenshots)} screenshot(s) available for review.",
                    })

        # Log analysis stubs
        if runtime_logs:
            for rule in runtime_rules:
                if rule["automation_method"] == "log_analysis":
                    runtime_findings.append({
                        "rule_id": rule["id"],
                        "source": "runtime_log",
                        "status": "stub",
                        "confidence": 0.0,
                        "requires_human": True,
                        "note": f"Log analysis stub for: {rule['title']}. "
                                f"Log data provided ({len(runtime_logs)} chars).",
                    })

        # Audio analysis stubs (no input format yet)
        for rule in runtime_rules:
            if rule["automation_method"] == "audio_analysis":
                runtime_findings.append({
                    "rule_id": rule["id"],
                    "source": "audio",
                    "status": "stub",
                    "confidence": 0.0,
                    "requires_human": True,
                    "note": f"Audio analysis stub for: {rule['title']}. "
                            "No audio input processing implemented yet.",
                })

        self.emit_progress("Analyzing runtime signals…", 65,
                           f"{len(runtime_findings)} runtime finding(s) "
                           f"({len(screenshots)} screenshots, "
                           f"{'logs present' if runtime_logs else 'no logs'})")

        return {
            "runtime_findings": runtime_findings,
            "runtime_rules_count": len(runtime_rules),
            "screenshots_count": len(screenshots),
            "has_runtime_logs": bool(runtime_logs),
        }
