"""LLM enrichment pass for Payments Rail QE scenarios (M4).

Takes deterministic skeletons from generator.py and asks the LLM to rewrite
the Given/When/Then prose in clearer, more domain-aware language. The skeleton's
`scenario_id`, `category`, `rail`, `region`, `rule_references`, `citations`,
and `tags` are preserved as-is — only `title`, `given`, `when`, `then` may be
replaced.

If the LLM call fails, the original skeleton is returned untouched so the
agent always produces a usable output.
"""
from __future__ import annotations

import json
import re
from typing import Any

from . import guardrails
from .llm_client import call_llm


_BASE_SYSTEM_PROMPT = """You are a senior QA engineer specialising in payments testing.
You will be given a list of payment test scenarios in skeleton form (with mechanical
Given/When/Then statements derived from regulatory + scheme rules). Rewrite each
scenario's `title`, `given`, `when`, and `then` to be:

  • Clear and concrete — name the actor, the rail, the amount/currency, the channel
  • Faithful to the rule_references — do NOT invent rules, thresholds, or facts
  • Domain-aware — use the correct payments vocabulary (BIC, BoP code, OFAC SDN,
    pain.001, pacs.008, settlement window, idempotency key, etc.)
  • Tightly scoped — exactly one Given, one When, one Then per scenario
  • Test-ready — a tester reading it should know what to set up and what to assert

You MUST preserve:
  • scenario_id, category, rail, region exactly as given
  • rule_references and citations exactly as given
  • tags as given (you may append, never remove)
  • category semantics (a happy_path scenario must still describe a happy path)

Return STRICT JSON with this shape and no other commentary:

{
  "scenarios": [
    {
      "scenario_id": "<unchanged>",
      "title": "<rewritten>",
      "given": "<rewritten, single sentence>",
      "when": "<rewritten, single sentence>",
      "then": "<rewritten, single sentence>",
      "rail_confidence": "Confirmed | Inferred | To be confirmed",
      "source_basis": ["User input" | "Static RAG" | "Dynamic RAG" | "Attachment"]
    },
    ...
  ]
}
"""


def _system_prompt() -> str:
    return _BASE_SYSTEM_PROMPT + "\n\n" + guardrails.build_prompt_section()


def enrich_scenarios(
    skeletons: list[dict[str, Any]],
    *,
    context: dict[str, list[str]],
    user_story_text: str | None,
    provider: str | None,
    model: str | None,
    api_key: str | None,
    endpoint: str | None,
    temperature: float = 0.3,
    cash_funded: bool = False,
) -> list[dict[str, Any]]:
    """Enrich skeletons in-place. Returns the same list, possibly with prose
    upgraded by the LLM. Safe on failure — falls back to skeletons untouched."""
    if not skeletons:
        return skeletons

    # Build a compact payload — only fields the LLM needs
    payload_scenarios = [
        {
            "scenario_id": s["scenario_id"],
            "category": s["category"],
            "rail": s["rail"],
            "region": s["region"],
            "tags": s.get("tags", []),
            "rule_references": s.get("rule_references", []),
            "title": s.get("title"),
            "given": s.get("given"),
            "when": s.get("when"),
            "then": s.get("then"),
        }
        for s in skeletons
    ]

    user_payload = {
        "context": context,
        "user_story": user_story_text,
        "scenarios": payload_scenarios,
    }
    user_msg = "Rewrite these payment test scenarios:\n\n" + json.dumps(user_payload, indent=2)

    try:
        raw = call_llm(
            system=_system_prompt(),
            user=user_msg,
            provider=provider,
            model=model,
            api_key=api_key,
            endpoint=endpoint,
            temperature=temperature,
            max_tokens=8000,
        )
    except Exception as exc:  # pragma: no cover - defensive
        print(f"[payments-rail] LLM enrichment failed: {exc} — using skeletons")
        return guardrails.validate_scenarios(skeletons, cash_funded=cash_funded)

    enriched = _parse_llm_response(raw)
    if not enriched:
        return guardrails.validate_scenarios(skeletons, cash_funded=cash_funded)

    by_id = {item.get("scenario_id"): item for item in enriched if item.get("scenario_id")}
    for s in skeletons:
        rewrite = by_id.get(s["scenario_id"])
        if not rewrite:
            continue
        for field in ("title", "given", "when", "then"):
            value = rewrite.get(field)
            if isinstance(value, str) and value.strip():
                s[field] = value.strip()
        # Allow LLM to upgrade confidence/source basis as long as the values
        # are in the approved vocabulary; guardrails.validate_scenarios will
        # quarantine anything off-list.
        if isinstance(rewrite.get("rail_confidence"), str):
            s["rail_confidence"] = rewrite["rail_confidence"].strip()
        if isinstance(rewrite.get("source_basis"), list):
            s["source_basis"] = [str(b).strip() for b in rewrite["source_basis"] if b]

    # Post-validation guardrails — strip forbidden CTR text, ensure labels
    return guardrails.validate_scenarios(skeletons, cash_funded=cash_funded)


def _parse_llm_response(raw: str) -> list[dict[str, Any]]:
    """Best-effort JSON extraction. Tolerates code fences and stray prose."""
    if not raw:
        return []
    text = raw.strip()

    # Strip markdown fences if present
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.MULTILINE).strip()

    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        # Try to extract the largest {...} block
        match = re.search(r"\{.*\}", text, flags=re.DOTALL)
        if not match:
            return []
        try:
            data = json.loads(match.group(0))
        except json.JSONDecodeError:
            return []

    scenarios = data.get("scenarios") if isinstance(data, dict) else None
    if not isinstance(scenarios, list):
        return []
    return [s for s in scenarios if isinstance(s, dict)]
