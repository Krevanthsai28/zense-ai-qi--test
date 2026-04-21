"""A6 — Automation Classifier: tag each rule and finding by automation level."""
from __future__ import annotations

from typing import Any

from src.agents.base import AgentBase
from config.settings import AUTOMATABLE_METHODS, PARTIAL_METHODS, MANUAL_METHODS


class A6AutomationClassifier(AgentBase):
    """Classify every active rule's automation feasibility level."""

    def __init__(self, **kwargs: Any):
        super().__init__("A6 — Automation Classifier", **kwargs)

    def execute(self, state: dict[str, Any]) -> dict[str, Any]:
        self.emit_progress("Classifying automation feasibility…", 80,
                           "Tagging rules")

        active_rules = state.get("active_rules", [])

        fully_automatable: list[str] = []
        partially_automatable: list[str] = []
        manual_only: list[str] = []

        for rule in active_rules:
            method = rule.get("automation_method", "human_required")
            rule_id = rule["id"]

            if method in AUTOMATABLE_METHODS:
                fully_automatable.append(rule_id)
            elif method in PARTIAL_METHODS:
                partially_automatable.append(rule_id)
            else:
                manual_only.append(rule_id)

        summary = {
            "fully_automatable": len(fully_automatable),
            "partially_automatable": len(partially_automatable),
            "manual_only": len(manual_only),
            "total": len(active_rules),
        }

        self.emit_progress("Classifying automation feasibility…", 85,
                           f"{summary['fully_automatable']} auto, "
                           f"{summary['partially_automatable']} partial, "
                           f"{summary['manual_only']} manual")

        return {
            "automation_classification": {
                "fully_automatable": fully_automatable,
                "partially_automatable": partially_automatable,
                "manual_only": manual_only,
                "summary": summary,
            },
        }
