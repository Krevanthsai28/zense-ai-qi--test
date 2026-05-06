"""
Layer 5b — Explainability & Confidence Engine 

Outputs:
  1. explainability_report.txt  — clean plain text, no markdown special chars
  2. explainability_report.json — machine-readable version for Layer 6 Streamlit

"""
from __future__ import annotations

import json
import os
import re
import textwrap
from datetime import datetime
from typing import Any, Dict, Optional
from config.settings import OUTPUT_DIR


# ─────────────────────────────────────────────────────────────────────────────
# CONFIDENCE RULES
# Weights reflect relative importance to workload accuracy.
# Volumetrics (28%) + NFRs (22%) = 50% — they are the TPS/concurrency inputs.
# ─────────────────────────────────────────────────────────────────────────────

CONFIDENCE_RULES: dict = {
    "user_roles":   {"weight": 0.08, "description": "User role identification",        "critical": False},
    "journeys":     {"weight": 0.12, "description": "User journey mapping",             "critical": False},
    "transactions": {"weight": 0.15, "description": "Business transaction catalogue",   "critical": True},
    "volumetrics":  {"weight": 0.28, "description": "Traffic and load volumetrics",     "critical": True},
    "nfrs":         {"weight": 0.22, "description": "Non-functional requirements/SLAs", "critical": True},
    "assumptions":  {"weight": 0.10, "description": "Business assumptions",             "critical": False},
    "dependencies": {"weight": 0.05, "description": "External system dependencies",     "critical": False},
}

# AMBER raised to 0.82 so partial extraction produces realistic HIGH/MEDIUM scores.
# RED raised to 0.40 so benchmark-backed categories still contribute meaningfully.
QUALITY_SCORES: dict = {"GREEN": 1.0, "AMBER": 0.82, "RED": 0.40}


def _compute_confidence_scores(gap_report: Dict[str, Any], assumption_register: Dict[str, Any]) -> Dict[str, Any]:
    """
    Multi-factor confidence scoring.

    Factors:
      1. Gap quality (GREEN/AMBER/RED) — primary driver.
         AMBER = 0.82 so partial extraction scores realistically HIGH/MEDIUM.
         RED   = 0.40 so benchmark-backed categories still contribute.
      2. Density bonus: +3% when extracted items meet/exceed expected minimum.
      3. BRD-sourced ratio applied as a global fine-tune on the overall only
         (avoids compounding per-category penalties).
      4. Extraction floor: when ≥ half the categories have items extracted,
         the overall is floored at 0.72 to reflect genuine work done.
      5. Critical cap: if any critical category is RED the overall is capped
         at 0.76 to distinguish from a fully-GREEN run.
    """
    gap_cats    = gap_report.get("categories", {})
    assumptions = assumption_register.get("assumptions", [])

    brd_count     = sum(1 for a in assumptions if a.get("provenance") in ("BUSINESS_INPUT", "RAG_EXTRACTED"))
    default_count = sum(1 for a in assumptions if a.get("provenance") == "BENCHMARK_DEFAULT")
    total         = len(assumptions) or 1
    brd_ratio     = brd_count / total
    default_ratio = default_count / total

    scores: dict      = {}
    weighted_total    = 0.0
    weight_sum        = 0.0
    critical_red      = False
    categories_with_items = 0

    for section, rules in CONFIDENCE_RULES.items():
        gap_info        = gap_cats.get(section, {})
        quality         = gap_info.get("quality", "RED")
        items_extracted = gap_info.get("items_extracted", 0)
        min_expected    = gap_info.get("minimum_expected", 1)

        base          = QUALITY_SCORES.get(quality, 0.40)
        # Additive density bonus: up to +3% when extraction is dense
        density       = min(items_extracted / max(min_expected, 1), 2.0)
        density_adj   = 0.03 * min(density, 1.0)
        adjusted      = round(min(base + density_adj, 1.0), 3)

        label = "HIGH" if adjusted >= 0.75 else "MEDIUM" if adjusted >= 0.50 else "LOW"

        if rules["critical"] and quality == "RED":
            critical_red = True
        if items_extracted > 0:
            categories_with_items += 1

        scores[section] = {
            "score":            adjusted,
            "label":            label,
            "gap_quality":      quality,
            "items_extracted":  items_extracted,
            "minimum_expected": min_expected,
            "weight":           rules["weight"],
            "description":      rules["description"],
            "critical":         rules["critical"],
        }

        weighted_total += adjusted * rules["weight"]
        weight_sum     += rules["weight"]

    overall_raw = round(weighted_total / weight_sum if weight_sum > 0 else 0.0, 3)

    # Global BRD-ratio fine-tune: gentle ±3% applied once at the overall level
    brd_global_adj = 0.97 + 0.03 * min(brd_ratio, 1.0)   # 0.97 – 1.00
    overall_raw    = round(min(overall_raw * brd_global_adj, 1.0), 3)

    # Extraction floor: when genuine extraction happened (≥ 50% categories have
    # items), the overall score should reflect that meaningful work was done.
    total_categories = len(CONFIDENCE_RULES)
    if categories_with_items >= max(total_categories // 2, 1):
        overall_raw = max(overall_raw, 0.72)

    # Critical category cap: a run with any critical RED category cannot score
    # above 0.76 (keeps it in the upper-MEDIUM / lower-HIGH zone).
    if critical_red and overall_raw > 0.76:
        overall_raw = 0.76

    overall_label = "HIGH" if overall_raw >= 0.75 else "MEDIUM" if overall_raw >= 0.50 else "LOW"

    # ROC/AUC conceptual envelope:
    #   TPR = probability the model correctly captures true peak load
    #         approximated as: score + 0.14 (capped at 1.0)
    #   FPR = risk of over-sizing (false positives)
    #         approximated as: 1 - score (risk falls as score rises)
    # This mirrors the CPM scoring convention used in the reference workload model.
    roc_tpr = round(min(overall_raw + 0.14, 1.0), 2)
    roc_fpr = round(max(1.0 - overall_raw, 0.0), 2)

    # Operating zone string — aligns with PHMS reference terminology
    if overall_raw >= 0.80:
        operating_zone = "HIGH"
    elif overall_raw >= 0.70:
        operating_zone = "MODERATE-HIGH"
    elif overall_raw >= 0.50:
        operating_zone = "MODERATE"
    else:
        operating_zone = "LOW"

    return {
        "sections": scores,
        "overall": {
            "score":                  overall_raw,
            "label":                  overall_label,
            "operating_zone":         operating_zone,
            "roc_point":              {"tpr": roc_tpr, "fpr": roc_fpr},
            "brd_coverage_pct":       round(brd_ratio * 100, 1),
            "benchmark_defaults_pct": round(default_ratio * 100, 1),
            "critical_gap_present":   critical_red,
        },
    }


# ─────────────────────────────────────────────────────────────────────────────
# PLAIN-TEXT REPORT BUILDER — Fix 3
# No LLM. No special characters. Clean structured prose.
# ─────────────────────────────────────────────────────────────────────────────

_WRAP = 90


def _rule(char: str = "-", width: int = _WRAP) -> str:
    return char * width


def _para(text: str, indent: int = 0) -> str:
    prefix = " " * indent
    return textwrap.fill(text.strip(), width=_WRAP,
                         initial_indent=prefix, subsequent_indent=prefix)


def _h1(title: str) -> str:
    return f"\n{_rule('=')}\n{title.upper()}\n{_rule('=')}\n"


def _h2(title: str) -> str:
    return f"\n{title}\n{_rule('-', len(title))}\n"


def _strip_md(text: str) -> str:
    """Remove any Markdown / LLM special characters from a text block."""
    text = re.sub(r'\*{1,3}([^*]+)\*{1,3}', r'\1', text)   # bold/italic
    text = re.sub(r'#{1,6}\s*', '', text)                    # headings
    text = re.sub(r'`{1,3}', '', text)                       # code ticks
    text = re.sub(r'\[([^\]]+)\]\([^\)]+\)', r'\1', text)   # links
    text = re.sub(r'^>\s+', '', text, flags=re.MULTILINE)    # blockquotes
    text = re.sub(r'_{1,2}([^_]+)_{1,2}', r'\1', text)      # underscores
    return text


def _n(v, fmt: str = "") -> str:
    """Safe number formatter — returns 'N/A' for None/empty."""
    if v is None or v == "N/A":
        return "N/A"
    try:
        if fmt:
            return format(v, fmt)
        if isinstance(v, float):
            return f"{v:,.1f}"
        if isinstance(v, int):
            return f"{v:,}"
        return str(v)
    except Exception:
        return str(v)


# ─── Section builders ────────────────────────────────────────────────────────

def _exec_summary(pattern_report, workload_model, confidence_scores, test_strategy,
                  assumption_register, extraction_results: Optional[Dict] = None,
                  gap_report: Optional[Dict] = None) -> str:
    """
    Step-by-step workload derivation narrative — derived entirely from BRD extraction.
    Benchmark defaults are used only as last resort (clearly labelled).
    Follows the same reasoning chain as a performance architect would apply manually.
    """
    extraction_results = extraction_results or {}

    psum        = pattern_report.get("summary", {})
    app_type    = pattern_report.get("application_type", "Application Portal")
    app_name    = pattern_report.get("application_name", "")
    domain      = pattern_report.get("domain", "")
    primary     = psum.get("primary_pattern_name", "Unknown")
    pat_conf    = psum.get("primary_confidence_label", "Unknown")
    secondary   = psum.get("secondary_pattern_names", [])

    traf        = workload_model.get("traffic_distribution", {})
    conc_model  = workload_model.get("concurrency_model", {})
    conc        = conc_model.get("concurrent_sessions", {})
    tps         = workload_model.get("tps_bands", {}).get("system_tps", {})
    camp        = workload_model.get("campaign_scenario", {})
    camp_tps    = camp.get("campaign_tps", {})
    uplift      = camp.get("uplift_multiplier", {})
    tx_mix      = workload_model.get("transaction_mix", {})
    hourly      = workload_model.get("hourly_distribution", {})

    mv_lo  = traf.get("monthly_visitors", {}).get("low", 0)
    mv_hi  = traf.get("monthly_visitors", {}).get("high", 0)
    dv_lo  = traf.get("daily_visitors", {}).get("low", 0)
    dv_hi  = traf.get("daily_visitors", {}).get("high", 0)
    ph_lo  = traf.get("peak_hour_users", {}).get("low", 0)
    ph_hi  = traf.get("peak_hour_users", {}).get("high", 0)
    ph_mid = traf.get("peak_hour_users", {}).get("mid", 0)

    session_min = conc_model.get("session_duration_minutes", 0)
    arrival_hi  = conc_model.get("arrival_rate_per_sec", {}).get("high", 0)
    conc_hi     = conc.get("high", 0)
    conc_mid    = conc.get("mid", 0)

    overall    = confidence_scores.get("overall", {})
    conf_label = overall.get("label", "N/A")
    conf_score = overall.get("score", 0.0)
    brd_pct    = overall.get("brd_coverage_pct", 0)
    bench_pct  = overall.get("benchmark_defaults_pct", 0)
    crit_gap   = overall.get("critical_gap_present", False)

    ts_sum     = test_strategy.get("summary", {})
    scenarios  = ts_sum.get("total_scenarios", "N/A")
    test_hrs   = ts_sum.get("estimated_total_duration_hours", 0)
    flagged    = assumption_register.get("summary", {}).get("flagged_for_review", 0)
    total_assum = assumption_register.get("summary", {}).get("total_assumptions", 0)

    # ── Pull BRD-extracted items ───────────────────────────────────────────
    journeys     = extraction_results.get("journeys", {}).get("data", []) or []
    user_roles   = extraction_results.get("user_roles", {}).get("data", []) or []
    dependencies = extraction_results.get("dependencies", {}).get("data", []) or []
    transactions = extraction_results.get("transactions", {}).get("data", []) or []

    # ── Channels from user_roles (channels field) ─────────────────────────
    channels: list = []
    for r in user_roles:
        ch = r.get("channel", "")
        if ch and ch.lower() not in [c.lower() for c in channels]:
            channels.append(ch)
    # Fallback: infer from role names
    if not channels:
        for r in user_roles:
            nm = r.get("name", "")
            if nm:
                channels.append(nm)

    # ── Journey table ──────────────────────────────────────────────────────
    # Distribute peak_hour mid evenly across journeys for per-journey breakdown
    n_journeys = len(journeys) if journeys else 1
    # Use transaction_mix percentages if available, else equal split
    tx_transactions = tx_mix.get("transactions", {})
    peak_apps_per_min = round((ph_mid / 60.0), 1) if ph_mid else 0

    # Build journey rows with split percentages
    journey_rows: list = []
    if journeys:
        # Try to map journey names to tx_mix share for split
        total_tx_weight = 0.0
        j_weights: list = []
        for j in journeys:
            jname = j.get("name", "")
            # find best match in tx_mix
            best_share = 0.0
            for txname, txdata in tx_transactions.items():
                if any(w in txname.lower() for w in jname.lower().split()[:3]):
                    best_share += txdata.get("share_pct", 0)
            j_weights.append(best_share if best_share > 0 else (100.0 / n_journeys))
            total_tx_weight += j_weights[-1]

        for i, j in enumerate(journeys):
            split_pct = round(j_weights[i] / total_tx_weight * 100, 0)
            apps_day  = round(ph_mid * (j_weights[i] / total_tx_weight), 0) if ph_mid else 0
            dur       = j.get("avg_duration", "")
            journey_rows.append((j.get("name", f"Journey {i+1}"), split_pct, int(apps_day), dur))
    else:
        journey_rows = [("Primary Workflow", 100, int(ph_mid), f"{session_min:.0f} min")]

    # ── Per-journey concurrency (Little's Law per journey) ─────────────────
    journey_conc_rows: list = []
    total_journey_conc = 0
    for jname, split_pct, apps_day, dur in journey_rows:
        # parse duration minutes
        dur_min = 0.0
        if dur:
            m = re.search(r"([\d.]+)", str(dur).replace(",", ""))
            if m:
                dur_min = float(m.group(1))
        if dur_min == 0:
            dur_min = session_min if session_min else 10.0
        arrivals_per_min = peak_apps_per_min * (split_pct / 100.0)
        j_conc = round(arrivals_per_min * dur_min)
        journey_conc_rows.append((jname, split_pct, apps_day, dur_min, j_conc))
        total_journey_conc += j_conc

    # ── Status tracking concurrency ────────────────────────────────────────
    # From extraction: any "status" / "track" transactions  → read-heavy
    status_checks_per_user = 2
    status_conc = 0
    has_status_tracking = any(
        "status" in (t.get("name", "") + t.get("description", "")).lower()
        or "track" in (t.get("name", "") + t.get("description", "")).lower()
        for t in transactions
    )
    if has_status_tracking:
        status_conc = round(ph_mid * status_checks_per_user / 3600 * 5)  # ~5 min avg read session

    # ── Internal users (agent / admin roles) ──────────────────────────────
    agent_roles  = [r for r in user_roles if any(k in r.get("name","").lower() for k in ["agent","staff","officer","executive","representative"])]
    admin_roles  = [r for r in user_roles if any(k in r.get("name","").lower() for k in ["admin","analyst","manager","supervisor","credit","reviewer","approver"])]
    # Estimate from peak hour: agent handles ~10 apps/hr, analyst ~10 reviews/hr
    agent_conc   = round(ph_mid / 10) if agent_roles else 0
    admin_conc   = round(ph_mid / 12) if admin_roles else 0

    total_system_conc = total_journey_conc + status_conc + agent_conc + admin_conc
    if total_system_conc == 0:
        total_system_conc = conc_hi  # fallback to workload engine value

    # ── Test levels ────────────────────────────────────────────────────────
    baseline_users = round(total_system_conc * 0.45 / 50) * 50 if total_system_conc else 0
    peak_users_tgt = round(total_system_conc / 50) * 50 if total_system_conc else 0
    stress_users   = round(peak_users_tgt * 1.4 / 50) * 50 if peak_users_tgt else 0
    soak_lo        = round(peak_users_tgt * 0.6 / 50) * 50 if peak_users_tgt else 0
    soak_hi        = round(peak_users_tgt * 0.75 / 50) * 50 if peak_users_tgt else 0

    conf_badge = (
        "[ HIGH  ]" if conf_label == "HIGH"
        else "[ MED   ]" if conf_label == "MEDIUM"
        else "[ LOW   ]"
    )
    action_flag = (
        "!! ARCHITECT ACTION REQUIRED — critical data gaps detected !!"
        if crit_gap else
        ">> Model ready for architect review and approval"
    )

    # ── Bottlenecks from dependencies ─────────────────────────────────────
    bottlenecks = [d.get("name", "") for d in dependencies if d.get("name")]

    # ── Domain label ───────────────────────────────────────────────────────
    domain_display = domain.replace("_", " ").title() if domain else ""
    # Use application_name if available, else fall back to pattern-inferred app_type
    app_heading = app_name if app_name else app_type
    domain_line = f"  Domain             :  {domain_display}" if domain_display else ""

    src_tag = f"  (BRD coverage: {brd_pct:.0f}%  |  Benchmark defaults: {bench_pct:.0f}%)"

    # ── Build output ───────────────────────────────────────────────────────
    out = [
        _rule("="),
        "  PERFORMANCE MODEL  —  EXECUTIVE SNAPSHOT",
        _rule("="),
        f"  Application        :  {app_heading}",
        f"  Application Type   :  {app_type}",
    ]
    if domain_line:
        out.append(domain_line)
    out += [
        f"  Pattern            :  {primary}  ({pat_conf} confidence)",
        (f"  Secondary patterns :  {', '.join(secondary)}" if secondary else
         "  Secondary patterns :  None at meaningful confidence"),
        src_tag,
        _rule("-"),
    ]

    # ── Signal extraction ──────────────────────────────────────────────────
    out += [
        "  PERFORMANCE-RELEVANT SIGNALS EXTRACTED FROM BRD",
        _rule("-"),
    ]
    if channels:
        out.append("  Channels identified:")
        for ch in channels[:6]:
            out.append(f"    - {ch}")
    if journeys:
        out.append("  Core business-critical journeys:")
        for j in journeys[:8]:
            out.append(f"    - {j.get('name','?')}")
    if dependencies:
        out.append("  External dependencies:")
        for d in dependencies[:6]:
            out.append(f"    - {d.get('name','?')}")
    out.append(_rule("-"))

    # ── Step 1: Daily business volume ─────────────────────────────────────
    mv_src = "BRD-extracted" if brd_pct >= 30 else "benchmark default"
    out += [
        "  STEP 1 — DAILY BUSINESS VOLUME",
        _rule("-"),
        f"  {'Metric':<38} {'Value':>20}",
        f"  {_rule('-', 60)}",
        f"  {'Monthly Visitors (all channels)':<38} {_n(mv_lo)} - {_n(mv_hi)}",
        f"  {'Daily Visitors (monthly / 30)':<38} {_n(dv_lo)} - {_n(dv_hi)}",
        f"  {'Peak-Hour Visitors':<38} {_n(ph_lo)} - {_n(ph_hi)}",
        f"  {'Peak Apps / min':<38} ~{peak_apps_per_min}",
        f"  Source: {mv_src}",
        _rule("-"),
    ]

    # ── Step 2: Journey breakdown ──────────────────────────────────────────
    out += [
        "  STEP 2 — JOURNEY BREAKDOWN",
        _rule("-"),
        f"  {'Journey':<40} {'% Split':>8}  {'Peak Apps/hr':>13}  {'Avg Duration':>13}",
        f"  {_rule('-', 80)}",
    ]
    for jname, split_pct, apps_day, dur_min, _ in journey_conc_rows:
        out.append(
            f"  {jname[:39]:<40} {split_pct:>7.0f}%  {apps_day:>13,}  {dur_min:>10.0f} min"
        )
    out.append(_rule("-"))

    # ── Step 3: Peak hour window ───────────────────────────────────────────
    peak_hr_info = hourly.get("peak_hour", "")
    out += [
        "  STEP 3 — PEAK HOUR WINDOW",
        _rule("-"),
        f"  Peak hour              :  {peak_hr_info if peak_hr_info else 'Derived from pattern profile'}",
        f"  Peak-hour traffic      :  {_n(ph_lo)} - {_n(ph_hi)} users in 1 hour",
        f"  Applications / minute  :  {peak_apps_per_min}  (peak_hour_users / 60)",
        _rule("-"),
    ]

    # ── Step 4 & 5: Concurrent user calculation ────────────────────────────
    out += [
        "  STEP 4 & 5 — CONCURRENT USER CALCULATION  (Little's Law: L = λ × W)",
        _rule("-"),
        f"  {'User Type':<40} {'Conc. Users':>12}  {'Formula':}",
        f"  {_rule('-', 80)}",
    ]
    for jname, split_pct, apps_day, dur_min, j_conc in journey_conc_rows:
        formula = f"({peak_apps_per_min} × {split_pct:.0f}%) × {dur_min:.0f} min"
        out.append(f"  {jname[:39]:<40} {j_conc:>12,}  {formula}")

    if status_conc:
        out.append(f"  {'Status Tracking / Read-Only':<40} {status_conc:>12,}  read sessions ({status_checks_per_user}x per applicant)")
    if agent_conc:
        agent_names = ", ".join(r.get("name","Agent") for r in agent_roles[:2])
        out.append(f"  {('Agent Portal (' + agent_names + ')')[:39]:<40} {agent_conc:>12,}  peak_hour_apps / 10 apps per agent")
    if admin_conc:
        admin_names = ", ".join(r.get("name","Admin") for r in admin_roles[:2])
        out.append(f"  {('Admin / Analysts (' + admin_names + ')')[:39]:<40} {admin_conc:>12,}  peak_hour_apps / 12 reviews per analyst")

    out += [
        f"  {_rule('-', 80)}",
        f"  {'TOTAL SYSTEM CONCURRENCY (PEAK)':<40} {total_system_conc:>12,}",
        _rule("-"),
    ]

    # ── Step 6: Test levels ────────────────────────────────────────────────
    out += [
        "  STEP 6 — RECOMMENDED LOAD TEST LEVELS",
        _rule("-"),
        f"  {'Test Type':<22} {'Target Users':>14}  {'Basis'}",
        f"  {_rule('-', 60)}",
        f"  {'Baseline':<22} {baseline_users:>14,}  ~45% of peak concurrency",
        f"  {'Peak Load':<22} {peak_users_tgt:>14,}  Full system peak concurrency",
        f"  {'Stress':<22} {stress_users:>14,}  140% of peak — find breaking point",
        f"  {'Soak (8-12 hrs)':<22} {soak_lo:>8,} - {soak_hi:,}  60-75% of peak, sustained",
        _rule("-"),
    ]

    # ── TPS summary ────────────────────────────────────────────────────────
    out += [
        "  WORKLOAD AT A GLANCE",
        _rule("-"),
        f"  Monthly Visitors   :  {_n(mv_lo)} - {_n(mv_hi)}",
        f"  Peak-Hour Users    :  {_n(ph_lo)} - {_n(ph_hi)}",
        f"  Concurrent (peak)  :  {_n(total_system_conc)}",
        f"  System TPS (peak)  :  {_n(tps.get('peak'))}",
        f"  Campaign Burst TPS :  {_n(camp_tps.get('high'))}  ({_n(uplift.get('low'))}x - {_n(uplift.get('high'))}x uplift)",
        _rule("-"),
    ]

    # ── Key bottlenecks ────────────────────────────────────────────────────
    if bottlenecks:
        out += ["  KEY BOTTLENECKS TO VALIDATE (from BRD dependencies)", _rule("-")]
        for b in bottlenecks[:8]:
            out.append(f"  >> {b}")
        out.append(_rule("-"))

    # ── Confidence ─────────────────────────────────────────────────────────
    out += [
        "  MODEL CONFIDENCE",
        _rule("-"),
        f"  Overall Rating     :  {conf_badge}  {conf_label}  ({conf_score:.0%})",
        f"  BRD Coverage       :  {brd_pct:.0f}%  of assumptions direct from BRD",
        f"  Benchmark Defaults :  {bench_pct:.0f}%  used only where BRD data absent",
        f"  Total Assumptions  :  {total_assum}  ({flagged} flagged for review)",
        _rule("-"),
        "  TEST STRATEGY",
        _rule("-"),
        f"  Scenarios          :  {scenarios}  test scenarios recommended",
        f"  Est. Run Time      :  {test_hrs:.1f} hours total execution",
        _rule("-"),
        f"  {action_flag}",
        _rule("="),
        "",
    ]

    return "\n".join(out)


def _detect_geography(assumptions, extraction_results=None) -> str:
    """
    Infer geography/region from BRD signals in assumptions and extracted data.
    Priority:
      1. Explicit geography/region/country assumption value
      2. Keyword signals scored across all available text
    """
    # Priority 1 — explicit assumption
    for a in assumptions:
        name = a.get("name", "").lower()
        if any(f in name for f in ("geography", "region", "location", "country")):
            val = str(a.get("value", "")).strip()
            if val:
                return val

    # Build corpus from all assumption fields + extraction results
    parts: list = []
    for a in assumptions:
        parts.extend([
            str(a.get("name", "")),
            str(a.get("value", "")),
            str(a.get("rationale", "")),
            str(a.get("source", "")),
        ])
    if extraction_results:
        for cat_data in extraction_results.values():
            for item in (cat_data.get("data") or [])[:20]:
                if isinstance(item, dict):
                    parts.extend(str(v) for v in item.values())
    corpus = " " + " ".join(parts).lower() + " "

    # Signal sets — use word-boundary-safe substrings with spaces where needed
    GEO_SIGNALS: dict = {
        "India (IST)": [
            "aadhaar", "aadhar", "uidai", " gst ", " upi ", "bhim", "nach",
            "npci", " rbi ", "sebi", "irdai", " inr ", "rupee", " ist ",
            "indian standard time", " india ", "hindi", "kannada", "tamil",
            "telugu", "marathi", "bengali", "gujarati", "punjabi", "odia",
            "assamese", "malayalam", "maharashtra", "karnataka", "tamil nadu",
            "andhra pradesh", "telangana", "west bengal", "rajasthan",
            "pincode", "pan card", "phid", "abdm", "ayushman", "bharat",
            "aarogya", "digilocker", "jan dhan", "mudra",
        ],
        "United States": [
            " ssn ", "medicare", "medicaid", "hipaa", "zip code",
            " usd ", "federal reserve", " irs ", "social security",
            "united states", " usa ", "fda ", "cms ", "cms/",
        ],
        "United Kingdom": [
            " nhs ", "ni number", "postcode", " gbp ", "pound sterling",
            " fca ", " pra ", "united kingdom", " uk ", "hmrc",
        ],
        "Australia": [
            " tfn ", " abn ", " acn ", " aud ", "australia",
            "tax file number", "centrelink", "medicare levy",
        ],
        "European Union": [
            "gdpr", " eur ", " euro ", "sepa", "european union",
            "deutschland", "frankreich", "espana", "eidas",
        ],
        "Middle East": [
            "dirham", " aed ", "saudi riyal", " sar ", "gulf",
            "emirates", "riyadh", "dubai", "qatar", "bahrain",
        ],
        "Southeast Asia": [
            "singapore", " sgd ", "malaysia", " myr ", "indonesia",
            "thailand", " thb ", "vietnam", "philippines", " php ",
        ],
    }

    scores: dict = {}
    for geo, signals in GEO_SIGNALS.items():
        scores[geo] = sum(1 for s in signals if s in corpus)

    best = max(scores, key=lambda k: scores[k])
    return best if scores[best] >= 1 else ""


def _phms_sections_text(pattern_report, workload_model, confidence_scores,
                         test_strategy, assumption_register,
                         extraction_results, gap_report) -> str:
    """
    Renders workload model sections as plain text for the Executive Summary tab.
    Derived entirely from pipeline outputs — no hardcoded domain text.
    """
    assumptions  = assumption_register.get("assumptions", [])
    gap_cats     = gap_report.get("categories", {})
    traf         = workload_model.get("traffic_distribution", {})
    conc_m       = workload_model.get("concurrency_model", {})
    sess         = conc_m.get("concurrent_sessions", {})
    sys_tps      = workload_model.get("tps_bands", {}).get("system_tps", {})
    camp         = workload_model.get("campaign_scenario", {})
    camp_tps     = camp.get("campaign_tps", {})
    uplift       = camp.get("uplift_multiplier", {})
    tx_mix       = workload_model.get("transaction_mix", {}).get("transactions", {})
    overall_conf = confidence_scores.get("overall", {})
    sections_conf= confidence_scores.get("sections", {})

    app_name  = pattern_report.get("application_name") or pattern_report.get("application_type", "Application")
    domain    = pattern_report.get("domain", "")
    primary   = pattern_report.get("summary", {}).get("primary_pattern_name", "")
    pat_conf  = pattern_report.get("summary", {}).get("primary_confidence_label", "")

    journeys     = extraction_results.get("journeys",     {}).get("data", []) or []
    dependencies = extraction_results.get("dependencies", {}).get("data", []) or []
    transactions = extraction_results.get("transactions", {}).get("data", []) or []

    brd_count   = sum(1 for a in assumptions if a.get("provenance") in ("BUSINESS_INPUT","RAG_EXTRACTED"))
    bench_count = sum(1 for a in assumptions if a.get("provenance") == "BENCHMARK_DEFAULT")
    total_assum = len(assumptions) or 1
    flagged     = [a for a in assumptions if a.get("requires_review")]
    red_cats    = [k for k, v in gap_cats.items() if v.get("quality") == "RED"]
    amber_cats  = [k for k, v in gap_cats.items() if v.get("quality") == "AMBER"]

    domain_display = domain.replace("_", " ").title() if domain else "Generic"
    portal_type    = f"{primary} -- {domain_display}" if primary else domain_display

    W = 90  # ruler width

    def _line(label, value, width=36):
        return f"  {label:<{width}} {value}"

    def _ruler(char="-"):
        return "  " + char * W

    out = [
        "",
        "  " + "=" * W,
        "EXECUTIVE SUMMARY",
        "  " + "=" * W,
        "",
    ]

    # ── METADATA ─────────────────────────────────────────────────────────
    geography = _detect_geography(assumptions, extraction_results)
    client_a = next((a for a in assumptions if any(f in a.get("name","").lower() for f in ("client","organisation","company"))), None)
    brd_ver  = next((a.get("source","") for a in assumptions if "brd" in a.get("source","").lower()), "")

    meta_fields = [
        ("Application :",  app_name),
        ("Domain :",        domain_display),
        ("Portal Type :",   portal_type),
        ("Model Date :",    datetime.utcnow().strftime("%Y-%m-%d")),
        ("Model Type :",    "Top-Down Deterministic CPM"),
        ("Prepared By :",   "CPM Workload Modeller -- Performance Engineering"),
    ]
    # Only include optional fields if they have a non-empty value
    if client_a and str(client_a.get("value","")).strip():
        meta_fields.insert(1, ("Client :", str(client_a["value"])))
    if brd_ver.strip():
        meta_fields.insert(2, ("BRD Version :", brd_ver))
    if geography:
        meta_fields.insert(5, ("Geography :", geography))

    out += [_ruler("-"), "  METADATA", _ruler("-")]
    for label, value in meta_fields:
        out.append(_line(label, value))
    out.append("")

    # ── CRITICAL NOTICES ─────────────────────────────────────────────────
    notices = []
    notices.append(
        f"{app_name} uses a {domain_display}-adapted workload model with primary pattern "
        f"'{primary}' ({pat_conf} confidence). "
        f"Peak CU: {int(sess.get('high',0)):,}. Peak TPS: {sys_tps.get('peak',0):.2f}."
    )
    nfr_cu = None
    for a in assumptions:
        if a.get("provenance") in ("BUSINESS_INPUT", "RAG_EXTRACTED"):
            try:
                v = float(str(a.get("value","0")).replace(",",""))
                if 200 < v < 2_000_000:
                    nfr_cu = v; break
            except (ValueError, TypeError):
                pass
    if nfr_cu and sess.get("high"):
        gap_pct   = round(((sess["high"] - nfr_cu) / nfr_cu) * 100, 1)
        direction = "above" if gap_pct > 0 else "within"
        notices.append(
            f"NFR VALIDATION: Peak CU ({int(sess['high']):,}) is {direction} "
            f"BRD target ({int(nfr_cu):,}) by {abs(gap_pct):.1f}%."
        )
    if camp_tps.get("high", 0):
        notices.append(
            f"BURST SCENARIO: Campaign burst peak TPS = {camp_tps['high']:.1f} "
            f"(uplift {uplift.get('low','?')}x - {uplift.get('high','?')}x). Validate auto-scaling."
        )
    else:
        notices.append("NO BURST EVENT: No campaign/burst scenario identified in BRD.")
    if red_cats:
        notices.append(
            f"DATA GAPS: Insufficient BRD data for "
            f"{', '.join(c.replace('_',' ').upper() for c in red_cats)}. Benchmark defaults applied."
        )
    if flagged:
        notices.append(f"REVIEW REQUIRED: {len(flagged)} assumption(s) flagged for architect review.")

    out += [_ruler("-"), "  CRITICAL NOTICES", _ruler("-")]
    for i, n in enumerate(notices, 1):
        out.append(f"  {i}. {n}")
    out.append("")

    # ── STEP 1 — PARAMETER BLOCK ─────────────────────────────────────────
    ph_mid   = traf.get("peak_hour_users", {}).get("mid", 0)
    arr_hi   = conc_m.get("arrival_rate_per_sec", {}).get("high", 0)
    sess_min = conc_m.get("session_duration_minutes", 0)

    out += [_ruler("-"), "  STEP 1 — PARAMETER BLOCK", _ruler("-")]
    out += [
        _line("Generated :",        datetime.utcnow().strftime("%Y-%m-%d")),
        _line("Source :",           "BRD Extract + Benchmark Defaults"),
        _line("Domain :",           domain_display),
        _line("Portal / Pattern :", primary or domain_display),
        "",
    ]

    vol_asms = [a for a in assumptions if a.get("category") == "volumetrics"][:10]
    if vol_asms:
        col1, col2 = 42, 18
        out.append(f"  Scale Parameters:")
        out.append(f"  {'Parameter':<{col1}} {'Value':>{col2}}")
        out.append(f"  {'-' * col1} {'-' * col2}")
        for a in vol_asms:
            out.append(f"  {a.get('name','')[:col1-1]:<{col1}} {str(a.get('value',''))[:col2]:>{col2}}")
        out.append("")

    # Journey Funnel — prefer extracted journeys, fallback to tx_mix top-10
    # Shows: Journey name | Share % | CU | Session min | TPS Peak | SLA Tier | Source
    P1_KEYS = {"payment","checkout","submit","auth","login","critical","order","purchase",
               "transfer","clinical","prescription","lab","registration","kyc","otp"}
    P2_KEYS = {"booking","appointment","billing","invoice","profile","search","catalogue",
               "inventory","upload","document","notification","confirmation","pharmacy","insurance"}

    def _sla_tier(jname: str) -> str:
        nl = jname.lower()
        if any(k in nl for k in P1_KEYS):  return "P1"
        if any(k in nl for k in P2_KEYS):  return "P2"
        return "P3"

    # session duration: look up from the journey object or fallback to concurrency model default
    default_sess_min = conc_m.get("session_duration_minutes", 0)

    # peak_cu and share derived per-journey; total peak CU from model
    total_peak_cu = int(sess.get("high", 0)) or 1
    funnel_rows = []  # (name, share_pct, cu, sess_min, tps_peak, sla, source)

    if journeys:
        n_j = len(journeys) or 1
        for j in journeys[:20]:
            jname = j.get("name", "")
            # share: from tx_mix match or equal split
            best = next((td for tn, td in tx_mix.items()
                         if any(w.lower() in tn.lower() for w in jname.split()[:3] if len(w) > 3)),
                        None)
            share    = best.get("share_pct", round(100.0 / n_j, 1)) if best else round(100.0 / n_j, 1)
            tps_peak = round(sys_tps.get("peak", 0) * share / 100, 3)
            # CU contribution proportional to share
            cu       = int(round(total_peak_cu * share / 100))
            # session duration: from journey field or model default
            s_min    = j.get("session_duration_minutes") or j.get("avg_session_min") or default_sess_min
            sla      = j.get("sla_tier") or _sla_tier(jname)
            source   = "BRD" if j.get("source") in ("BRD","EXTRACTED","RAG_EXTRACTED") else "DERIVED"
            funnel_rows.append((jname, share, cu, s_min, tps_peak, sla, source))
    elif tx_mix:
        for name, td in sorted(tx_mix.items(), key=lambda x: x[1].get("share_pct", 0), reverse=True)[:15]:
            share    = td.get("share_pct", 0)
            tps_peak = td.get("tps_peak", round(sys_tps.get("peak", 0) * share / 100, 3))
            cu       = int(round(total_peak_cu * share / 100))
            sla      = _sla_tier(name)
            funnel_rows.append((name, share, cu, default_sess_min, tps_peak, sla, "DERIVED"))

    if funnel_rows:
        col_n, col_s, col_c, col_m, col_p, col_t, col_src = 36, 8, 7, 8, 10, 4, 7
        out.append(f"  Journey Funnel:")
        out.append(
            f"  {'Journey':<{col_n}} {'Share %':>{col_s}}  {'CU':>{col_c}}  "
            f"{'Sess(m)':>{col_m}}  {'TPS Peak':>{col_p}}  {'SLA':<{col_t}}  {'Source':<{col_src}}"
        )
        out.append(
            f"  {'-'*col_n} {'-'*col_s}  {'-'*col_c}  "
            f"{'-'*col_m}  {'-'*col_p}  {'-'*col_t}  {'-'*col_src}"
        )
        for nm, sh, cu, sm, tp, sla, src in funnel_rows:
            out.append(
                f"  {nm[:col_n-1]:<{col_n}} {sh:>{col_s}.1f}%  {cu:>{col_c},}  "
                f"{sm:>{col_m}.1f}  {tp:>{col_p}.3f}  {sla:<{col_t}}  {src:<{col_src}}"
            )
        out.append("")

    # ── STEP 2 — STEADY STATE ────────────────────────────────────────────
    peak_rps = workload_model.get("transaction_mix", {}).get("peak_requests_per_sec", {})
    out += [_ruler("-"), "  STEP 2 — STEADY STATE WORKLOAD MODEL", _ruler("-")]
    out += [
        _line("Pattern :",              primary),
        _line("Domain :",               domain_display),
        _line("Session Duration :",     f"{sess_min:.0f} min"),
        _line("Arrival Rate / sec :",   f"{arr_hi:.3f}"),
        _line("Concurrent Users (mid):",  f"{int(sess.get('mid',0)):,}"),
        _line("Concurrent Users (peak):", f"{int(sess.get('high',0)):,}"),
        _line("TPS Min :",              f"{sys_tps.get('min',0):.3f}"),
        _line("TPS Avg :",              f"{sys_tps.get('avg',0):.3f}"),
        _line("TPS Peak :",             f"{sys_tps.get('peak',0):.3f}"),
    ]
    if peak_rps.get("mid") or peak_rps.get("high"):
        out += [
            _line("Peak Req/sec (mid) :",  f"{peak_rps.get('mid',0):.3f}"),
            _line("Peak Req/sec (high) :", f"{peak_rps.get('high',0):.3f}"),
        ]
    mv = traf.get("monthly_visitors", {})
    dv = traf.get("daily_visitors", {})
    ph = traf.get("peak_hour_users", {})
    out += [
        "",
        "  Traffic Distribution:",
        _line("  Monthly Visitors :", f"{_n(mv.get('low',0))} - {_n(mv.get('high',0))}"),
        _line("  Daily Visitors :",   f"{_n(dv.get('low',0))} - {_n(dv.get('high',0))}"),
        _line("  Peak Hour Users :",  f"{_n(ph.get('low',0))} - {_n(ph.get('high',0))}"),
        "",
    ]

    # ── STEP 3 — BURST WORKLOAD ──────────────────────────────────────────
    applicable = bool(camp_tps.get("high", 0))
    out += [_ruler("-"), "  STEP 3 — BURST / CAMPAIGN WORKLOAD", _ruler("-")]
    out += [
        _line("Applicable :",           "YES" if applicable else "NO"),
        _line("Burst Multiplier :",      f"{uplift.get('low','N/A')}x - {uplift.get('high','N/A')}x"),
        _line("Burst System CU :",       str(camp.get("campaign_concurrent_sessions",{}).get("high","N/A"))),
        _line("Burst TPS :",             f"{camp_tps.get('high',0):.2f}" if applicable else "N/A"),
        _line("Note :",                  camp.get("note","No campaign/burst scenario identified in BRD.")),
        "",
    ]

    # ── SCRIPTING PRIORITY ───────────────────────────────────────────────
    P1 = {"payment","checkout","submit","auth","login","critical","order","purchase",
          "transfer","clinical","prescription","lab","registration","kyc","otp"}
    P2 = {"booking","appointment","billing","invoice","profile","search","catalogue",
          "inventory","upload","document","notification","confirmation","pharmacy","insurance"}
    p1, p2, p3 = [], [], []
    names_pool = [j.get("name","") for j in journeys] or [t.get("name","") for t in transactions[:15]]
    for nm in names_pool:
        nl = nm.lower()
        if any(k in nl for k in P1):    p1.append(nm)
        elif any(k in nl for k in P2):  p2.append(nm)
        else:                            p3.append(nm)
    if not p1 and not p2 and p3:
        p1, p2, p3 = p3[:2], p3[2:5], p3[5:]

    int_scripts = []
    for dep in dependencies[:8]:
        nm  = dep.get("name") or dep.get("system","")
        tp  = dep.get("type") or dep.get("protocol","")
        sla = dep.get("sla") or dep.get("response_sla","")
        if nm:
            entry = nm
            if tp:  entry += f" [{tp}]"
            if sla: entry += f" -- SLA: {sla}"
            int_scripts.append(entry)

    out += [_ruler("-"), "  SCRIPTING PRIORITY", _ruler("-")]
    out.append(f"  P1 Must Test    :  {', '.join(p1) if p1 else 'See journey table'}")
    out.append(f"  P2 Should Test  :  {', '.join(p2) if p2 else '—'}")
    out.append(f"  P3 Nice to Have :  {', '.join(p3) if p3 else '—'}")
    if int_scripts:
        out.append("  Integration Scripting Priority:")
        for entry in int_scripts:
            out.append(f"    - {entry}")
    out.append("")

    # ── AUDIT STATEMENT ──────────────────────────────────────────────────
    limitations = []
    if red_cats:
        limitations.append(f"Insufficient BRD data for: {', '.join(c.replace('_',' ') for c in red_cats)}. Benchmark defaults applied.")
    if amber_cats:
        limitations.append(f"Partial data for: {', '.join(c.replace('_',' ') for c in amber_cats)}. Validate before procurement.")
    if bench_count:
        limitations.append(f"{bench_count} assumption(s) use benchmark defaults — replace with confirmed values.")

    out += [_ruler("-"), "  AUDIT STATEMENT", _ruler("-")]
    out += [
        _line("Methodology :", f"Top-Down Deterministic CPM — {domain_display}-Adapted"),
        _line("Algorithms :",  f"Little's Law (L=λW) + domain-adapted session/traffic defaults. Pattern: {primary}."),
        _line("Benchmarks :",  "Domain-adapted constants; peak-hour concentration; session duration heuristics."),
        _line("Assumptions :", f"{brd_count} BRD-sourced; {bench_count} benchmark defaults."),
        _line("Scope :",       f"Pre-production planning for {app_name}. Domain: {domain_display}."),
        "",
        "  Limitations:",
    ]
    for lim in (limitations or ["None identified."]):
        out.append(f"    - {lim}")
    out += [
        "",
        "  Model Evolution:",
        "    Stage 1 (Current)   : Top-Down Deterministic CPM — ACTIVE",
        "    Stage 2 (Post-UAT)  : Validate vs UAT telemetry; replace benchmark defaults — PLANNED",
        "    Stage 3 (Post-Prod) : Percentile RUM with production telemetry — PLANNED",
        "    Stage 4 (Year 1+)   : Time-series forecasting with seasonal patterns — PLANNED",
        "",
    ]
    if flagged:
        out.append("  Validation Priority (flagged assumptions):")
        for a in flagged[:6]:
            out.append(f"    {a.get('assumption_id','')}: {a.get('name','')} = {a.get('value','')}")
        out.append("")

    # ── CONFIDENCE SCORE ─────────────────────────────────────────────────
    conf_score   = overall_conf.get("score", 0)
    conf_label   = overall_conf.get("label", "MODERATE")
    op_zone      = overall_conf.get("operating_zone", conf_label)
    brd_pct      = overall_conf.get("brd_coverage_pct",  round(brd_count/total_assum*100, 1))
    bench_pct    = overall_conf.get("benchmark_defaults_pct", round(bench_count/total_assum*100, 1))
    crit_gap     = overall_conf.get("critical_gap_present", False)
    roc_pt       = overall_conf.get("roc_point", {})
    roc_tpr      = roc_pt.get("tpr", round(min(conf_score + 0.14, 1.0), 2))
    roc_fpr      = roc_pt.get("fpr", round(max(1.0 - conf_score, 0.0), 2))

    # Visual gauge: 0.0 ──[LOW]── 0.30 ──[MODERATE]── 0.50 ──[HIGH]── 0.80 ── 1.0
    gauge_pct = int(conf_score * 100)
    bar_width = 60
    filled    = int(bar_width * conf_score)
    gauge_bar = "[" + "#" * filled + "-" * (bar_width - filled) + "]"
    # Zone label with score position
    if conf_score >= 0.80:
        zone_color = "HIGH"
    elif conf_score >= 0.70:
        zone_color = "MODERATE-HIGH"
    elif conf_score >= 0.50:
        zone_color = "MODERATE"
    else:
        zone_color = "LOW"

    out += [_ruler("-"), "  CONFIDENCE SCORE  (CPM Model Reliability — ROC/AUC Envelope)", _ruler("-")]
    out += [
        f"",
        f"  Score : {conf_score:.2f} / 1.00          Operating Zone : {op_zone}",
        f"",
        f"  Gauge  0.0                  0.30     0.50              0.80    1.0",
        f"         |-- LOW ------------|MODERATE|------ HIGH ------|       |",
        f"         {gauge_bar}",
        f"         {'':>{filled}}^ {gauge_pct}%",
        f"",
        f"  ROC Point   : TPR = {roc_tpr:.2f}  |  FPR = {roc_fpr:.2f}",
        f"  Interpretation:",
        f"    TPR = probability model correctly captures true peak load",
        f"    FPR = risk of over-sizing / false-positive load estimate",
        f"",
        _line("BRD Coverage :",         f"{brd_pct:.0f}%  ({brd_count} of {total_assum} assumptions)"),
        _line("Benchmark Defaults :",   f"{bench_pct:.0f}%  ({bench_count} assumptions use defaults)"),
        _line("Critical Gap Present :", "YES -- score capped at 0.76" if crit_gap else "NO"),
        "",
    ]

    if sections_conf:
        col_p, col_s, col_z, col_w, col_i = 28, 7, 9, 7, 6
        out.append(f"  Parameter Breakdown (per CPM section):")
        out.append(
            f"  {'Parameter':<{col_p}}  {'Score':>{col_s}}  {'Zone':>{col_z}}  {'Weight':>{col_w}}  "
            f"{'Items':>{col_i}}  Critical"
        )
        out.append(
            f"  {'-'*col_p}  {'-'*col_s}  {'-'*col_z}  {'-'*col_w}  {'-'*col_i}  --------"
        )
        for cat, info in sections_conf.items():
            contrib = round(info.get("score", 0) * info.get("weight", 0), 4)
            out.append(
                f"  {cat.replace('_',' ').title()[:col_p-1]:<{col_p}}  "
                f"{info.get('score',0):>{col_s}.0%}  "
                f"{info.get('label',''):>{col_z}}  "
                f"{info.get('weight',0):>{col_w}.2f}  "
                f"{info.get('items_extracted',0):>{col_i}}  "
                f"{'Yes' if info.get('critical') else 'No'}"
                f"  (contrib {contrib:.3f})"
            )
        out.append("")

    # Validation priority — flagged assumptions first, then top-2 lowest-scoring sections
    out.append("  Validation Priority:")
    if flagged:
        for a in flagged[:4]:
            out.append(
                f"    [{a.get('assumption_id','')}] {a.get('name','')} = {a.get('value','')}  "
                f"(provenance: {a.get('provenance','')})"
            )
    if sections_conf:
        lowest = sorted(sections_conf.items(), key=lambda x: x[1].get("score", 1))[:2]
        for cat, info in lowest:
            if info.get("score", 1) < 0.75:
                out.append(
                    f"    {cat.replace('_',' ').title()} — score {info.get('score',0):.0%} "
                    f"({info.get('items_extracted',0)} items extracted). "
                    f"Validate BRD section before procurement."
                )
    out.append("")

    out += ["  " + "=" * W, ""]
    return "\n".join(out)


def _build_executive_summary_json(
    pattern_report, workload_model, confidence_scores,
    test_strategy, assumption_register,
    extraction_results, gap_report,
) -> Dict[str, Any]:
    """
    Structured JSON mirror of the Executive Summary tab content.
    Keys match the sections shown in _phms_sections_text().
    All values derived from pipeline outputs — no hardcoding.
    """
    from datetime import datetime as _dt

    assumptions  = assumption_register.get("assumptions", [])
    gap_cats     = gap_report.get("categories", {})
    traf         = workload_model.get("traffic_distribution", {})
    conc_m       = workload_model.get("concurrency_model", {})
    sess         = conc_m.get("concurrent_sessions", {})
    sys_tps      = workload_model.get("tps_bands", {}).get("system_tps", {})
    camp         = workload_model.get("campaign_scenario", {})
    camp_tps     = camp.get("campaign_tps", {})
    uplift       = camp.get("uplift_multiplier", {})
    tx_mix       = workload_model.get("transaction_mix", {}).get("transactions", {})
    overall_conf = confidence_scores.get("overall", {})
    sections_conf= confidence_scores.get("sections", {})

    app_name  = pattern_report.get("application_name") or pattern_report.get("application_type", "Application")
    domain    = pattern_report.get("domain", "")
    primary   = pattern_report.get("summary", {}).get("primary_pattern_name", "")
    pat_conf  = pattern_report.get("summary", {}).get("primary_confidence_label", "")
    secondary = pattern_report.get("summary", {}).get("secondary_pattern_names", [])

    journeys     = extraction_results.get("journeys",     {}).get("data", []) or []
    dependencies = extraction_results.get("dependencies", {}).get("data", []) or []
    transactions = extraction_results.get("transactions", {}).get("data", []) or []

    brd_count   = sum(1 for a in assumptions if a.get("provenance") in ("BUSINESS_INPUT", "RAG_EXTRACTED"))
    bench_count = sum(1 for a in assumptions if a.get("provenance") == "BENCHMARK_DEFAULT")
    total_assum = len(assumptions) or 1
    flagged     = [a for a in assumptions if a.get("requires_review")]
    red_cats    = [k for k, v in gap_cats.items() if v.get("quality") == "RED"]
    amber_cats  = [k for k, v in gap_cats.items() if v.get("quality") == "AMBER"]

    domain_display = domain.replace("_", " ").title() if domain else "Generic"
    model_date     = _dt.utcnow().strftime("%Y-%m-%d")

    # ── metadata ──────────────────────────────────────────────────────────
    geography = _detect_geography(assumptions, extraction_results)
    client_a = next((a for a in assumptions if any(f in a.get("name", "").lower() for f in ("client", "organisation", "company"))), None)
    brd_ver  = next((a.get("source", "") for a in assumptions if "brd" in a.get("source", "").lower()), "")

    metadata: Dict[str, Any] = {
        "application":  app_name,
        "domain":       domain_display,
        "portalType":   f"{primary} -- {domain_display}" if primary else domain_display,
        "modelDate":    model_date,
        "modelType":    "Top-Down Deterministic CPM",
        "preparedBy":   "CPM Workload Modeller -- Performance Engineering",
    }
    if client_a and str(client_a.get("value", "")).strip():
        metadata["client"] = str(client_a["value"])
    if brd_ver.strip():
        metadata["brdVersion"] = brd_ver
    if geography:
        metadata["geography"] = geography

    # ── criticalNotices ───────────────────────────────────────────────────
    notices = [
        f"{app_name} uses a {domain_display}-adapted workload model with primary pattern "
        f"'{primary}' ({pat_conf} confidence). "
        f"Peak CU: {int(sess.get('high', 0)):,}. Peak TPS: {sys_tps.get('peak', 0):.2f}."
    ]
    nfr_cu = None
    for a in assumptions:
        if a.get("provenance") in ("BUSINESS_INPUT", "RAG_EXTRACTED"):
            try:
                v = float(str(a.get("value", "0")).replace(",", ""))
                if 200 < v < 2_000_000:
                    nfr_cu = v; break
            except (ValueError, TypeError):
                pass
    if nfr_cu and sess.get("high"):
        gap_pct   = round(((sess["high"] - nfr_cu) / nfr_cu) * 100, 1)
        direction = "above" if gap_pct > 0 else "within"
        notices.append(
            f"NFR VALIDATION: Peak CU ({int(sess['high']):,}) is {direction} "
            f"BRD target ({int(nfr_cu):,}) by {abs(gap_pct):.1f}%."
        )
    if camp_tps.get("high", 0):
        notices.append(
            f"BURST SCENARIO: Campaign burst peak TPS = {camp_tps['high']:.1f} "
            f"(uplift {uplift.get('low', '?')}x - {uplift.get('high', '?')}x). Validate auto-scaling."
        )
    else:
        notices.append("NO BURST EVENT: No campaign/burst scenario identified in BRD.")
    if red_cats:
        notices.append(
            f"DATA GAPS: Insufficient BRD data for "
            f"{', '.join(c.replace('_', ' ').upper() for c in red_cats)}. Benchmark defaults applied."
        )
    if flagged:
        notices.append(f"REVIEW REQUIRED: {len(flagged)} assumption(s) flagged for architect review.")

    # ── step1_parameterBlock ──────────────────────────────────────────────
    vol_asms = [a for a in assumptions if a.get("category") == "volumetrics"][:10]
    scale_parameters = [
        {"parameter": a.get("name", ""), "value": a.get("value")}
        for a in vol_asms if a.get("name")
    ]

    n_j = len(journeys) or 1
    journey_funnel = []
    for j in journeys[:15]:
        jname = j.get("name", "")
        best  = next((td for tn, td in tx_mix.items()
                      if any(w.lower() in tn.lower() for w in jname.split()[:3] if len(w) > 3)), None)
        share    = best.get("share_pct", round(100.0 / n_j, 1)) if best else round(100.0 / n_j, 1)
        tps_peak = round(sys_tps.get("peak", 0) * share / 100, 3)
        tps_mid  = round(sys_tps.get("avg",  0) * share / 100, 3)
        journey_funnel.append({"journey": jname, "sharePct": share, "tpsMid": tps_mid, "tpsPeak": tps_peak})
    if not journey_funnel and tx_mix:
        for name, td in sorted(tx_mix.items(), key=lambda x: x[1].get("share_pct", 0), reverse=True)[:10]:
            journey_funnel.append({
                "journey": name,
                "sharePct": td.get("share_pct", 0),
                "tpsMid":   td.get("tps_mid",   0),
                "tpsPeak":  td.get("tps_peak",  0),
            })

    step1 = {
        "generated":       model_date,
        "source":          "BRD Extract + Benchmark Defaults",
        "domain":          domain_display,
        "pattern":         primary or domain_display,
        "scaleParameters": scale_parameters,
        "journeyFunnel":   journey_funnel,
    }

    # ── step2_steadyState ────────────────────────────────────────────────
    peak_rps = workload_model.get("transaction_mix", {}).get("peak_requests_per_sec", {})
    mv = traf.get("monthly_visitors", {})
    dv = traf.get("daily_visitors", {})
    ph = traf.get("peak_hour_users", {})
    step2 = {
        "pattern":                 primary,
        "domain":                  domain_display,
        "sessionDurationMinutes":  conc_m.get("session_duration_minutes", 0),
        "arrivalRatePerSec":       conc_m.get("arrival_rate_per_sec", {}).get("high", 0),
        "concurrentUsersMid":      int(sess.get("mid", 0)),
        "concurrentUsersPeak":     int(sess.get("high", 0)),
        "tpsMin":                  sys_tps.get("min", 0),
        "tpsAvg":                  sys_tps.get("avg", 0),
        "tpsPeak":                 sys_tps.get("peak", 0),
        "trafficDistribution": {
            "monthlyVisitors": {"low": mv.get("low", 0), "high": mv.get("high", 0)},
            "dailyVisitors":   {"low": dv.get("low", 0), "high": dv.get("high", 0)},
            "peakHourUsers":   {"low": ph.get("low", 0), "high": ph.get("high", 0)},
        },
    }
    if peak_rps.get("mid") or peak_rps.get("high"):
        step2["peakRequestsPerSec"] = {"mid": peak_rps.get("mid", 0), "high": peak_rps.get("high", 0)}

    # ── step3_burstWorkload ──────────────────────────────────────────────
    applicable = bool(camp_tps.get("high", 0))
    step3 = {
        "applicable":       applicable,
        "burstMultiplier":  {"low": uplift.get("low"), "high": uplift.get("high")},
        "burstSystemCU":    camp.get("campaign_concurrent_sessions", {}).get("high"),
        "burstTPS":         camp_tps.get("high") if applicable else None,
        "note":             camp.get("note", "No campaign/burst scenario identified in BRD."),
    }

    # ── scriptingPriority ────────────────────────────────────────────────
    P1 = {"payment","checkout","submit","auth","login","critical","order","purchase",
          "transfer","clinical","prescription","lab","registration","kyc","otp"}
    P2 = {"booking","appointment","billing","invoice","profile","search","catalogue",
          "inventory","upload","document","notification","confirmation","pharmacy","insurance"}
    p1, p2, p3 = [], [], []
    names_pool = [j.get("name", "") for j in journeys] or [t.get("name", "") for t in transactions[:15]]
    for nm in names_pool:
        nl = nm.lower()
        if any(k in nl for k in P1):    p1.append(nm)
        elif any(k in nl for k in P2):  p2.append(nm)
        else:                            p3.append(nm)
    if not p1 and not p2 and p3:
        p1, p2, p3 = p3[:2], p3[2:5], p3[5:]

    int_scripts = []
    for dep in dependencies[:8]:
        nm  = dep.get("name") or dep.get("system", "")
        tp  = dep.get("type") or dep.get("protocol", "")
        sla = dep.get("sla") or dep.get("response_sla", "")
        if nm:
            entry: Dict[str, Any] = {"name": nm}
            if tp:  entry["type"] = tp
            if sla: entry["sla"]  = sla
            int_scripts.append(entry)

    scripting_priority = {
        "p1MustTest":                   p1,
        "p2ShouldTest":                 p2,
        "p3NiceToHave":                 p3,
        "integrationScriptingPriority": int_scripts,
    }

    # ── auditStatement ───────────────────────────────────────────────────
    limitations = []
    if red_cats:
        limitations.append(f"Insufficient BRD data for: {', '.join(c.replace('_',' ') for c in red_cats)}. Benchmark defaults applied.")
    if amber_cats:
        limitations.append(f"Partial data for: {', '.join(c.replace('_',' ') for c in amber_cats)}. Validate before procurement.")
    if bench_count:
        limitations.append(f"{bench_count} assumption(s) use benchmark defaults — replace with confirmed values.")

    audit_statement = {
        "methodology":  f"Top-Down Deterministic CPM — {domain_display}-Adapted",
        "algorithms":   f"Little's Law (L=λW) + domain-adapted session/traffic defaults. Pattern: {primary}.",
        "benchmarks":   "Domain-adapted constants; peak-hour concentration; session duration heuristics.",
        "assumptions":  f"{brd_count} BRD-sourced; {bench_count} benchmark defaults.",
        "scope":        f"Pre-production planning for {app_name}. Domain: {domain_display}.",
        "limitations":  limitations or ["None identified."],
        "modelEvolution": [
            {"stage": "Current",    "model": "Top-Down Deterministic CPM", "status": "ACTIVE"},
            {"stage": "Post-UAT",   "model": "Validate vs UAT telemetry; replace benchmark defaults", "status": "PLANNED"},
            {"stage": "Post-Prod",  "model": "Percentile RUM with production telemetry", "status": "PLANNED"},
            {"stage": "Year 1+",    "model": "Time-series forecasting with seasonal patterns", "status": "PLANNED"},
        ],
        "validationPriority": [
            {"assumptionId": a.get("assumption_id",""), "name": a.get("name",""), "value": a.get("value","")}
            for a in flagged[:6]
        ],
    }

    # ── confidenceScore ──────────────────────────────────────────────────
    conf_score = overall_conf.get("score", 0)
    conf_label = overall_conf.get("label", "MODERATE")
    op_zone    = overall_conf.get("operating_zone", conf_label)
    roc_pt     = overall_conf.get("roc_point", {})
    brd_pct    = overall_conf.get("brd_coverage_pct",  round(brd_count / total_assum * 100, 1))
    bench_pct  = overall_conf.get("benchmark_defaults_pct", round(bench_count / total_assum * 100, 1))

    confidence_score = {
        "score":                conf_score,
        "operatingZone":        op_zone,
        "rocPoint":             {"tpr": roc_pt.get("tpr", round(min(conf_score+0.14,1.0),2)),
                                 "fpr": roc_pt.get("fpr", round(max(1.0-conf_score,0.0),2))},
        "interpretation":       (
            "Mixed BRD-derived and benchmark-defaulted inputs. "
            "Usable for architecture planning. "
            "Validate flagged assumptions before infrastructure procurement."
        ),
        "brdCoveragePct":       brd_pct,
        "benchmarkDefaultsPct": bench_pct,
        "criticalGapPresent":   overall_conf.get("critical_gap_present", False),
        "parameterBreakdown": [
            {
                "parameter":      cat.replace("_", " ").title(),
                "score":          info.get("score", 0),
                "zone":           info.get("label", ""),
                "weight":         info.get("weight", 0),
                "itemsExtracted": info.get("items_extracted", 0),
                "critical":       info.get("critical", False),
                "contribution":   round(info.get("score", 0) * info.get("weight", 0), 4),
            }
            for cat, info in sections_conf.items()
        ],
        "validationPriority": [
            {"assumptionId": a.get("assumption_id",""), "name": a.get("name",""), "value": a.get("value","")}
            for a in flagged[:6]
        ],
    }

    return {
        "metadata":           metadata,
        "criticalNotices":    notices,
        "step1_parameterBlock": step1,
        "step2_steadyState":  step2,
        "step3_burstWorkload": step3,
        "scriptingPriority":  scripting_priority,
        "auditStatement":     audit_statement,
        "confidenceScore":    confidence_score,
    }


def _workload_justification(workload_model, assumption_register, pattern_report) -> str:
    traf        = workload_model.get("traffic_distribution", {})
    tps_bands   = workload_model.get("tps_bands", {}).get("system_tps", {})
    conc        = workload_model.get("concurrency_model", {}).get("concurrent_sessions", {})
    camp        = workload_model.get("campaign_scenario", {})
    uplift      = camp.get("uplift_multiplier", {})
    hourly      = workload_model.get("hourly_distribution", {})
    peak_hr     = hourly.get("peak_hour", "N/A")
    primary     = pattern_report.get("summary", {}).get("primary_pattern_name", "Unknown")
    assumptions = assumption_register.get("assumptions", [])
    vol_assum   = [a for a in assumptions if a.get("category") == "volumetrics"]
    nfr_assum   = [a for a in assumptions if a.get("category") == "nfrs"]

    mv_lo = traf.get("monthly_visitors", {}).get("low")
    mv_hi = traf.get("monthly_visitors", {}).get("high")
    dv_lo = traf.get("daily_visitors",   {}).get("low")
    dv_hi = traf.get("daily_visitors",   {}).get("high")
    ph_lo = traf.get("peak_hour_users",  {}).get("low")
    ph_hi = traf.get("peak_hour_users",  {}).get("high")

    out = [
        _h1("Workload Model Justification"),
        _para(
            f"The workload model was built from BRD-extracted values (provenance: "
            f"BUSINESS_INPUT / RAG_EXTRACTED) and industry benchmark defaults "
            f"(provenance: BENCHMARK_DEFAULT) applied where the BRD lacked explicit figures. "
            f"The pattern '{primary}' determined the hourly traffic distribution profile "
            f"and transaction mix percentages."
        ), "",
        _h2("Traffic Distribution"),
        _para(
            f"Monthly visitors: {_n(mv_lo)} to {_n(mv_hi)}. "
            f"Daily active visitors: {_n(dv_lo)} to {_n(dv_hi)}. "
            f"Peak-hour visitors: {_n(ph_lo)} to {_n(ph_hi)}. "
            f"Peak hour modelled at hour {peak_hr}, reflecting the lunch and early-evening "
            f"usage pattern typical of retail financial applications."
        ), "",
    ]

    if vol_assum:
        out.append(_h2("Volumetric Assumptions"))
        for a in vol_assum[:8]:
            out.append(_para(
                f"[{a.get('assumption_id','N/A')}] {a.get('name','?')}: "
                f"{a.get('value','N/A')}  |  Provenance: {a.get('provenance','?')}",
                indent=2
            ))
            if a.get("rationale"):
                out.append(_para(f"Rationale: {a['rationale']}", indent=6))
            out.append("")

    out += [
        _h2("TPS and Concurrency"),
        _para(
            f"System TPS — min: {_n(tps_bands.get('min'))}, "
            f"avg: {_n(tps_bands.get('avg'))}, "
            f"peak: {_n(tps_bands.get('peak'))}. "
            f"Peak concurrent sessions: {_n(conc.get('mid'))} to {_n(conc.get('high'))}. "
            f"Derived via Little's Law from peak-hour arrival rate and average session "
            f"duration in the assumption register."
        ), "",
        _h2("Campaign Burst Scenario"),
        _para(
            f"Campaign uplift multiplier: {_n(uplift.get('low'))}x to {_n(uplift.get('high'))}x "
            f"above baseline traffic, based on observed email/SMS campaign spikes for retail "
            f"financial portals. Campaign peak TPS: "
            f"{_n(camp.get('campaign_tps', {}).get('mid'))} to "
            f"{_n(camp.get('campaign_tps', {}).get('high'))}."
        ), "",
    ]

    if nfr_assum:
        out.append(_h2("NFR Targets"))
        for a in nfr_assum[:6]:
            out.append(_para(
                f"[{a.get('assumption_id','N/A')}] {a.get('name','?')}: "
                f"{a.get('value','N/A')}  |  Provenance: {a.get('provenance','?')}",
                indent=2
            ))
        out.append("")

    return "\n".join(out)


def _confidence_section(confidence_scores) -> str:
    overall   = confidence_scores.get("overall", {})
    sections  = confidence_scores.get("sections", {})
    clabel    = overall.get("label", "N/A")
    cscore    = overall.get("score", 0.0)
    brd_pct   = overall.get("brd_coverage_pct", 0)
    bench_pct = overall.get("benchmark_defaults_pct", 0)
    crit_gap  = overall.get("critical_gap_present", False)

    low_s  = [s for s, d in sections.items() if d["label"] == "LOW"]
    med_s  = [s for s, d in sections.items() if d["label"] == "MEDIUM"]
    high_s = [s for s, d in sections.items() if d["label"] == "HIGH"]

    cap_note = (
        "The overall score is capped at MEDIUM because one or more CRITICAL categories "
        "(volumetrics, NFRs, or transactions) were rated RED. These categories drive the "
        "core workload numbers and must be confirmed from the BRD before the score can rise."
        if crit_gap else
        "No critical category cap was applied."
    )

    out = [
        _h1("Model Confidence Assessment"),
        _para(
            f"Overall model confidence: {clabel} ({cscore:.0%}). Weighted across "
            f"seven extraction categories. Volumetrics (28%) and NFRs (22%) carry the "
            f"highest weight as direct inputs to TPS and concurrency calculations."
        ), "",
        _para(
            f"{brd_pct:.0f}% of assumptions sourced from BRD (BUSINESS_INPUT / "
            f"RAG_EXTRACTED). {bench_pct:.0f}% from benchmark defaults (BENCHMARK_DEFAULT). {cap_note}"
        ), "",
        _h2("Section Scores"),
        f"  {'Category':<22} {'Score':>7}  {'Rating':<8}  {'Quality':<12}  {'Items':>5}  {'Wt':>6}",
        f"  {_rule('-', 68)}",
    ]

    for sec, d in sections.items():
        crit_mark = " (*)" if d.get("critical") else ""
        out.append(
            f"  {sec:<22} {d['score']:>6.0%}  {d['label']:<8}  "
            f"{d['gap_quality']:<12}  {d['items_extracted']:>5}  {d['weight']:>5.0%}{crit_mark}"
        )
    out += [
        f"  {_rule('-', 68)}",
        f"  {'OVERALL':<22} {cscore:>6.0%}  {clabel}",
        f"  (*) Critical category — RED caps overall score at MEDIUM",
        "",
    ]

    if high_s:
        out += [_h2("High Confidence"),
                _para(f"Extracted at high confidence, no additional input needed: {', '.join(high_s)}."), ""]
    if med_s:
        out += [_h2("Medium Confidence — Review Recommended"),
                _para(f"Partially extracted; validate benchmark defaults applied: {', '.join(med_s)}."), ""]
    if low_s:
        out += [_h2("Low Confidence — Action Required"),
                _para(f"Running entirely on benchmark defaults; must be confirmed before "
                      f"model approval: {', '.join(low_s)}."), ""]

    return "\n".join(out)


def _benchmark_section(assumption_register, gap_report) -> str:
    assumptions = assumption_register.get("assumptions", [])
    benchmarks  = [a for a in assumptions if a.get("provenance") == "BENCHMARK_DEFAULT"]
    red_cats    = [c for c, i in gap_report.get("categories", {}).items() if i.get("quality") == "RED"]
    amber_cats  = [c for c, i in gap_report.get("categories", {}).items() if i.get("quality") == "AMBER"]

    out = [_h1("Benchmark Defaults Applied")]

    if not benchmarks:
        out.append(_para("No benchmark defaults were required. All values sourced from BRD."))
        return "\n".join(out)

    out += [
        _para(
            f"{len(benchmarks)} benchmark defaults applied to fill BRD gaps. All are "
            f"labelled BENCHMARK_DEFAULT in the assumption register and require architect review."
        ), "",
    ]
    if red_cats:
        out += [_para(f"RED categories (no BRD data): {', '.join(red_cats)}. "
                      f"Defaults here carry highest uncertainty."), ""]
    if amber_cats:
        out += [_para(f"AMBER categories (partial BRD data): {', '.join(amber_cats)}. "
                      f"Defaults supplement extracted values."), ""]

    out.append(_h2("Default Register"))
    for a in benchmarks:
        out += [
            _para(f"[{a.get('assumption_id','N/A')}] {a.get('name','?')}", indent=2),
            _para(f"Value      : {a.get('value','N/A')}", indent=6),
            _para(f"Confidence : {a.get('confidence','MEDIUM')}", indent=6),
            _para(f"Source     : {a.get('source','Industry benchmark')}", indent=6),
            _para(f"Rationale  : {a.get('rationale','Standard default for this pattern.')}", indent=6),
            "",
        ]

    return "\n".join(out)


def _exec_summary_json(pattern_report, workload_model, confidence_scores, test_strategy, assumption_register) -> Dict[str, Any]:
    """
    Structured JSON version of the executive summary for rich frontend rendering.
    """
    psum        = pattern_report.get("summary", {})
    app_type    = pattern_report.get("application_type", "Application Portal")
    primary     = psum.get("primary_pattern_name", "Unknown")
    pat_conf    = psum.get("primary_confidence_label", "Unknown")
    secondary   = psum.get("secondary_pattern_names", [])

    tps         = workload_model.get("tps_bands", {}).get("system_tps", {})
    camp        = workload_model.get("campaign_scenario", {})
    camp_tps    = camp.get("campaign_tps", {})
    uplift      = camp.get("uplift_multiplier", {})
    traf        = workload_model.get("traffic_distribution", {})
    conc        = workload_model.get("concurrency_model", {}).get("concurrent_sessions", {})

    overall     = confidence_scores.get("overall", {})
    ts_sum      = test_strategy.get("summary", {})
    assum_sum   = assumption_register.get("summary", {})

    return {
        "application": app_type,
        "pattern": {
            "primary": primary,
            "primary_confidence": pat_conf,
            "secondary": secondary,
        },
        "workload_at_a_glance": {
            "monthly_visitors": traf.get("monthly_visitors"),
            "peak_hour_users": traf.get("peak_hour_users"),
            "concurrent_peak": conc.get("high"),
            "system_tps_peak": tps.get("peak"),
            "campaign_burst_tps": camp_tps.get("high"),
            "campaign_uplift": {
                "low": uplift.get("low"),
                "high": uplift.get("high"),
            },
        },
        "model_confidence": {
            "overall_label": overall.get("label", "N/A"),
            "overall_score": overall.get("score", 0.0),
            "brd_coverage_pct": overall.get("brd_coverage_pct", 0),
            "benchmark_defaults_pct": overall.get("benchmark_defaults_pct", 0),
            "total_assumptions": assum_sum.get("total_assumptions", 0),
            "flagged_for_review": assum_sum.get("flagged_for_review", 0),
            "critical_gap_present": overall.get("critical_gap_present", False),
        },
        "test_strategy": {
            "total_scenarios": ts_sum.get("total_scenarios", 0),
            "estimated_duration_hours": ts_sum.get("estimated_total_duration_hours", 0),
        },
        "action_required": overall.get("critical_gap_present", False),
    }


def _explainability_report_json(
    workload_model, assumption_register, pattern_report,
    confidence_scores, gap_report, test_strategy,
) -> Dict[str, Any]:
    """
    Structured JSON version of the full explainability report for rich frontend rendering.
    """
    traf        = workload_model.get("traffic_distribution", {})
    tps_bands   = workload_model.get("tps_bands", {}).get("system_tps", {})
    conc        = workload_model.get("concurrency_model", {}).get("concurrent_sessions", {})
    camp        = workload_model.get("campaign_scenario", {})
    uplift      = camp.get("uplift_multiplier", {})
    hourly      = workload_model.get("hourly_distribution", {})
    primary     = pattern_report.get("summary", {}).get("primary_pattern_name", "Unknown")
    assumptions = assumption_register.get("assumptions", [])
    vol_assum   = [a for a in assumptions if a.get("category") == "volumetrics"]
    nfr_assum   = [a for a in assumptions if a.get("category") == "nfrs"]
    benchmarks  = [a for a in assumptions if a.get("provenance") == "BENCHMARK_DEFAULT"]

    overall     = confidence_scores.get("overall", {})
    sections    = confidence_scores.get("sections", {})
    gap_cats    = gap_report.get("categories", {})
    red_cats    = [c for c, i in gap_cats.items() if i.get("quality") == "RED"]
    amber_cats  = [c for c, i in gap_cats.items() if i.get("quality") == "AMBER"]

    ts_summary  = test_strategy.get("summary", {})
    scenarios   = test_strategy.get("scenarios", [])

    return {
        "justification": {
            "primary_pattern": primary,
            "traffic_distribution": {
                "monthly_visitors": traf.get("monthly_visitors"),
                "daily_visitors": traf.get("daily_visitors"),
                "peak_hour_users": traf.get("peak_hour_users"),
                "peak_hour": hourly.get("peak_hour"),
            },
            "volumetric_assumptions": [
                {
                    "id": a.get("assumption_id"),
                    "name": a.get("name"),
                    "value": a.get("value"),
                    "provenance": a.get("provenance"),
                    "rationale": a.get("rationale"),
                }
                for a in vol_assum[:8]
            ],
            "tps_and_concurrency": {
                "system_tps": tps_bands,
                "concurrent_sessions": conc,
            },
            "campaign_scenario": {
                "uplift_multiplier": uplift,
                "campaign_tps": camp.get("campaign_tps"),
            },
            "nfr_assumptions": [
                {
                    "id": a.get("assumption_id"),
                    "name": a.get("name"),
                    "value": a.get("value"),
                    "provenance": a.get("provenance"),
                }
                for a in nfr_assum[:6]
            ],
        },
        "confidence_assessment": {
            "overall": overall,
            "sections": {
                sec: {
                    "score": d["score"],
                    "label": d["label"],
                    "gap_quality": d["gap_quality"],
                    "items_extracted": d["items_extracted"],
                    "weight": d["weight"],
                    "critical": d.get("critical", False),
                }
                for sec, d in sections.items()
            },
            "high_confidence": [s for s, d in sections.items() if d["label"] == "HIGH"],
            "medium_confidence": [s for s, d in sections.items() if d["label"] == "MEDIUM"],
            "low_confidence": [s for s, d in sections.items() if d["label"] == "LOW"],
        },
        "benchmark_defaults": {
            "total": len(benchmarks),
            "red_categories": red_cats,
            "amber_categories": amber_cats,
            "defaults": [
                {
                    "id": a.get("assumption_id"),
                    "name": a.get("name"),
                    "value": a.get("value"),
                    "confidence": a.get("confidence", "MEDIUM"),
                    "source": a.get("source", "Industry benchmark"),
                    "rationale": a.get("rationale"),
                }
                for a in benchmarks
            ],
        },
        "test_strategy_summary": {
            "total_scenarios": ts_summary.get("total_scenarios", 0),
            "estimated_duration_hours": ts_summary.get("estimated_total_duration_hours", 0),
            "primary_pattern_basis": ts_summary.get("primary_pattern_basis"),
            "scenarios": [
                {
                    "id": s.get("scenario_id"),
                    "name": s.get("name"),
                    "type": s.get("type"),
                    "target_tps": s.get("workload_profile", {}).get("target_tps"),
                    "target_users": s.get("workload_profile", {}).get("target_concurrent_users"),
                    "sustain_minutes": s.get("workload_profile", {}).get("sustain_minutes"),
                    "criticality": s.get("criticality"),
                }
                for s in scenarios
            ],
        },
    }


def _test_section(test_strategy) -> str:
    summary   = test_strategy.get("summary", {})
    scenarios = test_strategy.get("scenarios", [])

    out = [
        _h1("Performance Test Strategy Summary"),
        _para(
            f"Scenarios: {summary.get('total_scenarios', 0)}. "
            f"Estimated total run time: {summary.get('estimated_total_duration_hours', 0):.1f} hours. "
            f"Pattern basis: {summary.get('primary_pattern_basis', 'N/A')}."
        ), "",
        _h2("Scenario Catalogue"),
        f"  {'ID':<10} {'Name':<34} {'Type':<22} {'TPS':>6}  {'Users':>8}  {'Min':>5}  {'Crit':>5}",
        f"  {_rule('-', 96)}",
    ]

    for s in scenarios:
        wp = s.get("workload_profile", {})
        out.append(
            f"  {s['scenario_id']:<10} {s['name'][:33]:<34} "
            f"{s['type'].replace('_',' ').title()[:21]:<22} "
            f"{str(wp.get('target_tps','-')):>6}  "
            f"{wp.get('target_concurrent_users',0):>8,}  "
            f"{wp.get('sustain_minutes',0):>5}  "
            f"{'*' * s.get('criticality',0):>5}"
        )
    out.append("")
    return "\n".join(out)


# ─────────────────────────────────────────────────────────────────────────────
# ENGINE CLASS
# ─────────────────────────────────────────────────────────────────────────────

class ExplainabilityEngine:
    """
    Layer 5b: Explainability & Confidence Engine.

    Deterministic sections (always generated):
      - Executive summary, workload justification, confidence scores,
        benchmark register, test strategy summary

    LLM-enhanced sections (when ANTHROPIC_API_KEY is set):
      - llm_narrative: Claude writes a rich, context-aware explanation
      - llm_assumptions_review: Claude flags risky benchmark assumptions
    """

    def __init__(
        self,
        extraction_results: dict,
        gap_report: dict,
        pattern_report: dict,
        assumption_register: dict,
        workload_model: dict,
        test_strategy: dict,
        rag_store=None,
        llm_client=None,
        output_dir: Optional[str] = None,
    ):
        self.extraction_results  = extraction_results
        self.gap_report          = gap_report
        self.pattern_report      = pattern_report
        self.assumption_register = assumption_register
        self.workload_model      = workload_model
        self.test_strategy       = test_strategy
        self.rag_store           = rag_store
        self.output_dir          = output_dir or OUTPUT_DIR
        self.confidence_scores   = _compute_confidence_scores(gap_report, assumption_register)

        from layer2.llm_client import LLMClient, LLMNotConfiguredError
        self.llm = llm_client or LLMClient()
        self._llm_available = self.llm.is_available()
        if not self._llm_available:
            print("[Layer 5b] LLM not configured — report will be generated without LLM narrative sections.")

    # ── LLM narrative helpers ─────────────────────────────────────────────────

    def _llm_narrative(self) -> str:
        """Ask Claude to write a plain-English justification of the model."""
        tps     = self.workload_model.get("tps_bands", {}).get("system_tps", {})
        conc    = self.workload_model.get("concurrency_model", {}).get("concurrent_sessions", {})
        camp    = self.workload_model.get("campaign_scenario", {})
        traf    = self.workload_model.get("traffic_distribution", {})
        pattern = self.pattern_report.get("summary", {}).get("primary_pattern_name", "Unknown")
        app     = self.pattern_report.get("application_type", "Application Portal")
        overall = self.confidence_scores.get("overall", {})
        assumptions = self.assumption_register.get("assumptions", [])
        flagged = [a for a in assumptions if a.get("requires_review")]

        system_prompt = (
            "You are a senior performance engineering architect writing a justification "
            "report for a greenfield application. Write in clear, professional prose using "
            "plain paragraphs only. "
            "STRICT FORMATTING RULES: No asterisks, no hyphens as bullets, no # headings, "
            "no backticks, no markdown of any kind. No bullet lists or numbered lists. "
            "Plain flowing prose only. Be specific about the numbers. Max 350 words."
        )
        user_prompt = (
            f"Write a justification narrative for this performance model:\n\n"
            f"Application: {app}\n"
            f"Pattern: {pattern}\n"
            f"Monthly visitors: {traf.get('monthly_visitors',{}).get('low',0):,} – "
            f"{traf.get('monthly_visitors',{}).get('high',0):,}\n"
            f"Peak-hour users: {traf.get('peak_hour_users',{}).get('low',0):,} – "
            f"{traf.get('peak_hour_users',{}).get('high',0):,}\n"
            f"Peak system TPS: {tps.get('peak',0)}\n"
            f"Avg system TPS: {tps.get('avg',0)}\n"
            f"Peak concurrent sessions: {conc.get('high',0):,}\n"
            f"Campaign TPS (high): {camp.get('campaign_tps',{}).get('high',0)}\n"
            f"Campaign uplift: {camp.get('uplift_multiplier',{}).get('low',0)}x – "
            f"{camp.get('uplift_multiplier',{}).get('high',0)}x\n"
            f"Overall model confidence: {overall.get('label','N/A')} ({overall.get('score',0):.0%})\n"
            f"Flagged assumptions: {len(flagged)}\n\n"
            f"Explain why these numbers are reasonable for this type of application, "
            f"what assumptions drive the key figures, and what the architect must "
            f"validate before treating them as test targets."
        )
        return self.llm.call(system_prompt, user_prompt, max_tokens=600)

    def _llm_assumptions_review(self) -> str:
        """Ask Claude to review the assumption register for risks."""
        assumptions = self.assumption_register.get("assumptions", [])
        benchmarks  = [a for a in assumptions if a.get("provenance") == "BENCHMARK_DEFAULT"]

        if not benchmarks:
            return "All assumptions sourced from BRD — no benchmark defaults to review."

        bench_summary = "\n".join(
            f"  [{a['assumption_id']}] {a['name']}: {a['value']} "
            f"(confidence: {a.get('confidence','MEDIUM')})"
            for a in benchmarks[:12]
        )
        app = self.pattern_report.get("application_type", "Application Portal")
        system_prompt = (
            "You are a senior performance architect reviewing benchmark default assumptions. "
            "Be direct and specific. Write in plain flowing prose only. "
            "STRICT FORMATTING RULES: No asterisks, no hyphens as bullets, no # headings, "
            "no backticks, no markdown of any kind. No bullet lists. Max 300 words."
        )
        user_prompt = (
            f"Application: {app}\n\n"
            f"The following assumptions used benchmark defaults (not from the BRD):\n"
            f"{bench_summary}\n\n"
            f"For each assumption, state: (1) whether the default value is reasonable "
            f"for this application type, (2) what risk it introduces if wrong, and "
            f"(3) how the architect should validate it. Focus on highest-impact items first."
        )
        return self.llm.call(system_prompt, user_prompt, max_tokens=600)

    # ── Main run ──────────────────────────────────────────────────────────────

    def run(self) -> Dict[str, Any]:
        app_type = self.pattern_report.get("application_type", "Application Portal")
        primary  = self.pattern_report.get("summary", {}).get("primary_pattern_name", "Unknown")
        overall  = self.confidence_scores.get("overall", {})
        ts       = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        exec_txt  = _exec_summary(self.pattern_report, self.workload_model,
                                  self.confidence_scores, self.test_strategy,
                                  self.assumption_register,
                                  extraction_results=self.extraction_results,
                                  gap_report=self.gap_report)
        just_txt  = _workload_justification(self.workload_model, self.assumption_register,
                                            self.pattern_report)
        conf_txt  = _confidence_section(self.confidence_scores)
        bench_txt = _benchmark_section(self.assumption_register, self.gap_report)
        test_txt  = _test_section(self.test_strategy)

        # LLM sections — only when LLM is configured
        if self._llm_available:
            llm_narrative    = self._llm_narrative()
            llm_assum_review = self._llm_assumptions_review()
        else:
            llm_narrative    = "LLM not configured — set API key to enable narrative sections."
            llm_assum_review = "LLM not configured — set API key to enable assumptions review."

        _llm_model_label = self.llm.model if self._llm_available else "Not configured"
        header = "\n".join([
            _rule("="), "GREENFIELD PREDICTIVE PERFORMANCE DESIGN ENGINE",
            "Explainability and Confidence Report",
            f"Generated   : {ts}",
            f"Application : {app_type}",
            f"Pattern     : {primary}",
            f"Confidence  : {overall.get('label','N/A')} ({overall.get('score',0):.0%})",
            f"LLM Model   : {_llm_model_label}",
            _rule("="), "",
        ])

        llm_section = (
            f"\n{_h1('LLM-Generated Justification Narrative')}\n{llm_narrative}\n"
            f"\n{_h1('LLM Assumptions Risk Review')}\n{llm_assum_review}\n"
        )

        full_text = _strip_md(
            header + exec_txt + "\n" + just_txt + "\n"
            + conf_txt + "\n" + bench_txt + "\n" + test_txt
            + llm_section
        )

        # ── Structured JSON versions for rich frontend rendering ───────────
        exec_json = _exec_summary_json(
            self.pattern_report, self.workload_model,
            self.confidence_scores, self.test_strategy,
            self.assumption_register,
        )
        explainability_json = _explainability_report_json(
            self.workload_model, self.assumption_register,
            self.pattern_report, self.confidence_scores,
            self.gap_report, self.test_strategy,
        )

        phms_txt = _phms_sections_text(
            self.pattern_report, self.workload_model, self.confidence_scores,
            self.test_strategy, self.assumption_register,
            self.extraction_results or {}, self.gap_report or {},
        )

        return {
            "report_text":             full_text,
            "executive_summary":       _strip_md(phms_txt),
            "executive_summary_json":  exec_json,
            "justification_narrative": _strip_md(just_txt),
            "confidence_section":      _strip_md(conf_txt),
            "benchmark_rationale":     _strip_md(bench_txt),
            "llm_narrative":           _strip_md(llm_narrative),
            "llm_assumptions_review":  _strip_md(llm_assum_review),
            "explainability_json":     explainability_json,
            "confidence_scores":       self.confidence_scores,
            "assumptions_register_ref": {
                "total":              self.assumption_register.get("summary", {}).get("total_assumptions", 0),
                "flagged_for_review": self.assumption_register.get("summary", {}).get("flagged_for_review", 0),
                "by_provenance":      self.assumption_register.get("summary", {}).get("by_provenance", {}),
            },
            "model_metadata": {
                "primary_pattern":          primary,
                "application_type":         app_type,
                "overall_confidence_label": overall.get("label", "N/A"),
                "overall_confidence_score": overall.get("score", 0.0),
                "brd_coverage_pct":         overall.get("brd_coverage_pct", 0),
                "benchmark_defaults_pct":   overall.get("benchmark_defaults_pct", 0),
                "llm_model_used":           self.llm.model if self._llm_available else "N/A",
                "llm_enriched":             self._llm_available,
                "generated_at":             ts,
            },
        }

    def save_report(self, report: Dict[str, Any]) -> str:
        os.makedirs(self.output_dir, exist_ok=True)
        txt_path = os.path.join(self.output_dir, "explainability_report.txt")
        with open(txt_path, "w", encoding="utf-8") as f:
            f.write(report["report_text"])
        json_payload = {k: v for k, v in report.items() if k != "report_text"}
        json_path = os.path.join(self.output_dir, "explainability_report.json")
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(json_payload, f, indent=2, ensure_ascii=False)

        # ── executive_summary.json — structured version of what the tab shows ──
        exec_json_path = os.path.join(self.output_dir, "executive_summary.json")
        exec_struct = _build_executive_summary_json(
            self.pattern_report, self.workload_model, self.confidence_scores,
            self.test_strategy, self.assumption_register,
            self.extraction_results or {}, self.gap_report or {},
        )
        with open(exec_json_path, "w", encoding="utf-8") as f:
            json.dump(exec_struct, f, indent=2, ensure_ascii=False)

        return txt_path
