"""
SecureXi — Enterprise-Grade Agent Report Exporter
==================================================
Produces a complete set of downloadable reports for every pipeline run:

  reports/{tenant}/{run_id}/
  ├── 00_executive_dashboard.html   ← CISO / leadership one-pager
  ├── findings_register.html        ← all findings, live search + filter
  ├── remediation_board.html        ← Jira-ready ticket kanban
  ├── pipeline_summary.json         ← full machine-readable export
  └── agents/
      ├── 01_asset_discovery.html / .md / .json
      ├── 02_sast_dast_orchestration.html / .md / .json
      ... (one set per agent, numbered in execution order)

Usage (called automatically by the orchestrator):
    from security_framework.agent_reporting import export_all_agent_reports
    export_all_agent_reports(pipeline_report, base_dir="reports")
"""

from __future__ import annotations

import html
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# ──────────────────────────────────────────────────────────────────────────────
# Shared constants & helpers
# ──────────────────────────────────────────────────────────────────────────────

_AGENT_ORDER = [
    "asset_discovery",
    "sast_dast_orchestration",
    "api_vulnerability_testing",
    "fuzzing_pentest_automation",
    "dependency_cve_analysis",
    "recon",
    "threat_modeling",
    "zap_scan",
    "nuclei_scan",
    "burp_scan",
    "api_fuzz",
    "findings_analysis",
    "security_strategy",
    "remediation_dashboarding",
]

_AGENT_LABELS = {
    "asset_discovery": "Asset Discovery",
    "sast_dast_orchestration": "SAST / DAST Orchestration",
    "api_vulnerability_testing": "API Vulnerability Testing",
    "fuzzing_pentest_automation": "Fuzzing & Pentest Automation",
    "dependency_cve_analysis": "Dependency CVE Analysis",
    "recon": "Reconnaissance",
    "threat_modeling": "Threat Modeling",
    "zap_scan": "ZAP Dynamic Scan",
    "nuclei_scan": "Nuclei Template Scan",
    "burp_scan": "Burp Suite Scan",
    "api_fuzz": "API Fuzzing",
    "findings_analysis": "Findings Analysis",
    "security_strategy": "Security Strategy",
    "remediation_dashboarding": "Remediation Dashboarding",
}

_AGENT_ICONS = {
    "asset_discovery": "🗺️",
    "sast_dast_orchestration": "🔍",
    "api_vulnerability_testing": "🔐",
    "fuzzing_pentest_automation": "🔨",
    "dependency_cve_analysis": "📦",
    "recon": "🕵️",
    "threat_modeling": "⚠️",
    "zap_scan": "⚡",
    "nuclei_scan": "🧬",
    "burp_scan": "🦈",
    "api_fuzz": "🌊",
    "findings_analysis": "📊",
    "security_strategy": "📋",
    "remediation_dashboarding": "🎫",
}

_SEV_ORDER = ["critical", "high", "medium", "low", "info"]

_SEV_COLOR = {
    "critical": {"bg": "#7F1D1D", "fg": "#FFFFFF", "badge_bg": "#FEF2F2", "badge_fg": "#9B1C1C", "border": "#FECACA"},
    "high":     {"bg": "#C2410C", "fg": "#FFFFFF", "badge_bg": "#FFF7ED", "badge_fg": "#C2410C", "border": "#FED7AA"},
    "medium":   {"bg": "#B45309", "fg": "#FFFFFF", "badge_bg": "#FFFBEB", "badge_fg": "#92400E", "border": "#FDE68A"},
    "low":      {"bg": "#166534", "fg": "#FFFFFF", "badge_bg": "#F0FDF4", "badge_fg": "#166534", "border": "#BBF7D0"},
    "info":     {"bg": "#1E40AF", "fg": "#FFFFFF", "badge_bg": "#EFF6FF", "badge_fg": "#1E40AF", "border": "#BFDBFE"},
}

_STATUS_COLOR = {
    "completed": ("#16A34A", "#DCFCE7"),
    "completed_with_fallback": ("#B45309", "#FFFBEB"),
    "failed": ("#DC2626", "#FEF2F2"),
    "partial_success": ("#B45309", "#FFFBEB"),
}


def _safe(name: str) -> str:
    return "".join(c if c.isalnum() or c in "-_" else "_" for c in name)[:80]


def _dt(ts: Any) -> str:
    if ts is None:
        return "N/A"
    if isinstance(ts, datetime):
        return ts.strftime("%Y-%m-%d %H:%M UTC")
    try:
        return str(ts)[:19].replace("T", " ") + " UTC"
    except Exception:
        return str(ts)


def _dur(seconds: Any) -> str:
    try:
        s = float(seconds)
        if s < 60:
            return f"{s:.1f}s"
        m, sec = divmod(int(s), 60)
        return f"{m}m {sec}s"
    except (TypeError, ValueError):
        return "N/A"


def _h(value: Any) -> str:
    """HTML-escape a value for safe insertion."""
    return html.escape(str(value) if value is not None else "")


def _txt(value: Any, max_len: int = 0) -> str:
    if value is None:
        return ""
    if isinstance(value, list):
        text = "; ".join(str(i) for i in value)
    else:
        text = str(value)
    if max_len and len(text) > max_len:
        return text[:max_len] + "…"
    return text


def _severity_badge(severity: str) -> str:
    s = str(severity).lower()
    c = _SEV_COLOR.get(s, _SEV_COLOR["info"])
    return (
        f"<span style='background:{c['badge_bg']};color:{c['badge_fg']};"
        f"border:1px solid {c['border']};padding:2px 8px;border-radius:12px;"
        f"font-size:11px;font-weight:700;letter-spacing:0.5px;'>"
        f"{_h(severity.upper())}</span>"
    )


def _status_badge(status: str) -> str:
    fg, bg = _STATUS_COLOR.get(status, ("#374151", "#F3F4F6"))
    label = status.replace("_", " ").title()
    return (
        f"<span style='background:{bg};color:{fg};"
        f"padding:3px 10px;border-radius:12px;font-size:11px;font-weight:700;'>"
        f"{_h(label)}</span>"
    )


# ──────────────────────────────────────────────────────────────────────────────
# Shared HTML shell
# ──────────────────────────────────────────────────────────────────────────────

_BASE_CSS = """
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  background: #F1F5F9; color: #1E293B; font-size: 14px; line-height: 1.6;
}
.top-bar {
  background: linear-gradient(135deg, #0F172A 0%, #1E3A5F 100%);
  color: white; padding: 14px 28px; display: flex; align-items: center;
  gap: 14px; box-shadow: 0 2px 12px rgba(0,0,0,0.4);
}
.top-bar .logo { font-size: 22px; font-weight: 800; letter-spacing: 1px; }
.top-bar .subtitle { font-size: 12px; color: #94A3B8; }
.top-bar .run-id { margin-left:auto; font-size: 11px; color: #CBD5E1;
  background: rgba(255,255,255,0.1); padding: 4px 10px; border-radius: 6px; }
.page { max-width: 1320px; margin: 0 auto; padding: 24px; }
.card {
  background: white; border-radius: 10px; padding: 20px 24px;
  margin-bottom: 18px; box-shadow: 0 1px 6px rgba(15,23,42,0.06);
  border: 1px solid #E2E8F0;
}
.card h2 { font-size: 15px; font-weight: 700; color: #0F172A;
  border-bottom: 2px solid #E2E8F0; padding-bottom: 8px; margin-bottom: 14px; }
.card h3 { font-size: 13px; font-weight: 600; color: #334155; margin: 12px 0 8px; }
.stats-bar { display: flex; gap: 14px; flex-wrap: wrap; margin-bottom: 18px; }
.stat-chip {
  background: white; border: 1px solid #E2E8F0; border-radius: 8px;
  padding: 12px 18px; flex: 1; min-width: 120px; text-align: center;
  box-shadow: 0 1px 4px rgba(15,23,42,0.05);
}
.stat-chip .val { font-size: 26px; font-weight: 800; color: #0F172A; }
.stat-chip .lbl { font-size: 11px; color: #64748B; text-transform: uppercase;
  letter-spacing: 0.5px; margin-top: 2px; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
thead th { background: #F8FAFC; color: #374151; font-weight: 700;
  padding: 9px 12px; border-bottom: 2px solid #E2E8F0; text-align: left;
  white-space: nowrap; }
tbody tr { border-bottom: 1px solid #F1F5F9; }
tbody tr:hover { background: #F8FAFC; }
tbody td { padding: 8px 12px; vertical-align: top; }
.mono { font-family: 'SF Mono', 'Fira Code', monospace; font-size: 12px; }
details > summary { cursor: pointer; font-weight: 600; padding: 6px 0; }
details > summary:hover { color: #2563EB; }
.nav-ribbon {
  background: white; border-bottom: 1px solid #E2E8F0;
  padding: 8px 28px; display: flex; gap: 8px; flex-wrap: wrap;
  font-size: 12px;
}
.nav-ribbon a {
  color: #2563EB; text-decoration: none; padding: 3px 10px;
  border-radius: 6px; border: 1px solid #BFDBFE;
}
.nav-ribbon a:hover { background: #EFF6FF; }
.dl-row { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
.dl-btn {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 7px 14px; border-radius: 7px; font-size: 12px; font-weight: 600;
  text-decoration: none; border: 1px solid;
}
.dl-btn.json { color: #0369A1; border-color: #7DD3FC; background: #F0F9FF; }
.dl-btn.md   { color: #065F46; border-color: #6EE7B7; background: #ECFDF5; }
.dl-btn.html { color: #6D28D9; border-color: #C4B5FD; background: #F5F3FF; }
pre { white-space: pre-wrap; word-break: break-word; font-size: 12px;
  background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px;
  padding: 12px; max-height: 300px; overflow-y: auto; }
.search-bar { padding: 8px 12px; border: 1px solid #CBD5E1; border-radius: 7px;
  font-size: 13px; width: 280px; margin-bottom: 12px; }
@media print {
  .top-bar, .nav-ribbon { break-after: avoid; }
  .card { break-inside: avoid; box-shadow: none; border: 1px solid #ccc; }
  .dl-row, .search-bar { display: none; }
}
"""


def _html_shell(title: str, run_id: str, nav_links: str, body: str) -> str:
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>{_h(title)} | SecureXi</title>
<style>{_BASE_CSS}</style>
</head>
<body>
<div class="top-bar">
  <div>
    <div class="logo">🔒 SecureXi</div>
    <div class="subtitle">Enterprise Security Testing Platform</div>
  </div>
  <div class="run-id">RUN: {_h(run_id)}</div>
</div>
<div class="nav-ribbon">
  <strong style="color:#374151;margin-right:4px;">Reports:</strong>
  {nav_links}
</div>
<div class="page">
{body}
</div>
<div style="text-align:center;padding:20px;font-size:11px;color:#94A3B8;">
  Generated by SecureXi on {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}
  &nbsp;|&nbsp; Run ID: {_h(run_id)}
</div>
</body>
</html>"""


def _nav_links(
    agent_slots: List[Tuple[int, str]],
    current: str = "",
    for_subdir: bool = False,
) -> str:
    """
    Build the nav-ribbon HTML.

    for_subdir=False → file lives at run root (e.g. summary.html, findings_register.html)
                       → agent links  :  agents/01_xxx.html
                       → root links   :  summary.html  (no prefix)
    for_subdir=True  → file lives inside agents/ subdir
                       → agent links  :  01_xxx.html   (same dir)
                       → root links   :  ../summary.html
    """
    prefix_root  = "../" if for_subdir else ""
    prefix_agent = "" if for_subdir else "agents/"

    links = [
        f'<a href="{prefix_root}summary.html">🏠 Summary</a>',
        f'<a href="{prefix_root}findings_register.html">📋 Findings</a>',
        f'<a href="{prefix_root}remediation_board.html">🎫 Remediation</a>',
        f'<a href="{prefix_root}security_test_strategy.html">🛡️ Strategy</a>',
        f'<a href="{prefix_root}security_test_plan.html">📑 Test Plan</a>',
    ]
    for idx, agent_id in agent_slots:
        label = _AGENT_LABELS.get(agent_id, agent_id)
        icon  = _AGENT_ICONS.get(agent_id, "•")
        active = "background:#EFF6FF;" if agent_id == current else ""
        links.append(
            f'<a href="{prefix_agent}{idx:02d}_{_safe(agent_id)}.html" style="{active}">'
            f'{icon} {_h(label)}</a>'
        )
    return "\n  ".join(links)


# ──────────────────────────────────────────────────────────────────────────────
# Summary / master index page
# ──────────────────────────────────────────────────────────────────────────────

def _render_summary_index(
    run_id: str,
    tenant_id: str,
    run_status: str,
    total_findings: int,
    findings_by_severity: Dict[str, int],
    failed_agents: List[str],
    duration_seconds: float,
    started_at: str,
    finished_at: str,
    llm_provider: str,
    llm_model: str,
    agent_results: List[Dict[str, Any]],
    all_findings: List[Dict[str, Any]],
    remediation_backlog: List[Dict[str, Any]],
    nav: str,
) -> str:
    result_map = {r.get("agent_id", ""): r for r in agent_results}
    crit  = findings_by_severity.get("critical", 0)
    high  = findings_by_severity.get("high", 0)
    med   = findings_by_severity.get("medium", 0)
    low   = findings_by_severity.get("low", 0)
    info  = findings_by_severity.get("info", 0)

    rag_color, rag_label = (
        ("#7F1D1D", "🔴 RED — Immediate Action Required") if crit > 0 else
        ("#C2410C", "🟠 AMBER — High-Risk Findings Present") if high > 0 else
        ("#166534", "🟢 GREEN — No Critical Findings")
    )

    # ── section 1: run header ──────────────────────────────────────────────
    run_header = f"""
<div class="card" style="background:linear-gradient(135deg,#0F172A,#1E3A5F);color:white;border:none;padding:24px 28px;">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;">
    <div>
      <h1 style="color:white;font-size:24px;font-weight:800;margin-bottom:6px;">
        🔒 SecureXi — Security Test Report
      </h1>
      <p style="color:#94A3B8;font-size:13px;">
        Tenant: <strong style="color:#E2E8F0;">{_h(tenant_id)}</strong>
        &nbsp;|&nbsp; Run: <span class="mono" style="color:#93C5FD;">{_h(run_id)}</span>
        &nbsp;|&nbsp; {_h(_dt(started_at))}
        &nbsp;|&nbsp; ⏱ {_h(_dur(duration_seconds))}
        &nbsp;|&nbsp; 🤖 {_h(llm_provider)} / {_h(llm_model)}
      </p>
    </div>
    {_status_badge(run_status)}
  </div>
  <div style="margin-top:16px;background:{rag_color};padding:10px 18px;border-radius:8px;
  font-weight:700;font-size:15px;color:white;display:inline-block;">
    {rag_label}
  </div>
</div>"""

    # ── section 2: stat chips ──────────────────────────────────────────────
    stat_chips = "".join(
        f'<div class="stat-chip"><div class="val" style="color:{_SEV_COLOR[s]["bg"]}">'
        f'{findings_by_severity.get(s,0)}</div><div class="lbl">{s.upper()}</div></div>'
        for s in _SEV_ORDER
    )
    stat_chips += (
        f'<div class="stat-chip"><div class="val">{total_findings}</div><div class="lbl">TOTAL FINDINGS</div></div>'
        f'<div class="stat-chip"><div class="val">{len(remediation_backlog)}</div><div class="lbl">TICKETS</div></div>'
        f'<div class="stat-chip"><div class="val" style="color:{"#DC2626" if failed_agents else "#16A34A"}">'
        f'{"FAIL " + str(len(failed_agents)) if failed_agents else "All ✓"}</div><div class="lbl">AGENTS</div></div>'
    )

    # ── section 3: table of contents ──────────────────────────────────────
    def _toc_card(icon: str, title: str, desc: str, href: str, badge: str = "") -> str:
        return f"""
<a href="{href}" style="text-decoration:none;color:inherit;">
  <div style="background:white;border:1px solid #E2E8F0;border-radius:9px;padding:14px 18px;
  display:flex;align-items:flex-start;gap:12px;cursor:pointer;transition:box-shadow 0.15s;"
  onmouseover="this.style.boxShadow='0 4px 14px rgba(15,23,42,0.10)'"
  onmouseout="this.style.boxShadow='none'">
    <span style="font-size:24px;min-width:30px;text-align:center;">{icon}</span>
    <div style="flex:1;">
      <div style="font-weight:700;font-size:14px;color:#0F172A;">{_h(title)}</div>
      <div style="font-size:12px;color:#64748B;margin-top:2px;">{_h(desc)}</div>
    </div>
    {f'<span style="background:#FEF3C7;color:#B45309;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700;white-space:nowrap;">{badge}</span>' if badge else ''}
    <span style="color:#94A3B8;font-size:16px;">→</span>
  </div>
</a>"""

    toc_top = f"""
<div class="card">
  <h2>📂 Report Index — All Sections</h2>
  <h3>Core Reports</h3>
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:10px;margin-bottom:14px;">
    {_toc_card("📊", "Executive Dashboard", "Pipeline run overview, RAG status, severity chart, agent grid", "00_executive_dashboard.html")}
    {_toc_card("📋", "Findings Register", f"All {total_findings} findings — searchable, filterable by severity and agent", "findings_register.html", f"{total_findings} findings")}
    {_toc_card("🎫", "Remediation Board", f"Jira-style kanban — {len(remediation_backlog)} tickets by severity with SLA, owner, and steps", "remediation_board.html", f"{len(remediation_backlog)} tickets")}
    {_toc_card("🛡️", "Security Test Strategy", "Phased test strategy, coverage matrix, toolchain, risk assessment", "security_test_strategy.html")}
    {_toc_card("📑", "Security Test Plan", "Detailed test plan with test cases, estimations, entry/exit criteria", "security_test_plan.html")}
  </div>
  <h3>Downloads</h3>
  <div class="dl-row">
    <a class="dl-btn json" href="pipeline_summary.json">⬇ Pipeline Summary JSON</a>
    <a class="dl-btn md" href="security_test_strategy.md">📝 Strategy Markdown</a>
    <a class="dl-btn md" href="security_test_plan.md">📝 Test Plan Markdown</a>
    <a class="dl-btn json" href="security_test_strategy.json">⬇ Strategy JSON</a>
    <a class="dl-btn json" href="security_test_plan.json">⬇ Test Plan JSON</a>
  </div>
</div>"""

    # ── per-agent table of contents ────────────────────────────────────────
    agent_toc_rows = ""
    for idx, agent_id in enumerate(_AGENT_ORDER, 1):
        r = result_map.get(agent_id)
        if not r:
            continue
        status = r.get("status", "completed")
        fc, bc = _STATUS_COLOR.get(status, ("#374151", "#F3F4F6"))
        nfindings = len(r.get("findings", []))
        outputs = r.get("outputs", {})
        # Build "key output" summary
        key_outputs = []
        for k, v in outputs.items():
            if k.startswith("_") or k == "llm_generation":
                continue
            if isinstance(v, list) and v:
                key_outputs.append(f"{k.replace('_',' ').title()} ({len(v)})")
            elif isinstance(v, dict) and v and k not in ("sla_policy",):
                key_outputs.append(f"{k.replace('_',' ').title()}")
            elif v and not isinstance(v, (dict, list)):
                key_outputs.append(k.replace('_', ' ').title())
        outputs_summary = ", ".join(key_outputs[:4]) or "—"
        label = _AGENT_LABELS.get(agent_id, agent_id)
        icon  = _AGENT_ICONS.get(agent_id, "•")
        stem  = f"{idx:02d}_{_safe(agent_id)}"
        agent_toc_rows += f"""
<tr>
  <td style="white-space:nowrap;">
    <a href="agents/{stem}.html" style="color:#2563EB;font-weight:600;text-decoration:none;">
      {icon} {_h(label)}
    </a>
  </td>
  <td><span style="background:{bc};color:{fc};padding:2px 8px;border-radius:9px;font-size:11px;font-weight:700;">{_h(status.replace("_"," ").title())}</span></td>
  <td style="text-align:center;font-weight:700;">{nfindings}</td>
  <td style="font-size:12px;color:#475569;">{_h(outputs_summary)}</td>
  <td style="white-space:nowrap;">
    <a class="dl-btn html" href="agents/{stem}.html" style="padding:3px 8px;font-size:11px;">HTML</a>
    <a class="dl-btn md"   href="agents/{stem}.md"   style="padding:3px 8px;font-size:11px;">MD</a>
    <a class="dl-btn json" href="agents/{stem}.json" style="padding:3px 8px;font-size:11px;">JSON</a>
  </td>
</tr>"""

    agent_toc = f"""
<div class="card">
  <h2>🤖 Per-Agent Reports</h2>
  <table>
  <thead><tr>
    <th>Agent</th><th>Status</th><th>Findings</th><th>Key Outputs</th><th>Download</th>
  </tr></thead>
  <tbody>{agent_toc_rows}</tbody>
  </table>
</div>"""

    # ── top findings preview ───────────────────────────────────────────────
    top_fds = [f for f in all_findings if str(f.get("severity","")).lower() in ("critical","high")][:6]
    top_rows = "".join(
        f"<tr><td>{_severity_badge(str(f.get('severity','')).lower())}</td>"
        f"<td>{_h(f.get('agent_id',''))}</td>"
        f"<td>{_h(f.get('category',''))}</td>"
        f"<td><strong>{_h(f.get('title',''))}</strong></td>"
        f"<td style='font-size:12px;'>{_h(_txt(f.get('remediation',''),100))}</td></tr>"
        for f in top_fds
    )
    top_section = (
        f"""<div class="card">
  <h2>🔴 Critical &amp; High Priority Findings</h2>
  <table>
  <thead><tr><th>Severity</th><th>Agent</th><th>Category</th><th>Title</th><th>Recommended Fix</th></tr></thead>
  <tbody>{top_rows}</tbody>
  </table>
  <div class="dl-row" style="margin-top:12px;">
    <a class="dl-btn html" href="findings_register.html">View All {total_findings} Findings →</a>
  </div>
</div>"""
        if top_fds else ""
    )

    body = (
        run_header
        + f'\n<div class="stats-bar">{stat_chips}</div>'
        + toc_top
        + agent_toc
        + top_section
    )
    return _html_shell("Summary", run_id, nav, body)


# ──────────────────────────────────────────────────────────────────────────────
# SVG bar chart (no external deps)
# ──────────────────────────────────────────────────────────────────────────────

def _severity_bar_chart(counts: Dict[str, int]) -> str:
    total = max(sum(counts.values()), 1)
    colors = {"critical": "#7F1D1D", "high": "#C2410C", "medium": "#B45309",
               "low": "#166534", "info": "#1E40AF"}
    bar_w, bar_h, gap = 60, 100, 12
    items = [(s, counts.get(s, 0)) for s in _SEV_ORDER]
    width = (bar_w + gap) * len(items) + gap
    bars = ""
    labels = ""
    for i, (sev, count) in enumerate(items):
        x = gap + i * (bar_w + gap)
        h = int((count / total) * bar_h) if count else 0
        y = 110 - h
        color = colors.get(sev, "#999")
        bars += (
            f'<rect x="{x}" y="{y}" width="{bar_w}" height="{h}" '
            f'fill="{color}" rx="3"/>'
            f'<text x="{x + bar_w//2}" y="{y - 4}" text-anchor="middle" '
            f'font-size="12" font-weight="bold" fill="{color}">{count}</text>'
        )
        labels += (
            f'<text x="{x + bar_w//2}" y="130" text-anchor="middle" '
            f'font-size="11" fill="#64748B">{sev.upper()}</text>'
        )
    return (
        f'<svg width="{width}" height="140" xmlns="http://www.w3.org/2000/svg">'
        f'<line x1="0" y1="110" x2="{width}" y2="110" stroke="#E2E8F0" stroke-width="1"/>'
        f'{bars}{labels}</svg>'
    )


# ──────────────────────────────────────────────────────────────────────────────
# Findings register — all findings in searchable table
# ──────────────────────────────────────────────────────────────────────────────

def _render_findings_register(
    all_findings: List[Dict[str, Any]],
    run_id: str,
    nav: str,
) -> str:
    rows = ""
    for f in all_findings:
        sev = str(f.get("severity", "info")).lower()
        badge = _severity_badge(sev)
        cwe = _h(_txt(f.get("cwe_ids", []), 60))
        cve = _h(_txt(f.get("cve_ids", []), 60))
        remediation = _h(_txt(f.get("remediation", ""), 200))
        rows += (
            f"<tr data-sev='{sev}' data-agent='{_h(f.get('agent_id',''))}'>"
            f"<td class='mono'>{_h(f.get('finding_id',''))}</td>"
            f"<td>{_h(f.get('agent_id',''))}</td>"
            f"<td>{badge}</td>"
            f"<td>{_h(f.get('category',''))}</td>"
            f"<td><strong>{_h(f.get('title',''))}</strong><br/>"
            f"<span style='color:#64748B;font-size:12px;'>{_h(_txt(f.get('description',''),180))}</span></td>"
            f"<td class='mono' style='font-size:11px;'>{cwe}</td>"
            f"<td class='mono' style='font-size:11px;'>{cve}</td>"
            f"<td style='font-size:12px;'>{remediation}</td>"
            f"</tr>\n"
        )

    sev_counts = {s: sum(1 for f in all_findings if str(f.get("severity","")).lower() == s) for s in _SEV_ORDER}

    body = f"""
<div class="stats-bar">
  {''.join(f'<div class="stat-chip"><div class="val" style="color:{_SEV_COLOR[s]["bg"]}">{sev_counts[s]}</div><div class="lbl">{s.upper()}</div></div>' for s in _SEV_ORDER)}
  <div class="stat-chip"><div class="val">{len(all_findings)}</div><div class="lbl">TOTAL</div></div>
</div>

<div class="card">
  <h2>📋 Findings Register — All {len(all_findings)} Findings</h2>
  <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
    <input class="search-bar" id="search" placeholder="Search title, category, CWE…" oninput="filterTable()"/>
    <select id="sevFilter" style="padding:8px;border:1px solid #CBD5E1;border-radius:7px;font-size:13px;" onchange="filterTable()">
      <option value="">All Severities</option>
      {''.join(f'<option value="{s}">{s.upper()} ({sev_counts[s]})</option>' for s in _SEV_ORDER)}
    </select>
    <select id="agentFilter" style="padding:8px;border:1px solid #CBD5E1;border-radius:7px;font-size:13px;" onchange="filterTable()">
      <option value="">All Agents</option>
      {''.join(f'<option value="{_h(a)}">{_h(_AGENT_LABELS.get(a,a))}</option>' for a in _AGENT_ORDER if any(f.get("agent_id")==a for f in all_findings))}
    </select>
  </div>
  <table id="tbl">
  <thead><tr>
    <th>ID</th><th>Agent</th><th>Severity</th><th>Category</th>
    <th>Title / Description</th><th>CWE</th><th>CVE</th><th>Remediation</th>
  </tr></thead>
  <tbody>{rows}</tbody>
  </table>
  <div id="noResults" style="display:none;padding:20px;text-align:center;color:#94A3B8;">
    No findings match the current filters.
  </div>
</div>

<script>
function filterTable() {{
  const q = document.getElementById('search').value.toLowerCase();
  const sev = document.getElementById('sevFilter').value;
  const agent = document.getElementById('agentFilter').value;
  let visible = 0;
  document.querySelectorAll('#tbl tbody tr').forEach(row => {{
    const text = row.textContent.toLowerCase();
    const rowSev = row.dataset.sev || '';
    const rowAgent = row.dataset.agent || '';
    const show = (
      (!q || text.includes(q)) &&
      (!sev || rowSev === sev) &&
      (!agent || rowAgent === agent)
    );
    row.style.display = show ? '' : 'none';
    if (show) visible++;
  }});
  document.getElementById('noResults').style.display = visible ? 'none' : '';
}}
</script>
"""
    return _html_shell("Findings Register", run_id, nav, body)


# ──────────────────────────────────────────────────────────────────────────────
# Remediation board — Jira-style ticket kanban
# ──────────────────────────────────────────────────────────────────────────────

def _render_remediation_board(
    backlog: List[Dict[str, Any]],
    run_id: str,
    nav: str,
    exec_summary: Dict[str, Any],
    sla_policy: Dict[str, Any],
) -> str:
    # Group by severity for kanban columns
    cols: Dict[str, List[Dict[str, Any]]] = {s: [] for s in _SEV_ORDER}
    for ticket in backlog:
        sev = str(ticket.get("severity", "info")).lower()
        if sev not in cols:
            sev = "info"
        cols[sev].append(ticket)

    def _ticket_card(t: Dict[str, Any]) -> str:
        sev = str(t.get("severity", "info")).lower()
        c = _SEV_COLOR.get(sev, _SEV_COLOR["info"])
        key = _h(t.get("ticket_key", t.get("ticket_id", "SEC-?")))
        title = _h(_txt(t.get("title", ""), 100))
        sla_val = _h(t.get("sla", t.get("sla_target", "")))
        owner = _h(t.get("owner_role", t.get("owner", "")))
        effort = _h(t.get("effort_hours", ""))
        priority = _h(t.get("priority_label", ""))
        epic = _h(t.get("epic_link", ""))
        steps_raw = t.get("remediation_steps", t.get("remediation", ""))
        steps = _h(_txt(steps_raw, 300)) if steps_raw else ""
        verify_raw = t.get("verification_steps", [])
        verify = _h(_txt(verify_raw, 200)) if verify_raw else ""
        standards = _h(_txt(t.get("standards_addressed", t.get("standards_mapping", [])), 120))
        linked = _h(_txt(t.get("linked_findings", []), 120))
        effort_note = f"<span style='color:#94A3B8;'>⏱ {effort}h</span> &nbsp;" if effort else ""
        return f"""
<div style="background:white;border:1px solid {c['border']};border-left:4px solid {c['bg']};
border-radius:8px;padding:12px 14px;margin-bottom:12px;box-shadow:0 1px 4px rgba(0,0,0,0.04);">
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
    <span class="mono" style="font-size:11px;color:{c['bg']};font-weight:700;">{key}</span>
    <div>{effort_note}<span style="font-size:11px;background:#F1F5F9;padding:2px 7px;border-radius:5px;">{priority}</span></div>
  </div>
  <div style="font-weight:600;font-size:13px;margin-bottom:6px;">{title}</div>
  <div style="font-size:11px;color:#64748B;margin-bottom:8px;">
    📅 SLA: <strong>{sla_val}</strong> &nbsp;|&nbsp;
    👤 {owner} &nbsp;|&nbsp;
    🏷 {epic}
  </div>
  <details>
    <summary style="font-size:12px;color:#2563EB;">View details</summary>
    <div style="margin-top:8px;font-size:12px;">
      <strong>Steps:</strong><br/><span style='white-space:pre-wrap;'>{steps}</span><br/>
      {f'<strong>Verification:</strong><br/>{verify}<br/>' if verify else ''}
      {f'<strong>Standards:</strong> {standards}<br/>' if standards else ''}
      {f'<strong>Linked Findings:</strong> <span class="mono">{linked}</span>' if linked else ''}
    </div>
  </details>
</div>"""

    kanban_cols = ""
    for sev in _SEV_ORDER:
        tickets = cols[sev]
        c = _SEV_COLOR[sev]
        cards = "".join(_ticket_card(t) for t in tickets)
        if not cards:
            cards = f"<div style='color:#94A3B8;text-align:center;padding:20px;font-size:12px;'>No {sev} tickets</div>"
        kanban_cols += f"""
<div style="flex:1;min-width:260px;">
  <div style="background:{c['bg']};color:{c['fg']};padding:8px 12px;border-radius:8px 8px 0 0;
  font-weight:700;font-size:12px;letter-spacing:0.5px;display:flex;justify-content:space-between;">
    <span>{sev.upper()}</span><span>{len(tickets)}</span>
  </div>
  <div style="background:#F8FAFC;border:1px solid {c['border']};border-top:none;
  border-radius:0 0 8px 8px;padding:12px;">
    {cards}
  </div>
</div>"""

    total = exec_summary.get("total_items", len(backlog))
    critical_high = exec_summary.get("critical_high_items", 0)

    sla_rows = "".join(
        f"<tr><td>{_h(k.upper())}</td><td class='mono'>{_h(v)}</td></tr>"
        for k, v in sla_policy.items()
    )

    body = f"""
<div class="stats-bar">
  <div class="stat-chip"><div class="val">{total}</div><div class="lbl">TOTAL TICKETS</div></div>
  <div class="stat-chip"><div class="val" style="color:#C2410C;">{critical_high}</div><div class="lbl">CRITICAL / HIGH</div></div>
  <div class="stat-chip"><div class="val" style="color:#B45309;">{len(cols['medium'])}</div><div class="lbl">MEDIUM</div></div>
  <div class="stat-chip"><div class="val" style="color:#166534;">{len(cols['low']) + len(cols['info'])}</div><div class="lbl">LOW / INFO</div></div>
</div>

<div class="card">
  <h2>🎫 Remediation Board — {total} Tickets</h2>
  <div style="display:flex;gap:16px;overflow-x:auto;align-items:flex-start;">
    {kanban_cols}
  </div>
</div>

<div class="card" style="max-width:400px;">
  <h2>⏱ SLA Policy</h2>
  <table>
  <thead><tr><th>Severity</th><th>Fix SLA</th></tr></thead>
  <tbody>{sla_rows}</tbody>
  </table>
</div>
"""
    return _html_shell("Remediation Board", run_id, nav, body)


# ──────────────────────────────────────────────────────────────────────────────
# Per-agent HTML reports
# ──────────────────────────────────────────────────────────────────────────────

def _findings_table(findings: List[Dict[str, Any]]) -> str:
    if not findings:
        return "<p style='color:#94A3B8;'>No findings recorded by this agent.</p>"
    rows = ""
    for f in findings:
        sev = str(f.get("severity", "info")).lower()
        rows += (
            f"<tr>"
            f"<td class='mono' style='font-size:11px;'>{_h(f.get('finding_id',''))}</td>"
            f"<td>{_severity_badge(sev)}</td>"
            f"<td>{_h(f.get('category',''))}</td>"
            f"<td><strong>{_h(f.get('title',''))}</strong><br/>"
            f"<span style='color:#64748B;font-size:12px;'>{_h(_txt(f.get('description',''),200))}</span></td>"
            f"<td style='font-size:12px;'>{_h(_txt(f.get('remediation',''),160))}</td>"
            f"<td class='mono' style='font-size:11px;'>{_h(_txt(f.get('cwe_ids',[]),60))}</td>"
            f"</tr>\n"
        )
    return f"""<table>
<thead><tr><th>ID</th><th>Severity</th><th>Category</th><th>Title / Description</th><th>Remediation</th><th>CWE</th></tr></thead>
<tbody>{rows}</tbody>
</table>"""


def _kv_rows(data: Dict[str, Any], skip_keys: Optional[List[str]] = None) -> str:
    skip = set(skip_keys or [])
    rows = ""
    for k, v in data.items():
        if k in skip or k.startswith("_"):
            continue
        display_v = _txt(v, 300) if not isinstance(v, (dict, list)) else json.dumps(v, indent=2)[:400]
        rows += (
            f"<tr><td style='font-weight:600;color:#374151;white-space:nowrap;'>"
            f"{_h(k.replace('_',' ').title())}</td>"
            f"<td>{_h(display_v)}</td></tr>\n"
        )
    return rows


def _list_items(items: List[Any], max_items: int = 40) -> str:
    if not items:
        return "<li style='color:#94A3B8;'>None</li>"
    return "".join(f"<li>{_h(_txt(i, 300))}</li>" for i in items[:max_items])


def _table_from_list(items: List[Dict[str, Any]], columns: List[Tuple[str, str]], max_rows: int = 60) -> str:
    """Generic table from a list of dicts. columns = [(key, label), ...]"""
    if not items:
        return "<p style='color:#94A3B8;'>No data available.</p>"
    header = "".join(f"<th>{_h(label)}</th>" for _, label in columns)
    rows = ""
    for item in items[:max_rows]:
        if not isinstance(item, dict):
            rows += f"<tr><td colspan='{len(columns)}'>{_h(_txt(item, 300))}</td></tr>\n"
            continue
        cells = ""
        for key, _ in columns:
            raw = item.get(key, "")
            if key == "severity":
                cells += f"<td>{_severity_badge(str(raw).lower())}</td>"
            elif key in ("cve_ids", "cwe_ids", "standards_mapping", "affected_components",
                         "remediation_steps", "verification_steps"):
                cells += f"<td style='font-size:12px;'>{_h(_txt(raw, 200))}</td>"
            else:
                cells += f"<td>{_h(_txt(raw, 200))}</td>"
        rows += f"<tr>{cells}</tr>\n"
    return f"<table><thead><tr>{header}</tr></thead><tbody>{rows}</tbody></table>"


def _render_agent_body(agent_id: str, outputs: Dict[str, Any], findings: List[Dict[str, Any]]) -> str:
    """Return the agent-specific content HTML section."""

    sections = ""

    # ── asset_discovery ──────────────────────────────────────────────────────
    if agent_id == "asset_discovery":
        asset_graph = outputs.get("asset_graph", {})
        trust_boundaries = outputs.get("trust_boundaries", [])
        unknown_assets = outputs.get("unknown_assets", [])
        summary = outputs.get("summary", "")

        if isinstance(asset_graph, dict) and asset_graph:
            sections += "<div class='card'><h2>🗺️ Asset Inventory</h2>"
            nodes = asset_graph.get("nodes", asset_graph.get("assets", []))
            if isinstance(nodes, list):
                sections += _table_from_list(
                    [n if isinstance(n, dict) else {"asset": n} for n in nodes],
                    [("name", "Asset"), ("type", "Type"), ("tier", "Tier"),
                     ("exposure", "Exposure"), ("notes", "Notes")],
                )
            sections += "</div>"

        if isinstance(trust_boundaries, list) and trust_boundaries:
            sections += "<div class='card'><h2>🔒 Trust Boundaries</h2><ul>"
            sections += _list_items(trust_boundaries)
            sections += "</ul></div>"

        if isinstance(unknown_assets, list) and unknown_assets:
            sections += "<div class='card'><h2>⚠️ Unknown / Shadow Assets</h2><ul>"
            sections += _list_items(unknown_assets)
            sections += "</ul></div>"

        if summary:
            sections += f"<div class='card'><h2>Summary</h2><p>{_h(_txt(summary, 600))}</p></div>"

    # ── sast_dast_orchestration ───────────────────────────────────────────────
    elif agent_id == "sast_dast_orchestration":
        scan_plan = outputs.get("scan_plan", [])
        toolchain = outputs.get("toolchain", [])
        failure_gates = outputs.get("failure_gates", [])

        if isinstance(scan_plan, list) and scan_plan:
            sections += "<div class='card'><h2>📅 Scan Plan</h2>"
            sections += _table_from_list(
                [p if isinstance(p, dict) else {"phase": p} for p in scan_plan],
                [("phase", "Phase"), ("tool", "Tool"), ("scope", "Scope"),
                 ("trigger", "Trigger"), ("outcome", "Expected Outcome")],
            )
            sections += "</div>"

        if isinstance(toolchain, list) and toolchain:
            sections += "<div class='card'><h2>🛠️ Toolchain</h2><ul>"
            sections += _list_items(toolchain)
            sections += "</ul></div>"

        if isinstance(failure_gates, list) and failure_gates:
            sections += "<div class='card'><h2>🚫 Failure Gates / Quality Gates</h2><ul>"
            sections += _list_items(failure_gates)
            sections += "</ul></div>"

    # ── api_vulnerability_testing ─────────────────────────────────────────────
    elif agent_id == "api_vulnerability_testing":
        test_cases = outputs.get("test_cases", [])
        priority_endpoints = outputs.get("priority_endpoints", [])
        coverage_focus = outputs.get("coverage_focus", [])

        if isinstance(priority_endpoints, list) and priority_endpoints:
            sections += "<div class='card'><h2>🎯 Priority Endpoints</h2><ul>"
            sections += _list_items(priority_endpoints)
            sections += "</ul></div>"

        if isinstance(test_cases, list) and test_cases:
            sections += "<div class='card'><h2>✅ Test Cases</h2>"
            sections += _table_from_list(
                test_cases,
                [("id", "ID"), ("title", "Title"), ("endpoint_token", "Endpoint"),
                 ("category", "Category"), ("severity", "Severity"),
                 ("method", "Method"), ("payload_hint", "Payload Hint"),
                 ("expected_result", "Expected Result")],
            )
            sections += "</div>"

        if isinstance(coverage_focus, list) and coverage_focus:
            sections += "<div class='card'><h2>📌 Coverage Focus Areas</h2><ul>"
            sections += _list_items(coverage_focus)
            sections += "</ul></div>"

    # ── fuzzing_pentest_automation ────────────────────────────────────────────
    elif agent_id == "fuzzing_pentest_automation":
        fuzz_plan = outputs.get("fuzz_plan", [])
        pentest_automation = outputs.get("pentest_automation", [])

        if isinstance(fuzz_plan, list) and fuzz_plan:
            sections += "<div class='card'><h2>🔨 Fuzz Plan</h2>"
            sections += _table_from_list(
                [p if isinstance(p, dict) else {"item": p} for p in fuzz_plan],
                [("target", "Target"), ("technique", "Technique"), ("tool", "Tool"),
                 ("vectors", "Vectors"), ("expected_crashes", "Expected Crashes")],
            )
            sections += "</div>"

        if isinstance(pentest_automation, list) and pentest_automation:
            sections += "<div class='card'><h2>🤖 Pentest Automation Steps</h2><ul>"
            sections += _list_items(pentest_automation)
            sections += "</ul></div>"

    # ── dependency_cve_analysis ───────────────────────────────────────────────
    elif agent_id == "dependency_cve_analysis":
        dep_risks = outputs.get("dependency_risks", [])
        upgrade_paths = outputs.get("upgrade_paths", [])
        controls = outputs.get("compensating_controls", [])

        if isinstance(dep_risks, list) and dep_risks:
            sections += "<div class='card'><h2>📦 Dependency Risks</h2>"
            sections += _table_from_list(
                dep_risks,
                [("package", "Package"), ("current_version", "Current"), ("severity", "Severity"),
                 ("cve_ids", "CVEs"), ("cvss_max", "CVSS Max"), ("affected_versions", "Affected Versions"),
                 ("description", "Risk"), ("reachable", "Reachable")],
            )
            sections += "</div>"

        if isinstance(upgrade_paths, list) and upgrade_paths:
            sections += "<div class='card'><h2>⬆️ Upgrade Paths</h2>"
            sections += _table_from_list(
                [p if isinstance(p, dict) else {"path": p} for p in upgrade_paths],
                [("package", "Package"), ("from_version", "From"), ("to_version", "To"),
                 ("breaking_changes", "Breaking Changes"), ("effort", "Effort")],
            )
            sections += "</div>"

        if isinstance(controls, list) and controls:
            sections += "<div class='card'><h2>🛡️ Compensating Controls</h2><ul>"
            sections += _list_items(controls)
            sections += "</ul></div>"

    # ── recon ─────────────────────────────────────────────────────────────────
    elif agent_id == "recon":
        inventory = outputs.get("endpoint_inventory", [])
        if isinstance(inventory, list) and inventory:
            sections += "<div class='card'><h2>🕵️ Endpoint Inventory</h2>"
            sections += _table_from_list(
                [e if isinstance(e, dict) else {"endpoint": e} for e in inventory],
                [("endpoint", "Endpoint"), ("method", "Method"), ("auth_required", "Auth"),
                 ("parameters", "Parameters"), ("risk_note", "Risk Note")],
            )
            sections += "</div>"

    # ── threat_modeling ───────────────────────────────────────────────────────
    elif agent_id == "threat_modeling":
        threat_matrix = outputs.get("threat_matrix", [])
        methodology = outputs.get("methodology", "")
        assumptions = outputs.get("assumptions", [])

        if isinstance(threat_matrix, list) and threat_matrix:
            sections += "<div class='card'><h2>⚠️ Threat Matrix (STRIDE)</h2>"
            sections += _table_from_list(
                threat_matrix,
                [("stride_category", "STRIDE"), ("threat_title", "Threat"),
                 ("attack_vector", "Attack Vector"), ("attack_path", "Attack Path"),
                 ("severity", "Severity"), ("likelihood", "Likelihood"),
                 ("mitre_technique", "ATT&CK"), ("mitigation", "Mitigation")],
            )
            sections += "</div>"

        if methodology:
            sections += f"<div class='card'><h2>Methodology</h2><p>{_h(_txt(methodology, 600))}</p></div>"

        if isinstance(assumptions, list) and assumptions:
            sections += "<div class='card'><h2>Assumptions</h2><ul>"
            sections += _list_items(assumptions)
            sections += "</ul></div>"

    # ── scan agents (zap_scan, nuclei_scan, burp_scan, api_fuzz) ─────────────
    elif agent_id in ("zap_scan", "nuclei_scan", "burp_scan", "api_fuzz"):
        scan_mode = outputs.get("scan_mode", "")
        alerts = outputs.get("alerts_count", outputs.get("issues_count",
                    outputs.get("fuzz_requests_sent", outputs.get("templates_matched", ""))))
        anomalies = outputs.get("anomalies_detected", "")
        real_findings = outputs.get("real_scan_findings", outputs.get("scan_findings", []))
        summary = outputs.get("summary", "")

        meta_rows = ""
        if scan_mode:
            meta_rows += f"<tr><td>Scan Mode</td><td>{_h(_txt(scan_mode))}</td></tr>"
        if alerts is not None and alerts != "":
            label = {"zap_scan": "Alerts Found", "nuclei_scan": "Templates Matched",
                      "burp_scan": "Issues Found", "api_fuzz": "Fuzz Requests Sent"}.get(agent_id, "Count")
            meta_rows += f"<tr><td>{label}</td><td><strong>{_h(_txt(alerts))}</strong></td></tr>"
        if anomalies:
            meta_rows += f"<tr><td>Anomalies Detected</td><td>{_h(_txt(anomalies))}</td></tr>"

        if meta_rows:
            sections += f"<div class='card'><h2>Scan Metadata</h2><table><tbody>{meta_rows}</tbody></table></div>"

        if isinstance(real_findings, list) and real_findings:
            sections += "<div class='card'><h2>Scan Findings</h2>"
            sections += _table_from_list(
                [r if isinstance(r, dict) else {"finding": r} for r in real_findings],
                [("url", "URL"), ("issue", "Issue"), ("severity", "Severity"),
                 ("confidence", "Confidence"), ("detail", "Detail")],
            )
            sections += "</div>"

        if summary:
            sections += f"<div class='card'><h2>Summary</h2><p>{_h(_txt(summary, 600))}</p></div>"

    # ── findings_analysis ─────────────────────────────────────────────────────
    elif agent_id == "findings_analysis":
        dedup = outputs.get("dedup_stats", {})
        by_sev = outputs.get("by_severity", {})
        summary = outputs.get("summary", "")

        if isinstance(dedup, dict):
            sections += "<div class='card'><h2>📊 Deduplication Stats</h2><table><tbody>"
            sections += _kv_rows(dedup)
            sections += "</tbody></table></div>"

        if isinstance(by_sev, dict):
            sections += "<div class='card'><h2>Findings by Severity</h2><table><tbody>"
            sections += _kv_rows(by_sev)
            sections += "</tbody></table></div>"

        if summary:
            sections += f"<div class='card'><h2>Analysis Summary</h2><p>{_h(_txt(summary, 800))}</p></div>"

    # ── security_strategy ─────────────────────────────────────────────────────
    elif agent_id == "security_strategy":
        exported = outputs.get("exported_reports", {})
        strategy_doc = outputs.get("security_test_strategy_document", {})
        plan_doc = outputs.get("security_test_plan_document", {})

        if isinstance(exported, dict) and exported.get("created_files"):
            sections += "<div class='card'><h2>📁 Exported Report Files</h2>"
            sections += "<ul>"
            for fp in exported.get("created_files", []):
                fname = Path(str(fp)).name
                sections += f"<li><a href='{_h(fname)}' style='color:#2563EB;'>{_h(fname)}</a></li>"
            sections += "</ul>"
            sections += "<div class='dl-row'>"
            sections += "<a class='dl-btn html' href='security_test_strategy.html'>📄 Strategy HTML</a>"
            sections += "<a class='dl-btn md' href='security_test_strategy.md'>📝 Strategy MD</a>"
            sections += "<a class='dl-btn json' href='security_test_strategy.json'>⬇ Strategy JSON</a>"
            sections += "<a class='dl-btn html' href='security_test_plan.html'>📄 Test Plan HTML</a>"
            sections += "<a class='dl-btn md' href='security_test_plan.md'>📝 Test Plan MD</a>"
            sections += "<a class='dl-btn json' href='security_test_plan.json'>⬇ Test Plan JSON</a>"
            sections += "</div></div>"

        # Inline strategy summary
        if isinstance(strategy_doc, dict) and strategy_doc:
            scope = strategy_doc.get("scope_of_testing", strategy_doc.get("scope", []))
            if isinstance(scope, list) and scope:
                sections += "<div class='card'><h2>📋 Scope of Security Testing</h2><ul>"
                sections += _list_items(scope, 20)
                sections += "</ul></div>"

    # ── remediation_dashboarding ──────────────────────────────────────────────
    elif agent_id == "remediation_dashboarding":
        backlog = outputs.get("remediation_backlog", [])
        exec_summary = outputs.get("executive_summary", {})
        sla_policy = outputs.get("sla_policy", {})
        epics = outputs.get("epics", {})
        dashboard_summary = outputs.get("dashboard_summary", {})

        total = exec_summary.get("total_items", len(backlog)) if isinstance(exec_summary, dict) else len(backlog)
        crit_high = exec_summary.get("critical_high_items", 0) if isinstance(exec_summary, dict) else 0

        sections += f"""
<div class="stats-bar">
  <div class="stat-chip"><div class="val">{total}</div><div class="lbl">TOTAL TICKETS</div></div>
  <div class="stat-chip"><div class="val" style="color:#C2410C;">{crit_high}</div><div class="lbl">CRITICAL / HIGH</div></div>
</div>"""

        if isinstance(backlog, list) and backlog:
            sections += "<div class='card'><h2>🎫 Remediation Backlog</h2>"
            sections += _table_from_list(
                backlog,
                [("ticket_key", "Ticket"), ("title", "Title"), ("severity", "Severity"),
                 ("sla", "SLA"), ("priority_label", "Priority"), ("owner_role", "Owner"),
                 ("effort_hours", "Effort (h)"), ("epic_link", "Epic"),
                 ("remediation_steps", "Steps"), ("verification_steps", "Verification"),
                 ("standards_addressed", "Standards")],
            )
            sections += "</div>"

        if isinstance(epics, dict) and epics:
            sections += "<div class='card'><h2>🗂️ Epics</h2><ul>"
            for epic_name, tickets in epics.items():
                sections += f"<li><strong>{_h(epic_name)}</strong>"
                if isinstance(tickets, list) and tickets:
                    sections += f" — {len(tickets)} tickets"
                sections += "</li>"
            sections += "</ul></div>"

        if isinstance(dashboard_summary, dict) and dashboard_summary:
            sections += "<div class='card'><h2>📈 Dashboard Summary</h2><table><tbody>"
            sections += _kv_rows(dashboard_summary)
            sections += "</tbody></table></div>"

        if isinstance(sla_policy, dict) and sla_policy:
            sections += "<div class='card' style='max-width:320px;'><h2>⏱ SLA Policy</h2><table>"
            sections += "<thead><tr><th>Severity</th><th>SLA</th></tr></thead><tbody>"
            for k, v in sla_policy.items():
                sections += f"<tr><td>{_severity_badge(k)}</td><td class='mono'><strong>{_h(str(v))}</strong></td></tr>"
            sections += "</tbody></table></div>"

        sections += (
            "<div class='card'><h2>🔗 Full Remediation Board</h2>"
            "<p><a class='dl-btn html' href='../remediation_board.html'>Open Remediation Board →</a></p></div>"
        )

    # ── fallback generic ──────────────────────────────────────────────────────
    if not sections:
        skip = {"_content_source", "_agent_id", "_run_id", "llm_generation", "summary"}
        for k, v in outputs.items():
            if k in skip:
                continue
            if isinstance(v, list) and v:
                sections += f"<div class='card'><h2>{_h(k.replace('_',' ').title())}</h2><ul>"
                sections += _list_items(v)
                sections += "</ul></div>"
            elif isinstance(v, dict) and v:
                sections += f"<div class='card'><h2>{_h(k.replace('_',' ').title())}</h2><table><tbody>"
                sections += _kv_rows(v)
                sections += "</tbody></table></div>"
            elif v and not isinstance(v, dict):
                sections += f"<div class='card'><h2>{_h(k.replace('_',' ').title())}</h2><p>{_h(_txt(v, 800))}</p></div>"

    # Always append findings table
    sections += "<div class='card'><h2>🔎 Findings from this Agent</h2>"
    sections += _findings_table(findings)
    sections += "</div>"

    # LLM generation notes
    llm_gen = outputs.get("llm_generation", {})
    if isinstance(llm_gen, dict) and llm_gen:
        provider = _h(llm_gen.get("provider", ""))
        model = _h(llm_gen.get("model", ""))
        if provider or model:
            sections += (
                f"<div style='margin-top:8px;font-size:11px;color:#94A3B8;'>"
                f"Generated by: {provider} / {model}</div>"
            )
    return sections


def _render_agent_report(
    agent_id: str,
    result: Dict[str, Any],
    idx: int,
    run_id: str,
    nav: str,
    agent_slots: List[Tuple[int, str]],
    run_meta: Dict[str, Any],
) -> Tuple[str, str]:
    """Returns (html_content, markdown_content)."""
    outputs = result.get("outputs", {})
    findings = result.get("findings", [])
    status = result.get("status", "completed")
    started = result.get("started_at", "")
    finished = result.get("finished_at", "")
    duration = ""
    try:
        from datetime import datetime as _dt_cls
        s = _dt_cls.fromisoformat(str(started).replace("Z", "+00:00"))
        f = _dt_cls.fromisoformat(str(finished).replace("Z", "+00:00"))
        duration = _dur((f - s).total_seconds())
    except Exception:
        duration = "N/A"

    label = _AGENT_LABELS.get(agent_id, agent_id)
    icon = _AGENT_ICONS.get(agent_id, "•")
    sev_counts = {s: sum(1 for fd in findings if str(fd.get("severity","")).lower() == s) for s in _SEV_ORDER}
    content_src = _h(outputs.get("_content_source", "llm"))

    header = f"""
<div class="card" style="border-left:4px solid #2563EB;">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;">
    <div>
      <h1 style="font-size:20px;font-weight:800;color:#0F172A;">
        {icon} {_h(label)}
      </h1>
      <p style="color:#64748B;font-size:12px;margin-top:4px;">
        Agent {idx:02d} of {len(agent_slots)}
        &nbsp;|&nbsp; Run: <span class='mono'>{_h(run_id)}</span>
        &nbsp;|&nbsp; Tenant: {_h(run_meta.get('tenant_id',''))}
      </p>
    </div>
    {_status_badge(status)}
  </div>
</div>

<div class="stats-bar">
  <div class="stat-chip">
    <div class="val">{len(findings)}</div>
    <div class="lbl">FINDINGS</div>
  </div>
  {''.join(f'<div class="stat-chip"><div class="val" style="color:{_SEV_COLOR[s]["bg"]}">{sev_counts[s]}</div><div class="lbl">{s.upper()}</div></div>' for s in _SEV_ORDER if sev_counts[s] > 0)}
  <div class="stat-chip">
    <div class="val" style="font-size:18px;">{_h(duration)}</div>
    <div class="lbl">DURATION</div>
  </div>
  <div class="stat-chip">
    <div class="val" style="font-size:14px;">{content_src}</div>
    <div class="lbl">CONTENT SOURCE</div>
  </div>
</div>
"""

    dl_buttons = (
        f"<div class='dl-row'>"
        f"<a class='dl-btn json' href='{idx:02d}_{_safe(agent_id)}.json'>⬇ Download JSON</a>"
        f"<a class='dl-btn md' href='{idx:02d}_{_safe(agent_id)}.md'>📝 Download Markdown</a>"
        f"</div>"
    )

    body = header + dl_buttons + _render_agent_body(agent_id, outputs, findings)
    html_out = _html_shell(label, run_id, nav, body)

    # Markdown export
    md_lines = [
        f"# {icon} {label} — Agent Report",
        "",
        f"- **Run ID**: `{run_id}`",
        f"- **Status**: {status}",
        f"- **Duration**: {duration}",
        f"- **Findings**: {len(findings)}",
        f"- **Content Source**: {outputs.get('_content_source', 'llm')}",
        "",
        "## Findings",
        "",
    ]
    if findings:
        md_lines.append("| Severity | Category | Title | Remediation |")
        md_lines.append("|---|---|---|---|")
        for fd in findings:
            sev = fd.get("severity", "").upper()
            cat = _txt(fd.get("category", ""), 60).replace("|", "/")
            ttl = _txt(fd.get("title", ""), 100).replace("|", "/")
            rem = _txt(fd.get("remediation", ""), 120).replace("|", "/")
            md_lines.append(f"| {sev} | {cat} | {ttl} | {rem} |")
    else:
        md_lines.append("_No findings recorded by this agent._")
    md_lines.append("")
    md_lines.append("## Structured Outputs")
    md_lines.append("")

    skip_md = {"_content_source", "_agent_id", "_run_id", "llm_generation"}
    for k, v in outputs.items():
        if k in skip_md:
            continue
        md_lines.append(f"### {k.replace('_', ' ').title()}")
        if isinstance(v, list):
            for item in v[:30]:
                md_lines.append(f"- {_txt(item, 200)}")
        elif isinstance(v, dict):
            for dk, dv in list(v.items())[:20]:
                md_lines.append(f"- **{dk}**: {_txt(dv, 160)}")
        else:
            md_lines.append(_txt(v, 500))
        md_lines.append("")

    return html_out, "\n".join(md_lines)


# ──────────────────────────────────────────────────────────────────────────────
# Executive dashboard
# ──────────────────────────────────────────────────────────────────────────────

def _render_executive_dashboard(
    run_id: str,
    tenant_id: str,
    run_status: str,
    total_findings: int,
    findings_by_severity: Dict[str, int],
    failed_agents: List[str],
    duration_seconds: float,
    started_at: str,
    finished_at: str,
    agent_results: List[Dict[str, Any]],
    all_findings: List[Dict[str, Any]],
    remediation_backlog: List[Dict[str, Any]],
    llm_provider: str,
    llm_model: str,
    nav: str,
) -> str:
    sev_col = {"critical": "#7F1D1D", "high": "#C2410C", "medium": "#B45309",
               "low": "#166534", "info": "#1E40AF"}

    # Agent status grid
    result_map = {r.get("agent_id", ""): r for r in agent_results}
    agent_rows = ""
    for idx, agent_id in enumerate(_AGENT_ORDER, 1):
        r = result_map.get(agent_id)
        if not r:
            continue
        status = r.get("status", "completed")
        fc, bc = _STATUS_COLOR.get(status, ("#374151", "#F3F4F6"))
        nfindings = len(r.get("findings", []))
        dur = ""
        try:
            from datetime import datetime as _dt_cls
            s = _dt_cls.fromisoformat(str(r.get("started_at","")).replace("Z", "+00:00"))
            f = _dt_cls.fromisoformat(str(r.get("finished_at","")).replace("Z", "+00:00"))
            dur = _dur((f - s).total_seconds())
        except Exception:
            dur = "N/A"
        label = _AGENT_LABELS.get(agent_id, agent_id)
        icon = _AGENT_ICONS.get(agent_id, "•")
        agent_rows += (
            f"<tr>"
            f"<td style='font-weight:600;'>{icon} <a href='agents/{idx:02d}_{_safe(agent_id)}.html' style='color:#2563EB;text-decoration:none;'>{_h(label)}</a></td>"
            f"<td><span style='background:{bc};color:{fc};padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700;'>{_h(status.replace('_',' ').title())}</span></td>"
            f"<td style='text-align:center;'>{nfindings}</td>"
            f"<td style='color:#64748B;'>{dur}</td>"
            f"</tr>\n"
        )

    # Top critical/high findings
    critical_findings = [f for f in all_findings if str(f.get("severity","")).lower() in ("critical","high")][:8]
    top_findings_rows = ""
    for fd in critical_findings:
        sev = str(fd.get("severity","")).lower()
        top_findings_rows += (
            f"<tr>"
            f"<td>{_severity_badge(sev)}</td>"
            f"<td>{_h(fd.get('agent_id',''))}</td>"
            f"<td>{_h(fd.get('category',''))}</td>"
            f"<td><strong>{_h(fd.get('title',''))}</strong></td>"
            f"<td style='font-size:12px;'>{_h(_txt(fd.get('remediation',''), 120))}</td>"
            f"</tr>\n"
        )

    # Remediation SLA bar
    tickets_by_sev: Dict[str, int] = {}
    for t in remediation_backlog:
        sev = str(t.get("severity","info")).lower()
        tickets_by_sev[sev] = tickets_by_sev.get(sev, 0) + 1

    chart_svg = _severity_bar_chart(findings_by_severity)

    # Key risk indicators banner
    crit = findings_by_severity.get("critical", 0)
    high = findings_by_severity.get("high", 0)
    rag = "🔴 RED — Immediate Action Required" if crit > 0 else (
          "🟠 AMBER — High Risk Items Present" if high > 0 else "🟢 GREEN — No Critical Findings")

    sev_chips = "".join(
        f'<div class="stat-chip">'
        f'<div class="val" style="color:{sev_col[s]}">{findings_by_severity.get(s, 0)}</div>'
        f'<div class="lbl">{s.upper()}</div>'
        f'</div>'
        for s in _SEV_ORDER
    )

    body = f"""
<div class="card" style="background:linear-gradient(135deg,#0F172A,#1E3A5F);color:white;border:none;">
  <h1 style="color:white;font-size:22px;margin-bottom:8px;">Executive Security Dashboard</h1>
  <div style="display:flex;gap:24px;flex-wrap:wrap;font-size:13px;">
    <div>📅 <strong>Run Date:</strong> {_h(_dt(started_at))}</div>
    <div>🏢 <strong>Tenant:</strong> {_h(tenant_id)}</div>
    <div>⏱ <strong>Duration:</strong> {_h(_dur(duration_seconds))}</div>
    <div>🤖 <strong>LLM:</strong> {_h(llm_provider)} / {_h(llm_model)}</div>
    <div style="margin-left:auto;">{_status_badge(run_status)}</div>
  </div>
  <div style="margin-top:14px;background:rgba(255,255,255,0.08);padding:10px 16px;border-radius:8px;font-weight:700;font-size:15px;">
    RAG Status: {rag}
  </div>
</div>

<div class="stats-bar">
  {sev_chips}
  <div class="stat-chip"><div class="val">{total_findings}</div><div class="lbl">TOTAL FINDINGS</div></div>
  <div class="stat-chip"><div class="val">{len(remediation_backlog)}</div><div class="lbl">TICKETS</div></div>
  <div class="stat-chip"><div class="val" style="color:{'#DC2626' if failed_agents else '#16A34A'}">{len(failed_agents) if failed_agents else 'All ✓'}</div><div class="lbl">FAILED AGENTS</div></div>
</div>

<div style="display:flex;gap:18px;flex-wrap:wrap;">
  <div class="card" style="flex:2;min-width:300px;">
    <h2>Severity Distribution</h2>
    {chart_svg}
  </div>
  <div class="card" style="flex:1;min-width:220px;">
    <h2>Remediation Tickets by Severity</h2>
    {"".join(f'<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid #F1F5F9;"><span>{_severity_badge(s)}</span><strong>{tickets_by_sev.get(s,0)}</strong></div>' for s in _SEV_ORDER)}
    <div style="margin-top:12px;">
      <a class="dl-btn html" href="remediation_board.html">Open Remediation Board →</a>
    </div>
  </div>
</div>

<div class="card">
  <h2>Agent Execution Summary</h2>
  <table>
  <thead><tr><th>Agent</th><th>Status</th><th>Findings</th><th>Duration</th></tr></thead>
  <tbody>{agent_rows}</tbody>
  </table>
</div>

<div class="card">
  <h2>🔴 Top Critical / High Findings</h2>
  {('<table><thead><tr><th>Severity</th><th>Agent</th><th>Category</th><th>Title</th><th>Recommended Fix</th></tr></thead><tbody>' + top_findings_rows + '</tbody></table>') if top_findings_rows else '<p style="color:#94A3B8;">No critical or high findings.</p>'}
</div>

<div class="card">
  <h2>📁 Download All Reports</h2>
  <div class="dl-row">
    <a class="dl-btn json" href="pipeline_summary.json">⬇ Pipeline Summary JSON</a>
    <a class="dl-btn html" href="findings_register.html">📋 Findings Register</a>
    <a class="dl-btn html" href="remediation_board.html">🎫 Remediation Board</a>
    <a class="dl-btn html" href="agents/13_security_strategy.html">📋 Strategy Report</a>
    <a class="dl-btn html" href="security_test_strategy.html">📄 Strategy HTML</a>
    <a class="dl-btn html" href="security_test_plan.html">📄 Test Plan HTML</a>
  </div>
  <h3 style="margin-top:16px;">Per-Agent Reports</h3>
  <div class="dl-row">
    {''.join(f'<a class="dl-btn html" href="agents/{idx:02d}_{_safe(a)}.html">{_AGENT_ICONS.get(a,"•")} {_h(_AGENT_LABELS.get(a,a))}</a>' for idx, a in enumerate(_AGENT_ORDER, 1) if a in result_map)}
  </div>
</div>
"""
    return _html_shell("Executive Dashboard", run_id, nav, body)


# ──────────────────────────────────────────────────────────────────────────────
# Main export function
# ──────────────────────────────────────────────────────────────────────────────

def export_all_agent_reports(
    pipeline_report: Any,
    base_dir: str = "reports",
) -> Dict[str, Any]:
    """
    Export complete enterprise report suite for a pipeline run.

    Args:
        pipeline_report: PipelineReport object (or dict) from the orchestrator.
        base_dir: Root reports directory (default: "reports").

    Returns:
        Dict with {"directory": str, "created_files": [...], "index": str}
    """
    # Normalise: accept both PipelineReport object and plain dict
    if hasattr(pipeline_report, "model_dump"):
        pr = pipeline_report.model_dump(mode="json")
    elif hasattr(pipeline_report, "__dict__"):
        pr = {k: v for k, v in pipeline_report.__dict__.items() if not k.startswith("_")}
    else:
        pr = dict(pipeline_report)

    run_id = str(pr.get("run_id", "RUN_UNKNOWN"))

    # tenant_id: check top-level first (pipeline_summary.json format), else metadata
    tenant_id = str(pr.get("tenant_id") or "")
    if not tenant_id or tenant_id == "None":
        metadata_obj = pr.get("metadata") or {}
        if isinstance(metadata_obj, dict):
            tenant_id = str(metadata_obj.get("tenant_id", "TENANT_DEFAULT"))
        elif hasattr(metadata_obj, "tenant_id"):
            tenant_id = str(metadata_obj.tenant_id)
        else:
            tenant_id = "TENANT_DEFAULT"

    run_status = str(pr.get("run_status", "success"))
    total_findings = int(pr.get("total_findings", 0))
    failed_agents: List[str] = list(pr.get("failed_agents", []) or [])
    duration_seconds = float(pr.get("duration_seconds", 0))
    started_at = pr.get("started_at", "")
    finished_at = pr.get("finished_at", "")
    llm_provider = str(pr.get("llm_provider", ""))
    llm_model = str(pr.get("llm_model", ""))
    findings_by_severity = dict(pr.get("findings_by_severity", {}))

    # Normalise agent_results to plain dicts.
    # Fallback: pipeline_summary.json stores "agents" (simplified) + top-level "findings".
    raw_results = pr.get("agent_results", []) or pr.get("agents", []) or []
    agent_results: List[Dict[str, Any]] = []
    for r in raw_results:
        if hasattr(r, "model_dump"):
            rd = r.model_dump(mode="json")
        elif hasattr(r, "__dict__"):
            rd = dict(r.__dict__)
        else:
            rd = dict(r)
        # Normalise findings list in each result
        findings_list = []
        for fd in rd.get("findings", []) or []:
            if hasattr(fd, "model_dump"):
                findings_list.append(fd.model_dump(mode="json"))
            elif hasattr(fd, "__dict__"):
                findings_list.append(dict(fd.__dict__))
            else:
                findings_list.append(dict(fd))
        rd["findings"] = findings_list
        agent_results.append(rd)

    # Collect all findings: from agent_results first, then fall back to top-level "findings"
    all_findings: List[Dict[str, Any]] = []
    for r in agent_results:
        all_findings.extend(r.get("findings", []))
    if not all_findings:
        # pipeline_summary.json stores all_findings at top level under "findings"
        top_findings = pr.get("findings", []) or []
        all_findings = [dict(f) if not isinstance(f, dict) else f for f in top_findings]
        # Back-fill each agent_result's findings from the grouped top-level list
        findings_by_aid: Dict[str, List] = {}
        for f in all_findings:
            findings_by_aid.setdefault(f.get("agent_id", ""), []).append(f)
        for r in agent_results:
            if not r.get("findings"):
                r["findings"] = findings_by_aid.get(r.get("agent_id", ""), [])

    # Remediation backlog from dashboarding agent outputs
    remediation_backlog: List[Dict[str, Any]] = []
    for r in agent_results:
        if r.get("agent_id") == "remediation_dashboarding":
            bl = r.get("outputs", {}).get("remediation_backlog", [])
            if isinstance(bl, list):
                remediation_backlog = bl
            break
    if not remediation_backlog:
        remediation_backlog = list(pr.get("remediation_backlog", []) or [])

    exec_summary: Dict[str, Any] = {}
    sla_policy: Dict[str, Any] = {}
    for r in agent_results:
        if r.get("agent_id") == "remediation_dashboarding":
            outs = r.get("outputs", {})
            exec_summary = outs.get("executive_summary", {}) or {}
            sla_policy = outs.get("sla_policy", {}) or {}
            break

    # Determine sorted agent slots
    present_agents = {r.get("agent_id") for r in agent_results}
    agent_slots: List[Tuple[int, str]] = [
        (idx, a) for idx, a in enumerate(_AGENT_ORDER, 1) if a in present_agents
    ]
    for r in agent_results:
        a = r.get("agent_id", "")
        if a and a not in _AGENT_ORDER:
            agent_slots.append((len(agent_slots) + 1, a))

    # Build output directory
    root = Path(base_dir).expanduser().resolve() / _safe(tenant_id) / _safe(run_id)
    agents_dir = root / "agents"
    agents_dir.mkdir(parents=True, exist_ok=True)

    run_meta = {"tenant_id": tenant_id, "run_id": run_id}
    created: List[str] = []

    # Two nav flavours:
    #   nav_root  → used by files living at run root  (summary, findings, board, dashboard)
    #   nav_agent → used by files living in agents/   (per-agent reports)
    nav_root  = _nav_links(agent_slots, for_subdir=False)
    nav_agent = _nav_links(agent_slots, for_subdir=True)

    # ── 1. summary.html — master index / entry point ──────────────────────
    summary_html = _render_summary_index(
        run_id=run_id,
        tenant_id=tenant_id,
        run_status=run_status,
        total_findings=total_findings,
        findings_by_severity=findings_by_severity,
        failed_agents=failed_agents,
        duration_seconds=duration_seconds,
        started_at=str(started_at),
        finished_at=str(finished_at),
        llm_provider=llm_provider,
        llm_model=llm_model,
        agent_results=agent_results,
        all_findings=all_findings,
        remediation_backlog=remediation_backlog,
        nav=nav_root,
    )
    p = root / "summary.html"
    p.write_text(summary_html, encoding="utf-8")
    created.append(str(p))

    # ── 2. Executive dashboard (retained for backward compat) ─────────────
    dashboard_html = _render_executive_dashboard(
        run_id=run_id,
        tenant_id=tenant_id,
        run_status=run_status,
        total_findings=total_findings,
        findings_by_severity=findings_by_severity,
        failed_agents=failed_agents,
        duration_seconds=duration_seconds,
        started_at=str(started_at),
        finished_at=str(finished_at),
        agent_results=agent_results,
        all_findings=all_findings,
        remediation_backlog=remediation_backlog,
        llm_provider=llm_provider,
        llm_model=llm_model,
        nav=nav_root,
    )
    p = root / "00_executive_dashboard.html"
    p.write_text(dashboard_html, encoding="utf-8")
    created.append(str(p))

    # ── 3. Findings register ──────────────────────────────────────────────
    findings_html = _render_findings_register(all_findings, run_id, nav_root)
    p = root / "findings_register.html"
    p.write_text(findings_html, encoding="utf-8")
    created.append(str(p))

    # ── 4. Remediation board ──────────────────────────────────────────────
    rboard_html = _render_remediation_board(
        backlog=remediation_backlog,
        run_id=run_id,
        nav=nav_root,
        exec_summary=exec_summary,
        sla_policy=sla_policy,
    )
    p = root / "remediation_board.html"
    p.write_text(rboard_html, encoding="utf-8")
    created.append(str(p))

    # ── 5. Pipeline summary JSON ──────────────────────────────────────────
    summary_payload = {
        "run_id": run_id,
        "tenant_id": tenant_id,
        "run_status": run_status,
        "total_findings": total_findings,
        "findings_by_severity": findings_by_severity,
        "failed_agents": failed_agents,
        "duration_seconds": duration_seconds,
        "started_at": str(started_at),
        "finished_at": str(finished_at),
        "llm_provider": llm_provider,
        "llm_model": llm_model,
        "agents": [
            {
                "agent_id": r.get("agent_id"),
                "status": r.get("status"),
                "findings_count": len(r.get("findings", [])),
                "attempts": r.get("attempts", 1),
                "error": r.get("error", ""),
            }
            for r in agent_results
        ],
        "findings": all_findings,
        "remediation_backlog": remediation_backlog,
        "exported_at": datetime.now(timezone.utc).isoformat(),
    }
    p = root / "pipeline_summary.json"
    p.write_text(json.dumps(summary_payload, indent=2, default=str), encoding="utf-8")
    created.append(str(p))

    # ── 6. Per-agent reports ──────────────────────────────────────────────
    for idx, agent_id in agent_slots:
        result = next((r for r in agent_results if r.get("agent_id") == agent_id), None)
        if not result:
            continue

        stem = f"{idx:02d}_{_safe(agent_id)}"
        html_content, md_content = _render_agent_report(
            agent_id=agent_id,
            result=result,
            idx=idx,
            run_id=run_id,
            nav=nav_agent,
            agent_slots=agent_slots,
            run_meta=run_meta,
        )

        html_path = agents_dir / f"{stem}.html"
        html_path.write_text(html_content, encoding="utf-8")
        created.append(str(html_path))

        md_path = agents_dir / f"{stem}.md"
        md_path.write_text(md_content, encoding="utf-8")
        created.append(str(md_path))

        json_path = agents_dir / f"{stem}.json"
        json_payload = {
            "agent_id": agent_id,
            "run_id": run_id,
            "status": result.get("status"),
            "started_at": str(result.get("started_at", "")),
            "finished_at": str(result.get("finished_at", "")),
            "attempts": result.get("attempts", 1),
            "error": result.get("error", ""),
            "findings": result.get("findings", []),
            "outputs": result.get("outputs", {}),
        }
        json_path.write_text(json.dumps(json_payload, indent=2, default=str), encoding="utf-8")
        created.append(str(json_path))

    # ── 7. Inject nav ribbon into strategy / plan HTMLs ───────────────────
    #   These are produced by strategy_reporting.py which has its own HTML shell
    #   without the shared nav-ribbon.  We post-process them to inject it.
    nav_snippet = (
        f'<div class="nav-ribbon" style="background:white;border-bottom:1px solid #E2E8F0;'
        f'padding:8px 28px;display:flex;gap:8px;flex-wrap:wrap;font-size:12px;">'
        f'\n  <strong style="color:#374151;margin-right:4px;">Reports:</strong>'
        f'\n  {nav_root}'
        f'\n</div>'
    )
    nav_css = (
        '<style>.nav-ribbon a{color:#2563EB;text-decoration:none;padding:3px 10px;'
        'border-radius:6px;border:1px solid #BFDBFE;}'
        '.nav-ribbon a:hover{background:#EFF6FF;}'
        '.dl-btn{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;'
        'border-radius:7px;font-size:12px;font-weight:600;text-decoration:none;border:1px solid;}'
        '.dl-btn.json{color:#0369A1;border-color:#7DD3FC;background:#F0F9FF;}'
        '.dl-btn.md{color:#065F46;border-color:#6EE7B7;background:#ECFDF5;}'
        '.dl-btn.html{color:#6D28D9;border-color:#C4B5FD;background:#F5F3FF;}</style>'
    )
    for fname in ("security_test_strategy.html", "security_test_plan.html"):
        fpath = root / fname
        if fpath.exists():
            content = fpath.read_text(encoding="utf-8")
            if "nav-ribbon" not in content:
                # Inject nav after <body> tag, and add minimal CSS before </head>
                content = content.replace("</head>", f"{nav_css}\n</head>", 1)
                content = content.replace("<body>", f"<body>\n{nav_snippet}", 1)
                fpath.write_text(content, encoding="utf-8")

    return {
        "directory": str(root),
        "index": str(root / "summary.html"),
        "created_files": created,
        "total_files": len(created),
    }
