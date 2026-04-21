from __future__ import annotations

import csv
import html
import json
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Tuple, Optional


def _safe_filename(name: str) -> str:
    cleaned = "".join(ch if ch.isalnum() or ch in {"-", "_"} else "_" for ch in name)
    return cleaned[:80] if cleaned else "report"


def _display_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, list):
        return ", ".join(str(item) for item in value)
    return str(value)


def _analysis_duration_text(metadata: Dict[str, Any]) -> str:
    if not isinstance(metadata, dict):
        return ""
    raw = metadata.get("analysis_duration_seconds")
    try:
        if raw is None or raw == "":
            return ""
        seconds = float(raw)
        return f"{seconds:.2f} sec"
    except (TypeError, ValueError):
        return _display_text(raw)


def _analysis_window_text(metadata: Dict[str, Any]) -> str:
    if not isinstance(metadata, dict):
        return ""
    started = _display_text(metadata.get("analysis_started_at", "")).strip()
    finished = _display_text(metadata.get("analysis_finished_at", "")).strip()
    if started and finished:
        return f"{started} -> {finished}"
    if started:
        return started
    if finished:
        return finished
    return ""


def _llm_provider_text(metadata: Dict[str, Any]) -> str:
    if not isinstance(metadata, dict):
        return ""
    return _display_text(metadata.get("llm_provider", ""))


def _llm_model_text(metadata: Dict[str, Any]) -> str:
    if not isinstance(metadata, dict):
        return ""
    value = _display_text(metadata.get("llm_model", "")).strip()
    return value


def _markdown_cell(value: Any) -> str:
    return _display_text(value).replace("|", "/").replace("\n", " ").strip()


def _tool_mapping_rows(strategy: Dict[str, Any]) -> List[Dict[str, str]]:
    rows: List[Dict[str, str]] = []
    recommendations = strategy.get("tool_recommendations", [])
    if not isinstance(recommendations, list) or not recommendations:
        recommendations = strategy.get("tools_and_automation", [])
    if not isinstance(recommendations, list):
        return rows

    for item in recommendations:
        if not isinstance(item, dict):
            continue
        category = _display_text(item.get("category", ""))
        related_tasks_text = _display_text(item.get("related_tasks", []))
        rationale = _display_text(item.get("rationale", ""))
        tools = item.get("tools", [])

        if isinstance(tools, list) and tools:
            for tool in tools:
                if isinstance(tool, dict):
                    tool_name = _display_text(tool.get("name", "")).strip()
                    license_model = _display_text(tool.get("license_model", "")).strip()
                    primary_use = _display_text(tool.get("primary_use", "")).strip()
                    if tool_name or category or related_tasks_text or rationale or license_model or primary_use:
                        rows.append(
                            {
                                "category": category,
                                "related_tasks": related_tasks_text,
                                "tool": tool_name,
                                "license_model": license_model,
                                "primary_use": primary_use,
                                "rationale": rationale,
                            }
                        )
                else:
                    tool_name = _display_text(tool).strip()
                    if tool_name or category or related_tasks_text or rationale:
                        rows.append(
                            {
                                "category": category,
                                "related_tasks": related_tasks_text,
                                "tool": tool_name,
                                "license_model": "",
                                "primary_use": "",
                                "rationale": rationale,
                            }
                        )
        else:
            tool_name = _display_text(item.get("tool", item.get("name", ""))).strip()
            license_model = _display_text(item.get("license_model", item.get("license", ""))).strip()
            primary_use = _display_text(item.get("primary_use", item.get("purpose", ""))).strip()
            if tool_name or category or related_tasks_text or rationale or license_model or primary_use:
                rows.append(
                    {
                        "category": category,
                        "related_tasks": related_tasks_text,
                        "tool": tool_name,
                        "license_model": license_model,
                        "primary_use": primary_use,
                        "rationale": rationale,
                    }
                )

    return rows


def _risk_summary(document: Dict[str, Any]) -> Dict[str, Any]:
    summary = document.get("risk_summary", {})
    if isinstance(summary, dict) and summary:
        return {
            "overall_risk": summary.get("overall_risk", ""),
            "overall_score": summary.get("overall_score", ""),
        }
    risk = document.get("risk_assessment", {})
    if isinstance(risk, dict):
        return {
            "overall_risk": risk.get("overall_risk", ""),
            "overall_score": risk.get("overall_score", ""),
        }
    return {"overall_risk": "", "overall_score": ""}


def _score_value(raw_score: Any) -> Optional[float]:
    try:
        if raw_score is None:
            return None
        return float(str(raw_score).strip())
    except (TypeError, ValueError):
        return None


def _score_band(raw_score: Any) -> str:
    score = _score_value(raw_score)
    if score is None:
        return "amber"
    if score >= 90:
        return "green"
    if score >= 75:
        return "amber"
    if score >= 60:
        return "yellow"
    if score >= 40:
        return "red"
    return "darkred"


def _score_palette(raw_score: Any) -> Dict[str, str]:
    band = _score_band(raw_score)
    mapping = {
        "green": {"bg": "#DCFCE7", "fg": "#166534", "border": "#86EFAC"},
        "amber": {"bg": "#FEF3C7", "fg": "#B45309", "border": "#FCD34D"},
        "yellow": {"bg": "#FEF9C3", "fg": "#854D0E", "border": "#FDE047"},
        "red": {"bg": "#FEE2E2", "fg": "#B91C1C", "border": "#FCA5A5"},
        "darkred": {"bg": "#7F1D1D", "fg": "#FFFFFF", "border": "#7F1D1D"},
    }
    return mapping.get(band, mapping["amber"])


def _score_strong_hex(raw_score: Any) -> str:
    return {
        "green": "#166534",
        "amber": "#B45309",
        "yellow": "#A16207",
        "red": "#B91C1C",
        "darkred": "#7F1D1D",
    }.get(_score_band(raw_score), "#B45309")


def _score_chip_html(raw_score: Any) -> str:
    palette = _score_palette(raw_score)
    score = _score_value(raw_score)
    score_text = f"{score:.2f}" if score is not None else _display_text(raw_score)
    return (
        "<span style=\"display:inline-block;padding:6px 12px;border-radius:999px;"
        f"font-weight:700;font-size:12px;letter-spacing:0.2px;background:{palette['bg']};color:{palette['fg']};"
        f"border:1px solid {palette['border']};box-shadow:0 3px 10px rgba(15,23,42,0.08);\">RISK SCORE {html.escape(score_text)}</span>"
    )


def _strategy_doc_for_full_template(strategy_document: Dict[str, Any]) -> Dict[str, Any]:
    return dict(strategy_document)


def _render_markdown(strategy: Dict[str, Any], *, include_risk_findings_threat: bool = True) -> str:
    lines: List[str] = []
    risk_summary = _risk_summary(strategy)
    metadata = strategy.get("metadata", {}) if isinstance(strategy.get("metadata", {}), dict) else {}
    document_control = strategy.get("document_control", {}) if isinstance(strategy.get("document_control", {}), dict) else {}
    executive_summary = strategy.get("executive_summary", {}) if isinstance(strategy.get("executive_summary", {}), dict) else {}
    scope_items = strategy.get("scope_of_security_testing", strategy.get("scope_of_testing", []))
    if not isinstance(scope_items, list):
        scope_items = []
    coverage_items = strategy.get("coverage_matrix", [])
    if not isinstance(coverage_items, list):
        coverage_items = []
    lessons = strategy.get("historical_incident_lessons", [])
    if not isinstance(lessons, list):
        lessons = []

    lines.append(
        f"# Security Test Strategy - "
        f"{_display_text(document_control.get('artifact_name', metadata.get('artifact_name', '')))}"
    )
    lines.append("")
    run_id_text = _display_text(document_control.get("run_id", strategy.get("run_id", "")))
    tenant_text = _display_text(document_control.get("tenant", metadata.get("tenant_id", "")))
    source_text = _display_text(document_control.get("source_type", metadata.get("source_type", "")))
    content_source_text = _display_text(document_control.get("content_source", metadata.get("content_source", "")))
    lines.append(f"- Run ID: `{run_id_text}`")
    lines.append(f"- Tenant: `{tenant_text}`")
    lines.append(f"- Source: `{source_text}`")
    lines.append(f"- Content Source: `{content_source_text}`")
    lines.append(f"- LLM Provider: `{_display_text(document_control.get('llm_provider', _llm_provider_text(metadata)))}`")
    lines.append(f"- LLM Model: `{_display_text(document_control.get('llm_model', _llm_model_text(metadata)))}`")
    lines.append(
        f"- End-to-End Analysis Time: "
        f"`{_display_text(document_control.get('end_to_end_analysis_time', _analysis_duration_text(metadata)))}`"
    )
    lines.append(
        f"- Analysis Window: "
        f"`{_display_text(document_control.get('analysis_window', _analysis_window_text(metadata)))}`"
    )
    lines.append(f"- Overall Risk: **{risk_summary['overall_risk']}** ({risk_summary['overall_score']}/100)")
    lines.append("")

    lines.append("## Executive Summary")
    lines.append(_display_text(executive_summary.get("summary_text", "")))
    if _display_text(executive_summary.get("interpretation", "")).strip():
        lines.append(f"- Interpretation: {_display_text(executive_summary.get('interpretation', ''))}")
    lines.append("")

    lines.append("## Scope of Security Testing")
    for item in scope_items:
        lines.append(f"- {item}")
    lines.append("")

    lines.append("## Architecture and Attack Surface Overview")
    architecture_obj = strategy.get("architecture_attack_surface_overview", {})
    architecture_text = _display_text(strategy.get("architecture_attack_surface_overview_text", ""))
    if isinstance(architecture_obj, dict):
        description = _display_text(architecture_obj.get("description", "")).strip()
        if description:
            lines.append(description)
        attack_surface = architecture_obj.get("attack_surface", [])
        if isinstance(attack_surface, list):
            for item in attack_surface:
                lines.append(f"- {_display_text(item)}")
        elif architecture_text:
            lines.append(architecture_text)
    else:
        lines.append(architecture_text)
    lines.append("")

    if include_risk_findings_threat:
        lines.append("## Risk Assessment & Scoring")
        risk = strategy.get("risk_assessment", {}) if isinstance(strategy.get("risk_assessment", {}), dict) else {}
        dimensions = risk.get("dimensions", {}) if isinstance(risk.get("dimensions", {}), dict) else {}
        if dimensions:
            lines.append("| Risk Dimension | Score |")
            lines.append("|---|---|")
            for key, value in dimensions.items():
                lines.append(f"| {str(key).replace('_', ' ').title()} | {value} |")
        lines.append(f"- Scoring Method: {_display_text(risk.get('scoring_method', ''))}")
        lines.append("")

        lines.append("## Vulnerability Findings (Strategy-Driven)")
        strategy_findings = _build_strategy_findings(strategy)
        if strategy_findings:
            lines.append("| ID | Feature / Area | Severity | Threat Indicator | Validation Plan |")
            lines.append("|---|---|---|---|---|")
            for item in strategy_findings:
                lines.append(
                    "| "
                    f"{_markdown_cell(item.get('id', ''))} | "
                    f"{_markdown_cell(item.get('title', ''))} | "
                    f"{_markdown_cell(item.get('severity', ''))} | "
                    f"{_markdown_cell(item.get('threat', ''))} | "
                    f"{_markdown_cell(item.get('validation', ''))} |"
                )
        lines.append("")

        lines.append("## Threat Mapping to Features")
        for item in strategy.get("threat_mapping_to_features", []):
            if not isinstance(item, dict):
                continue
            threats = item.get("threats", [])
            threat_text = ", ".join(str(val) for val in threats) if isinstance(threats, list) else _display_text(threats)
            lines.append(f"- **{_display_text(item.get('feature', ''))}**: {threat_text}")
        lines.append("")

    lines.append("## Tool Recommendations")
    tool_rows = _tool_mapping_rows(strategy)
    if tool_rows:
        lines.append("| Category | Related Tasks | Tool | License Model | Primary Use | Rationale |")
        lines.append("|---|---|---|---|---|---|")
        for row in tool_rows:
            lines.append(
                "| "
                f"{_markdown_cell(row['category'])} | "
                f"{_markdown_cell(row['related_tasks'])} | "
                f"{_markdown_cell(row['tool'])} | "
                f"{_markdown_cell(row['license_model'])} | "
                f"{_markdown_cell(row['primary_use'])} | "
                f"{_markdown_cell(row['rationale'])} |"
            )
    lines.append("")

    lines.append("## Coverage Matrix")
    lines.append("| Area | Technique | Phase | Coverage | Exit Signal |")
    lines.append("|---|---|---|---|---|")
    for row in coverage_items:
        if not isinstance(row, dict):
            continue
        lines.append(
            f"| {_display_text(row.get('area', ''))} | {_display_text(row.get('technique', ''))} | "
            f"{_display_text(row.get('phase', ''))} | {_display_text(row.get('coverage', ''))} | "
            f"{_display_text(row.get('exit_signal', ''))} |"
        )
    lines.append("")

    if lessons:
        lines.append("## Lessons from Historical Incidents")
        for item in lessons:
            lines.append(f"- {item}")
        lines.append("")

    lines.append("## Phased Test Strategy and Approach")
    for phase in strategy.get("phased_strategy", []):
        if not isinstance(phase, dict):
            continue
        lines.append(f"### {phase.get('phase', '')}: {phase.get('name', '')}")
        lines.append(f"- Objective: {phase.get('objective', '')}")
        activities = phase.get("activities", [])
        entry_criteria = phase.get("entry_criteria", [])
        exit_criteria = phase.get("exit_criteria", [])
        deliverables = phase.get("deliverables", [])
        lines.append(f"- Activities: {', '.join(activities) if isinstance(activities, list) else _display_text(activities)}")
        lines.append(
            f"- Entry Criteria: {', '.join(entry_criteria) if isinstance(entry_criteria, list) else _display_text(entry_criteria)}"
        )
        lines.append(
            f"- Exit Criteria: {', '.join(exit_criteria) if isinstance(exit_criteria, list) else _display_text(exit_criteria)}"
        )
        lines.append(
            f"- Deliverables: {', '.join(deliverables) if isinstance(deliverables, list) else _display_text(deliverables)}"
        )
        lines.append(f"- Estimated Effort (person-days): {phase.get('estimated_effort_days', '')}")
        lines.append("")

    lines.append("## Assumptions and Limitations")
    lines.append("### Assumptions")
    for item in strategy.get("assumptions", []):
        lines.append(f"- {item}")
    lines.append("### Limitations")
    for item in strategy.get("limitations", []):
        lines.append(f"- {item}")
    lines.append("")

    lines.append("## Global Exit Criteria")
    for item in strategy.get("global_exit_criteria", []):
        lines.append(f"- {item}")
    lines.append("")

    lines.append("## Global Acceptance Criteria")
    for item in strategy.get("global_acceptance_criteria", []):
        lines.append(f"- {item}")
    lines.append("")

    lines.append("## Detailed Estimation")
    estimation = strategy.get("detailed_estimation_report", {})
    summary = estimation.get("summary", {}) if isinstance(estimation, dict) else {}
    lines.append(f"- Total effort (person-days): {_display_text(summary.get('total_effort_days', ''))}")
    lines.append(f"- Total effort (person-hours): {_display_text(summary.get('total_effort_hours', ''))}")
    lines.append(f"- Estimated timeline (weeks): {_display_text(summary.get('timeline_weeks', ''))}")
    lines.append(f"- Confidence: {_display_text(summary.get('confidence', ''))}")
    lines.append("")

    lines.append("## Conclusion")
    lines.append(_display_text(strategy.get("conclusion", "")))
    lines.append("")
    appendix_rows = strategy.get("appendix", [])
    if isinstance(appendix_rows, list) and appendix_rows:
        lines.append("## Appendix")
        for item in appendix_rows:
            lines.append(f"- {_display_text(item)}")

    return "\n".join(lines)


def _render_html(
    strategy: Dict[str, Any],
    markdown_text: str,
    *,
    include_risk_findings_threat: bool = True,
) -> str:
    metadata = strategy.get("metadata", {}) if isinstance(strategy.get("metadata", {}), dict) else {}
    document_control = strategy.get("document_control", {}) if isinstance(strategy.get("document_control", {}), dict) else {}
    risk_summary = _risk_summary(strategy)
    risk = strategy.get("risk_assessment", {}) if isinstance(strategy.get("risk_assessment", {}), dict) else {}
    dimensions = risk.get("dimensions", {}) if isinstance(risk.get("dimensions", {}), dict) else {}
    coverage_rows_data = strategy.get("coverage_matrix", [])
    if not isinstance(coverage_rows_data, list):
        coverage_rows_data = []
    phases_data = strategy.get("phased_strategy", [])
    if not isinstance(phases_data, list):
        phases_data = []
    overall_score_chip = _score_chip_html(risk_summary.get("overall_score", ""))
    risk_rows = ""
    findings_rows = ""
    threat_rows_html = ""
    if include_risk_findings_threat:
        rendered_risk_rows: List[str] = []
        for key, value in dimensions.items():
            palette = _score_palette(value)
            rendered_risk_rows.append(
                "<tr>"
                f"<td>{html.escape(str(key).replace('_', ' ').title())}</td>"
                f"<td style=\"background:{palette['bg']};color:{palette['fg']};font-weight:700;\">{html.escape(_display_text(value))}</td>"
                "</tr>"
            )
        risk_rows = "\n".join(rendered_risk_rows)

        strategy_findings = _build_strategy_findings(strategy)
        findings_rows = "\n".join(
            [
                "<tr>"
                f"<td>{html.escape(_display_text(item.get('id', '')))}</td>"
                f"<td>{html.escape(_display_text(item.get('title', '')))}</td>"
                f"<td>{html.escape(_display_text(item.get('severity', '')))}</td>"
                f"<td>{html.escape(_display_text(item.get('threat', '')))}</td>"
                f"<td>{html.escape(_display_text(item.get('validation', '')))}</td>"
                "</tr>"
                for item in strategy_findings
            ]
        )

        threat_rows_html = "\n".join(
            [
                "<tr>"
                f"<td>{html.escape(_display_text(item.get('feature', '')))}</td>"
                f"<td>{html.escape(_display_text(item.get('threats', [])))}</td>"
                "</tr>"
                for item in strategy.get("threat_mapping_to_features", [])
                if isinstance(item, dict)
            ]
        )

    coverage_rows = "\n".join(
        [
            "<tr>"
            f"<td>{html.escape(_display_text(row.get('area', '')))}</td>"
            f"<td>{html.escape(_display_text(row.get('technique', '')))}</td>"
            f"<td>{html.escape(_display_text(row.get('phase', '')))}</td>"
            f"<td>{html.escape(_display_text(row.get('coverage', '')))}</td>"
            f"<td>{html.escape(_display_text(row.get('exit_signal', '')))}</td>"
            "</tr>"
            for row in coverage_rows_data
            if isinstance(row, dict)
        ]
    )

    phases = "\n".join(
        [
            (
                f"<details><summary>Phase {html.escape(_display_text(phase.get('phase', '')))} - "
                f"{html.escape(_display_text(phase.get('name', '')))}</summary>"
                f"<p><strong>Objective:</strong> {html.escape(_display_text(phase.get('objective', '')))}</p>"
                f"<p><strong>Activities:</strong> {html.escape(_display_text(phase.get('activities', [])))}</p>"
                f"<p><strong>Entry:</strong> {html.escape(_display_text(phase.get('entry_criteria', [])))}</p>"
                f"<p><strong>Exit:</strong> {html.escape(_display_text(phase.get('exit_criteria', [])))}</p>"
                f"<p><strong>Deliverables:</strong> {html.escape(_display_text(phase.get('deliverables', [])))}</p>"
                f"<p><strong>Effort (days):</strong> {html.escape(_display_text(phase.get('estimated_effort_days', '')))}</p>"
                "</details>"
            )
            for phase in phases_data
            if isinstance(phase, dict)
        ]
    )

    tool_rows = _tool_mapping_rows(strategy)
    tool_rows_html = "\n".join(
        [
            "<tr>"
            f"<td>{html.escape(_display_text(row['category']))}</td>"
            f"<td>{html.escape(_display_text(row['related_tasks']))}</td>"
            f"<td>{html.escape(_display_text(row['tool']))}</td>"
            f"<td>{html.escape(_display_text(row['license_model']))}</td>"
            f"<td>{html.escape(_display_text(row['primary_use']))}</td>"
            f"<td>{html.escape(_display_text(row['rationale']))}</td>"
            "</tr>"
            for row in tool_rows
        ]
    )
    if not tool_rows_html:
        tool_rows_html = ""

    risk_cards_html = ""
    if include_risk_findings_threat:
        risk_cards_html = f"""
<div class=\"card\">
<h2>Risk Assessment & Scoring</h2>
<table>
<thead><tr><th>Risk Dimension</th><th>Score</th></tr></thead>
<tbody>
{risk_rows}
</tbody>
</table>
<p><strong>Scoring Method:</strong> {html.escape(_display_text(risk.get('scoring_method', '')))}</p>
</div>

<div class=\"card\">
<h2>Vulnerability Findings (Strategy-Driven)</h2>
<table>
<thead><tr><th>ID</th><th>Feature / Area</th><th>Severity</th><th>Threat Indicator</th><th>Validation Plan</th></tr></thead>
<tbody>
{findings_rows}
</tbody>
</table>
</div>

<div class=\"card\">
<h2>Threat Mapping to Features</h2>
<table>
<thead><tr><th>Feature / Story Element</th><th>Mapped Threats</th></tr></thead>
<tbody>
{threat_rows_html}
</tbody>
</table>
</div>
"""

    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset=\"utf-8\" />
<title>Security Strategy {_display_text(strategy.get('run_id', ''))}</title>
<style>
body {{ font-family: Arial, sans-serif; margin: 20px; background: #f8fafc; color: #1f2937; }}
h1,h2,h3 {{ color: #0f172a; }}
.card {{ background: white; border: 1px solid #dbeafe; border-radius: 8px; padding: 16px; margin-bottom: 14px; }}
table {{ width: 100%; border-collapse: collapse; background: white; }}
th, td {{ border: 1px solid #cbd5e1; padding: 8px; text-align: left; }}
th {{ background: #eff6ff; }}
input {{ padding: 8px; border: 1px solid #94a3b8; border-radius: 6px; width: 340px; }}
summary {{ cursor: pointer; font-weight: 600; }}
</style>
</head>
<body>
<div class=\"card\">
<h1>Security Test Strategy</h1>
<p><strong>Run ID:</strong> {html.escape(_display_text(document_control.get('run_id', strategy.get('run_id', ''))))}<br/>
<strong>Tenant:</strong> {html.escape(_display_text(document_control.get('tenant', metadata.get('tenant_id', ''))))}<br/>
<strong>Artifact:</strong> {html.escape(_display_text(document_control.get('artifact_name', metadata.get('artifact_name', ''))))}<br/>
<strong>Content Source:</strong> {html.escape(_display_text(document_control.get('content_source', metadata.get('content_source', ''))))}<br/>
<strong>LLM Provider:</strong> {html.escape(_display_text(document_control.get('llm_provider', _llm_provider_text(metadata))))}<br/>
<strong>LLM Model:</strong> {html.escape(_display_text(document_control.get('llm_model', _llm_model_text(metadata))))}<br/>
<strong>End-to-End Analysis Time:</strong> {html.escape(_display_text(document_control.get('end_to_end_analysis_time', _analysis_duration_text(metadata))))}<br/>
<strong>Analysis Window:</strong> {html.escape(_display_text(document_control.get('analysis_window', _analysis_window_text(metadata))))}<br/>
<strong>Overall Risk:</strong> {risk_summary['overall_risk']} ({risk_summary['overall_score']}/100)<br/>
<strong>Risk Score:</strong> {overall_score_chip}</p>
</div>

{risk_cards_html}

<div class=\"card\">
<h2>Coverage Matrix</h2>
<label>Filter by area:</label> <input id=\"filter\" placeholder=\"e.g. API, Auth, Supply Chain\" />
<table id=\"coverage\">
<thead><tr><th>Area</th><th>Technique</th><th>Phase</th><th>Coverage</th><th>Exit Signal</th></tr></thead>
<tbody>
{coverage_rows}
</tbody>
</table>
</div>

<div class=\"card\">
<h2>Tool Recommendation Matrix</h2>
<table>
<thead><tr><th>Category</th><th>Related Tasks</th><th>Tool</th><th>License Model</th><th>Primary Use</th><th>Rationale</th></tr></thead>
<tbody>
{tool_rows_html}
</tbody>
</table>
</div>

<div class=\"card\">
<h2>Phased Strategy</h2>
{phases}
</div>

<div class=\"card\">
<h2>Markdown Snapshot</h2>
<pre style=\"white-space: pre-wrap;\">{markdown_text}</pre>
</div>

<script>
const input = document.getElementById('filter');
input.addEventListener('input', () => {{
  const query = input.value.toLowerCase();
  const rows = document.querySelectorAll('#coverage tbody tr');
  rows.forEach(row => {{
    const area = row.children[0].textContent.toLowerCase();
    row.style.display = area.includes(query) ? '' : 'none';
  }});
}});
</script>
</body>
</html>
"""


def _plan_scope_items(plan: Dict[str, Any]) -> List[str]:
    items = plan.get("scope_of_security_testing", plan.get("scope_of_testing", []))
    if not isinstance(items, list):
        return []
    return [str(item) for item in items]


def _plan_out_of_scope_items(plan: Dict[str, Any]) -> List[str]:
    items = plan.get("out_of_scope", [])
    if isinstance(items, list) and items:
        return [str(item) for item in items]
    return []


def _plan_objectives(plan: Dict[str, Any]) -> List[str]:
    items = plan.get("security_testing_objectives", [])
    if isinstance(items, list) and items:
        return [str(item) for item in items]
    return []


def _plan_approach_rows(plan: Dict[str, Any]) -> List[Dict[str, Any]]:
    rows = plan.get("test_approach_strategy", [])
    if isinstance(rows, list) and rows:
        normalized: List[Dict[str, Any]] = []
        for row in rows:
            if isinstance(row, dict):
                normalized.append(row)
        if normalized:
            return normalized
    phased = plan.get("phased_strategy", [])
    normalized = []
    if isinstance(phased, list):
        for phase in phased:
            if not isinstance(phase, dict):
                continue
            normalized.append(
                {
                    "phase": f"Phase {phase.get('phase', '')}",
                    "name": phase.get("name", ""),
                    "objective": phase.get("objective", ""),
                    "activities": phase.get("activities", []),
                    "deliverables": phase.get("deliverables", []),
                }
            )
    return normalized


def _plan_test_data_requirements(plan: Dict[str, Any]) -> List[str]:
    items = plan.get("test_data_requirements", [])
    if isinstance(items, list) and items:
        return [str(item) for item in items]
    return []


def _plan_entry_exit_criteria(plan: Dict[str, Any]) -> Tuple[List[str], List[str]]:
    entry = plan.get("entry_criteria", [])
    exit_items = plan.get("exit_criteria", plan.get("global_exit_criteria", []))
    entry_rows = [str(item) for item in entry] if isinstance(entry, list) else []
    exit_rows = [str(item) for item in exit_items] if isinstance(exit_items, list) else []
    return entry_rows, exit_rows


def _plan_scenario_rows(plan: Dict[str, Any]) -> List[Dict[str, str]]:
    rows = plan.get("security_test_scenarios_coverage", [])
    if isinstance(rows, list) and rows:
        normalized_rows: List[Dict[str, str]] = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            normalized_rows.append(
                {
                    "scenario_id": _display_text(row.get("scenario_id", "")),
                    "scenario": _display_text(row.get("scenario", row.get("area", ""))),
                    "technique": _display_text(row.get("technique", "")),
                    "phase": _display_text(row.get("phase", "")),
                    "coverage": _display_text(row.get("coverage", "")),
                    "expected_outcome": _display_text(row.get("expected_outcome", row.get("exit_signal", ""))),
                }
            )
        if normalized_rows:
            return normalized_rows

    return []


def _plan_threat_model(plan: Dict[str, Any]) -> Tuple[str, List[Dict[str, str]]]:
    threat_model = plan.get("threat_model_attack_surface", {})
    overview = ""
    mapping_rows: List[Dict[str, str]] = []

    if isinstance(threat_model, dict):
        overview = _display_text(threat_model.get("overview", ""))
        mapping = threat_model.get("threat_mapping", [])
        if isinstance(mapping, list):
            for item in mapping:
                if not isinstance(item, dict):
                    continue
                mapping_rows.append(
                    {
                        "feature": _display_text(item.get("feature", "")),
                        "threats": _display_text(item.get("threats", [])),
                    }
                )

    return overview, mapping_rows


def _plan_vulnerability_management_process(plan: Dict[str, Any]) -> List[str]:
    items = plan.get("vulnerability_management_process", [])
    if isinstance(items, list) and items:
        return [str(item) for item in items]
    return []


def _plan_compliance_requirements(plan: Dict[str, Any]) -> List[str]:
    items = plan.get("compliance_requirements", [])
    if isinstance(items, list) and items:
        return [str(item) for item in items]
    return []


def _plan_roles(plan: Dict[str, Any]) -> List[Dict[str, str]]:
    rows = plan.get("roles_and_responsibilities", [])
    normalized: List[Dict[str, str]] = []
    if isinstance(rows, list):
        for row in rows:
            if not isinstance(row, dict):
                continue
            normalized.append(
                {
                    "role": _display_text(row.get("role", "")),
                    "responsibility": _display_text(row.get("responsibility", "")),
                    "owner": _display_text(row.get("owner", "")),
                }
            )
    return normalized


def _plan_assumptions_dependencies(plan: Dict[str, Any]) -> Tuple[List[str], List[str]]:
    block = plan.get("assumptions_and_dependencies", {})
    assumptions: List[str] = []
    dependencies: List[str] = []

    if isinstance(block, dict):
        assumptions_raw = block.get("assumptions", [])
        dependencies_raw = block.get("dependencies", [])
        if isinstance(assumptions_raw, list):
            assumptions = [str(item) for item in assumptions_raw]
        if isinstance(dependencies_raw, list):
            dependencies = [str(item) for item in dependencies_raw]

    return assumptions, dependencies


def _plan_appendix_items(plan: Dict[str, Any]) -> List[str]:
    appendix = plan.get("appendix", [])
    if isinstance(appendix, list) and appendix:
        return [str(item) for item in appendix]
    return []


def _render_test_plan_markdown(plan: Dict[str, Any]) -> str:
    lines: List[str] = []
    risk_summary = _risk_summary(plan)
    metadata = plan.get("metadata", {}) if isinstance(plan.get("metadata", {}), dict) else {}
    document_control = plan.get("document_control", {}) if isinstance(plan.get("document_control", {}), dict) else {}
    overview, threat_rows = _plan_threat_model(plan)
    scope_items = _plan_scope_items(plan)
    out_scope_items = _plan_out_of_scope_items(plan)
    objectives = _plan_objectives(plan)
    approach_rows = _plan_approach_rows(plan)
    test_data = _plan_test_data_requirements(plan)
    entry_criteria, exit_criteria = _plan_entry_exit_criteria(plan)
    scenario_rows = _plan_scenario_rows(plan)
    vulnerability_process = _plan_vulnerability_management_process(plan)
    compliance_requirements = _plan_compliance_requirements(plan)
    role_rows = _plan_roles(plan)
    assumptions, dependencies = _plan_assumptions_dependencies(plan)
    appendix_items = _plan_appendix_items(plan)
    risk = plan.get("risk_assessment", {}) if isinstance(plan.get("risk_assessment", {}), dict) else {}
    dimensions = risk.get("dimensions", {}) if isinstance(risk.get("dimensions", {}), dict) else {}

    lines.append(f"# Security Test Plan - {_display_text(document_control.get('artifact_name', metadata.get('artifact_name', '')))}")
    lines.append("")
    lines.append(f"- Run ID: `{_display_text(document_control.get('run_id', plan.get('run_id', ''))).strip()}`")
    lines.append(f"- Tenant: `{_display_text(document_control.get('tenant', metadata.get('tenant_id', ''))).strip()}`")
    lines.append(f"- Source: `{_display_text(document_control.get('source_type', metadata.get('source_type', ''))).strip()}`")
    lines.append(f"- Content Source: `{_display_text(document_control.get('content_source', metadata.get('content_source', ''))).strip()}`")
    lines.append(f"- LLM Provider: `{_display_text(document_control.get('llm_provider', _llm_provider_text(metadata))).strip()}`")
    lines.append(f"- LLM Model: `{_display_text(document_control.get('llm_model', _llm_model_text(metadata))).strip()}`")
    lines.append(
        f"- End-to-End Analysis Time: "
        f"`{_display_text(document_control.get('end_to_end_analysis_time', _analysis_duration_text(metadata))).strip()}`"
    )
    lines.append(
        f"- Analysis Window: "
        f"`{_display_text(document_control.get('analysis_window', _analysis_window_text(metadata))).strip()}`"
    )
    lines.append(f"- Overall Risk: **{risk_summary['overall_risk']}** ({risk_summary['overall_score']}/100)")
    lines.append("")

    lines.append("## Introduction")
    lines.append(_display_text(plan.get("introduction", "")))
    lines.append("")

    lines.append("## Scope of Security Testing")
    for item in scope_items:
        lines.append(f"- {item}")
    lines.append("")

    lines.append("## Out of Scope")
    for item in out_scope_items:
        lines.append(f"- {item}")
    lines.append("")

    lines.append("## Security Testing Objectives")
    for item in objectives:
        lines.append(f"- {item}")
    lines.append("")

    lines.append("## Test Approach / Strategy")
    if approach_rows:
        lines.append("| Phase | Objective | Activities | Deliverables |")
        lines.append("|---|---|---|---|")
        for item in approach_rows:
            phase_label = f"{_display_text(item.get('phase', ''))} {_display_text(item.get('name', ''))}".strip()
            lines.append(
                "| "
                f"{_markdown_cell(phase_label)} | "
                f"{_markdown_cell(item.get('objective', ''))} | "
                f"{_markdown_cell(item.get('activities', []))} | "
                f"{_markdown_cell(item.get('deliverables', []))} |"
            )
    lines.append("")

    lines.append("## Test Data Requirements")
    for item in test_data:
        lines.append(f"- {item}")
    lines.append("")

    lines.append("## Entry Criteria")
    for item in entry_criteria:
        lines.append(f"- {item}")
    lines.append("")

    lines.append("## Exit Criteria")
    for item in exit_criteria:
        lines.append(f"- {item}")
    lines.append("")

    lines.append("## Security Test Scenarios / Coverage")
    if scenario_rows:
        lines.append("| ID | Scenario | Technique | Phase | Coverage | Expected Outcome |")
        lines.append("|---|---|---|---|---|---|")
        for row in scenario_rows:
            lines.append(
                "| "
                f"{_markdown_cell(row.get('scenario_id', ''))} | "
                f"{_markdown_cell(row.get('scenario', ''))} | "
                f"{_markdown_cell(row.get('technique', ''))} | "
                f"{_markdown_cell(row.get('phase', ''))} | "
                f"{_markdown_cell(row.get('coverage', ''))} | "
                f"{_markdown_cell(row.get('expected_outcome', ''))} |"
            )
    lines.append("")

    lines.append("## Threat Model / Attack Surface")
    lines.append(overview)
    if threat_rows:
        lines.append("")
        lines.append("| Feature / Story Element | Mapped Threats |")
        lines.append("|---|---|")
        for item in threat_rows:
            lines.append(
                "| "
                f"{_markdown_cell(item.get('feature', ''))} | "
                f"{_markdown_cell(item.get('threats', ''))} |"
            )
    lines.append("")

    lines.append("## Tools and Automation")
    tool_rows = _tool_mapping_rows(plan)
    if tool_rows:
        lines.append("| Category | Related Tasks | Tool | License Model | Primary Use | Rationale |")
        lines.append("|---|---|---|---|---|---|")
        for row in tool_rows:
            lines.append(
                "| "
                f"{_markdown_cell(row['category'])} | "
                f"{_markdown_cell(row['related_tasks'])} | "
                f"{_markdown_cell(row['tool'])} | "
                f"{_markdown_cell(row['license_model'])} | "
                f"{_markdown_cell(row['primary_use'])} | "
                f"{_markdown_cell(row['rationale'])} |"
            )
    lines.append("")

    lines.append("## Risk Assessment")
    lines.append(f"- Overall Risk: **{risk_summary['overall_risk']}**")
    lines.append(f"- Overall Score: **{risk_summary['overall_score']}**")
    if dimensions:
        lines.append("")
        lines.append("| Risk Dimension | Score |")
        lines.append("|---|---|")
        for key, value in dimensions.items():
            lines.append(f"| {str(key).replace('_', ' ').title()} | {value} |")
    lines.append(f"- Scoring Method: {_display_text(risk.get('scoring_method', ''))}")
    lines.append("")

    lines.append("## Vulnerability Management Process")
    for item in vulnerability_process:
        lines.append(f"- {item}")
    lines.append("")

    lines.append("## Compliance Requirements")
    for item in compliance_requirements:
        lines.append(f"- {item}")
    lines.append("")

    lines.append("## Roles and Responsibilities")
    if role_rows:
        lines.append("| Role | Responsibility | Owner |")
        lines.append("|---|---|---|")
        for row in role_rows:
            lines.append(
                "| "
                f"{_markdown_cell(row.get('role', ''))} | "
                f"{_markdown_cell(row.get('responsibility', ''))} | "
                f"{_markdown_cell(row.get('owner', ''))} |"
            )
    lines.append("")

    lines.append("## Assumptions and Dependencies")
    lines.append("### Assumptions")
    for item in assumptions:
        lines.append(f"- {item}")
    lines.append("### Dependencies")
    for item in dependencies:
        lines.append(f"- {item}")
    lines.append("")

    lines.append("## Appendix")
    for item in appendix_items:
        lines.append(f"- {item}")

    return "\n".join(lines)


def _render_test_plan_html(plan: Dict[str, Any], markdown_text: str) -> str:
    risk_summary = _risk_summary(plan)
    metadata = plan.get("metadata", {}) if isinstance(plan.get("metadata", {}), dict) else {}
    document_control = plan.get("document_control", {}) if isinstance(plan.get("document_control", {}), dict) else {}
    overall_score_chip = _score_chip_html(risk_summary.get("overall_score", ""))
    overview, threat_rows = _plan_threat_model(plan)
    scope_items = _plan_scope_items(plan)
    out_scope_items = _plan_out_of_scope_items(plan)
    objectives = _plan_objectives(plan)
    approach_rows = _plan_approach_rows(plan)
    test_data = _plan_test_data_requirements(plan)
    entry_criteria, exit_criteria = _plan_entry_exit_criteria(plan)
    scenario_rows = _plan_scenario_rows(plan)
    vulnerability_process = _plan_vulnerability_management_process(plan)
    compliance_requirements = _plan_compliance_requirements(plan)
    role_rows = _plan_roles(plan)
    assumptions, dependencies = _plan_assumptions_dependencies(plan)
    appendix_items = _plan_appendix_items(plan)
    risk = plan.get("risk_assessment", {}) if isinstance(plan.get("risk_assessment", {}), dict) else {}
    dimensions = risk.get("dimensions", {}) if isinstance(risk.get("dimensions", {}), dict) else {}

    def _as_list(items: List[str]) -> str:
        return "".join(f"<li>{html.escape(_display_text(item))}</li>" for item in items)

    approach_rows_html = "".join(
        "<tr>"
        f"<td>{html.escape((_display_text(item.get('phase', '')) + ' ' + _display_text(item.get('name', ''))).strip())}</td>"
        f"<td>{html.escape(_display_text(item.get('objective', '')))}</td>"
        f"<td>{html.escape(_display_text(item.get('activities', [])))}</td>"
        f"<td>{html.escape(_display_text(item.get('deliverables', [])))}</td>"
        "</tr>"
        for item in approach_rows
    )
    scenario_rows_html = "".join(
        "<tr>"
        f"<td>{html.escape(row.get('scenario_id', ''))}</td>"
        f"<td>{html.escape(row.get('scenario', ''))}</td>"
        f"<td>{html.escape(row.get('technique', ''))}</td>"
        f"<td>{html.escape(row.get('phase', ''))}</td>"
        f"<td>{html.escape(row.get('coverage', ''))}</td>"
        f"<td>{html.escape(row.get('expected_outcome', ''))}</td>"
        "</tr>"
        for row in scenario_rows
    )
    threat_rows_html = "".join(
        "<tr>"
        f"<td>{html.escape(item.get('feature', ''))}</td>"
        f"<td>{html.escape(item.get('threats', ''))}</td>"
        "</tr>"
        for item in threat_rows
    )
    tool_rows_html = "".join(
        "<tr>"
        f"<td>{html.escape(_display_text(row['category']))}</td>"
        f"<td>{html.escape(_display_text(row['related_tasks']))}</td>"
        f"<td>{html.escape(_display_text(row['tool']))}</td>"
        f"<td>{html.escape(_display_text(row['license_model']))}</td>"
        f"<td>{html.escape(_display_text(row['primary_use']))}</td>"
        f"<td>{html.escape(_display_text(row['rationale']))}</td>"
        "</tr>"
        for row in _tool_mapping_rows(plan)
    )
    risk_rows = "".join(
        "<tr>"
        f"<td>{html.escape(str(key).replace('_', ' ').title())}</td>"
        f"<td style=\"background:{_score_palette(value)['bg']};color:{_score_palette(value)['fg']};font-weight:700;\">{html.escape(_display_text(value))}</td>"
        "</tr>"
        for key, value in dimensions.items()
    )
    role_rows_html = "".join(
        "<tr>"
        f"<td>{html.escape(row.get('role', ''))}</td>"
        f"<td>{html.escape(row.get('responsibility', ''))}</td>"
        f"<td>{html.escape(row.get('owner', ''))}</td>"
        "</tr>"
        for row in role_rows
    )

    if not approach_rows_html:
        approach_rows_html = ""
    if not scenario_rows_html:
        scenario_rows_html = ""
    if not threat_rows_html:
        threat_rows_html = ""
    if not tool_rows_html:
        tool_rows_html = ""
    if not risk_rows:
        risk_rows = ""
    if not role_rows_html:
        role_rows_html = ""

    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset=\"utf-8\" />
<title>Security Test Plan {_display_text(plan.get('run_id', ''))}</title>
<style>
body {{ font-family: Arial, sans-serif; margin: 20px; background: #f8fafc; color: #1f2937; }}
h1,h2,h3 {{ color: #0f172a; }}
.card {{ background: white; border: 1px solid #dbeafe; border-radius: 8px; padding: 16px; margin-bottom: 14px; }}
table {{ width: 100%; border-collapse: collapse; background: white; }}
th, td {{ border: 1px solid #cbd5e1; padding: 8px; text-align: left; vertical-align: top; }}
th {{ background: #eff6ff; }}
</style>
</head>
<body>
<div class=\"card\">
<h1>Security Test Plan</h1>
<p><strong>Run ID:</strong> {html.escape(_display_text(document_control.get('run_id', plan.get('run_id', ''))))}<br/>
<strong>Tenant:</strong> {html.escape(_display_text(document_control.get('tenant', metadata.get('tenant_id', ''))))}<br/>
<strong>Artifact:</strong> {html.escape(_display_text(document_control.get('artifact_name', metadata.get('artifact_name', ''))))}<br/>
<strong>Content Source:</strong> {html.escape(_display_text(document_control.get('content_source', metadata.get('content_source', ''))))}<br/>
<strong>LLM Provider:</strong> {html.escape(_display_text(document_control.get('llm_provider', _llm_provider_text(metadata))))}<br/>
<strong>LLM Model:</strong> {html.escape(_display_text(document_control.get('llm_model', _llm_model_text(metadata))))}<br/>
<strong>End-to-End Analysis Time:</strong> {html.escape(_display_text(document_control.get('end_to_end_analysis_time', _analysis_duration_text(metadata))))}<br/>
<strong>Analysis Window:</strong> {html.escape(_display_text(document_control.get('analysis_window', _analysis_window_text(metadata))))}<br/>
<strong>Overall Risk:</strong> {risk_summary['overall_risk']} ({risk_summary['overall_score']}/100)<br/>
<strong>Risk Score:</strong> {overall_score_chip}</p>
</div>

<div class=\"card\"><h2>Introduction</h2><p>{html.escape(_display_text(plan.get("introduction", "")))}</p></div>
<div class=\"card\"><h2>Scope of Security Testing</h2><ul>{_as_list(scope_items)}</ul></div>
<div class=\"card\"><h2>Out of Scope</h2><ul>{_as_list(out_scope_items)}</ul></div>
<div class=\"card\"><h2>Security Testing Objectives</h2><ul>{_as_list(objectives)}</ul></div>

<div class=\"card\">
<h2>Test Approach / Strategy</h2>
<table>
<thead><tr><th>Phase</th><th>Objective</th><th>Activities</th><th>Deliverables</th></tr></thead>
<tbody>{approach_rows_html}</tbody>
</table>
</div>

<div class=\"card\"><h2>Test Data Requirements</h2><ul>{_as_list(test_data)}</ul></div>
<div class=\"card\"><h2>Entry Criteria</h2><ul>{_as_list(entry_criteria)}</ul></div>
<div class=\"card\"><h2>Exit Criteria</h2><ul>{_as_list(exit_criteria)}</ul></div>

<div class=\"card\">
<h2>Security Test Scenarios / Coverage</h2>
<table>
<thead><tr><th>ID</th><th>Scenario</th><th>Technique</th><th>Phase</th><th>Coverage</th><th>Expected Outcome</th></tr></thead>
<tbody>{scenario_rows_html}</tbody>
</table>
</div>

<div class=\"card\">
<h2>Threat Model / Attack Surface</h2>
<p>{html.escape(overview)}</p>
<table>
<thead><tr><th>Feature / Story Element</th><th>Mapped Threats</th></tr></thead>
<tbody>{threat_rows_html}</tbody>
</table>
</div>

<div class=\"card\">
<h2>Tools and Automation</h2>
<table>
<thead><tr><th>Category</th><th>Related Tasks</th><th>Tool</th><th>License</th><th>Primary Use</th><th>Rationale</th></tr></thead>
<tbody>{tool_rows_html}</tbody>
</table>
</div>

<div class=\"card\">
<h2>Risk Assessment</h2>
<p><strong>Overall Risk:</strong> {risk_summary['overall_risk']} ({risk_summary['overall_score']}/100)</p>
<p><strong>Risk Score:</strong> {overall_score_chip}</p>
<table>
<thead><tr><th>Risk Dimension</th><th>Score</th></tr></thead>
<tbody>{risk_rows}</tbody>
</table>
<p><strong>Scoring Method:</strong> {html.escape(_display_text(risk.get("scoring_method", "")))}</p>
</div>

<div class=\"card\"><h2>Vulnerability Management Process</h2><ul>{_as_list(vulnerability_process)}</ul></div>
<div class=\"card\"><h2>Compliance Requirements</h2><ul>{_as_list(compliance_requirements)}</ul></div>

<div class=\"card\">
<h2>Roles and Responsibilities</h2>
<table>
<thead><tr><th>Role</th><th>Responsibility</th><th>Owner</th></tr></thead>
<tbody>{role_rows_html}</tbody>
</table>
</div>

<div class=\"card\">
<h2>Assumptions and Dependencies</h2>
<h3>Assumptions</h3>
<ul>{_as_list(assumptions)}</ul>
<h3>Dependencies</h3>
<ul>{_as_list(dependencies)}</ul>
</div>

<div class=\"card\"><h2>Appendix</h2><ul>{_as_list(appendix_items)}</ul></div>

<div class=\"card\">
<h2>Markdown Snapshot</h2>
<pre style=\"white-space: pre-wrap;\">{markdown_text}</pre>
</div>
</body>
</html>
"""


def _write_csv(path: Path, rows: List[Dict[str, Any]]) -> None:
    if not rows:
        path.write_text("")
        return
    fieldnames = sorted({key for row in rows for key in row.keys()})
    with path.open("w", newline="", encoding="utf-8") as csvfile:
        writer = csv.DictWriter(csvfile, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow(row)


def _write_excel(
    path: Path,
    strategy: Dict[str, Any],
    *,
    include_risk_findings_threat: bool = True,
) -> str:
    try:
        from openpyxl import Workbook  # type: ignore
        from openpyxl.styles import Font, PatternFill  # type: ignore
    except Exception:
        return "openpyxl not installed"

    wb = Workbook()
    fill_map = {
        "green": PatternFill(fill_type="solid", fgColor="DCFCE7"),
        "amber": PatternFill(fill_type="solid", fgColor="FEF3C7"),
        "yellow": PatternFill(fill_type="solid", fgColor="FEF9C3"),
        "red": PatternFill(fill_type="solid", fgColor="FEE2E2"),
        "darkred": PatternFill(fill_type="solid", fgColor="7F1D1D"),
    }
    dark_font = Font(color="FFFFFF", bold=True)

    ws_overview = wb.active
    ws_overview.title = "Overview"
    metadata = strategy.get("metadata", {}) if isinstance(strategy.get("metadata", {}), dict) else {}
    document_control = strategy.get("document_control", {}) if isinstance(strategy.get("document_control", {}), dict) else {}
    risk_assessment = strategy.get("risk_assessment", {}) if isinstance(strategy.get("risk_assessment", {}), dict) else {}
    risk_summary = _risk_summary(strategy)
    overall_score = risk_summary.get("overall_score", "")
    overall_band = _score_band(overall_score)
    ws_overview.append(["Run ID", document_control.get("run_id", strategy.get("run_id", ""))])
    ws_overview.append(["Artifact", document_control.get("artifact_name", metadata.get("artifact_name", ""))])
    ws_overview.append(["Content Source", document_control.get("content_source", metadata.get("content_source", ""))])
    ws_overview.append(["LLM Provider", document_control.get("llm_provider", _llm_provider_text(metadata))])
    ws_overview.append(["LLM Model", document_control.get("llm_model", _llm_model_text(metadata))])
    ws_overview.append(["End-to-End Analysis Time", document_control.get("end_to_end_analysis_time", _analysis_duration_text(metadata))])
    ws_overview.append(["Analysis Window", document_control.get("analysis_window", _analysis_window_text(metadata))])
    ws_overview.append(["Overall Risk", risk_summary.get("overall_risk", "")])
    ws_overview.append(["Overall Score", overall_score])
    ws_overview["B8"].fill = fill_map[overall_band]
    ws_overview["B9"].fill = fill_map[overall_band]
    if overall_band == "darkred":
        ws_overview["B8"].font = dark_font
        ws_overview["B9"].font = dark_font

    if include_risk_findings_threat:
        ws_risk = wb.create_sheet(title="RiskAssessment")
        dimensions = risk_assessment.get("dimensions", {})
        ws_risk.append(["Risk Dimension", "Score"])
        if isinstance(dimensions, dict):
            for key, value in dimensions.items():
                band = _score_band(value)
                ws_risk.append([str(key).replace("_", " ").title(), value])
                row_idx = ws_risk.max_row
                ws_risk.cell(row=row_idx, column=2).fill = fill_map[band]
                if band == "darkred":
                    ws_risk.cell(row=row_idx, column=2).font = dark_font

        ws_findings = wb.create_sheet(title="StrategyFindings")
        strategy_findings = _build_strategy_findings(strategy)
        ws_findings.append(["ID", "Feature / Area", "Severity", "Threat Indicator", "Validation Plan"])
        for item in strategy_findings:
            ws_findings.append(
                [
                    item.get("id", ""),
                    item.get("title", ""),
                    item.get("severity", ""),
                    item.get("threat", ""),
                    item.get("validation", ""),
                ]
            )

        ws_threats = wb.create_sheet(title="ThreatMapping")
        ws_threats.append(["Feature / Story Element", "Mapped Threats"])
        for item in strategy.get("threat_mapping_to_features", []):
            if not isinstance(item, dict):
                continue
            ws_threats.append([item.get("feature", ""), _display_text(item.get("threats", []))])

    ws_coverage = wb.create_sheet(title="CoverageMatrix")
    coverage_raw = strategy.get("coverage_matrix", [])
    coverage = [row for row in coverage_raw if isinstance(row, dict)] if isinstance(coverage_raw, list) else []
    if coverage:
        headers = sorted({key for row in coverage for key in row.keys()})
        ws_coverage.append(headers)
        for row in coverage:
            ws_coverage.append([row.get(h, "") for h in headers])

    ws_phases = wb.create_sheet(title="PhasedStrategy")
    phases_raw = strategy.get("phased_strategy", [])
    phases = [row for row in phases_raw if isinstance(row, dict)] if isinstance(phases_raw, list) else []
    if phases:
        headers = sorted({key for row in phases for key in row.keys()})
        ws_phases.append(headers)
        for row in phases:
            normalized = dict(row)
            for key, value in normalized.items():
                if isinstance(value, list):
                    normalized[key] = "; ".join(str(v) for v in value)
            ws_phases.append([normalized.get(h, "") for h in headers])

    ws_est = wb.create_sheet(title="Estimation")
    estimation_report = strategy.get("detailed_estimation_report", {})
    if not isinstance(estimation_report, dict):
        estimation_report = {}
    estimation_rows_raw = estimation_report.get("phase_effort_breakdown", [])
    estimation_rows = [row for row in estimation_rows_raw if isinstance(row, dict)] if isinstance(estimation_rows_raw, list) else []
    if estimation_rows:
        headers = sorted({key for row in estimation_rows for key in row.keys()})
        ws_est.append(headers)
        for row in estimation_rows:
            ws_est.append([row.get(h, "") for h in headers])

    ws_tools = wb.create_sheet(title="ToolMapping")
    tool_rows = _tool_mapping_rows(strategy)
    if tool_rows:
        headers = ["category", "related_tasks", "tool", "license_model", "primary_use", "rationale"]
        ws_tools.append(headers)
        for row in tool_rows:
            ws_tools.append([row.get(h, "") for h in headers])

    wb.save(path)
    return "ok"


def _write_test_plan_excel(
    path: Path,
    plan: Dict[str, Any],
    *,
    include_risk_findings_threat: bool = True,
) -> str:
    del include_risk_findings_threat
    try:
        from openpyxl import Workbook  # type: ignore
        from openpyxl.styles import Font, PatternFill  # type: ignore
    except Exception:
        return "openpyxl not installed"

    wb = Workbook()
    fill_map = {
        "green": PatternFill(fill_type="solid", fgColor="DCFCE7"),
        "amber": PatternFill(fill_type="solid", fgColor="FEF3C7"),
        "yellow": PatternFill(fill_type="solid", fgColor="FEF9C3"),
        "red": PatternFill(fill_type="solid", fgColor="FEE2E2"),
        "darkred": PatternFill(fill_type="solid", fgColor="7F1D1D"),
    }
    dark_font = Font(color="FFFFFF", bold=True)
    risk_summary = _risk_summary(plan)
    overview, threat_rows = _plan_threat_model(plan)
    scope_items = _plan_scope_items(plan)
    out_scope_items = _plan_out_of_scope_items(plan)
    objectives = _plan_objectives(plan)
    approach_rows = _plan_approach_rows(plan)
    test_data = _plan_test_data_requirements(plan)
    entry_criteria, exit_criteria = _plan_entry_exit_criteria(plan)
    scenario_rows = _plan_scenario_rows(plan)
    vulnerability_process = _plan_vulnerability_management_process(plan)
    compliance_requirements = _plan_compliance_requirements(plan)
    role_rows = _plan_roles(plan)
    assumptions, dependencies = _plan_assumptions_dependencies(plan)
    appendix_items = _plan_appendix_items(plan)
    risk = plan.get("risk_assessment", {}) if isinstance(plan.get("risk_assessment", {}), dict) else {}
    dimensions = risk.get("dimensions", {}) if isinstance(risk.get("dimensions", {}), dict) else {}

    ws_overview = wb.active
    ws_overview.title = "Overview"
    metadata = plan.get("metadata", {}) if isinstance(plan.get("metadata", {}), dict) else {}
    document_control = plan.get("document_control", {}) if isinstance(plan.get("document_control", {}), dict) else {}
    ws_overview.append(["Run ID", document_control.get("run_id", plan.get("run_id", ""))])
    ws_overview.append(["Artifact", document_control.get("artifact_name", metadata.get("artifact_name", ""))])
    ws_overview.append(["Tenant", document_control.get("tenant", metadata.get("tenant_id", ""))])
    ws_overview.append(["Source", document_control.get("source_type", metadata.get("source_type", ""))])
    ws_overview.append(["Content Source", document_control.get("content_source", metadata.get("content_source", ""))])
    ws_overview.append(["LLM Provider", document_control.get("llm_provider", _llm_provider_text(metadata))])
    ws_overview.append(["LLM Model", document_control.get("llm_model", _llm_model_text(metadata))])
    ws_overview.append(["End-to-End Analysis Time", document_control.get("end_to_end_analysis_time", _analysis_duration_text(metadata))])
    ws_overview.append(["Analysis Window", document_control.get("analysis_window", _analysis_window_text(metadata))])
    ws_overview.append(["Overall Risk", risk_summary.get("overall_risk", "")])
    ws_overview.append(["Overall Score", risk_summary.get("overall_score", "")])
    overall_band = _score_band(risk_summary.get("overall_score", ""))
    ws_overview["B10"].fill = fill_map[overall_band]
    ws_overview["B11"].fill = fill_map[overall_band]
    if overall_band == "darkred":
        ws_overview["B10"].font = dark_font
        ws_overview["B11"].font = dark_font

    ws_intro = wb.create_sheet("Introduction")
    ws_intro.append(["Introduction"])
    ws_intro.append([_display_text(plan.get("introduction", ""))])

    ws_scope = wb.create_sheet("Scope")
    ws_scope.append(["Scope of Security Testing"])
    for item in scope_items:
        ws_scope.append([item])

    ws_out_scope = wb.create_sheet("OutOfScope")
    ws_out_scope.append(["Out of Scope"])
    for item in out_scope_items:
        ws_out_scope.append([item])

    ws_objectives = wb.create_sheet("Objectives")
    ws_objectives.append(["Security Testing Objectives"])
    for item in objectives:
        ws_objectives.append([item])

    ws_approach = wb.create_sheet("Approach")
    ws_approach.append(["Phase", "Objective", "Activities", "Deliverables"])
    for row in approach_rows:
        phase_label = f"{_display_text(row.get('phase', ''))} {_display_text(row.get('name', ''))}".strip()
        ws_approach.append(
            [
                phase_label,
                _display_text(row.get("objective", "")),
                _display_text(row.get("activities", [])),
                _display_text(row.get("deliverables", [])),
            ]
        )

    ws_data = wb.create_sheet("TestData")
    ws_data.append(["Test Data Requirements"])
    for item in test_data:
        ws_data.append([item])

    ws_entry = wb.create_sheet("EntryCriteria")
    ws_entry.append(["Entry Criteria"])
    for item in entry_criteria:
        ws_entry.append([item])

    ws_exit = wb.create_sheet("ExitCriteria")
    ws_exit.append(["Exit Criteria"])
    for item in exit_criteria:
        ws_exit.append([item])

    ws_scenarios = wb.create_sheet("ScenariosCoverage")
    ws_scenarios.append(["ID", "Scenario", "Technique", "Phase", "Coverage", "Expected Outcome"])
    for row in scenario_rows:
        ws_scenarios.append(
            [
                row.get("scenario_id", ""),
                row.get("scenario", ""),
                row.get("technique", ""),
                row.get("phase", ""),
                row.get("coverage", ""),
                row.get("expected_outcome", ""),
            ]
        )

    ws_threat = wb.create_sheet("ThreatModel")
    ws_threat.append(["Threat Model / Attack Surface"])
    ws_threat.append([overview])
    ws_threat.append([])
    ws_threat.append(["Feature / Story Element", "Mapped Threats"])
    for item in threat_rows:
        ws_threat.append([item.get("feature", ""), item.get("threats", "")])

    ws_tools = wb.create_sheet("ToolsAutomation")
    ws_tools.append(["Category", "Related Tasks", "Tool", "License Model", "Primary Use", "Rationale"])
    for row in _tool_mapping_rows(plan):
        ws_tools.append(
            [
                row.get("category", ""),
                row.get("related_tasks", ""),
                row.get("tool", ""),
                row.get("license_model", ""),
                row.get("primary_use", ""),
                row.get("rationale", ""),
            ]
        )

    ws_risk = wb.create_sheet("RiskAssessment")
    ws_risk.append(["Metric", "Value"])
    ws_risk.append(["Overall Risk", risk_summary.get("overall_risk", "")])
    ws_risk.append(["Overall Score", risk_summary.get("overall_score", "")])
    ws_risk.append(["Scoring Method", _display_text(risk.get("scoring_method", ""))])
    ws_risk.append([])
    ws_risk.append(["Risk Dimension", "Score"])
    ws_risk["B3"].fill = fill_map[overall_band]
    if overall_band == "darkred":
        ws_risk["B3"].font = dark_font
    if isinstance(dimensions, dict):
        for key, value in dimensions.items():
            band = _score_band(value)
            ws_risk.append([str(key).replace("_", " ").title(), value])
            row_idx = ws_risk.max_row
            ws_risk.cell(row=row_idx, column=2).fill = fill_map[band]
            if band == "darkred":
                ws_risk.cell(row=row_idx, column=2).font = dark_font

    ws_vuln = wb.create_sheet("VulnMgmt")
    ws_vuln.append(["Vulnerability Management Process"])
    for item in vulnerability_process:
        ws_vuln.append([item])

    ws_compliance = wb.create_sheet("Compliance")
    ws_compliance.append(["Compliance Requirements"])
    for item in compliance_requirements:
        ws_compliance.append([item])

    ws_roles = wb.create_sheet("RolesResp")
    ws_roles.append(["Role", "Responsibility", "Owner"])
    for row in role_rows:
        ws_roles.append([row.get("role", ""), row.get("responsibility", ""), row.get("owner", "")])

    ws_assumptions = wb.create_sheet("AssumptionsDeps")
    ws_assumptions.append(["Type", "Item"])
    for item in assumptions:
        ws_assumptions.append(["Assumption", item])
    for item in dependencies:
        ws_assumptions.append(["Dependency", item])

    ws_appendix = wb.create_sheet("Appendix")
    ws_appendix.append(["Appendix"])
    for item in appendix_items:
        ws_appendix.append([item])

    wb.save(path)
    return "ok"


def _pdf_safe(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, list):
        return ", ".join(str(item) for item in value)
    return str(value)


def _pdf_table(
    headers: List[str],
    rows: List[List[Any]],
    *,
    col_widths: List[float],
    styles: Dict[str, Any],
    colors_mod: Any,
    repeat_rows: int = 1,
) -> Any:
    from reportlab.platypus import Paragraph, Table, TableStyle  # type: ignore

    table_data: List[List[Any]] = [
        [Paragraph(f"<b>{html.escape(_pdf_safe(header))}</b>", styles["table_header"]) for header in headers]
    ]

    for row in rows:
        normalized = [Paragraph(html.escape(_pdf_safe(cell)), styles["table_body"]) for cell in row]
        table_data.append(normalized)

    table = Table(table_data, colWidths=col_widths, repeatRows=repeat_rows, hAlign="LEFT")
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors_mod.HexColor("#0B5C8F")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors_mod.whitesmoke),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("ALIGN", (0, 0), (-1, 0), "CENTER"),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BACKGROUND", (0, 1), (-1, -1), colors_mod.HexColor("#F8FAFC")),
                ("GRID", (0, 0), (-1, -1), 0.5, colors_mod.HexColor("#CBD5E1")),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    return table


def _risk_color(score_value: Any, colors_mod: Any) -> Any:
    return colors_mod.HexColor(_score_strong_hex(score_value))


def _build_strategy_findings(strategy: Dict[str, Any]) -> List[Dict[str, str]]:
    explicit_findings = strategy.get("vulnerability_findings_strategy_driven", [])
    if isinstance(explicit_findings, list) and explicit_findings:
        normalized: List[Dict[str, str]] = []
        for idx, item in enumerate(explicit_findings, start=1):
            if not isinstance(item, dict):
                continue
            normalized.append(
                {
                    "id": _pdf_safe(item.get("id", item.get("finding_id", f"STRAT-F{idx:02d}"))),
                    "title": _pdf_safe(item.get("title", item.get("feature", "Feature"))),
                    "threat": _pdf_safe(item.get("threat", "")),
                    "severity": _pdf_safe(item.get("severity", "Medium")).title(),
                    "validation": _pdf_safe(item.get("validation", item.get("validation_plan", ""))),
                }
            )
        if normalized:
            return normalized
    return []


def _write_pdf(
    path: Path,
    strategy: Dict[str, Any],
    *,
    include_risk_findings_threat: bool = True,
) -> str:
    try:
        from reportlab.lib import colors  # type: ignore
        from reportlab.lib.pagesizes import A4  # type: ignore
        from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet  # type: ignore
        from reportlab.lib.units import cm  # type: ignore
        from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer  # type: ignore
    except Exception:
        return "reportlab not installed"

    metadata = strategy.get("metadata", {}) if isinstance(strategy.get("metadata", {}), dict) else {}
    document_control = strategy.get("document_control", {}) if isinstance(strategy.get("document_control", {}), dict) else {}
    executive_summary = strategy.get("executive_summary", {}) if isinstance(strategy.get("executive_summary", {}), dict) else {}
    risk_summary = _risk_summary(strategy)
    overall_risk = _pdf_safe(risk_summary.get("overall_risk", ""))
    overall_score = _pdf_safe(risk_summary.get("overall_score", ""))
    artifact_name = _pdf_safe(document_control.get("artifact_name", metadata.get("artifact_name", "")))

    doc = SimpleDocTemplate(
        str(path),
        pagesize=A4,
        leftMargin=1.6 * cm,
        rightMargin=1.6 * cm,
        topMargin=1.6 * cm,
        bottomMargin=1.6 * cm,
        title=f"Security Test Strategy - {artifact_name}",
        author="Security Agent Mesh",
    )

    base = getSampleStyleSheet()
    styles: Dict[str, Any] = {
        "cover_kicker": ParagraphStyle(
            "cover_kicker",
            parent=base["BodyText"],
            fontName="Helvetica-Bold",
            fontSize=10,
            textColor=colors.HexColor("#0B5C8F"),
            leading=13,
            alignment=1,
        ),
        "cover_title": ParagraphStyle(
            "cover_title",
            parent=base["Title"],
            fontName="Helvetica-Bold",
            fontSize=24,
            leading=30,
            alignment=1,
            textColor=colors.HexColor("#0F172A"),
        ),
        "cover_subtitle": ParagraphStyle(
            "cover_subtitle",
            parent=base["Heading2"],
            fontSize=14,
            leading=19,
            alignment=1,
            textColor=colors.HexColor("#334155"),
        ),
        "section": ParagraphStyle(
            "section",
            parent=base["Heading2"],
            fontName="Helvetica-Bold",
            fontSize=14,
            leading=18,
            textColor=colors.HexColor("#0F172A"),
            spaceBefore=8,
            spaceAfter=8,
        ),
        "subsection": ParagraphStyle(
            "subsection",
            parent=base["Heading3"],
            fontName="Helvetica-Bold",
            fontSize=11,
            leading=14,
            textColor=colors.HexColor("#1E293B"),
            spaceBefore=6,
            spaceAfter=5,
        ),
        "body": ParagraphStyle(
            "body",
            parent=base["BodyText"],
            fontSize=9.5,
            leading=13,
            textColor=colors.HexColor("#0F172A"),
        ),
        "bullet": ParagraphStyle(
            "bullet",
            parent=base["BodyText"],
            fontSize=9.5,
            leading=13,
            leftIndent=12,
            textColor=colors.HexColor("#0F172A"),
        ),
        "small": ParagraphStyle(
            "small",
            parent=base["BodyText"],
            fontSize=8.5,
            leading=11,
            textColor=colors.HexColor("#334155"),
        ),
        "table_header": ParagraphStyle(
            "table_header",
            parent=base["BodyText"],
            fontName="Helvetica-Bold",
            fontSize=8.6,
            leading=11,
            textColor=colors.whitesmoke,
        ),
        "table_body": ParagraphStyle(
            "table_body",
            parent=base["BodyText"],
            fontSize=8.3,
            leading=10.4,
            textColor=colors.HexColor("#0F172A"),
        ),
    }

    story: List[Any] = []

    # Cover page
    story.append(Spacer(1, 3.8 * cm))
    story.append(Paragraph("WEB APPLICATION PENETRATION TESTING", styles["cover_kicker"]))
    story.append(Spacer(1, 0.4 * cm))
    story.append(Paragraph("SECURITY TEST STRATEGY REPORT", styles["cover_title"]))
    story.append(Spacer(1, 0.5 * cm))
    story.append(Paragraph(html.escape(artifact_name), styles["cover_subtitle"]))
    story.append(Spacer(1, 0.7 * cm))
    story.append(
        Paragraph(
            f"Overall Risk: <b>{html.escape(overall_risk.upper())}</b> ({html.escape(overall_score)}/100)",
            styles["cover_subtitle"],
        )
    )
    story.append(Spacer(1, 1.0 * cm))

    doc_control_rows = [
        ["Run ID", _pdf_safe(document_control.get("run_id", ""))],
        ["Tenant", _pdf_safe(document_control.get("tenant", ""))],
        ["Source Type", _pdf_safe(document_control.get("source_type", ""))],
        ["Content Source", _pdf_safe(document_control.get("content_source", ""))],
        ["LLM Provider", _pdf_safe(document_control.get("llm_provider", ""))],
        ["LLM Model", _pdf_safe(document_control.get("llm_model", ""))],
        ["End-to-End Analysis Time", _pdf_safe(document_control.get("end_to_end_analysis_time", ""))],
        ["Analysis Window", _pdf_safe(document_control.get("analysis_window", ""))],
        ["Issue / Story Token", _pdf_safe(document_control.get("issue_story_token", ""))],
        ["Artifact Type", _pdf_safe(document_control.get("artifact_type", ""))],
        ["Generated On", _pdf_safe(document_control.get("generated_on", ""))],
        ["Classification", _pdf_safe(document_control.get("classification", ""))],
    ]
    story.append(Paragraph("Document Control", styles["subsection"]))
    story.append(
        _pdf_table(
            ["Field", "Value"],
            doc_control_rows,
            col_widths=[130, 345],
            styles=styles,
            colors_mod=colors,
        )
    )
    prepared_by = _pdf_safe(document_control.get("prepared_by", ""))
    if prepared_by:
        story.append(Spacer(1, 0.8 * cm))
        story.append(Paragraph(f"Prepared by: {html.escape(prepared_by)}", styles["small"]))
    story.append(PageBreak())

    # Table of contents
    llm_toc = strategy.get("table_of_contents", [])
    toc_items = [_pdf_safe(item) for item in llm_toc] if isinstance(llm_toc, list) else []
    tool_section_no = 4
    coverage_section_no = 5
    action_section_no = 6
    criteria_section_no = 7
    estimation_section_no = 8
    conclusion_section_no = 9
    story.append(Paragraph("Table of Contents", styles["section"]))
    for item in toc_items:
        story.append(Paragraph(f"- {html.escape(item)}", styles["bullet"]))
    story.append(PageBreak())

    # Executive summary
    summary_text = _pdf_safe(executive_summary.get("summary_text", ""))
    summary_interpretation = _pdf_safe(executive_summary.get("interpretation", ""))
    story.append(Paragraph("1. Executive Summary", styles["section"]))
    story.append(Paragraph(html.escape(summary_text), styles["body"]))
    story.append(Spacer(1, 0.3 * cm))

    risk_chip = _pdf_table(
        ["Overall Risk", "Score", "Interpretation"],
        [[overall_risk.upper(), overall_score, summary_interpretation]],
        col_widths=[110, 70, 295],
        styles=styles,
        colors_mod=colors,
    )
    risk_color = _risk_color(overall_score, colors)
    risk_chip.setStyle(
        [
            ("BACKGROUND", (0, 1), (0, 1), risk_color),
            ("TEXTCOLOR", (0, 1), (0, 1), colors.whitesmoke),
            ("FONTNAME", (0, 1), (0, 1), "Helvetica-Bold"),
            ("ALIGN", (0, 1), (1, 1), "CENTER"),
        ]
    )
    story.append(risk_chip)
    story.append(Spacer(1, 0.35 * cm))

    # Scope and architecture
    story.append(Paragraph("2. Scope of Security Testing", styles["section"]))
    for item in strategy.get("scope_of_testing", []):
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    story.append(Spacer(1, 0.3 * cm))
    story.append(Paragraph("3. Architecture & Attack Surface Overview", styles["section"]))
    architecture_text = strategy.get("architecture_attack_surface_overview_text", strategy.get("architecture_attack_surface_overview", ""))
    story.append(Paragraph(html.escape(_pdf_safe(architecture_text)), styles["body"]))
    story.append(Spacer(1, 0.3 * cm))

    story.append(Spacer(1, 0.4 * cm))
    story.append(Paragraph(f"{tool_section_no}. Tool Recommendations", styles["section"]))
    tool_rows = _tool_mapping_rows(strategy)
    if tool_rows:
        pdf_rows = [
            [
                _pdf_safe(row.get("category", "")),
                _pdf_safe(row.get("related_tasks", "")),
                _pdf_safe(row.get("tool", "")),
                _pdf_safe(row.get("license_model", "")),
                _pdf_safe(row.get("primary_use", "")),
            ]
            for row in tool_rows
        ]
        story.append(
            _pdf_table(
                ["Category", "Related Tasks", "Tool", "License", "Primary Use"],
                pdf_rows,
                col_widths=[72, 110, 95, 105, 122],
                styles=styles,
                colors_mod=colors,
            )
        )

    story.append(Spacer(1, 0.4 * cm))
    story.append(Paragraph(f"{coverage_section_no}. Coverage Matrix", styles["section"]))
    coverage_rows = [
        [
            _pdf_safe(row.get("area", "")),
            _pdf_safe(row.get("technique", "")),
            _pdf_safe(row.get("phase", "")),
            _pdf_safe(row.get("coverage", "")),
            _pdf_safe(row.get("exit_signal", "")),
        ]
        for row in strategy.get("coverage_matrix", [])
    ]
    if coverage_rows:
        story.append(
            _pdf_table(
                ["Area", "Technique", "Phase", "Coverage", "Exit Signal"],
                coverage_rows,
                col_widths=[84, 95, 58, 96, 142],
                styles=styles,
                colors_mod=colors,
            )
        )

    story.append(PageBreak())

    # Action plan and phased approach
    story.append(Paragraph(f"{action_section_no}. Action Plan and Phased Approach", styles["section"]))
    phased = strategy.get("phased_strategy", [])
    if phased:
        for phase in phased:
            story.append(
                Paragraph(
                    f"Phase {html.escape(_pdf_safe(phase.get('phase', '')))} - {html.escape(_pdf_safe(phase.get('name', '')))}",
                    styles["subsection"],
                )
            )
            story.append(Paragraph(f"Objective: {html.escape(_pdf_safe(phase.get('objective', '')))}", styles["body"]))
            for key, label in [
                ("activities", "Activities"),
                ("entry_criteria", "Entry Criteria"),
                ("exit_criteria", "Exit Criteria"),
                ("deliverables", "Deliverables"),
            ]:
                values = phase.get(key, [])
                joined = "; ".join(_pdf_safe(item) for item in values) if isinstance(values, list) else _pdf_safe(values)
                story.append(Paragraph(f"{label}: {html.escape(joined)}", styles["small"]))
            story.append(
                Paragraph(
                    f"Estimated effort (person-days): {html.escape(_pdf_safe(phase.get('estimated_effort_days', '')))}",
                    styles["small"],
                )
            )
            story.append(Spacer(1, 0.18 * cm))

    # Assumptions and criteria
    story.append(Spacer(1, 0.25 * cm))
    story.append(Paragraph(f"{criteria_section_no}. Assumptions, Limitations, Exit & Acceptance Criteria", styles["section"]))
    story.append(Paragraph("Assumptions", styles["subsection"]))
    assumptions = strategy.get("assumptions", [])
    for item in assumptions:
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    story.append(Paragraph("Limitations", styles["subsection"]))
    limitations = strategy.get("limitations", [])
    for item in limitations:
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    story.append(Paragraph("Global Exit Criteria", styles["subsection"]))
    for item in strategy.get("global_exit_criteria", []):
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    story.append(Paragraph("Global Acceptance Criteria", styles["subsection"]))
    for item in strategy.get("global_acceptance_criteria", []):
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    # Estimation and closure
    story.append(PageBreak())
    story.append(Paragraph(f"{estimation_section_no}. Detailed Estimation", styles["section"]))
    estimate = strategy.get("detailed_estimation_report", {})
    estimate_summary = estimate.get("summary", {})
    summary_rows = [
        ["Total Effort (person-days)", _pdf_safe(estimate_summary.get("total_effort_days", ""))],
        ["Total Effort (person-hours)", _pdf_safe(estimate_summary.get("total_effort_hours", ""))],
        ["Timeline (weeks)", _pdf_safe(estimate_summary.get("timeline_weeks", ""))],
        ["Confidence", _pdf_safe(estimate_summary.get("confidence", ""))],
    ]
    story.append(
        _pdf_table(
            ["Metric", "Value"],
            summary_rows,
            col_widths=[220, 255],
            styles=styles,
            colors_mod=colors,
        )
    )
    story.append(Spacer(1, 0.35 * cm))

    effort_rows = [
        [
            _pdf_safe(item.get("phase", "")),
            _pdf_safe(item.get("name", "")),
            _pdf_safe(item.get("effort_days", "")),
            _pdf_safe(item.get("effort_hours", "")),
            _pdf_safe(item.get("specialist_mix", "")),
        ]
        for item in estimate.get("phase_effort_breakdown", [])
    ]
    if effort_rows:
        story.append(
            _pdf_table(
                ["Phase", "Name", "Days", "Hours", "Specialist Mix"],
                effort_rows,
                col_widths=[48, 140, 55, 55, 177],
                styles=styles,
                colors_mod=colors,
            )
        )

    story.append(Spacer(1, 0.35 * cm))
    story.append(Paragraph(f"{conclusion_section_no}. Conclusion and Appendix", styles["section"]))
    story.append(Paragraph(html.escape(_pdf_safe(strategy.get("conclusion", ""))), styles["body"]))
    appendix_rows = strategy.get("appendix", [])
    if isinstance(appendix_rows, list) and appendix_rows:
        story.append(Spacer(1, 0.2 * cm))
        for item in appendix_rows:
            story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["small"]))

    def _page_footer(canv: Any, doc_obj: Any) -> None:
        canv.saveState()
        canv.setFont("Helvetica", 8)
        canv.setFillColor(colors.HexColor("#64748B"))
        canv.drawString(doc_obj.leftMargin, 16, "Confidential - Security Test Strategy")
        canv.drawRightString(A4[0] - doc_obj.rightMargin, 16, f"Page {canv.getPageNumber()}")
        canv.restoreState()

    doc.build(story, onFirstPage=_page_footer, onLaterPages=_page_footer)
    return "ok"


def _write_test_plan_pdf(
    path: Path,
    plan: Dict[str, Any],
    *,
    include_risk_findings_threat: bool = True,
) -> str:
    del include_risk_findings_threat
    try:
        from reportlab.lib import colors  # type: ignore
        from reportlab.lib.pagesizes import A4  # type: ignore
        from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet  # type: ignore
        from reportlab.lib.units import cm  # type: ignore
        from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer  # type: ignore
    except Exception:
        return "reportlab not installed"

    metadata = plan.get("metadata", {}) if isinstance(plan.get("metadata", {}), dict) else {}
    document_control = plan.get("document_control", {}) if isinstance(plan.get("document_control", {}), dict) else {}
    risk_summary = _risk_summary(plan)
    overall_risk = _pdf_safe(risk_summary.get("overall_risk", ""))
    overall_score = _pdf_safe(risk_summary.get("overall_score", ""))
    artifact_name = _pdf_safe(document_control.get("artifact_name", metadata.get("artifact_name", "")))

    scope_items = _plan_scope_items(plan)
    out_scope_items = _plan_out_of_scope_items(plan)
    objectives = _plan_objectives(plan)
    approach_rows = _plan_approach_rows(plan)
    test_data = _plan_test_data_requirements(plan)
    entry_criteria, exit_criteria = _plan_entry_exit_criteria(plan)
    scenario_rows = _plan_scenario_rows(plan)
    threat_overview, threat_rows = _plan_threat_model(plan)
    vulnerability_process = _plan_vulnerability_management_process(plan)
    compliance_requirements = _plan_compliance_requirements(plan)
    role_rows = _plan_roles(plan)
    assumptions, dependencies = _plan_assumptions_dependencies(plan)
    appendix_items = _plan_appendix_items(plan)
    risk = plan.get("risk_assessment", {}) if isinstance(plan.get("risk_assessment", {}), dict) else {}
    dimensions = risk.get("dimensions", {}) if isinstance(risk.get("dimensions", {}), dict) else {}

    doc = SimpleDocTemplate(
        str(path),
        pagesize=A4,
        leftMargin=1.6 * cm,
        rightMargin=1.6 * cm,
        topMargin=1.6 * cm,
        bottomMargin=1.6 * cm,
        title=f"Security Test Plan - {artifact_name}",
        author="Security Agent Mesh",
    )

    base = getSampleStyleSheet()
    styles: Dict[str, Any] = {
        "cover_kicker": ParagraphStyle(
            "cover_kicker",
            parent=base["BodyText"],
            fontName="Helvetica-Bold",
            fontSize=10,
            textColor=colors.HexColor("#0B5C8F"),
            leading=13,
            alignment=1,
        ),
        "cover_title": ParagraphStyle(
            "cover_title",
            parent=base["Title"],
            fontName="Helvetica-Bold",
            fontSize=24,
            leading=30,
            alignment=1,
            textColor=colors.HexColor("#0F172A"),
        ),
        "cover_subtitle": ParagraphStyle(
            "cover_subtitle",
            parent=base["Heading2"],
            fontSize=14,
            leading=19,
            alignment=1,
            textColor=colors.HexColor("#334155"),
        ),
        "section": ParagraphStyle(
            "section",
            parent=base["Heading2"],
            fontName="Helvetica-Bold",
            fontSize=14,
            leading=18,
            textColor=colors.HexColor("#0F172A"),
            spaceBefore=8,
            spaceAfter=8,
        ),
        "subsection": ParagraphStyle(
            "subsection",
            parent=base["Heading3"],
            fontName="Helvetica-Bold",
            fontSize=11,
            leading=14,
            textColor=colors.HexColor("#1E293B"),
            spaceBefore=6,
            spaceAfter=5,
        ),
        "body": ParagraphStyle(
            "body",
            parent=base["BodyText"],
            fontSize=9.5,
            leading=13,
            textColor=colors.HexColor("#0F172A"),
        ),
        "bullet": ParagraphStyle(
            "bullet",
            parent=base["BodyText"],
            fontSize=9.5,
            leading=13,
            leftIndent=12,
            textColor=colors.HexColor("#0F172A"),
        ),
        "small": ParagraphStyle(
            "small",
            parent=base["BodyText"],
            fontSize=8.5,
            leading=11,
            textColor=colors.HexColor("#334155"),
        ),
        "table_header": ParagraphStyle(
            "table_header",
            parent=base["BodyText"],
            fontName="Helvetica-Bold",
            fontSize=8.6,
            leading=11,
            textColor=colors.whitesmoke,
        ),
        "table_body": ParagraphStyle(
            "table_body",
            parent=base["BodyText"],
            fontSize=8.3,
            leading=10.4,
            textColor=colors.HexColor("#0F172A"),
        ),
    }

    story: List[Any] = []

    # Cover page
    story.append(Spacer(1, 3.8 * cm))
    story.append(Paragraph("WEB APPLICATION PENETRATION TESTING", styles["cover_kicker"]))
    story.append(Spacer(1, 0.4 * cm))
    story.append(Paragraph("SECURITY TEST PLAN REPORT", styles["cover_title"]))
    story.append(Spacer(1, 0.5 * cm))
    story.append(Paragraph(html.escape(artifact_name), styles["cover_subtitle"]))
    story.append(Spacer(1, 0.7 * cm))
    story.append(
        Paragraph(
            f"Overall Risk: <b>{html.escape(overall_risk.upper())}</b> ({html.escape(overall_score)}/100)",
            styles["cover_subtitle"],
        )
    )
    story.append(Spacer(1, 1.0 * cm))

    doc_control_rows = [
        ["Run ID", _pdf_safe(document_control.get("run_id", ""))],
        ["Tenant", _pdf_safe(document_control.get("tenant", ""))],
        ["Source Type", _pdf_safe(document_control.get("source_type", ""))],
        ["Content Source", _pdf_safe(document_control.get("content_source", ""))],
        ["LLM Provider", _pdf_safe(document_control.get("llm_provider", ""))],
        ["LLM Model", _pdf_safe(document_control.get("llm_model", ""))],
        ["End-to-End Analysis Time", _pdf_safe(document_control.get("end_to_end_analysis_time", ""))],
        ["Analysis Window", _pdf_safe(document_control.get("analysis_window", ""))],
        ["Issue / Story Token", _pdf_safe(document_control.get("issue_story_token", ""))],
        ["Artifact Type", _pdf_safe(document_control.get("artifact_type", ""))],
        ["Generated On", _pdf_safe(document_control.get("generated_on", ""))],
        ["Classification", _pdf_safe(document_control.get("classification", ""))],
    ]
    story.append(Paragraph("Document Control", styles["subsection"]))
    story.append(
        _pdf_table(
            ["Field", "Value"],
            doc_control_rows,
            col_widths=[130, 345],
            styles=styles,
            colors_mod=colors,
        )
    )
    prepared_by = _pdf_safe(document_control.get("prepared_by", ""))
    if prepared_by:
        story.append(Spacer(1, 0.8 * cm))
        story.append(Paragraph(f"Prepared by: {html.escape(prepared_by)}", styles["small"]))
    story.append(PageBreak())

    llm_toc = plan.get("table_of_contents", [])
    toc_items = [_pdf_safe(item) for item in llm_toc] if isinstance(llm_toc, list) else []
    story.append(Paragraph("Table of Contents", styles["section"]))
    for item in toc_items:
        story.append(Paragraph(f"- {html.escape(item)}", styles["bullet"]))
    story.append(PageBreak())

    story.append(Paragraph("1. Introduction", styles["section"]))
    story.append(Paragraph(html.escape(_pdf_safe(plan.get("introduction", ""))), styles["body"]))
    story.append(Spacer(1, 0.25 * cm))

    story.append(Paragraph("2. Scope of Security Testing", styles["section"]))
    for item in scope_items:
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    story.append(Spacer(1, 0.2 * cm))
    story.append(Paragraph("3. Out of Scope", styles["section"]))
    for item in out_scope_items:
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    story.append(Spacer(1, 0.2 * cm))
    story.append(Paragraph("4. Security Testing Objectives", styles["section"]))
    for item in objectives:
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    story.append(Spacer(1, 0.2 * cm))
    story.append(Paragraph("5. Test Approach / Strategy", styles["section"]))
    if approach_rows:
        approach_pdf_rows = [
            [
                f"{_pdf_safe(item.get('phase', ''))} {_pdf_safe(item.get('name', ''))}".strip(),
                _pdf_safe(item.get("objective", "")),
                _pdf_safe(item.get("activities", [])),
                _pdf_safe(item.get("deliverables", [])),
            ]
            for item in approach_rows
        ]
        story.append(
            _pdf_table(
                ["Phase", "Objective", "Activities", "Deliverables"],
                approach_pdf_rows,
                col_widths=[80, 120, 145, 130],
                styles=styles,
                colors_mod=colors,
            )
        )

    story.append(Spacer(1, 0.2 * cm))
    story.append(Paragraph("6. Test Data Requirements", styles["section"]))
    for item in test_data:
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    story.append(Spacer(1, 0.2 * cm))
    story.append(Paragraph("7. Entry Criteria", styles["section"]))
    for item in entry_criteria:
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    story.append(Spacer(1, 0.2 * cm))
    story.append(Paragraph("8. Exit Criteria", styles["section"]))
    for item in exit_criteria:
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    story.append(PageBreak())

    story.append(Paragraph("9. Security Test Scenarios / Coverage", styles["section"]))
    if scenario_rows:
        scenario_pdf_rows = [
            [
                row.get("scenario_id", ""),
                row.get("scenario", ""),
                row.get("technique", ""),
                row.get("phase", ""),
                row.get("coverage", ""),
                row.get("expected_outcome", ""),
            ]
            for row in scenario_rows
        ]
        story.append(
            _pdf_table(
                ["ID", "Scenario", "Technique", "Phase", "Coverage", "Expected Outcome"],
                scenario_pdf_rows,
                col_widths=[36, 86, 92, 48, 84, 129],
                styles=styles,
                colors_mod=colors,
            )
        )

    story.append(Spacer(1, 0.25 * cm))
    story.append(Paragraph("10. Threat Model / Attack Surface", styles["section"]))
    story.append(Paragraph(html.escape(threat_overview), styles["body"]))
    if threat_rows:
        story.append(Spacer(1, 0.15 * cm))
        story.append(
            _pdf_table(
                ["Feature / Story Element", "Mapped Threats"],
                [[item.get("feature", ""), item.get("threats", "")] for item in threat_rows],
                col_widths=[185, 290],
                styles=styles,
                colors_mod=colors,
            )
        )

    story.append(Spacer(1, 0.25 * cm))
    story.append(Paragraph("11. Tools and Automation", styles["section"]))
    tool_rows = _tool_mapping_rows(plan)
    if tool_rows:
        story.append(
            _pdf_table(
                ["Category", "Related Tasks", "Tool", "License", "Primary Use"],
                [
                    [
                        _pdf_safe(row.get("category", "")),
                        _pdf_safe(row.get("related_tasks", "")),
                        _pdf_safe(row.get("tool", "")),
                        _pdf_safe(row.get("license_model", "")),
                        _pdf_safe(row.get("primary_use", "")),
                    ]
                    for row in tool_rows
                ],
                col_widths=[72, 110, 95, 105, 122],
                styles=styles,
                colors_mod=colors,
            )
        )

    story.append(Spacer(1, 0.25 * cm))
    story.append(Paragraph("12. Risk Assessment", styles["section"]))
    risk_interpretation = _pdf_safe(risk.get("interpretation", ""))
    risk_chip = _pdf_table(
        ["Overall Risk", "Score", "Interpretation"],
        [[overall_risk.upper(), overall_score, risk_interpretation]],
        col_widths=[110, 70, 295],
        styles=styles,
        colors_mod=colors,
    )
    risk_color = _risk_color(overall_score, colors)
    risk_chip.setStyle(
        [
            ("BACKGROUND", (0, 1), (0, 1), risk_color),
            ("TEXTCOLOR", (0, 1), (0, 1), colors.whitesmoke),
            ("FONTNAME", (0, 1), (0, 1), "Helvetica-Bold"),
            ("ALIGN", (0, 1), (1, 1), "CENTER"),
        ]
    )
    story.append(risk_chip)
    if isinstance(dimensions, dict) and dimensions:
        story.append(Spacer(1, 0.15 * cm))
        story.append(
            _pdf_table(
                ["Risk Dimension", "Score"],
                [[str(key).replace("_", " ").title(), value] for key, value in dimensions.items()],
                col_widths=[260, 215],
                styles=styles,
                colors_mod=colors,
            )
        )
    story.append(Spacer(1, 0.12 * cm))
    story.append(Paragraph(html.escape(_pdf_safe(risk.get("scoring_method", ""))), styles["small"]))

    story.append(Spacer(1, 0.2 * cm))
    story.append(Paragraph("13. Vulnerability Management Process", styles["section"]))
    for item in vulnerability_process:
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    story.append(Spacer(1, 0.2 * cm))
    story.append(Paragraph("14. Compliance Requirements", styles["section"]))
    for item in compliance_requirements:
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    story.append(PageBreak())

    story.append(Paragraph("15. Roles and Responsibilities", styles["section"]))
    if role_rows:
        story.append(
            _pdf_table(
                ["Role", "Responsibility", "Owner"],
                [[row.get("role", ""), row.get("responsibility", ""), row.get("owner", "")] for row in role_rows],
                col_widths=[90, 245, 140],
                styles=styles,
                colors_mod=colors,
            )
        )

    story.append(Spacer(1, 0.25 * cm))
    story.append(Paragraph("16. Assumptions and Dependencies", styles["section"]))
    story.append(Paragraph("Assumptions", styles["subsection"]))
    for item in assumptions:
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))
    story.append(Paragraph("Dependencies", styles["subsection"]))
    for item in dependencies:
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    story.append(Spacer(1, 0.25 * cm))
    story.append(Paragraph("17. Appendix", styles["section"]))
    for item in appendix_items:
        story.append(Paragraph(f"- {html.escape(_pdf_safe(item))}", styles["bullet"]))

    def _page_footer(canv: Any, doc_obj: Any) -> None:
        canv.saveState()
        canv.setFont("Helvetica", 8)
        canv.setFillColor(colors.HexColor("#64748B"))
        canv.drawString(doc_obj.leftMargin, 16, "Confidential - Security Test Plan")
        canv.drawRightString(A4[0] - doc_obj.rightMargin, 16, f"Page {canv.getPageNumber()}")
        canv.restoreState()

    doc.build(story, onFirstPage=_page_footer, onLaterPages=_page_footer)
    return "ok"


def export_strategy_reports(
    strategy_document: Dict[str, Any],
    test_plan_document: Dict[str, Any],
    *,
    base_dir: str,
    run_id: str,
    tenant_id: str,
) -> Dict[str, Any]:
    tenant_key = _safe_filename(tenant_id)
    run_key = _safe_filename(run_id)

    root = Path(base_dir).expanduser().resolve() / tenant_key / run_key
    root.mkdir(parents=True, exist_ok=True)

    export_info: Dict[str, Any] = {
        "directory": str(root),
        "created_files": [],
        "skipped_exports": [],
        "documents": {},
    }

    strategy_render_document = _strategy_doc_for_full_template(strategy_document)
    strategy_md = _render_markdown(strategy_render_document, include_risk_findings_threat=False)
    plan_md = _render_test_plan_markdown(test_plan_document)

    document_specs = [
        {
            "key": "test_strategy",
            "label": "Security Test Strategy",
            "prefix": "security_test_strategy",
            "payload": strategy_document,
            "render_payload": strategy_render_document,
            "include_risk_findings_threat": False,
            "markdown": strategy_md,
            "html": _render_html(strategy_render_document, strategy_md, include_risk_findings_threat=False),
            "excel_writer": _write_excel,
            "pdf_writer": _write_pdf,
        },
        {
            "key": "test_plan",
            "label": "Security Test Plan",
            "prefix": "security_test_plan",
            "payload": test_plan_document,
            "render_payload": test_plan_document,
            "include_risk_findings_threat": True,
            "markdown": plan_md,
            "html": _render_test_plan_html(test_plan_document, plan_md),
            "excel_writer": _write_test_plan_excel,
            "pdf_writer": _write_test_plan_pdf,
        },
    ]

    for spec in document_specs:
        doc_entry: Dict[str, Any] = {"label": spec["label"], "formats": {}}
        prefix = spec["prefix"]
        payload = spec["payload"]
        render_payload = spec["render_payload"]
        include_risk_findings_threat = bool(spec.get("include_risk_findings_threat", True))

        json_path = root / f"{prefix}.json"
        json_path.write_text(json.dumps(payload, indent=2))
        export_info["created_files"].append(str(json_path))
        doc_entry["formats"]["json"] = str(json_path)

        md_path = root / f"{prefix}.md"
        md_path.write_text(spec["markdown"])
        export_info["created_files"].append(str(md_path))
        doc_entry["formats"]["md"] = str(md_path)

        html_path = root / f"{prefix}.html"
        html_path.write_text(spec["html"])
        export_info["created_files"].append(str(html_path))
        doc_entry["formats"]["html"] = str(html_path)

        xlsx_path = root / f"{prefix}.xlsx"
        xlsx_status = spec["excel_writer"](
            xlsx_path,
            render_payload,
            include_risk_findings_threat=include_risk_findings_threat,
        )
        if xlsx_status == "ok":
            export_info["created_files"].append(str(xlsx_path))
            doc_entry["formats"]["xlsx"] = str(xlsx_path)
        else:
            export_info["skipped_exports"].append(
                {"document": spec["key"], "format": "xlsx", "reason": xlsx_status}
            )

        pdf_path = root / f"{prefix}.pdf"
        pdf_status = spec["pdf_writer"](
            pdf_path,
            render_payload,
            include_risk_findings_threat=include_risk_findings_threat,
        )
        if pdf_status == "ok":
            export_info["created_files"].append(str(pdf_path))
            doc_entry["formats"]["pdf"] = str(pdf_path)
        else:
            export_info["skipped_exports"].append(
                {"document": spec["key"], "format": "pdf", "reason": pdf_status}
            )

        export_info["documents"][spec["key"]] = doc_entry

    return export_info
