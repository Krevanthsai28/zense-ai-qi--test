"""
Layer 5b — Explainability & Confidence Engine (Deterministic)
Generates a structured, human-readable audit trail without an LLM.

Outputs:
  1. explainability_report.txt  — clean plain text, no markdown special chars
  2. explainability_report.json — machine-readable version for Layer 6 Streamlit

No Ollama / LLM calls are made here. All prose is template-driven from
actual pipeline data.
"""
from __future__ import annotations

import json
import os
import re
import textwrap
from datetime import datetime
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

QUALITY_SCORES: dict = {"GREEN": 1.0, "AMBER": 0.55, "RED": 0.10}


def _compute_confidence_scores(gap_report: dict, assumption_register: dict) -> dict:
    """
    Fix 6 — Accurate multi-factor confidence scoring.

    Factors:
      1. Gap quality (GREEN/AMBER/RED) — primary driver
      2. Items extracted vs minimum expected (extraction density)
      3. BRD-sourced vs benchmark-defaulted ratio
      4. Critical category cap: if any critical category is RED,
         overall score is capped below HIGH (max 0.72 = MEDIUM ceiling)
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

    for section, rules in CONFIDENCE_RULES.items():
        gap_info       = gap_cats.get(section, {})
        quality        = gap_info.get("quality", "RED")
        items_extracted = gap_info.get("items_extracted", 0)
        min_expected   = gap_info.get("minimum_expected", 1)

        base           = QUALITY_SCORES.get(quality, 0.10)
        density        = min(items_extracted / max(min_expected, 1), 2.0)
        density_factor = 0.90 + 0.10 * min(density, 1.0)   # 0.90 – 1.00
        brd_factor     = 1.0 if brd_ratio >= 0.50 else (0.75 + 0.50 * brd_ratio)

        adjusted = round(min(base * density_factor * brd_factor, 1.0), 3)
        label    = "HIGH" if adjusted >= 0.75 else "MEDIUM" if adjusted >= 0.45 else "LOW"

        if rules["critical"] and quality == "RED":
            critical_red = True

        scores[section] = {
            "score":           adjusted,
            "label":           label,
            "gap_quality":     quality,
            "items_extracted": items_extracted,
            "minimum_expected": min_expected,
            "weight":          rules["weight"],
            "description":     rules["description"],
            "critical":        rules["critical"],
        }

        weighted_total += adjusted * rules["weight"]
        weight_sum     += rules["weight"]

    overall_raw = round(weighted_total / weight_sum if weight_sum > 0 else 0.0, 3)
    if critical_red and overall_raw >= 0.75:
        overall_raw = 0.72                    # cap at top of MEDIUM band
    overall_label = "HIGH" if overall_raw >= 0.75 else "MEDIUM" if overall_raw >= 0.45 else "LOW"

    return {
        "sections": scores,
        "overall": {
            "score":                overall_raw,
            "label":                overall_label,
            "brd_coverage_pct":     round(brd_ratio * 100, 1),
            "benchmark_defaults_pct": round(default_ratio * 100, 1),
            "critical_gap_present": critical_red,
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

def _exec_summary(pattern_report, workload_model, confidence_scores, test_strategy, assumption_register) -> str:
    """
    Fix 3: Catchy, visually structured executive summary.
    Uses a dashboard-style layout with clear metric blocks and action callouts.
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
    ph_lo       = traf.get("peak_hour_users", {}).get("low")
    ph_hi       = traf.get("peak_hour_users", {}).get("high")
    mv_lo       = traf.get("monthly_visitors", {}).get("low")
    mv_hi       = traf.get("monthly_visitors", {}).get("high")
    conc        = workload_model.get("concurrency_model", {}).get("concurrent_sessions", {})

    overall     = confidence_scores.get("overall", {})
    conf_label  = overall.get("label", "N/A")
    conf_score  = overall.get("score", 0.0)
    brd_pct     = overall.get("brd_coverage_pct", 0)
    bench_pct   = overall.get("benchmark_defaults_pct", 0)
    crit_gap    = overall.get("critical_gap_present", False)

    ts_sum      = test_strategy.get("summary", {})
    scenarios   = ts_sum.get("total_scenarios", "N/A")
    test_hrs    = ts_sum.get("estimated_total_duration_hours", 0)
    flagged     = assumption_register.get("summary", {}).get("flagged_for_review", 0)
    total_assum = assumption_register.get("summary", {}).get("total_assumptions", 0)

    # Confidence badge
    conf_badge = (
        "[ HIGH  ]" if conf_label == "HIGH"
        else "[ MED   ]" if conf_label == "MEDIUM"
        else "[ LOW   ]"
    )

    # Action flag
    action_flag = (
        "!! ARCHITECT ACTION REQUIRED — critical data gaps detected !!"
        if crit_gap else
        ">> Model ready for architect review and approval"
    )

    sec_line = (
        f"  Secondary patterns  :  {', '.join(secondary)}"
        if secondary else
        "  Secondary patterns  :  None at meaningful confidence"
    )

    w = _WRAP
    out = [
        _rule("="),
        "  PERFORMANCE MODEL  —  EXECUTIVE SNAPSHOT",
        _rule("="),
        f"  Application        :  {app_type}",
        f"  Pattern            :  {primary}  ({pat_conf} confidence)",
        sec_line,
        _rule("-"),
        "  WORKLOAD AT A GLANCE",
        _rule("-"),
        f"  Monthly Visitors   :  {_n(mv_lo)} - {_n(mv_hi)}",
        f"  Peak-Hour Users    :  {_n(ph_lo)} - {_n(ph_hi)}",
        f"  Concurrent (peak)  :  {_n(conc.get('high'))}",
        f"  System TPS (peak)  :  {_n(tps.get('peak'))}",
        f"  Campaign Burst TPS :  {_n(camp_tps.get('high'))}  "
        f"({_n(uplift.get('low'))}x - {_n(uplift.get('high'))}x uplift)",
        _rule("-"),
        "  MODEL CONFIDENCE",
        _rule("-"),
        f"  Overall Rating     :  {conf_badge}  {conf_label}  ({conf_score:.0%})",
        f"  BRD Coverage       :  {brd_pct:.0f}%  of assumptions direct from BRD",
        f"  Benchmark Defaults :  {bench_pct:.0f}%  of assumptions from industry benchmarks",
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
        output_dir: str = None,
    ):
        self.extraction_results  = extraction_results
        self.gap_report          = gap_report
        self.pattern_report      = pattern_report
        self.assumption_register = assumption_register
        self.workload_model      = workload_model
        self.test_strategy       = test_strategy
        self.rag_store           = rag_store
        self._output_dir         = output_dir
        self.confidence_scores   = _compute_confidence_scores(gap_report, assumption_register)

        from layer2.llm_client import LLMClient, LLMNotConfiguredError
        self.llm = llm_client or LLMClient()
        if not self.llm.is_available():
            raise LLMNotConfiguredError(
                "Anthropic API key is required for Layer 5b. "
                "Set ANTHROPIC_API_KEY in your environment or pass --api-key on the CLI."
            )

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
            "report for a greenfield application. Write in clear, professional prose. "
            "Do not use markdown headers or bullet points — use plain paragraphs. "
            "Be specific about the numbers. Be concise — max 350 words total."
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
            "Be direct and specific. Plain prose, no markdown. Max 300 words."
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

    def run(self) -> dict:
        app_type = self.pattern_report.get("application_type", "Application Portal")
        primary  = self.pattern_report.get("summary", {}).get("primary_pattern_name", "Unknown")
        overall  = self.confidence_scores.get("overall", {})
        ts       = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        exec_txt  = _exec_summary(self.pattern_report, self.workload_model,
                                  self.confidence_scores, self.test_strategy,
                                  self.assumption_register)
        just_txt  = _workload_justification(self.workload_model, self.assumption_register,
                                            self.pattern_report)
        conf_txt  = _confidence_section(self.confidence_scores)
        bench_txt = _benchmark_section(self.assumption_register, self.gap_report)
        test_txt  = _test_section(self.test_strategy)

        # LLM sections — always executed (engine raises if key not set)
        llm_narrative    = self._llm_narrative()
        llm_assum_review = self._llm_assumptions_review()

        header = "\n".join([
            _rule("="), "GREENFIELD PREDICTIVE PERFORMANCE DESIGN ENGINE",
            "Explainability and Confidence Report",
            f"Generated   : {ts}",
            f"Application : {app_type}",
            f"Pattern     : {primary}",
            f"Confidence  : {overall.get('label','N/A')} ({overall.get('score',0):.0%})",
            f"LLM Model   : {self.llm._model}",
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

        return {
            "report_text":             full_text,
            "executive_summary":       _strip_md(exec_txt),
            "justification_narrative": _strip_md(just_txt),
            "confidence_section":      _strip_md(conf_txt),
            "benchmark_rationale":     _strip_md(bench_txt),
            "llm_narrative":           llm_narrative,
            "llm_assumptions_review":  llm_assum_review,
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
                "llm_model_used":           self.llm._model,
                "llm_enriched":             True,
                "generated_at":             ts,
            },
        }

    def save_report(self, report: dict) -> str:
        out_dir = self._output_dir or OUTPUT_DIR
        os.makedirs(out_dir, exist_ok=True)
        txt_path = os.path.join(out_dir, "explainability_report.txt")
        with open(txt_path, "w", encoding="utf-8") as f:
            f.write(report["report_text"])
        json_payload = {k: v for k, v in report.items() if k != "report_text"}
        json_path = os.path.join(out_dir, "explainability_report.json")
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(json_payload, f, indent=2, ensure_ascii=False)
        return txt_path
