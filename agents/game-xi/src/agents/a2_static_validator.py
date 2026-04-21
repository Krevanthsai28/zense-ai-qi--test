"""A2 — Validator: AI-first, evidence-based violation analysis with dedup."""
from __future__ import annotations

import json
import logging
from typing import Any

from src.agents.base import AgentBase
from src.llm.client import LLMClient
from config.settings import AI_REQUIRED, AI_ONLY_MODE

log = logging.getLogger("game-xi.a2_validator")

# ── System prompt — evidence-first, no hallucination ──────────────
_SYSTEM_PROMPT = """You are a senior game accessibility compliance auditor.
Your job is to determine which accessibility rules are VIOLATED, which PASS,
and which have INSUFFICIENT DATA based *solely* on the evidence provided.

## STRICT RULES — read carefully:

1. **Evidence-first**: Every violation MUST cite the *exact* input that proves
   the problem (a config key+value, a metadata field, a quoted sentence from
   the feature description). If you cannot point to concrete evidence, the
   rule is "insufficient_data" — NOT a violation.

2. **No hallucination**: Do NOT invent config keys, features, or issues that
   are not explicitly present in the input.  Missing data ≠ a violation.

3. **Dynamic confidence**:
   • 0.85–1.0  → direct, unambiguous evidence in the input
   • 0.60–0.84 → inferred from partial or indirect evidence
   • below 0.60 → weak signal, should probably be "insufficient_data"

4. **Deduplication**: If multiple rules would flag the same underlying
   problem (e.g. "no screen narration" could violate several rules), emit
   ONE violation for the most specific rule and reference the others in its
   `related_rules` field.

5. **Quality over quantity**: Fewer, well-evidenced violations are better
   than many speculative ones.

6. **Severity assignment — be conservative**:
   • **"critical"** — ONLY when the feature is **completely absent** AND it
     **blocks an entire player group** from basic gameplay (e.g. no screen
     narration = blind players cannot navigate menus at all, no remapping =
     one-handed players cannot play). Must be supported by strong evidence.
   • **"serious"** — Feature exists but is significantly incomplete or
     broken, materially degrading the experience for affected players.
   • **"moderate"** — Feature exists with gaps or limitations that reduce
     comfort but don't block gameplay.
   • **"minor"** — Polish-level issues; nice-to-have improvements.
   Most violations should be "moderate" or "serious". Reserve "critical" for
   clear, evidence-backed total blockers.

7. **Softer language**: Use measured phrasing in your findings.
   GOOD: "No evidence found indicating screen narration support."
   BAD:  "Screen narration is not supported."
   GOOD: "The input does not mention a mono audio option."
   BAD:  "Mono audio is missing."

Return valid JSON — no markdown fences, no extra text:
{
  "violations": [
    {
      "rule_id": "XAG-AUD-002",
      "status": "violation",
      "severity": "critical",
      "category": "audio",
      "title": "No screen narration for menus",
      "evidence": "Feature description states: 'No screen narration currently implemented.' Config has no narration key.",
      "reasoning": "Screen narration is required for blind and low-vision players to navigate menus. The feature description explicitly confirms it is absent.",
      "recommendation": "Implement TTS-based narration for all menu elements.",
      "confidence": 0.95,
      "related_rules": ["GAG-AUD-010"]
    }
  ],
  "passed": [
    {
      "rule_id": "XAG-VIS-003",
      "status": "pass",
      "confidence": 0.92,
      "evidence": "Config: subtitles=true, metadata confirms subtitles.available=true"
    }
  ],
  "insufficient_data": [
    {
      "rule_id": "XAG-COG-005",
      "status": "insufficient_data",
      "reason": "No information about tutorial system in any input source."
    }
  ]
}
"""


class A2StaticValidator(AgentBase):
    """AI-first compliance validation with evidence-based reasoning."""

    def __init__(self, llm_client: LLMClient | None = None, **kwargs: Any):
        super().__init__("A2 — Validator", **kwargs)
        self._llm = llm_client

    def execute(self, state: dict[str, Any]) -> dict[str, Any]:
        self.emit_progress("Running compliance validation…", 30,
                           "AI is analysing input evidence")

        config_features = state.get("config_features", {})
        metadata_declarations = state.get("metadata_declarations", {})
        active_rules = state.get("active_rules", [])
        feature_description = state.get("feature_description", "")

        if AI_REQUIRED and (not self._llm or not self._llm.is_configured()):
            raise RuntimeError(
                "AI_REQUIRED is enabled but no LLM is configured. "
                "Cannot run compliance validation without AI."
            )

        if not self._llm or not self._llm.is_configured():
            log.warning("No LLM — returning empty validation")
            return {"static_violations": [], "static_passed": [],
                    "insufficient_data": []}

        # Process in batches of 15 rules (smaller = better quality per call)
        batch_size = 15
        all_violations: list[dict[str, Any]] = []
        all_passed: list[str] = []
        all_insufficient: list[dict[str, Any]] = []
        total_batches = max(1, (len(active_rules) + batch_size - 1) // batch_size)

        for i in range(0, len(active_rules), batch_size):
            batch = active_rules[i:i + batch_size]
            batch_num = i // batch_size + 1

            user_prompt = self._build_prompt(
                batch, config_features, metadata_declarations,
                feature_description,
            )
            try:
                result = self._llm.chat_json(_SYSTEM_PROMPT, user_prompt)

                for v in result.get("violations", []):
                    v["automation_status"] = "ai-validated"
                    all_violations.append(v)

                for p in result.get("passed", []):
                    all_passed.append(p.get("rule_id", ""))

                for ins in result.get("insufficient_data", []):
                    all_insufficient.append(ins)

                log.info(
                    "A2 batch %d/%d: %d violations, %d passed, %d insufficient",
                    batch_num, total_batches,
                    len(result.get("violations", [])),
                    len(result.get("passed", [])),
                    len(result.get("insufficient_data", [])),
                )

            except Exception as exc:
                log.error("A2 LLM batch %d failed: %s", batch_num, exc)
                if AI_REQUIRED:
                    raise RuntimeError(
                        f"Compliance validation failed (AI required): {exc}"
                    ) from exc

            pct = 30 + int(10 * batch_num / total_batches)
            self.emit_progress("Running compliance validation…", min(pct, 40),
                               f"Batch {batch_num}/{total_batches} analysed")

        # ── Cross-batch deduplication ─────────────────────────────
        all_violations = self._deduplicate(all_violations)

        self.emit_progress("Running compliance validation…", 40,
                           f"{len(all_violations)} violation(s), "
                           f"{len(all_passed)} passed, "
                           f"{len(all_insufficient)} insufficient data")

        return {
            "static_violations": all_violations,
            "static_passed": all_passed,
            "insufficient_data": all_insufficient,
        }

    # ── Deduplication ─────────────────────────────────────────────
    def _deduplicate(self, violations: list[dict]) -> list[dict]:
        """Merge violations that share the same root issue.

        Strategy:
        1. Exact rule_id dupes → keep highest confidence.
        2. Same title (lowered) → merge, append related_rules.
        """
        by_rule: dict[str, dict] = {}
        for v in violations:
            rid = v.get("rule_id", "")
            existing = by_rule.get(rid)
            if existing:
                if v.get("confidence", 0) > existing.get("confidence", 0):
                    v.setdefault("related_rules", []).extend(
                        existing.get("related_rules", []))
                    by_rule[rid] = v
                else:
                    existing.setdefault("related_rules", []).append(rid)
            else:
                by_rule[rid] = v

        # Title-based dedup (normalised)
        deduped: dict[str, dict] = {}  # normalised title → violation
        for v in by_rule.values():
            norm = v.get("title", "").strip().lower()
            if norm in deduped:
                winner = deduped[norm]
                if v.get("confidence", 0) > winner.get("confidence", 0):
                    v.setdefault("related_rules", []).append(
                        winner.get("rule_id", ""))
                    v["related_rules"].extend(winner.get("related_rules", []))
                    deduped[norm] = v
                else:
                    winner.setdefault("related_rules", []).append(
                        v.get("rule_id", ""))
                    winner["related_rules"].extend(
                        v.get("related_rules", []))
            else:
                deduped[norm] = v

        result = list(deduped.values())
        if len(result) < len(violations):
            log.info("Dedup: %d → %d violations", len(violations), len(result))
        return result

    # ── Prompt builder ────────────────────────────────────────────
    def _build_prompt(self, rules: list[dict], config: dict,
                      metadata: dict, features: str) -> str:
        parts = ["## Rules to Validate:"]
        parts.append(json.dumps(rules, indent=2))

        if config:
            parts.append(f"\n## Game Config Features:\n{json.dumps(config, indent=2)}")
        else:
            parts.append("\n## Game Config: NOT PROVIDED — mark rules needing config as insufficient_data")

        if metadata:
            parts.append(f"\n## ESA/IARC Metadata:\n{json.dumps(metadata, indent=2)}")
        else:
            parts.append("\n## ESA/IARC Metadata: NOT PROVIDED — mark rules needing metadata as insufficient_data")

        if features:
            parts.append(f"\n## Feature Description:\n{features[:3000]}")
        else:
            parts.append("\n## Feature Description: NOT PROVIDED")

        parts.append(
            "\nAnalyse each rule against the evidence above. "
            "Only flag violations with clear evidence. "
            "If evidence is missing or ambiguous, classify as insufficient_data."
        )
        return "\n".join(parts)
