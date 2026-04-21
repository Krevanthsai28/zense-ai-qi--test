"""A5 — Risk Scorer: AI-enhanced multi-factor risk scoring."""
from __future__ import annotations

import json
import logging
from typing import Any

from src.agents.base import AgentBase
from src.llm.client import LLMClient
from config.settings import DEFAULT_RISK_WEIGHTS, SEVERITY_PRIORITY_MAP

log = logging.getLogger("game-xi.a5_risk_scorer")

_SYSTEM_PROMPT = """You are a game accessibility risk analyst.
Given a list of accessibility violations with their evidence and reasoning,
provide a risk assessment for each.

## Scoring factors (0–1 each):

1. **player_impact**: What percentage of the player base is affected?
   Visual issues ~15%, motor ~10%, audio ~5%, cognitive ~20%.
   Scale: 0.1=niche, 0.5=moderate, 0.9=widespread.

2. **gameplay_impact**: Does this block progression, remove a core mechanic,
   or merely reduce comfort? 0.1=cosmetic, 0.5=reduces enjoyment, 1.0=unplayable.

3. **compliance_risk**: Legal/certification risk. Critical XAG violations
   may block Xbox cert. 0.1=advisory, 0.5=recommended, 1.0=required-standard.

4. **discoverability_risk**: Can affected players find a workaround?
   0.1=obvious workaround, 0.5=hidden setting, 1.0=no workaround.

## IMPORTANT:
- Base your scores on the violation's EVIDENCE — if the evidence is weak
  or speculative, reflect that with lower scores.
- Provide a brief, concrete reasoning sentence for each violation.

Return valid JSON:
{
  "scored_violations": [
    {
      "rule_id": "XAG-AUD-002",
      "player_impact": 0.75,
      "gameplay_impact": 0.6,
      "compliance_risk": 0.9,
      "discoverability_risk": 0.8,
      "risk_reasoning": "Feature description confirms no screen narration. Blocks blind players from menu navigation. Required for Xbox certification."
    }
  ]
}
"""


class A5RiskScorer(AgentBase):
    """Score each violation using AI reasoning + weighted formula."""

    def __init__(self, llm_client: LLMClient | None = None, **kwargs: Any):
        super().__init__("A5 — Risk Scorer", **kwargs)
        self._llm = llm_client

    def execute(self, state: dict[str, Any]) -> dict[str, Any]:
        self.emit_progress("Scoring risks…", 70, "AI is assessing risk factors")

        request_data = state.get("request", {})
        weights = request_data.get("risk_weights") or DEFAULT_RISK_WEIGHTS

        all_violations = list(state.get("static_violations", []))
        # Include runtime findings that need attention
        for finding in state.get("runtime_findings", []):
            if finding.get("status") == "stub":
                rule = self._find_rule(finding["rule_id"], state.get("active_rules", []))
                if rule:
                    all_violations.append({
                        "rule_id": finding["rule_id"],
                        "severity": rule.get("severity", "moderate"),
                        "category": rule.get("category", "visual"),
                        "title": rule.get("title", ""),
                        "evidence": finding.get("note", ""),
                        "automation_status": "partial",
                        "recommendation": rule.get("description", ""),
                        "source": "runtime",
                    })

        # Try AI-enhanced scoring
        ai_scores = self._get_ai_scores(all_violations, state) if all_violations else {}

        scored_violations: list[dict[str, Any]] = []
        for v in all_violations:
            rule_id = v.get("rule_id", "")
            ai_data = ai_scores.get(rule_id, {})

            if ai_data:
                # Use AI-provided factor scores
                player = ai_data.get("player_impact", 0.5)
                gameplay = ai_data.get("gameplay_impact", 0.5)
                compliance = ai_data.get("compliance_risk", 0.5)
                discover = ai_data.get("discoverability_risk", 0.5)
                v["risk_reasoning"] = ai_data.get("risk_reasoning", "")
            else:
                # Formula fallback
                player, gameplay, compliance, discover = self._formula_scores(v)
                v["risk_reasoning"] = ""

            score = (
                weights.get("player_impact", 0.35) * player +
                weights.get("gameplay_impact", 0.25) * gameplay +
                weights.get("compliance_risk", 0.25) * compliance +
                weights.get("discoverability_risk", 0.15) * discover
            )
            score = min(score * 100, 100)

            v["risk_score"] = round(score, 2)
            v["priority"] = self._priority_from_score(score, v.get("severity", "moderate"))
            scored_violations.append(v)

        # Sort by risk score descending
        scored_violations.sort(key=lambda x: x["risk_score"], reverse=True)
        risk_matrix = self._build_risk_matrix(scored_violations)

        self.emit_progress("Scoring risks…", 75,
                           f"{len(scored_violations)} violation(s) scored")

        return {
            "scored_violations": scored_violations,
            "risk_matrix": risk_matrix,
        }

    def _get_ai_scores(self, violations: list[dict], state: dict) -> dict[str, dict]:
        """Ask LLM to score violations. Returns {rule_id: scores}."""
        if not self._llm or not self._llm.is_configured():
            log.info("No LLM for risk scoring — using formula fallback")
            return {}

        summary = []
        for v in violations[:30]:  # limit to 30 for token management
            summary.append({
                "rule_id": v.get("rule_id", ""),
                "title": v.get("title", ""),
                "severity": v.get("severity", ""),
                "category": v.get("category", ""),
                "evidence": (v.get("evidence", "") or "")[:300],
                "reasoning": (v.get("reasoning", "") or "")[:200],
                "confidence": v.get("confidence", 0),
            })

        user_prompt = (
            f"## Game: {state.get('game_title', 'Unknown')}\n"
            f"Genre: {state.get('game_genre', 'Unknown')}\n\n"
            f"## Violations to Score:\n{json.dumps(summary, indent=2)}"
        )

        try:
            result = self._llm.chat_json(_SYSTEM_PROMPT, user_prompt)
            scores = {}
            for item in result.get("scored_violations", []):
                rid = item.get("rule_id", "")
                if rid:
                    scores[rid] = item
            log.info("AI risk scoring: %d violations scored", len(scores))
            return scores

        except Exception as exc:
            log.error("AI risk scoring failed: %s — using formula fallback", exc)
            return {}

    def _formula_scores(self, violation: dict) -> tuple[float, float, float, float]:
        """Static formula fallback for risk factor computation."""
        severity = violation.get("severity", "moderate")
        category = violation.get("category", "visual")

        player = {"visual": 0.9, "motor": 0.85, "audio": 0.75, "cognitive": 0.7}.get(category, 0.5)
        gameplay = {"critical": 1.0, "serious": 0.75, "moderate": 0.5, "minor": 0.25}.get(severity, 0.5)
        compliance = 1.0 if severity == "critical" else gameplay
        discoverability = 0.6

        return player, gameplay, compliance, discoverability

    def _priority_from_score(self, score: float, severity: str) -> str:
        # P0 only for critical severity with very high risk score
        if severity == "critical" and score >= 85:
            return "P0"
        if score >= 75:
            return "P1"
        if score >= 50:
            return "P2"
        return "P3"

    def _build_risk_matrix(self, violations: list[dict]) -> dict[str, Any]:
        matrix: dict[str, dict[str, int]] = {}
        for v in violations:
            cat = v.get("category", "unknown")
            sev = v.get("severity", "unknown")
            matrix.setdefault(cat, {}).setdefault(sev, 0)
            matrix[cat][sev] += 1
        return matrix

    def _find_rule(self, rule_id: str, rules: list[dict]) -> dict | None:
        for r in rules:
            if r["id"] == rule_id:
                return r
        return None
