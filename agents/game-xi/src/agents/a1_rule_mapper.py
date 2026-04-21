"""A1 — Rule Mapper: loads filtered rules based on request parameters."""
from __future__ import annotations

from typing import Any

from src.agents.base import AgentBase
from src.engines.rule_engine import RuleEngine


class A1RuleMapper(AgentBase):
    """Load the rule engine and filter rules per the request config."""

    def __init__(self, rule_engine: RuleEngine, **kwargs: Any):
        super().__init__("A1 — Rule Mapper", **kwargs)
        self._engine = rule_engine

    def execute(self, state: dict[str, Any]) -> dict[str, Any]:
        self.emit_progress("Mapping accessibility rules…", 15, "Loading rule library")

        request_data = state.get("request", {})
        standards = request_data.get("enabled_standards", ["XAG", "GAG", "ESA"])
        categories = request_data.get("enabled_categories",
                                      ["visual", "audio", "motor", "cognitive"])
        platforms = state.get("platforms", ["pc"])

        active_rules = self._engine.filter(
            standards=standards,
            categories=categories,
            platforms=platforms,
        )

        # Group rules by standard and category for downstream agents
        rules_by_standard: dict[str, list[dict]] = {}
        rules_by_category: dict[str, list[dict]] = {}
        for rule in active_rules:
            rules_by_standard.setdefault(rule.standard, []).append(rule.to_dict())
            rules_by_category.setdefault(rule.category, []).append(rule.to_dict())

        self.emit_progress("Mapping accessibility rules…", 20,
                           f"{len(active_rules)} rules loaded across "
                           f"{len(rules_by_standard)} standard(s)")

        return {
            "active_rules": [r.to_dict() for r in active_rules],
            "active_rule_count": len(active_rules),
            "rules_by_standard": rules_by_standard,
            "rules_by_category": rules_by_category,
            "enabled_standards": standards,
            "enabled_categories": categories,
        }
