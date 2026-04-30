"""A6 — Report Generator

Produces the final deliverables: interactive HTML report, markdown report,
and the consolidated structured JSON result.
"""
from __future__ import annotations

import html
import json
import re
from datetime import datetime


def _tc_label(tc) -> str:
    """Convert a test-case entry (str or dict) to a display string."""
    if isinstance(tc, dict):
        parts = [tc.get("name", "")]
        if tc.get("error"):
            parts.append(tc["error"])
        return " — ".join(p for p in parts if p) or str(tc)
    return str(tc)


def _pretty_category_label(value: str) -> str:
  """Normalize raw category labels into human-friendly display text."""
  if not value:
    return "Uncategorized"

  cleaned = re.sub(r"^\[|\]$", "", str(value).strip())
  cleaned = re.sub(r"[._-]+", " ", cleaned)
  cleaned = re.sub(r"\s*/\s*", " / ", cleaned)
  cleaned = re.sub(r"\s+", " ", cleaned).strip()
  if not cleaned:
    return "Uncategorized"

  acronyms = {"api", "ui", "db", "qa", "ux", "sso"}
  words = []
  for word in cleaned.split(" "):
    if word == "/":
      words.append(word)
    elif word.lower() in acronyms:
      words.append(word.upper())
    else:
      words.append(word.capitalize())
  return " ".join(words)


def _build_html_report(summary: dict, categories: list[dict],
                       clusters: list[dict], error_patterns: list[dict],
                       takeaways: dict, recommendations: dict,
                       priority_matrix: dict, raw_analysis: str) -> str:
    """Generate a standalone interactive HTML report."""
    total = summary.get("total", 0)
    passed = summary.get("passed", 0)
    failed = summary.get("failed", 0)
    pass_rate = summary.get("pass_rate", 0)
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    cluster_html_parts = []
    for i, c in enumerate(clusters):
        tc_list = "\n".join(f"<li>{html.escape(_tc_label(tc))}</li>" for tc in c.get("affected_test_cases", []))
        severity_class = {"Critical": "critical", "High": "high", "Medium": "medium", "Low": "low"}.get(c["severity"], "medium")
        cluster_html_parts.append(f"""
        <div class="cluster {severity_class}">
          <div class="cluster-header" onclick="toggleCluster({i})">
            <span class="severity-badge {severity_class}">{html.escape(c['severity'])}</span>
            <strong>{html.escape(c['name'])}</strong>
            <span class="count">({c['affected_count']} tests)</span>
            <span class="toggle" id="toggle-{i}">▶</span>
          </div>
          <div class="cluster-body" id="cluster-{i}" style="display:none;">
            <p><strong>Root Cause:</strong> {html.escape(c['root_cause'])}</p>
            <p><strong>Category:</strong> {html.escape(_pretty_category_label(c['category']))}</p>
            <p><strong>Recommended Fix:</strong> {html.escape(c['recommended_fix'])}</p>
            <p><strong>Affected Test Cases:</strong></p>
            <ul>{tc_list}</ul>
          </div>
        </div>""")

    category_rows = "\n".join(
        f"<tr><td>{html.escape(_pretty_category_label(c['category']))}</td><td>{c['count']}</td>"
        f"<td>{c['percentage']}%</td><td>{html.escape(c.get('description', ''))}</td></tr>"
        for c in categories
    )

    quick_wins = "\n".join(f"<li>{html.escape(r)}</li>" for r in recommendations.get("quick_wins", []))
    sprint_focus = "\n".join(f"<li>{html.escape(r)}</li>" for r in recommendations.get("sprint_focus", []))
    medium_term = "\n".join(f"<li>{html.escape(r)}</li>" for r in recommendations.get("medium_term", []))

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Defect Intelligence Report — {timestamp}</title>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 1200px; margin: 0 auto; padding: 20px; background: #0f172a; color: #e2e8f0; }}
  h1 {{ color: #818cf8; border-bottom: 2px solid #334155; padding-bottom: 10px; }}
  h2 {{ color: #a5b4fc; margin-top: 32px; }}
  .dashboard {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin: 20px 0; }}
  .metric {{ background: #1e293b; border-radius: 12px; padding: 20px; text-align: center; }}
  .metric .value {{ font-size: 2rem; font-weight: bold; }}
  .metric .label {{ font-size: 0.85rem; color: #94a3b8; margin-top: 4px; }}
  .metric.pass .value {{ color: #4ade80; }}
  .metric.fail .value {{ color: #f87171; }}
  .metric.rate .value {{ color: #818cf8; }}
  table {{ width: 100%; border-collapse: collapse; margin: 16px 0; }}
  th, td {{ padding: 10px 14px; border: 1px solid #334155; text-align: left; }}
  th {{ background: #1e293b; color: #a5b4fc; }}
  tr:nth-child(even) {{ background: #1e293b40; }}
  .cluster {{ background: #1e293b; border-radius: 10px; margin: 12px 0; overflow: hidden; border-left: 4px solid #64748b; }}
  .cluster.critical {{ border-left-color: #ef4444; }}
  .cluster.high {{ border-left-color: #f97316; }}
  .cluster.medium {{ border-left-color: #eab308; }}
  .cluster.low {{ border-left-color: #22c55e; }}
  .cluster-header {{ padding: 14px 18px; cursor: pointer; display: flex; align-items: center; gap: 10px; }}
  .cluster-header:hover {{ background: #334155; }}
  .cluster-body {{ padding: 0 18px 18px; }}
  .cluster-body ul {{ margin: 8px 0; padding-left: 20px; }}
  .severity-badge {{ padding: 2px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 600; color: white; }}
  .severity-badge.critical {{ background: #ef4444; }}
  .severity-badge.high {{ background: #f97316; }}
  .severity-badge.medium {{ background: #eab308; color: #1e293b; }}
  .severity-badge.low {{ background: #22c55e; }}
  .count {{ color: #94a3b8; font-size: 0.85rem; }}
  .toggle {{ margin-left: auto; color: #94a3b8; }}
  .btn {{ background: #818cf8; color: white; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer; margin: 4px; }}
  .btn:hover {{ background: #6366f1; }}
  .report-header {{ display: flex; align-items: center; gap: 18px; margin-bottom: 24px; padding-bottom: 18px; border-bottom: 2px solid #334155; }}
  .logo-container {{ display: flex; align-items: center; gap: 12px; }}
  .logo-icon {{ width: 44px; height: 44px; background: linear-gradient(135deg, #818cf8 0%, #6366f1 50%, #4f46e5 100%); border-radius: 10px; display: flex; align-items: center; justify-content: center; }}
  .logo-icon svg {{ width: 28px; height: 28px; }}
  .logo-text {{ font-size: 1.5rem; font-weight: 700; background: linear-gradient(135deg, #818cf8, #a78bfa); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }}
  .logo-text .qi {{ color: #4ade80; -webkit-text-fill-color: #4ade80; }}
  .report-title {{ flex: 1; }}
  .report-title h1 {{ margin: 0; border: none; padding: 0; font-size: 1.6rem; }}
  .report-title .timestamp {{ color: #94a3b8; font-size: 0.85rem; margin-top: 2px; }}
  .report-footer {{ margin-top: 48px; padding-top: 20px; border-top: 1px solid #334155; text-align: center; color: #64748b; font-size: 0.8rem; }}
  .report-footer .footer-logo {{ font-weight: 700; color: #818cf8; }}
</style>
</head>
<body>
<div class="report-header">
  <div class="logo-container">
    <div class="logo-icon">
      <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 2L2 7l10 5 10-5-10-5z" fill="white" opacity="0.9"/>
        <path d="M2 17l10 5 10-5" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>
        <path d="M2 12l10 5 10-5" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>
      </svg>
    </div>
    <div class="logo-text">ZenseAI<span class="qi">.QI</span></div>
  </div>
  <div class="report-title">
    <h1>🔍 Defect Intelligence Report</h1>
    <div class="timestamp">Generated: {timestamp}</div>
  </div>
</div>

<h2>📊 Execution Summary</h2>
<div class="dashboard">
  <div class="metric"><div class="value">{total}</div><div class="label">Total Tests</div></div>
  <div class="metric pass"><div class="value">{passed}</div><div class="label">Passed</div></div>
  <div class="metric fail"><div class="value">{failed}</div><div class="label">Failed</div></div>
  <div class="metric rate"><div class="value">{pass_rate}%</div><div class="label">Pass Rate</div></div>
</div>

<h2>📋 Issue Categorization</h2>
<table><tr><th>Category</th><th>Count</th><th>%</th><th>Description</th></tr>
{category_rows}</table>

<h2>🔬 Failure Clusters ({len(clusters)})</h2>
<button class="btn" onclick="toggleAll(true)">Expand All</button>
<button class="btn" onclick="toggleAll(false)">Collapse All</button>
{"".join(cluster_html_parts)}

<h2>💡 Recommendations</h2>
<h3>Quick Wins (0–2 days)</h3><ul>{quick_wins}</ul>
<h3>Sprint Focus (1–2 sprints)</h3><ul>{sprint_focus}</ul>
<h3>Medium Term (1–3 months)</h3><ul>{medium_term}</ul>

<script>
function toggleCluster(i) {{
  const body = document.getElementById('cluster-' + i);
  const toggle = document.getElementById('toggle-' + i);
  if (body.style.display === 'none') {{ body.style.display = 'block'; toggle.textContent = '▼'; }}
  else {{ body.style.display = 'none'; toggle.textContent = '▶'; }}
}}
function toggleAll(show) {{
  document.querySelectorAll('.cluster-body').forEach(el => el.style.display = show ? 'block' : 'none');
  document.querySelectorAll('.toggle').forEach(el => el.textContent = show ? '▼' : '▶');
}}
</script>

<div class="report-footer">
  <p>Generated by <span class="footer-logo">ZenseAI.QI</span> — Defect Intelligence Capability</p>
  <p>© {datetime.now().year} ZenseAI.QI • AI-Powered Quality Intelligence Platform</p>
</div>
</body></html>"""


def _build_markdown_report(summary: dict, categories: list[dict],
                           clusters: list[dict], recommendations: dict,
                           priority_matrix: dict, raw_analysis: str) -> str:
    """Generate a markdown report."""
    lines = [
        "# ZenseAI.QI — Defect Intelligence Report",
        f"\nGenerated: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}",
        "\n> Powered by **ZenseAI.QI** — AI-Powered Quality Intelligence Platform",
        "\n## Execution Summary",
        f"- **Total:** {summary.get('total', 0)}",
        f"- **Passed:** {summary.get('passed', 0)}",
        f"- **Failed:** {summary.get('failed', 0)}",
        f"- **Pass Rate:** {summary.get('pass_rate', 0)}%",
        "\n## Issue Categories",
    ]
    for c in categories:
        lines.append(f"- {_pretty_category_label(c['category'])}: {c['count']} ({c['percentage']}%)")

    lines.append(f"\n## Failure Clusters ({len(clusters)})")
    for c in clusters:
        lines.append(f"\n### {c['name']} [{c['severity']}]")
        lines.append(f"- Root Cause: {c['root_cause']}")
        lines.append(f"- Category: {_pretty_category_label(c['category'])}")
        lines.append(f"- Affected: {c['affected_count']} tests")
        lines.append(f"- Fix: {c['recommended_fix']}")
        if c.get("affected_test_cases"):
            lines.append("- Test Cases:")
            for tc in c["affected_test_cases"]:
                lines.append(f"  - {_tc_label(tc) if isinstance(tc, dict) else str(tc)}")

    lines.append("\n## Recommendations")
    for section, items in [("Quick Wins", recommendations.get("quick_wins", [])),
                           ("Sprint Focus", recommendations.get("sprint_focus", [])),
                           ("Medium Term", recommendations.get("medium_term", []))]:
        lines.append(f"\n### {section}")
        for item in items:
            lines.append(f"- {item}")

    lines.append(f"\n---")
    lines.append(f"\n*Generated by **ZenseAI.QI** — Defect Intelligence Capability*")
    lines.append(f"*© {datetime.now().year} ZenseAI.QI • AI-Powered Quality Intelligence Platform*")

    return "\n".join(lines)


class A6ReportGenerator:
    """Produces HTML and markdown reports from structured analysis data."""

    def execute(self, summary: dict, categories: list[dict],
                clusters: list[dict], error_patterns: list[dict],
                takeaways: dict, recommendations: dict,
                priority_matrix: dict, raw_analysis: str) -> dict:
        """
        Returns:
            {html_report, markdown_report}
        """
        html_report = _build_html_report(
            summary, categories, clusters, error_patterns,
            takeaways, recommendations, priority_matrix, raw_analysis,
        )
        markdown_report = _build_markdown_report(
            summary, categories, clusters, recommendations,
            priority_matrix, raw_analysis,
        )
        return {
            "html_report": html_report,
            "markdown_report": markdown_report,
        }
