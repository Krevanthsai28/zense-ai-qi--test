"""Rule engine — loads, parses, and filters YAML accessibility rules."""
from __future__ import annotations

import yaml
from pathlib import Path
from typing import Any

from config.settings import RULES_DIR, SUPPORTED_STANDARDS, SUPPORTED_CATEGORIES


class Rule:
    """Single accessibility rule loaded from YAML."""

    __slots__ = (
        "id", "standard", "category", "subcategory", "title",
        "description", "severity", "testability", "automation_method",
        "priority", "platforms", "references",
    )

    def __init__(self, data: dict[str, Any]):
        self.id: str = data["id"]
        self.standard: str = data["standard"]
        self.category: str = data["category"]
        self.subcategory: str = data.get("subcategory", "")
        self.title: str = data["title"]
        self.description: str = data.get("description", "").strip()
        self.severity: str = data.get("severity", "moderate")
        self.testability: str = data.get("testability", "partial")
        self.automation_method: str = data.get("automation_method", "llm_assessment")
        self.priority: str = data.get("priority", "P2")
        self.platforms: list[str] = data.get("platforms", ["all"])
        self.references: list[str] = data.get("references", [])

    def to_dict(self) -> dict[str, Any]:
        return {slot: getattr(self, slot) for slot in self.__slots__}


class RuleEngine:
    """Loads all YAML rule files and provides filtering capabilities."""

    def __init__(self, rules_dir: Path | None = None):
        self._rules_dir = rules_dir or RULES_DIR
        self._rules: list[Rule] = []
        self._load_all()

    def _load_all(self) -> None:
        """Walk the rules/ directory and load all .yaml files."""
        if not self._rules_dir.exists():
            raise FileNotFoundError(f"Rules directory not found: {self._rules_dir}")

        for yaml_path in sorted(self._rules_dir.rglob("*.yaml")):
            with open(yaml_path, "r", encoding="utf-8") as f:
                data = yaml.safe_load(f)
            if not data:
                continue
            if isinstance(data, list):
                for entry in data:
                    self._rules.append(Rule(entry))
            elif isinstance(data, dict):
                self._rules.append(Rule(data))

    @property
    def total(self) -> int:
        return len(self._rules)

    def all_rules(self) -> list[Rule]:
        return list(self._rules)

    def filter(
        self,
        standards: list[str] | None = None,
        categories: list[str] | None = None,
        platforms: list[str] | None = None,
        severities: list[str] | None = None,
        testability: list[str] | None = None,
    ) -> list[Rule]:
        """Return rules matching ALL supplied filter criteria."""
        result = self._rules

        if standards:
            std_set = {s.upper() for s in standards}
            result = [r for r in result if r.standard.upper() in std_set]

        if categories:
            cat_set = {c.lower() for c in categories}
            result = [r for r in result if r.category.lower() in cat_set]

        if platforms:
            plat_set = {p.lower() for p in platforms}
            result = [r for r in result if "all" in r.platforms or
                      any(p.lower() in plat_set for p in r.platforms)]

        if severities:
            sev_set = {s.lower() for s in severities}
            result = [r for r in result if r.severity.lower() in sev_set]

        if testability:
            test_set = {t.lower() for t in testability}
            result = [r for r in result if r.testability.lower() in test_set]

        return result

    def get_by_id(self, rule_id: str) -> Rule | None:
        for r in self._rules:
            if r.id == rule_id:
                return r
        return None

    def get_standards_summary(self) -> dict[str, int]:
        """Return {standard: rule_count}."""
        counts: dict[str, int] = {}
        for r in self._rules:
            counts[r.standard] = counts.get(r.standard, 0) + 1
        return counts

    def get_categories_summary(self) -> dict[str, int]:
        counts: dict[str, int] = {}
        for r in self._rules:
            counts[r.category] = counts.get(r.category, 0) + 1
        return counts
