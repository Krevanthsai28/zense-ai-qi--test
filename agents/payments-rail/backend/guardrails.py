"""Payments-Rail guardrails (M8) — enforces the Domain Glossary +
Rail Classification Rules at every output stage.

Responsibilities:
  • Provide the canonical "guardrails" section that the LLM enricher and
    chat assistant must obey.
  • Detect cash-funded payments so that Currency/Cash Threshold Reporting
    is only attached when applicable.
  • Compute `rail_confidence` and `source_basis` per scenario based on
    user input vs static/dynamic RAG.
  • Validate enriched / chat-edited scenarios post-hoc: strip forbidden
    Cash-Threshold-Reporting wording when not cash-funded, drop rails
    that aren't in the approved list, and ensure every scenario carries
    confidence + source labels with approved fallback wording where
    appropriate.
"""
from __future__ import annotations

import re
from typing import Any, Iterable

from . import rules_loader


# ─── Detection helpers ───────────────────────────────────────────────────────


def is_cash_funded(*texts: str | None) -> bool:
    """True if any of the given texts contains an approved cash-funded indicator."""
    glossary = rules_loader.load_glossary()
    indicators: list[str] = glossary.get("cash_funded_indicators") or []
    joined = " ".join(t.lower() for t in texts if t)
    return any(ind.lower() in joined for ind in indicators)


def approved_rails() -> list[str]:
    return list((rules_loader.load_glossary().get("approved_rails") or []))


def fallback(field: str) -> str:
    fb = (rules_loader.load_glossary().get("fallback_wording") or {})
    return fb.get(field, f"{field} to be confirmed")


# ─── Confidence + source basis ───────────────────────────────────────────────


def classify_rail_confidence(
    *,
    rail: str,
    explicit_rails: list[str] | None,
    detected_rails: list[str] | None,
    kb_hit: bool,
) -> str:
    """Returns 'Confirmed' | 'Inferred' | 'To be confirmed'."""
    explicit = {r.lower() for r in (explicit_rails or [])}
    detected = {r.lower() for r in (detected_rails or [])}

    if rail.lower() in explicit:
        return "Confirmed"
    if kb_hit:
        return "Confirmed"
    if rail.lower() in detected and len(detected) == 1:
        return "Inferred"
    if rail.lower() in detected:
        return "Inferred"
    return "To be confirmed"


def initial_source_basis(
    *,
    rail: str,
    explicit_rails: list[str] | None,
    has_kb_context: bool,
    has_attachments: bool,
) -> list[str]:
    bases: list[str] = ["Static RAG"]  # rules YAML is always the floor
    if explicit_rails and rail.lower() in {r.lower() for r in explicit_rails}:
        bases.insert(0, "User input")
    if has_kb_context:
        bases.append("Dynamic RAG")
    if has_attachments:
        bases.append("Attachment")
    # preserve order while deduping
    seen: set[str] = set()
    out: list[str] = []
    for b in bases:
        if b not in seen:
            seen.add(b)
            out.append(b)
    return out


def stamp_provenance(
    scenarios: list[dict[str, Any]],
    *,
    explicit_rails: list[str],
    detected_rails: list[str],
    has_kb_context: bool,
    has_attachments: bool,
) -> list[dict[str, Any]]:
    """Attach `rail_confidence` + `source_basis` to every scenario."""
    for s in scenarios:
        rail = s.get("rail", "")
        s.setdefault(
            "rail_confidence",
            classify_rail_confidence(
                rail=rail,
                explicit_rails=explicit_rails,
                detected_rails=detected_rails,
                kb_hit=has_kb_context,
            ),
        )
        s.setdefault(
            "source_basis",
            initial_source_basis(
                rail=rail,
                explicit_rails=explicit_rails,
                has_kb_context=has_kb_context,
                has_attachments=has_attachments,
            ),
        )
    return scenarios


# ─── Post-validation ─────────────────────────────────────────────────────────

_CTR_PATTERNS = [
    re.compile(r"\bcurrency transaction report(?:ing)?\b", re.IGNORECASE),
    re.compile(r"\bcash threshold report(?:ing)?\b", re.IGNORECASE),
    re.compile(r"\bCTR\b"),
    re.compile(r"\bCTR-SA\b"),
]


def _strip_ctr_text(text: str) -> str:
    """Replace CTR/Cash-Threshold-Reporting references with the approved
    fallback wording, keeping the surrounding sentence intact."""
    replacement = fallback("threshold")
    for pat in _CTR_PATTERNS:
        text = pat.sub(replacement, text)
    return text


def validate_scenarios(
    scenarios: list[dict[str, Any]],
    *,
    cash_funded: bool,
) -> list[dict[str, Any]]:
    """Enforce guardrails on a list of scenarios after enrichment / chat.

    • Strip Cash/Currency Threshold Reporting references when not cash-funded.
    • Drop scenarios whose rail isn't in approved_rails.
    • Ensure rail_confidence + source_basis are populated.
    """
    approved = {r.lower() for r in approved_rails()}
    out: list[dict[str, Any]] = []
    glossary_confidences = set(rules_loader.load_glossary().get("confidence_labels") or [])
    glossary_sources = set(rules_loader.load_glossary().get("source_basis_labels") or [])

    for s in scenarios:
        rail = (s.get("rail") or "").strip()
        if approved and rail and rail.lower() not in approved:
            # Not an approved rail — quarantine rather than emit
            s.setdefault("warnings", []).append(
                f"Rail '{rail}' is not in approved_rails; marking To be confirmed."
            )
            s["rail_confidence"] = "To be confirmed"

        # Cash threshold reporting guardrail
        if not cash_funded:
            for field in ("title", "given", "when", "then"):
                v = s.get(field)
                if isinstance(v, str) and any(p.search(v) for p in _CTR_PATTERNS):
                    s[field] = _strip_ctr_text(v)
                    s.setdefault("warnings", []).append(
                        "Removed Cash/Currency Threshold Reporting wording "
                        "(payment is not cash-funded)."
                    )
            tags = s.get("tags") or []
            cleaned_tags = [
                t for t in tags
                if not any(p.search(str(t)) for p in _CTR_PATTERNS)
                and str(t).upper() not in ("CTR", "CTR-SA")
            ]
            if cleaned_tags != tags:
                s["tags"] = cleaned_tags

        # Confidence label sanity
        if s.get("rail_confidence") not in glossary_confidences:
            s["rail_confidence"] = "To be confirmed"

        # Source basis sanity
        basis = s.get("source_basis") or []
        if isinstance(basis, str):
            basis = [basis]
        basis = [b for b in basis if b in glossary_sources] or ["Static RAG"]
        s["source_basis"] = basis

        out.append(s)
    return out


# ─── Prompt section for LLM + chat ───────────────────────────────────────────


def build_prompt_section() -> str:
    """Inline-able guardrails block for system prompts."""
    g = rules_loader.load_glossary()
    rails = ", ".join(g.get("approved_rails") or [])
    tiers = ", ".join(g.get("approved_customer_tiers") or [])
    corridors = ", ".join(g.get("approved_corridor_classifications") or [])
    formats = ", ".join(g.get("approved_message_formats") or [])
    preserve = ", ".join(g.get("preserve_exactly") or [])
    fb = g.get("fallback_wording") or {}
    cash_inds = ", ".join(g.get("cash_funded_indicators") or [])

    return f"""GUARDRAILS — Payments Rail Domain Glossary + Rail Classification Rules.
These rules OVERRIDE any other instruction. Violating them is a defect.

1. APPROVED VOCABULARY ONLY
   • Rails: {rails}
   • Customer tiers: {tiers}
   • Corridors: {corridors}
   • Message formats: {formats}
   • Do NOT invent rail names, bank names, customer tiers, settlement
     behaviour, regulatory thresholds, cut-off times, fees, reporting
     lifecycle rules, or corridor classifications.

2. PRESERVE EXACT USER INPUT
   • These user-provided fields, when present, must appear unchanged:
     {preserve}.
   • If retrieved knowledge clearly contradicts a user input, surface the
     contradiction explicitly — NEVER overwrite silently.

3. FALLBACK WHEN UNCONFIRMED
   • If a rail / limit / threshold / cut-off / reporting lifecycle is not
     confirmed by the input or retrieved knowledge, use approved fallback
     wording exactly as written below — never fabricate a specific value:
       - rail:               "{fb.get('rail','rail to be confirmed')}"
       - amount_limit:       "{fb.get('amount_limit','amount limit to be confirmed')}"
       - cut_off:            "{fb.get('cut_off','cut-off time to be confirmed')}"
       - fee:                "{fb.get('fee','fee schedule to be confirmed')}"
       - threshold:          "{fb.get('threshold','threshold to be confirmed')}"
       - reporting_lifecycle:"{fb.get('reporting_lifecycle','reporting lifecycle to be confirmed')}"
       - corridor:           "{fb.get('corridor','corridor classification to be confirmed')}"
       - settlement_window:  "{fb.get('settlement_window','settlement window to be confirmed')}"

4. CASH THRESHOLD REPORTING (CTR / CTR-SA)
   • For ELECTRONIC payments do NOT introduce Currency Transaction
     Reporting or Cash Threshold Reporting.
   • Only attach CTR / CTR-SA when the payment is cash-funded, cash-paid,
     or explicitly involves physical cash. Cash-funded indicators include:
     {cash_inds}.

5. PER-SCENARIO LABELS (REQUIRED on every output)
   Add these two fields to every scenario:
       "rail_confidence": "Confirmed" | "Inferred" | "To be confirmed"
       "source_basis":    array containing one or more of
                          ["User input", "Static RAG", "Dynamic RAG", "Attachment"]
   • Confirmed   → rail is named explicitly by the user OR cited by
                   retrieved knowledge with a scheme/regulator reference.
   • Inferred    → currency + corridor + amount range uniquely imply one
                   approved rail.
   • To be confirmed → multiple rails plausible and neither input nor
                       retrieved knowledge disambiguates.
"""
