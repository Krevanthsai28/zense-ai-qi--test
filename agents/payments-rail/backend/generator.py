"""Deterministic scenario generator (Pass-1) for Payments Rail QE.

Walks the loaded rules for the active region(s) + rail(s) + compliance
pack(s) and emits a list of `TestScenario`-shaped dicts covering:
  • happy_path     — one per (rail, region) showing the canonical flow
  • boundary       — two per threshold (just-below / just-above)
  • negative       — one per blocker mandatory check
  • regulatory     — one per compliance pack
  • operational    — cut-off, holiday, retry/timeout per rail

The output is the *skeleton* — Given/When/Then phrasing is templated and
deliberately mechanical. The LLM enrichment pass (M4) replaces the prose
with richer language while keeping the rule references intact.
"""
from __future__ import annotations

from itertools import count
from typing import Any

from . import rules_loader


def _scenario_id_generator():
    """Yields PR-SC-001, PR-SC-002, ..."""
    c = count(1)
    while True:
        yield f"PR-SC-{next(c):03d}"


def _currency_format(value: float, currency: str | None) -> str:
    if currency in ("ZAR", None):
        return f"R{value:,.0f}"
    if currency == "USD":
        return f"${value:,.0f}"
    return f"{currency} {value:,.0f}"


def _is_cross_border(prompt: str | None) -> bool:
    if not prompt:
        return False
    text = prompt.lower()
    return any(t in text for t in [
        "cross-border", "cross border", "international", "outbound",
        "namibia", "botswana", "lesotho", "swaziland", "eswatini", "foreign",
    ])


def generate_skeleton_scenarios(
    *,
    detected: dict[str, list[str]],
    prompt: str | None,
    max_scenarios: int,
) -> list[dict[str, Any]]:
    """Top-level entry point. Returns a list of scenario dicts."""
    regions: list[str] = detected.get("regions") or []
    rails: list[str] = detected.get("rails") or []
    compliance_packs: list[str] = detected.get("compliance_packs") or []

    scenarios: list[dict[str, Any]] = []
    sid = _scenario_id_generator()

    is_cross_border = _is_cross_border(prompt)

    for region in regions:
        rules = rules_loader.load_region(region)
        if not rules:
            continue

        schemes: dict[str, Any] = rules.get("schemes") or {}
        active_rails = [r for r in rails if r in schemes] or list(schemes.keys())[:1]

        # ── Happy paths (one per rail) ───────────────────────────────
        for rail in active_rails:
            scheme = schemes.get(rail) or {}
            scenarios.append(_happy_path(
                sid, region, rail, scheme, rules, compliance_packs, is_cross_border,
            ))

        # ── Boundary scenarios (per threshold) ──────────────────────
        for threshold in rules.get("thresholds", []) or []:
            if threshold.get("value") is None:
                continue
            if threshold.get("direction") not in ("gte", "lte"):
                continue
            for rail in active_rails:
                pair = _boundary_pair(
                    sid, region, rail, schemes.get(rail) or {}, threshold,
                )
                scenarios.extend(pair)

        # ── Negative scenarios (per blocker mandatory check) ────────
        for check in rules.get("mandatory_checks", []) or []:
            if check.get("severity") != "blocker":
                continue
            # Skip checks that don't apply to this transaction context
            applies_to = check.get("applies_to") or []
            if applies_to and "cross_border" in applies_to and not is_cross_border:
                continue
            for rail in active_rails[:1]:  # one negative per check is enough
                scenarios.append(_negative(
                    sid, region, rail, schemes.get(rail) or {}, check,
                ))

        # ── Regulatory scenarios (per compliance pack) ──────────────
        for pack in rules.get("compliance_packs", []) or []:
            if compliance_packs and pack["id"] not in compliance_packs:
                continue
            for rail in active_rails[:1]:
                scenarios.append(_regulatory(
                    sid, region, rail, schemes.get(rail) or {}, pack, rules,
                ))

        # ── Operational scenarios (cut-off + retry + holiday) ───────
        for rail in active_rails:
            scheme = schemes.get(rail) or {}
            scenarios.append(_operational_cutoff(sid, region, rail, scheme, rules))
            scenarios.append(_operational_retry(sid, region, rail, scheme, rules))

    # Truncate to max_scenarios but always preserve the happy paths first
    if len(scenarios) > max_scenarios:
        scenarios = scenarios[:max_scenarios]
    return scenarios


# ─── Scenario builders ───────────────────────────────────────────────────────


def _happy_path(sid, region: str, rail: str, scheme: dict[str, Any],
                rules: dict[str, Any], compliance_packs: list[str],
                cross_border: bool) -> dict[str, Any]:
    currency = rules.get("currency", "USD")
    settled = scheme.get("settlement", "settled")
    msg_fmt = (scheme.get("message_format") or "").split()[0] or "ISO 20022"
    sample_amount = 50000 if currency == "ZAR" else 1000

    given = (
        f"An authenticated retail customer in {rules.get('region_name', region)} "
        f"with sufficient {currency} balance and a verified beneficiary"
    )
    when = (
        f"The customer initiates a {_currency_format(sample_amount, currency)} "
        f"{rail} transfer with all mandatory checks passing"
    )
    then = (
        f"The payment is accepted, a {msg_fmt} message is dispatched, "
        f"and settlement completes per {settled}"
    )

    return {
        "scenario_id": next(sid),
        "title": f"Happy path — {_currency_format(sample_amount, currency)} {rail} transfer in {region}",
        "category": "happy_path",
        "rail": rail,
        "region": region,
        "tags": [rail, region] + (compliance_packs[:2] if compliance_packs else []),
        "given": given,
        "when": when,
        "then": then,
        "rule_references": [
            f"{region.lower()}.yaml#schemes.{rail}",
            f"iso20022#{msg_fmt}",
        ],
        "citations": [],
    }


def _boundary_pair(sid, region: str, rail: str, scheme: dict[str, Any],
                   threshold: dict[str, Any]) -> list[dict[str, Any]]:
    tid = threshold["id"]
    value = threshold["value"]
    currency = threshold.get("currency", "USD")
    pack = threshold.get("pack", "")
    direction = threshold.get("direction", "gte")

    below = max(0, value - 1)
    above = value + 1

    below_label = _currency_format(below, currency)
    above_label = _currency_format(above, currency)
    threshold_label = _currency_format(value, currency)

    if direction == "gte":
        below_then = (
            f"The transaction proceeds without triggering "
            f"{threshold.get('name', tid)} reporting"
        )
        above_then = (
            f"The transaction triggers {threshold.get('name', tid)} "
            f"reporting per {pack or 'regulator'} requirements"
        )
    else:  # lte
        below_then = (
            f"The transaction completes inside the {threshold.get('name', tid)} window"
        )
        above_then = (
            f"The transaction breaches the {threshold.get('name', tid)} window "
            f"and is escalated"
        )

    rule_ref = f"{region.lower()}.yaml#thresholds.{tid}"

    return [
        {
            "scenario_id": next(sid),
            "title": f"Boundary — {below_label} (just below {threshold.get('name', tid)})",
            "category": "boundary",
            "rail": rail,
            "region": region,
            "tags": list(filter(None, [rail, region, "threshold_below", pack])),
            "given": "An authenticated customer initiating a qualifying transfer",
            "when": f"The amount is {below_label} (1 unit below the {threshold_label} threshold)",
            "then": below_then,
            "rule_references": [rule_ref],
            "citations": [],
        },
        {
            "scenario_id": next(sid),
            "title": f"Boundary — {above_label} (just above {threshold.get('name', tid)})",
            "category": "boundary",
            "rail": rail,
            "region": region,
            "tags": list(filter(None, [rail, region, "threshold_above", pack])),
            "given": "An authenticated customer initiating a qualifying transfer",
            "when": f"The amount is {above_label} (1 unit above the {threshold_label} threshold)",
            "then": above_then,
            "rule_references": [rule_ref],
            "citations": [],
        },
    ]


def _negative(sid, region: str, rail: str, scheme: dict[str, Any],
              check: dict[str, Any]) -> dict[str, Any]:
    cid = check["id"]
    description = check.get("description", "mandatory check")
    pack = check.get("pack", "")

    return {
        "scenario_id": next(sid),
        "title": f"Negative — Violates {cid}",
        "category": "negative",
        "rail": rail,
        "region": region,
        "tags": list(filter(None, [rail, region, "validation", pack])),
        "given": "An authenticated customer attempting a transfer",
        "when": f"The submission violates the rule: {description}",
        "then": (
            f"The submission is rejected with a validation error citing "
            f"{pack or 'the relevant regulation'} and no debit occurs"
        ),
        "rule_references": [f"{region.lower()}.yaml#mandatory_checks.{cid}"],
        "citations": [],
    }


def _regulatory(sid, region: str, rail: str, scheme: dict[str, Any],
                pack: dict[str, Any], rules: dict[str, Any]) -> dict[str, Any]:
    pid = pack["id"]
    name = pack.get("name", pid)

    return {
        "scenario_id": next(sid),
        "title": f"Regulatory — {name} enforcement",
        "category": "regulatory",
        "rail": rail,
        "region": region,
        "tags": list(filter(None, [rail, region, pid, "compliance"])),
        "given": f"A transaction that falls under {name}",
        "when": "The regulatory check executes during the payment lifecycle",
        "then": (
            f"The transaction is processed in line with {name} controls; "
            f"any required filing or block is performed correctly"
        ),
        "rule_references": [f"{region.lower()}.yaml#compliance_packs.{pid}"],
        "citations": [{"doc": pack.get("name", pid), "section": None, "url": None}],
    }


def _operational_cutoff(sid, region: str, rail: str, scheme: dict[str, Any],
                        rules: dict[str, Any]) -> dict[str, Any]:
    cutoffs = scheme.get("cut_offs") or []
    last_cut = cutoffs[-1] if cutoffs else None
    cut_label = (last_cut or {}).get("time_sast") or scheme.get("operating_hours") or "the daily cut-off"

    return {
        "scenario_id": next(sid),
        "title": f"Operational — {rail} submission after final cut-off",
        "category": "operational",
        "rail": rail,
        "region": region,
        "tags": [rail, region, "cut_off"],
        "given": f"A customer initiating a {rail} transfer near the daily window close",
        "when": f"The submission lands after {cut_label}",
        "then": (
            "The transfer is accepted but settlement is deferred to the next "
            "business day, with the expected settlement date shown to the customer"
        ),
        "rule_references": [f"{region.lower()}.yaml#schemes.{rail}.cut_offs"],
        "citations": [],
    }


def _operational_retry(sid, region: str, rail: str, scheme: dict[str, Any],
                       rules: dict[str, Any]) -> dict[str, Any]:
    op = rules.get("operational", {}) or {}
    retries = op.get("retry_policy", {}).get("max_retries", 3)

    return {
        "scenario_id": next(sid),
        "title": f"Operational — Beneficiary bank timeout with retry exhaustion ({rail})",
        "category": "operational",
        "rail": rail,
        "region": region,
        "tags": [rail, region, "timeout", "retry"],
        "given": f"An in-flight {rail} payment to a beneficiary bank that does not respond within SLA",
        "when": f"All {retries} configured retries exhaust without acknowledgement",
        "then": (
            "The payment moves to a 'pending investigation' state, funds remain "
            "held, and an operations alert is raised for manual reconciliation"
        ),
        "rule_references": [f"{region.lower()}.yaml#operational.retry_policy"],
        "citations": [],
    }
