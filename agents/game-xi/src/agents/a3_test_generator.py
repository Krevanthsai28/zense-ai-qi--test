"""A3 — Test Case Generator: AI-only, evidence-grounded test cases."""
from __future__ import annotations

import json
import logging
from typing import Any

from src.agents.base import AgentBase
from src.llm.client import LLMClient
from config.settings import AI_REQUIRED

log = logging.getLogger("game-xi.a3_test_generator")

_SYSTEM_PROMPT = """You are a senior game accessibility QA engineer.
Given accessibility violations found in a game and the game's actual
feature/config data, generate structured test cases.

## STRICT RULES:

1. **Evidence-grounded**: Every test case MUST reference actual game
   mechanics, config values, or features described in the input.
   Do NOT create generic/templated steps like "Open settings" unless
   the input confirms a settings menu exists.

2. **Violation-driven**: Generate test cases that directly verify the
   reported violations AND confirm the passes. Priority goes to
   violations.

3. **Dynamic confidence**:
   • 0.85–1.0  → test steps reference concrete, named UI elements / config
   • 0.60–0.84 → reasonable assumptions about game UI
   • below 0.60 → speculative, mark clearly

4. **No filler**: Only generate tests where you have enough context to
   write meaningful steps. Fewer high-quality tests > many vague ones.

5. **Negative tests only for violations**: For each violation, generate a
   negative test that validates the issue exists (i.e. proves the current
   behaviour falls short of the standard). Do NOT generate "after fix" or
   "verify the fix" tests — fixes haven't happened yet.
   For passes, generate one positive confirmation test.

Return valid JSON (no markdown, no extra text):
{
  "test_cases": [
    {
      "id": "TC-001",
      "rule_id": "XAG-AUD-002",
      "title": "Verify screen narration is absent in main menu",
      "category": "audio",
      "type": "negative",
      "preconditions": ["Game launched to main menu", "Screen reader enabled in OS"],
      "steps": [
        "Launch the game and wait for the main menu to load",
        "Enable the OS-level screen reader (e.g., Narrator on Xbox)",
        "Navigate through each main menu option using D-pad",
        "Observe whether any menu text is read aloud"
      ],
      "expected_result": "No menu text is read aloud, confirming the absence of screen narration",
      "priority": "P0",
      "automation_feasibility": "manual",
      "confidence": 0.95
    }
  ]
}
"""


class A3TestGenerator(AgentBase):
    """Generate test cases via LLM — no offline fallback."""

    def __init__(self, llm_client: LLMClient | None = None, **kwargs: Any):
        super().__init__("A3 — Test Generator", **kwargs)
        self._llm = llm_client

    def execute(self, state: dict[str, Any]) -> dict[str, Any]:
        self.emit_progress("Generating test cases…", 45, "Building AI prompt")

        active_rules = state.get("active_rules", [])
        feature_description = state.get("feature_description", "")
        game_title = state.get("game_title", "")
        game_genre = state.get("game_genre", "")
        config_features = state.get("config_features", {})
        violations = state.get("static_violations", [])
        passed_rules = state.get("static_passed", [])

        # ── AI-required gate ──────────────────────────────────────
        if not self._llm or not self._llm.is_configured():
            if AI_REQUIRED:
                raise RuntimeError(
                    "AI_REQUIRED is enabled but no LLM is configured. "
                    "Cannot generate test cases without AI."
                )
            log.warning("No LLM configured and AI not required — returning empty test cases")
            return {"test_cases": [], "generation_mode": "skipped"}

        # Build a single, rich prompt focused on violations + passes
        user_prompt = self._build_prompt(
            violations, passed_rules, active_rules,
            game_title, game_genre, feature_description, config_features,
        )

        all_test_cases: list[dict] = []

        try:
            result = self._llm.chat_json(_SYSTEM_PROMPT, user_prompt)
            cases = result.get("test_cases", [])
            for j, tc in enumerate(cases):
                tc["id"] = f"TC-{j + 1:03d}"
            all_test_cases.extend(cases)
            log.info("A3: %d test cases generated", len(cases))

        except Exception as exc:
            log.error("A3 LLM FAILED: %s", exc)
            if AI_REQUIRED:
                raise RuntimeError(
                    f"Test case generation failed (AI required): {exc}"
                ) from exc

        self.emit_progress("Generating test cases…", 55,
                           f"{len(all_test_cases)} test cases generated via AI")

        return {"test_cases": all_test_cases, "generation_mode": "online"}

    def _build_prompt(self, violations: list[dict], passed_rules: list[str],
                      all_rules: list[dict], game_title: str,
                      game_genre: str, features: str,
                      config: dict) -> str:
        parts = [f"## Game: {game_title}"]
        if game_genre:
            parts.append(f"Genre: {game_genre}")
        if features:
            parts.append(f"\n## Feature Description:\n{features[:3000]}")
        if config:
            parts.append(f"\n## Config Features:\n{json.dumps(config, indent=2)}")

        # Focus on violations (highest-value tests)
        if violations:
            violation_summary = []
            for v in violations[:25]:
                violation_summary.append({
                    "rule_id": v.get("rule_id", ""),
                    "title": v.get("title", ""),
                    "severity": v.get("severity", ""),
                    "category": v.get("category", ""),
                    "evidence": (v.get("evidence", "") or "")[:300],
                    "confidence": v.get("confidence", 0),
                })
            parts.append(f"\n## Violations Found (generate negative + fix-verification tests):\n"
                         f"{json.dumps(violation_summary, indent=2)}")

        # Passed rules (confirmation tests)
        if passed_rules:
            parts.append(f"\n## Passed Rules (generate one positive confirmation test each):\n"
                         f"{json.dumps(passed_rules[:15], indent=2)}")

        parts.append(
            "\nGenerate evidence-grounded test cases. "
            "Prioritise violations (negative tests). "
            "Only create tests where you have enough input context for "
            "concrete, actionable steps."
        )
        return "\n".join(parts)
