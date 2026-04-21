"""A7 — Reporter: aggregates findings, computes accessibility status, builds final report."""
from __future__ import annotations

import logging
from typing import Any

from src.agents.base import AgentBase
from config.settings import (
    AI_REQUIRED, AI_ONLY_MODE,
    ACCESSIBILITY_STATUS_GOOD_THRESHOLD,
    ACCESSIBILITY_STATUS_MODERATE_THRESHOLD,
)

log = logging.getLogger("game-xi.a7_reporter")


class A7Reporter(AgentBase):
    """Aggregate all findings and compute accessibility status."""

    def __init__(self, **kwargs: Any):
        super().__init__("A7 — Reporter", **kwargs)

    @staticmethod
    def _compute_status(score: float) -> str:
        """Map overall score to an accessibility status label."""
        if score >= ACCESSIBILITY_STATUS_GOOD_THRESHOLD:
            return "good"
        if score >= ACCESSIBILITY_STATUS_MODERATE_THRESHOLD:
            return "moderate_risk"
        return "needs_attention"

    def execute(self, state: dict[str, Any]) -> dict[str, Any]:
        self.emit_progress("Generating report…", 90, "Aggregating findings")

        request_data = state.get("request", {})
        target_score = request_data.get("target_score", 70)

        violations = state.get("scored_violations", [])
        test_cases = state.get("test_cases", [])
        active_rules = state.get("active_rules", [])
        automation_cls = state.get("automation_classification", {})
        insufficient = state.get("insufficient_data", [])

        # Count violations by severity
        by_severity: dict[str, list[dict]] = {}
        for v in violations:
            sev = v.get("severity", "moderate")
            by_severity.setdefault(sev, []).append(v)

        # Count violations by priority
        by_priority: dict[str, list[dict]] = {}
        for v in violations:
            pri = v.get("priority", "P3")
            by_priority.setdefault(pri, []).append(v)

        # Standards coverage
        standards_coverage = self._compute_coverage(active_rules, violations)

        # Overall score: (rules_passed / total_rules) * 100
        total_rules = len(active_rules)
        violation_rule_ids = {v["rule_id"] for v in violations}
        rules_passed = total_rules - len(violation_rule_ids)
        overall_score = round((rules_passed / max(total_rules, 1)) * 100, 1)

        # Accessibility status (replaces CI gate)
        accessibility_status = self._compute_status(overall_score)

        # Generation mode
        gen_mode = state.get("generation_mode", "unknown")

        p0_count = len(by_priority.get("P0", []))

        log.info(
            "Report: score=%.1f status=%s violations=%d test_cases=%d insufficient=%d mode=%s ai_only=%s",
            overall_score, accessibility_status,
            len(violations), len(test_cases), len(insufficient), gen_mode, AI_ONLY_MODE,
        )

        self.emit_progress("Generating report…", 97,
                           f"Score: {overall_score}% — {accessibility_status.replace('_', ' ').title()}")

        return {
            "overall_score": overall_score,
            "accessibility_status": accessibility_status,
            "target_score": target_score,
            "violations": violations,
            "violations_by_severity": {k: len(v) for k, v in by_severity.items()},
            "violations_by_priority": {k: len(v) for k, v in by_priority.items()},
            "test_cases": test_cases,
            "test_case_count": len(test_cases),
            "standards_coverage": standards_coverage,
            "automation_classification": automation_cls,
            "summary": {
                "total_rules": total_rules,
                "rules_passed": rules_passed,
                "rules_violated": len(violation_rule_ids),
                "rules_insufficient_data": len(insufficient),
                "p0_violations": p0_count,
                "p1_violations": len(by_priority.get("P1", [])),
                "p2_violations": len(by_priority.get("P2", [])),
                "p3_violations": len(by_priority.get("P3", [])),
                "test_cases_generated": len(test_cases),
            },
            "input_confidence": state.get("input_confidence", 1.0),
            "ai_required": AI_REQUIRED,
            "ai_only_mode": AI_ONLY_MODE,
        }

    def _compute_coverage(self, rules: list[dict],
                          violations: list[dict]) -> dict[str, Any]:
        """Compute per-standard coverage percentages."""
        violation_ids = {v["rule_id"] for v in violations}
        coverage: dict[str, dict[str, Any]] = {}

        for rule in rules:
            std = rule["standard"]
            if std not in coverage:
                coverage[std] = {"total": 0, "tested": 0, "passed": 0}
            coverage[std]["total"] += 1
            coverage[std]["tested"] += 1
            if rule["id"] not in violation_ids:
                coverage[std]["passed"] += 1

        for std, data in coverage.items():
            data["pass_rate"] = round(
                (data["passed"] / max(data["total"], 1)) * 100, 1
            )

        return coverage
