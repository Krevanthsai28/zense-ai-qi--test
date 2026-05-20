from __future__ import annotations

import csv
import io
import json
import os
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Tuple

import streamlit as st

from orchestrator import get_orchestrator
from security_framework.constants import AGENT_ORDER
from security_framework.internal_logging import get_logger, log_event
from security_framework.jira import JiraConfig, JiraConnector
from security_framework.llm import DEFAULT_BASE_URLS, DEFAULT_MODELS, PROVIDER_MODEL_OPTIONS, LlmClient, LlmConfig
from security_framework.local_docs import load_payload_from_local_path, load_payload_from_uploaded_file
from security_framework.prompts import AGENT_PROMPTS, GLOBAL_SYSTEM_PROMPT


st.set_page_config(page_title="SecureXi - Multi Agent security Intelligence", layout="wide")

st.markdown(
    """
<style>
.demo-chip {
  display: inline-block;
  padding: 4px 10px;
  margin: 3px 6px 3px 0;
  border-radius: 999px;
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  font-size: 12px;
}
.metric-card {
  border: 1px solid #dbeafe;
  border-radius: 10px;
  padding: 10px 12px;
  background: #f8fbff;
}
.badge {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 999px;
  font-weight: 600;
  font-size: 12px;
}
.badge-critical { background: #fee2e2; color: #991b1b; }
.badge-high { background: #ffedd5; color: #9a3412; }
.badge-medium { background: #fef9c3; color: #854d0e; }
.badge-low { background: #dcfce7; color: #166534; }
.badge-info { background: #e0f2fe; color: #0c4a6e; }
.score-chip {
  display: inline-block;
  padding: 6px 12px;
  border-radius: 999px;
  font-weight: 700;
  font-size: 12px;
  letter-spacing: 0.2px;
  border: 1px solid transparent;
  box-shadow: 0 3px 10px rgba(15, 23, 42, 0.08);
}
.score-green { background: linear-gradient(135deg, #dcfce7 0%, #bbf7d0 100%); color: #166534; border-color: #86efac; }
.score-amber { background: linear-gradient(135deg, #fef3c7 0%, #fde68a 100%); color: #92400e; border-color: #fcd34d; }
.score-yellow { background: linear-gradient(135deg, #fef9c3 0%, #fde047 100%); color: #854d0e; border-color: #fde047; }
.score-red { background: linear-gradient(135deg, #fee2e2 0%, #fecaca 100%); color: #991b1b; border-color: #fca5a5; }
.score-darkred { background: linear-gradient(135deg, #7f1d1d 0%, #991b1b 100%); color: #ffffff; border-color: #7f1d1d; }
.block-container { padding-top: 0.8rem; padding-bottom: 0.8rem; max-width: 96rem; }
div[data-testid="stExpander"] > details { border: 1px solid #dbeafe; border-radius: 12px; }
div[data-testid="stExpander"] > details > summary { font-weight: 600; }
.control-card {
  border: 1px solid #dbeafe;
  border-radius: 12px;
  padding: 10px 12px;
  background: linear-gradient(180deg, #f8fbff 0%, #ffffff 100%);
}
.control-chip {
  display: inline-block;
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  border-radius: 999px;
  padding: 4px 10px;
  margin-right: 8px;
  font-size: 12px;
  color: #000000 !important;
}
</style>
""",
    unsafe_allow_html=True,
)

st.title("SecureXi - Multi Agent security Intelligence")

LOGGER = get_logger(__name__)

AGENT_LABELS: Dict[str, str] = {
    "asset_discovery": "Application Asset Discovery & Attack Surface Mapping",
    "threat_modeling": "Threat Modeling & Risk Profiling",
    "sast_dast_orchestration": "SAST/DAST Automated Scan Orchestration",
    "api_vulnerability_testing": "API & Endpoint Vulnerability Testing",
    "fuzzing_pentest_automation": "Fuzzing & Pen Test Automation",
    "dependency_cve_analysis": "Dependency & CVE Risk Analysis",
    "security_strategy": "Security Strategy & Test Plan",
    "remediation_dashboarding": "Remediation & Security Dashboarding",
    "recon": "Recon & Endpoint Discovery",
    "zap_scan": "OWASP ZAP Scan",
    "nuclei_scan": "Nuclei Vulnerability Scan",
    "burp_scan": "Burp Suite Enterprise Scan",
    "api_fuzz": "API Fuzzing",
    "findings_analysis": "Findings Aggregation & Analysis",
}

# Scan agents that are children of "API & Endpoint Vulnerability Testing"
SCAN_AGENT_IDS: List[str] = [
    "recon",
    "zap_scan",
    "nuclei_scan",
    "burp_scan",
    "api_fuzz",
    "findings_analysis",
]

# Advisory agents shown in the main checklist (excludes scan agents)
ADVISORY_AGENT_IDS: List[str] = [
    aid for aid in AGENT_ORDER if aid not in SCAN_AGENT_IDS
]

DEFAULT_PAYLOAD: Dict[str, Any] = {
    "source_type": "jira",
    "project": "MOBSEC",
    "issue_key": "MOBSEC-1842",
    "summary": "Implement OAuth login and transfer endpoint",
    "description": "As a customer, I need OAuth login for payments API and transfer endpoint with RBAC.",
    "acceptance_criteria": [
        "Token expiry is 15 minutes",
        "MFA for admin operations",
        "Audit logging for transfer operations",
    ],
    "artifact_type": "api",
    "application_name": "RetailPaymentsService",
    "services": ["AuthGateway", "PaymentsCore"],
    "api_inventory": ["/v1/auth/login", "/v1/payments/transfer", "/v1/admin/users"],
    "tags": ["pci", "internet-exposed", "release"],
    "tech_stack": {
        "languages": ["python", "typescript"],
        "frameworks": ["fastapi", "react"],
        "infra": ["kubernetes", "aws"],
        "auth": ["oauth2", "jwt"],
    },
    "security_context": {
        "data_classification": "confidential",
        "internet_exposed": True,
        "business_criticality": "high",
        "deployment_env": "production",
    },
}

if "payload_text" not in st.session_state:
    st.session_state.payload_text = json.dumps(DEFAULT_PAYLOAD, indent=2)
if "report" not in st.session_state:
    st.session_state.report = None
if "last_source_payload" not in st.session_state:
    st.session_state.last_source_payload = None
if "last_source_mode" not in st.session_state:
    st.session_state.last_source_mode = "Manual JSON"
if "ui_page" not in st.session_state:
    st.session_state.ui_page = "Control Center"
if "last_run_events" not in st.session_state:
    st.session_state.last_run_events = []
if "requested_page" in st.session_state:
    requested_page = str(st.session_state.pop("requested_page"))
    if requested_page in {"Control Center", "Analysis Dashboard"}:
        st.session_state.ui_page = requested_page
for _agent_id in AGENT_ORDER:
    key = f"agent_enabled_{_agent_id}"
    if key not in st.session_state:
        # Scan agents default to off; advisory agents default to on
        st.session_state[key] = _agent_id not in SCAN_AGENT_IDS


def _safe_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, list):
        return ", ".join(str(v) for v in value)
    if isinstance(value, dict):
        return json.dumps(value)
    return str(value)


def _agent_label(agent_id: str) -> str:
    return AGENT_LABELS.get(agent_id, agent_id.replace("_", " ").title())


def _badge(severity: str) -> str:
    key = severity.lower()
    css = {
        "critical": "badge-critical",
        "high": "badge-high",
        "medium": "badge-medium",
        "low": "badge-low",
        "info": "badge-info",
    }.get(key, "badge-info")
    return f"<span class='badge {css}'>{severity.upper()}</span>"


def _score_value(raw_score: Any) -> float | None:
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


def _score_chip(raw_score: Any) -> str:
    band = _score_band(raw_score)
    score = _score_value(raw_score)
    score_text = f"{score:.2f}" if score is not None else _safe_text(raw_score) or "N/A"
    return (
        f"<span class='score-chip score-{band}'>"
        f"RISK SCORE {score_text}"
        "</span>"
    )


def _agent_output(report: Dict[str, Any], agent_id: str) -> Dict[str, Any]:
    for result in report.get("agent_results", []):
        if result.get("agent_id") == agent_id:
            return result.get("outputs", {})
    return {}


def _report_display(report: Dict[str, Any]) -> Dict[str, Any]:
    metadata = report.get("metadata", {}) if isinstance(report.get("metadata", {}), dict) else {}
    raw_trace = metadata.get("raw_trace", {}) if isinstance(metadata.get("raw_trace", {}), dict) else {}
    display = raw_trace.get("display", {}) if isinstance(raw_trace.get("display", {}), dict) else {}
    source_display = display.get("source", {}) if isinstance(display.get("source", {}), dict) else {}
    artifact_display = display.get("artifact", {}) if isinstance(display.get("artifact", {}), dict) else {}
    id_resolution = display.get("id_resolution", {}) if isinstance(display.get("id_resolution", {}), dict) else {}

    return {
        "project": source_display.get("project", ""),
        "issue_key": source_display.get("issue_key", ""),
        "artifact_name": artifact_display.get("name", ""),
        "artifact_repo": artifact_display.get("repo", ""),
        "id_resolution": id_resolution,
    }


def _resolve_display(value: Any, id_resolution: Dict[str, str]) -> str:
    text = _safe_text(value)
    if not text:
        return ""
    return str(id_resolution.get(text, text))


def _flatten_findings(report: Dict[str, Any], id_resolution: Dict[str, str]) -> List[Dict[str, Any]]:
    findings: List[Dict[str, Any]] = []
    for result in report.get("agent_results", []):
        for finding in result.get("findings", []):
            asset_token = finding.get("asset_token", "")
            endpoint_token = finding.get("endpoint_token", "")
            findings.append(
                {
                    "finding_id": finding.get("finding_id", ""),
                    "agent_id": finding.get("agent_id", ""),
                    "severity": finding.get("severity", "info"),
                    "title": finding.get("title", ""),
                    "category": finding.get("category", ""),
                    "confidence": finding.get("confidence", ""),
                    "asset_token": asset_token,
                    "endpoint_token": endpoint_token,
                    "asset_display": _resolve_display(asset_token, id_resolution) or "N/A",
                    "endpoint_display": _resolve_display(endpoint_token, id_resolution) or "N/A",
                    "cwe_ids": _safe_text(finding.get("cwe_ids", [])),
                    "cve_ids": _safe_text(finding.get("cve_ids", [])),
                    "standards_mapping": _safe_text(finding.get("standards_mapping", [])),
                    "evidence_refs": _safe_text(finding.get("evidence_refs", [])),
                    "needs_human_review": finding.get("needs_human_review", False),
                    "description": finding.get("description", ""),
                    "remediation": finding.get("remediation", ""),
                }
            )
    return findings


def _summary_rows(report: Dict[str, Any]) -> List[Dict[str, str]]:
    route = report.get("route_plan", {})
    display = _report_display(report)
    correlated_score = report.get("correlated_risk", {}).get("score", "N/A")
    content_mode = _safe_text(report.get("content_source_mode", "deterministic"))
    llm_provider = _safe_text(report.get("llm_provider", "none"))
    llm_model = _safe_text(report.get("llm_model", "")) or "N/A"
    e2e_duration = _duration_label(_report_duration_seconds(report))
    run_status = _safe_text(report.get("run_status", "success"))
    failed_agents = _safe_text(report.get("failed_agents", []))
    return [
        {"Metric": "Run ID", "Value": str(report.get("run_id", ""))},
        {"Metric": "Run Status", "Value": run_status},
        {"Metric": "Failed Agents", "Value": failed_agents or "None"},
        {"Metric": "Application", "Value": _safe_text(display.get("artifact_name", ""))},
        {"Metric": "Project", "Value": _safe_text(display.get("project", ""))},
        {"Metric": "Issue", "Value": _safe_text(display.get("issue_key", ""))},
        {"Metric": "Content Source Mode", "Value": content_mode},
        {"Metric": "LLM Provider", "Value": llm_provider},
        {"Metric": "LLM Model", "Value": llm_model},
        {"Metric": "End-to-End Analysis Time", "Value": e2e_duration},
        {"Metric": "Total Findings", "Value": str(report.get("total_findings", 0))},
        {
            "Metric": "Correlated Risk",
            "Value": f"{str(report.get('correlated_risk', {}).get('severity', '')).upper()} ({correlated_score})",
        },
        {"Metric": "Active Agents", "Value": str(len(route.get("selected_agents", [])))} ,
        {"Metric": "Review Gates", "Value": _safe_text(route.get("review_gates", []))},
    ]


def _parse_iso_timestamp(value: Any) -> datetime | None:
    text = _safe_text(value).strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = f"{text[:-1]}+00:00"
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        return None


def _duration_seconds(started_at: Any, finished_at: Any) -> float | None:
    started = _parse_iso_timestamp(started_at)
    finished = _parse_iso_timestamp(finished_at)
    if not started or not finished:
        return None
    delta = (finished - started).total_seconds()
    return round(max(delta, 0.0), 2)


def _report_duration_seconds(report: Dict[str, Any]) -> float | None:
    raw = report.get("duration_seconds")
    try:
        if raw is not None and str(raw).strip() != "":
            seconds = float(raw)
            return round(max(seconds, 0.0), 2)
    except (TypeError, ValueError):
        pass

    direct = _duration_seconds(report.get("started_at"), report.get("finished_at"))
    if direct is not None:
        return direct

    starts: List[datetime] = []
    ends: List[datetime] = []
    for result in report.get("agent_results", []):
        if not isinstance(result, dict):
            continue
        started = _parse_iso_timestamp(result.get("started_at"))
        finished = _parse_iso_timestamp(result.get("finished_at"))
        if started:
            starts.append(started)
        if finished:
            ends.append(finished)
    if starts and ends:
        return round(max((max(ends) - min(starts)).total_seconds(), 0.0), 2)
    return None


def _duration_label(seconds: float | None) -> str:
    if seconds is None:
        return "N/A"
    return f"{seconds:.2f} sec"


def _preview_values(values: List[str], max_items: int = 3) -> str:
    unique: List[str] = []
    for value in values:
        text = _safe_text(value).strip()
        if text and text not in unique:
            unique.append(text)
    if not unique:
        return "N/A"
    head = unique[:max_items]
    suffix = f" (+{len(unique) - len(head)} more)" if len(unique) > max_items else ""
    return ", ".join(head) + suffix


def _agent_touch_rows(report: Dict[str, Any], id_resolution: Dict[str, str]) -> List[Dict[str, Any]]:
    route_agents = report.get("route_plan", {}).get("selected_agents", [])
    result_map = {
        item.get("agent_id", ""): item
        for item in report.get("agent_results", [])
        if isinstance(item, dict) and item.get("agent_id")
    }

    rows: List[Dict[str, Any]] = []
    for agent_id in route_agents:
        result = result_map.get(agent_id, {})
        findings = result.get("findings", []) if isinstance(result.get("findings", []), list) else []
        outputs = result.get("outputs", {}) if isinstance(result.get("outputs", {}), dict) else {}
        llm_generation = outputs.get("llm_generation", {}) if isinstance(outputs.get("llm_generation", {}), dict) else {}

        touched_assets: List[str] = []
        touched_endpoints: List[str] = []
        for finding in findings:
            if not isinstance(finding, dict):
                continue
            asset_display = _resolve_display(finding.get("asset_token", ""), id_resolution)
            endpoint_display = _resolve_display(finding.get("endpoint_token", ""), id_resolution)
            if asset_display:
                touched_assets.append(asset_display)
            if endpoint_display:
                touched_endpoints.append(endpoint_display)

        duration = _duration_seconds(result.get("started_at"), result.get("finished_at"))
        rows.append(
            {
                "agent_id": agent_id,
                "status": "executed" if result else "planned",
                "content_source": _safe_text(outputs.get("_content_source", "deterministic")),
                "findings": len(findings),
                "touched_assets": _preview_values(touched_assets),
                "touched_endpoints": _preview_values(touched_endpoints),
                "duration_sec": duration if duration is not None else "N/A",
                "llm_provider": _safe_text(llm_generation.get("provider", "")),
                "llm_model": _safe_text(llm_generation.get("model", "")),
                "output_keys": _preview_values(sorted(outputs.keys()), max_items=4),
            }
        )
    return rows


def _severity_chart_rows(report: Dict[str, Any]) -> List[Dict[str, Any]]:
    counts = report.get("findings_by_severity", {})
    severity_order = ["critical", "high", "medium", "low", "info"]
    colors = {
        "critical": "#B91C1C",
        "high": "#EA580C",
        "medium": "#CA8A04",
        "low": "#16A34A",
        "info": "#0284C7",
    }
    return [
        {
            "severity": key.upper(),
            "severity_key": key,
            "count": int(counts.get(key, 0)),
            "color": colors[key],
            "order": idx,
        }
        for idx, key in enumerate(severity_order)
    ]


def _tool_mapping_rows(strategy_doc: Dict[str, Any]) -> List[Dict[str, str]]:
    rows: List[Dict[str, str]] = []
    recommendations = strategy_doc.get("tool_recommendations", [])
    if not isinstance(recommendations, list) or not recommendations:
        recommendations = strategy_doc.get("tools_and_automation", [])
    if not isinstance(recommendations, list):
        return rows

    for item in recommendations:
        if not isinstance(item, dict):
            continue
        category = _safe_text(item.get("category", ""))
        related_tasks = _safe_text(item.get("related_tasks", []))
        rationale = _safe_text(item.get("rationale", ""))
        tools = item.get("tools", [])

        if isinstance(tools, list) and tools:
            for tool in tools:
                if isinstance(tool, dict):
                    tool_name = _safe_text(tool.get("name", ""))
                    license_model = _safe_text(tool.get("license_model", ""))
                    primary_use = _safe_text(tool.get("primary_use", ""))
                    if tool_name or category or related_tasks or rationale or license_model or primary_use:
                        rows.append(
                            {
                                "category": category,
                                "related_tasks": related_tasks,
                                "tool": tool_name,
                                "license_model": license_model,
                                "primary_use": primary_use,
                                "rationale": rationale,
                            }
                        )
                else:
                    tool_name = _safe_text(tool)
                    if tool_name or category or related_tasks or rationale:
                        rows.append(
                            {
                                "category": category,
                                "related_tasks": related_tasks,
                                "tool": tool_name,
                                "license_model": "Not specified",
                                "primary_use": "",
                                "rationale": rationale,
                            }
                        )
        else:
            tool_name = _safe_text(item.get("tool", item.get("name", "")))
            license_model = _safe_text(item.get("license_model", item.get("license", "")))
            primary_use = _safe_text(item.get("primary_use", item.get("purpose", "")))
            if tool_name or category or related_tasks or rationale or license_model or primary_use:
                rows.append(
                    {
                        "category": category,
                        "related_tasks": related_tasks,
                        "tool": tool_name,
                        "license_model": license_model,
                        "primary_use": primary_use,
                        "rationale": rationale,
                    }
                )

    return rows


def _strategy_findings_rows(strategy_doc: Dict[str, Any]) -> List[Dict[str, str]]:
    risk = str(strategy_doc.get("risk_assessment", {}).get("overall_risk", "medium")).lower()
    mappings = strategy_doc.get("threat_mapping_to_features", []) or []
    coverage = strategy_doc.get("coverage_matrix", []) or []

    rows: List[Dict[str, str]] = []
    for idx, item in enumerate(mappings[:10], start=1):
        feature = _safe_text(item.get("feature", "Feature"))
        threats = _safe_text(item.get("threats", []))
        lowered = feature.lower()

        severity = "medium"
        if any(marker in lowered for marker in ["admin", "auth", "login", "token", "payment", "transfer"]):
            severity = "high"
        if risk in {"critical"}:
            severity = "critical" if severity == "high" else "high"
        if risk in {"low"} and severity == "medium":
            severity = "low"

        validation = "Manual verification and abuse-case validation"
        if coverage:
            linked = coverage[(idx - 1) % len(coverage)]
            validation = f"{_safe_text(linked.get('technique', 'Control verification'))} in {_safe_text(linked.get('phase', 'planned phase'))}"

        rows.append(
            {
                "finding_id": f"STRAT-F{idx:02d}",
                "feature": feature,
                "threat": threats,
                "severity": severity,
                "validation_plan": validation,
            }
        )

    return rows


def _is_missing_value(value: Any) -> bool:
    text = _safe_text(value).strip().lower()
    return text in {"", "n/a", "na", "none", "null", "unknown"}


def _first_non_missing(*values: Any, default: Any = "N/A") -> Any:
    for value in values:
        if not _is_missing_value(value):
            return value
    return default


def _to_float_or_none(value: Any) -> float | None:
    if _is_missing_value(value):
        return None
    try:
        return float(str(value).strip())
    except (TypeError, ValueError):
        return None


def _build_remediation_fallback_from_findings(findings_rows: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    if not findings_rows:
        return []

    severity_rank = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
    sla_map = {"critical": "24h", "high": "72h", "medium": "14d", "low": "30d", "info": "90d"}
    grouped: Dict[str, Dict[str, Any]] = {}

    for finding in findings_rows:
        if not isinstance(finding, dict):
            continue
        title = _safe_text(finding.get("title", "")).strip()
        category = _safe_text(finding.get("category", "")).strip()
        if not title:
            continue
        key = f"{category}::{title.lower()}"
        severity = _safe_text(finding.get("severity", "info")).lower()
        severity = severity if severity in severity_rank else "info"
        confidence = _to_float_or_none(finding.get("confidence", "")) or 0.0
        if key not in grouped:
            grouped[key] = {
                "title": title,
                "severity": severity,
                "category": category or "security",
                "confidence": confidence,
                "remediation": _safe_text(finding.get("remediation", "")),
                "finding_ids": [],
            }
        current = grouped[key]
        if severity_rank.get(severity, 4) < severity_rank.get(str(current.get("severity", "info")), 4):
            current["severity"] = severity
        if confidence > float(current.get("confidence", 0.0)):
            current["confidence"] = confidence
        remediation_text = _safe_text(finding.get("remediation", ""))
        if remediation_text and len(remediation_text) > len(_safe_text(current.get("remediation", ""))):
            current["remediation"] = remediation_text
        finding_id = _safe_text(finding.get("finding_id", "")).strip()
        if finding_id and finding_id not in current["finding_ids"]:
            current["finding_ids"].append(finding_id)

    ordered = sorted(
        grouped.values(),
        key=lambda item: (
            severity_rank.get(_safe_text(item.get("severity", "info")).lower(), 4),
            -(float(item.get("confidence", 0.0)) if isinstance(item.get("confidence", 0.0), (int, float)) else 0.0),
        ),
    )

    rows: List[Dict[str, Any]] = []
    for idx, item in enumerate(ordered, start=1):
        severity = _safe_text(item.get("severity", "info")).lower()
        rows.append(
            {
                "ticket_key": f"AUTO-SEC-{1000 + idx}",
                "title": _safe_text(item.get("title", "")),
                "severity": severity,
                "sla": sla_map.get(severity, "30d"),
                "owner_role": "appsec_champion",
                "verification": "security_retest_required",
                "linked_findings": item.get("finding_ids", []),
                "remediation": _safe_text(item.get("remediation", "")) or "Review finding and apply secure remediation controls.",
                "category": _safe_text(item.get("category", "security")),
                "confidence": item.get("confidence", 0.0),
            }
        )
    return rows


def _strategy_risk_and_estimation(
    *,
    report: Dict[str, Any],
    strategy_doc: Dict[str, Any],
    test_plan_doc: Dict[str, Any],
) -> Tuple[str, Any, Dict[str, Any], Dict[str, Any]]:
    risk = test_plan_doc.get("risk_assessment", {}) if isinstance(test_plan_doc.get("risk_assessment", {}), dict) else {}
    risk_summary = strategy_doc.get("risk_summary", {}) if isinstance(strategy_doc.get("risk_summary", {}), dict) else {}
    correlated = report.get("correlated_risk", {}) if isinstance(report.get("correlated_risk", {}), dict) else {}

    overall_risk_raw = _first_non_missing(
        risk.get("overall_risk"),
        risk_summary.get("overall_risk"),
        correlated.get("severity"),
        default="info",
    )
    overall_risk = _safe_text(overall_risk_raw).lower() or "info"

    overall_score = _first_non_missing(
        risk.get("overall_score"),
        risk_summary.get("overall_score"),
        correlated.get("score"),
        default="N/A",
    )

    strategy_estimate_report = (
        strategy_doc.get("detailed_estimation_report", {})
        if isinstance(strategy_doc.get("detailed_estimation_report", {}), dict)
        else {}
    )
    test_plan_estimate_report = (
        test_plan_doc.get("detailed_estimation_report", {})
        if isinstance(test_plan_doc.get("detailed_estimation_report", {}), dict)
        else {}
    )
    strategy_summary = strategy_estimate_report.get("summary", {}) if isinstance(strategy_estimate_report.get("summary", {}), dict) else {}
    test_plan_summary = test_plan_estimate_report.get("summary", {}) if isinstance(test_plan_estimate_report.get("summary", {}), dict) else {}

    estimate_summary: Dict[str, Any] = {
        "risk_multiplier": _first_non_missing(
            strategy_summary.get("risk_multiplier"),
            test_plan_summary.get("risk_multiplier"),
            strategy_estimate_report.get("risk_multiplier"),
            test_plan_estimate_report.get("risk_multiplier"),
            default="N/A",
        ),
        "total_effort_days": _first_non_missing(
            strategy_summary.get("total_effort_days"),
            test_plan_summary.get("total_effort_days"),
            strategy_estimate_report.get("total_effort_days"),
            test_plan_estimate_report.get("total_effort_days"),
            default="N/A",
        ),
        "total_effort_hours": _first_non_missing(
            strategy_summary.get("total_effort_hours"),
            test_plan_summary.get("total_effort_hours"),
            strategy_estimate_report.get("total_effort_hours"),
            test_plan_estimate_report.get("total_effort_hours"),
            default="N/A",
        ),
        "timeline_weeks": _first_non_missing(
            strategy_summary.get("timeline_weeks"),
            test_plan_summary.get("timeline_weeks"),
            strategy_estimate_report.get("timeline_weeks"),
            test_plan_estimate_report.get("timeline_weeks"),
            default="N/A",
        ),
        "confidence": _first_non_missing(
            strategy_summary.get("confidence"),
            test_plan_summary.get("confidence"),
            strategy_estimate_report.get("confidence"),
            test_plan_estimate_report.get("confidence"),
            default="N/A",
        ),
    }

    phase_effort_rows = (
        strategy_estimate_report.get("phase_effort_breakdown", [])
        if isinstance(strategy_estimate_report.get("phase_effort_breakdown", []), list)
        else []
    )
    if not phase_effort_rows:
        phase_effort_rows = (
            test_plan_estimate_report.get("phase_effort_breakdown", [])
            if isinstance(test_plan_estimate_report.get("phase_effort_breakdown", []), list)
            else []
        )
    resource_rows = (
        strategy_estimate_report.get("resource_plan", [])
        if isinstance(strategy_estimate_report.get("resource_plan", []), list)
        else []
    )
    if not resource_rows:
        resource_rows = (
            test_plan_estimate_report.get("resource_plan", [])
            if isinstance(test_plan_estimate_report.get("resource_plan", []), list)
            else []
        )

    if _is_missing_value(estimate_summary.get("total_effort_days")):
        effort_total = 0.0
        for row in phase_effort_rows:
            if not isinstance(row, dict):
                continue
            value = _to_float_or_none(row.get("effort_days", row.get("estimated_effort_days")))
            if value is not None:
                effort_total += max(0.0, value)
        if effort_total <= 0:
            phased_rows = strategy_doc.get("phased_strategy", []) if isinstance(strategy_doc.get("phased_strategy", []), list) else []
            for row in phased_rows:
                if not isinstance(row, dict):
                    continue
                value = _to_float_or_none(row.get("estimated_effort_days"))
                if value is not None:
                    effort_total += max(0.0, value)
        if effort_total > 0:
            estimate_summary["total_effort_days"] = round(effort_total, 2)

    days_value = _to_float_or_none(estimate_summary.get("total_effort_days"))
    if _is_missing_value(estimate_summary.get("total_effort_hours")) and days_value is not None:
        estimate_summary["total_effort_hours"] = round(days_value * 8.0, 2)
    if _is_missing_value(estimate_summary.get("timeline_weeks")) and days_value is not None:
        estimate_summary["timeline_weeks"] = round(max(days_value / 5.0, 0.2), 2)

    estimate_report: Dict[str, Any] = {
        "summary": estimate_summary,
        "phase_effort_breakdown": phase_effort_rows,
        "resource_plan": resource_rows,
    }
    return overall_risk, overall_score, estimate_report, estimate_summary


def _to_csv_bytes(rows: List[Dict[str, Any]]) -> bytes:
    if not rows:
        return b""
    fieldnames = sorted({key for row in rows for key in row.keys()})
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=fieldnames)
    writer.writeheader()
    for row in rows:
        writer.writerow({k: _safe_text(v) for k, v in row.items()})
    return buffer.getvalue().encode("utf-8")


def _to_excel_bytes(summary_rows: List[Dict[str, Any]], findings_rows: List[Dict[str, Any]], remediation_rows: List[Dict[str, Any]], strategy_doc: Dict[str, Any]) -> Tuple[bytes | None, str | None]:
    try:
        from openpyxl import Workbook  # type: ignore
        from openpyxl.styles import Font, PatternFill  # type: ignore
    except Exception:
        return None, "openpyxl not installed"

    wb = Workbook()
    ws_summary = wb.active
    ws_summary.title = "RunSummary"

    if summary_rows:
        headers = sorted({k for row in summary_rows for k in row.keys()})
        ws_summary.append(headers)
        for row in summary_rows:
            ws_summary.append([_safe_text(row.get(h, "")) for h in headers])

    ws_findings = wb.create_sheet("Findings")
    if findings_rows:
        headers = sorted({k for row in findings_rows for k in row.keys()})
        ws_findings.append(headers)
        for row in findings_rows:
            ws_findings.append([_safe_text(row.get(h, "")) for h in headers])

    ws_rem = wb.create_sheet("Remediation")
    if remediation_rows:
        headers = sorted({k for row in remediation_rows for k in row.keys()})
        ws_rem.append(headers)
        for row in remediation_rows:
            ws_rem.append([_safe_text(row.get(h, "")) for h in headers])

    ws_strategy = wb.create_sheet("StrategyOverview")
    if strategy_doc:
        score_value = strategy_doc.get("risk_assessment", {}).get("overall_score", "")
        band = _score_band(score_value)
        fill_map = {
            "green": PatternFill(fill_type="solid", fgColor="DCFCE7"),
            "amber": PatternFill(fill_type="solid", fgColor="FEF3C7"),
            "yellow": PatternFill(fill_type="solid", fgColor="FEF9C3"),
            "red": PatternFill(fill_type="solid", fgColor="FEE2E2"),
            "darkred": PatternFill(fill_type="solid", fgColor="7F1D1D"),
        }
        font_map = {
            "darkred": Font(color="FFFFFF", bold=True),
        }
        ws_strategy.append(["Key", "Value"])
        ws_strategy.append(["Overall Risk", _safe_text(strategy_doc.get("risk_assessment", {}).get("overall_risk", ""))])
        ws_strategy.append(["Risk Score", _safe_text(score_value)])
        ws_strategy.append(["Scope Items", _safe_text(len(strategy_doc.get("scope_of_testing", [])))])
        ws_strategy["B2"].fill = fill_map[band]
        ws_strategy["B3"].fill = fill_map[band]
        if band in font_map:
            ws_strategy["B2"].font = font_map[band]
            ws_strategy["B3"].font = font_map[band]

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue(), None


def _to_pdf_bytes(report: Dict[str, Any], findings_rows: List[Dict[str, Any]], strategy_doc: Dict[str, Any]) -> Tuple[bytes | None, str | None]:
    try:
        from reportlab.lib.pagesizes import letter  # type: ignore
        from reportlab.pdfgen import canvas  # type: ignore
    except Exception:
        return None, "reportlab not installed"

    out = io.BytesIO()
    c = canvas.Canvas(out, pagesize=letter)
    width, height = letter
    y = height - 40

    correlated_score = report.get("correlated_risk", {}).get("score", "N/A")
    llm_model = _safe_text(report.get("llm_model", "")) or "N/A"
    e2e_duration = _duration_label(_report_duration_seconds(report))
    lines = [
        "Security Agent Mesh - Demo Report",
        f"Run ID: {report.get('run_id', '')}",
        f"Content Source Mode: {_safe_text(report.get('content_source_mode', 'deterministic'))}",
        f"LLM Provider: {_safe_text(report.get('llm_provider', 'none'))}",
        f"LLM Model: {llm_model}",
        f"End-to-End Analysis Time: {e2e_duration}",
        f"Total Findings: {report.get('total_findings', 0)}",
        f"Correlated Risk: {str(report.get('correlated_risk', {}).get('severity', '')).upper()} ({correlated_score})",
        "",
        "Top Findings:",
    ]
    for item in findings_rows[:12]:
        lines.append(f"- [{str(item.get('severity', '')).upper()}] {item.get('title', '')}")

    if strategy_doc:
        lines.extend([
            "",
            "Strategy Snapshot:",
            f"- Overall Risk: {strategy_doc.get('risk_assessment', {}).get('overall_risk', '')}",
            f"- Estimated Effort Days: {strategy_doc.get('detailed_estimation_report', {}).get('summary', {}).get('total_effort_days', 'N/A')}",
        ])

    for line in lines:
        c.drawString(40, y, line[:110])
        y -= 14
        if y < 45:
            c.showPage()
            y = height - 40

    c.save()
    return out.getvalue(), None


def _to_docx_bytes(report: Dict[str, Any], findings_rows: List[Dict[str, Any]], strategy_doc: Dict[str, Any]) -> Tuple[bytes | None, str | None]:
    try:
        from docx import Document  # type: ignore
    except Exception:
        return None, "python-docx not installed"

    correlated_score = report.get("correlated_risk", {}).get("score", "N/A")
    llm_model = _safe_text(report.get("llm_model", "")) or "N/A"
    e2e_duration = _duration_label(_report_duration_seconds(report))
    doc = Document()
    doc.add_heading("Security Agent Mesh - Demo Report", level=1)
    doc.add_paragraph(f"Run ID: {report.get('run_id', '')}")
    doc.add_paragraph(f"Content Source Mode: {_safe_text(report.get('content_source_mode', 'deterministic'))}")
    doc.add_paragraph(f"LLM Provider: {_safe_text(report.get('llm_provider', 'none'))}")
    doc.add_paragraph(f"LLM Model: {llm_model}")
    doc.add_paragraph(f"End-to-End Analysis Time: {e2e_duration}")
    doc.add_paragraph(f"Total Findings: {report.get('total_findings', 0)}")
    doc.add_paragraph(
        f"Correlated Risk: {str(report.get('correlated_risk', {}).get('severity', '')).upper()} "
        f"({correlated_score})"
    )

    doc.add_heading("Findings", level=2)
    for item in findings_rows[:20]:
        doc.add_paragraph(f"[{str(item.get('severity', '')).upper()}] {item.get('title', '')}", style="List Bullet")

    if strategy_doc:
        doc.add_heading("Strategy Snapshot", level=2)
        doc.add_paragraph(f"Overall Risk: {strategy_doc.get('risk_assessment', {}).get('overall_risk', '')}")
        doc.add_paragraph(
            f"Estimated Effort Days: {strategy_doc.get('detailed_estimation_report', {}).get('summary', {}).get('total_effort_days', 'N/A')}"
        )

    out = io.BytesIO()
    doc.save(out)
    return out.getvalue(), None


def _build_llm_client(provider: str, model: str, api_key: str, base_url: str, timeout_seconds: int) -> LlmClient:
    if provider == "env_auto":
        return LlmClient.from_env()
    if provider == "none":
        return LlmClient(LlmConfig(provider="none"))

    cfg = LlmConfig(
        provider=provider,
        model=model or DEFAULT_MODELS.get(provider, ""),
        api_key=api_key,
        base_url=base_url or DEFAULT_BASE_URLS.get(provider, ""),
        timeout_seconds=int(timeout_seconds),
    )
    client = LlmClient(cfg)
    if provider not in {"none", "env_auto"} and not client.is_enabled:
        raise ValueError(
            f"LLM provider `{provider}` is selected but not fully configured. "
            "Provide the required model/key/base-url settings."
        )
    return client


def _provider_models(provider: str) -> List[str]:
    options = list(PROVIDER_MODEL_OPTIONS.get(provider, []))
    default_model = DEFAULT_MODELS.get(provider, "")
    if default_model and default_model not in options:
        options.append(default_model)
    return options


def _default_model_pick(provider: str, model_options: List[str]) -> str:
    default_model = DEFAULT_MODELS.get(provider, "")
    if default_model and default_model in model_options:
        return default_model
    return model_options[0] if model_options else ""


def _resolve_payload(
    source_mode: str,
    payload_text: str,
    jira_base_url: str,
    jira_issue_key: str,
    jira_email: str,
    jira_api_token: str,
    jira_bearer: str,
    jira_verify_ssl: bool,
    jira_acceptance: str,
    local_uploaded: Any,
    local_path: str,
) -> Dict[str, Any]:
    if source_mode == "Manual JSON":
        return json.loads(payload_text)

    if source_mode == "Jira Issue":
        fields = [item.strip() for item in jira_acceptance.split(",") if item.strip()]
        connector = JiraConnector(
            JiraConfig(
                base_url=jira_base_url,
                email=jira_email,
                api_token=jira_api_token,
                bearer_token=jira_bearer,
                verify_ssl=jira_verify_ssl,
                acceptance_fields=fields,
            )
        )
        return connector.load_issue_payload(jira_issue_key)

    if source_mode == "Local Document":
        if local_uploaded is not None:
            return load_payload_from_uploaded_file(local_uploaded.name, local_uploaded.read())
        if local_path.strip():
            return load_payload_from_local_path(local_path.strip())
        raise ValueError("Provide a local document by upload or file path.")

    raise ValueError(f"Unsupported input source mode: {source_mode}")


page_mode = st.radio(
    "Workspace",
    options=["Control Center", "Analysis Dashboard"],
    horizontal=True,
    key="ui_page",
)

if page_mode == "Control Center":
    st.header("Control Center")
    st.caption("configure source + LLM on the left, then select agents and launch on the right.")
    st.markdown(
        "<span class='control-chip'>Step 1: Input</span>"
        "<span class='control-chip'>Step 2: LLM</span>"
        "<span class='control-chip'>Step 3: Agents</span>"
        "<span class='control-chip'>Step 4: Run</span>",
        unsafe_allow_html=True,
    )

    local_uploaded = None
    local_path = ""
    jira_base_url = ""
    jira_issue_key = ""
    jira_email = ""
    jira_api_token = ""
    jira_bearer = ""
    jira_verify_ssl = True
    jira_acceptance = ""
    model = ""
    api_key = ""
    base_url = ""

    left_col, right_col = st.columns([1.45, 1.0], gap="large")

    with left_col:
        tenant_id = st.text_input("Tenant ID", value="TENANT_DEFAULT", key="cc_tenant_id")

        llm_tab, input_tab, scan_tab = st.tabs(["LLM Setup", "Input Setup", "Scan Config"])

        with llm_tab:
            llm_c1, llm_c2 = st.columns(2)
            provider = llm_c1.selectbox(
                "Provider",
                options=["env_auto", "ollama_cli", "none", "openai", "groq", "anthropic", "gemini", "openai_compatible", "copilot_cli"],
                index=0,
                key="cc_llm_provider",
            )
            timeout_seconds = llm_c2.number_input("Timeout (sec)", min_value=10, max_value=180, value=45, key="cc_timeout_seconds")

            if provider == "env_auto":
                st.caption("Model/API key/base URL are read from environment variables.")
            elif provider == "none":
                st.caption("LLM calls are disabled for this run.")
            elif provider == "copilot_cli":
                model_options = _provider_models(provider)
                if model_options:
                    preferred = _default_model_pick(provider, model_options)
                    picker_options = model_options + ["Custom"]
                    selected_model = st.selectbox(
                        "Model",
                        options=picker_options,
                        index=picker_options.index(preferred) if preferred in picker_options else 0,
                        key="cc_copilot_model_choice",
                    )
                    model = st.text_input("Custom Model", value="", key="cc_copilot_custom_model") if selected_model == "Custom" else selected_model
                else:
                    model = st.text_input("Model (optional)", value="", key="cc_copilot_model")
                base_url = st.text_input("Copilot CLI Command", value="", key="cc_copilot_cmd")
            elif provider == "ollama_cli":
                st.info(
                    "**Local Ollama** — runs fully on-device, no API key required.  \n"
                    "**Recommended**: `gemma3:12b` (Google Gemma 3 · 8.1 GB · 128K context · vision-capable)  \n"
                    "Already installed on this machine: `gemma3:12b`, `qwen3.5:latest`, `llama3.1:8b`, `qwen2.5-coder:7b`  \n"
                    "Install a model: `ollama pull gemma3:12b`",
                    icon="🦙",
                )
                model_options = _provider_models(provider)
                if model_options:
                    preferred = _default_model_pick(provider, model_options)
                    picker_options = model_options + ["Custom"]
                    selected_model = st.selectbox(
                        "Model",
                        options=picker_options,
                        index=picker_options.index(preferred) if preferred in picker_options else 0,
                        key="cc_ollama_model_choice",
                        help="Gemma 3 12B is the recommended model for security analysis tasks.",
                    )
                    model = st.text_input("Custom Model Name", value="", key="cc_ollama_custom_model") if selected_model == "Custom" else selected_model
                else:
                    model = st.text_input("Model", value="gemma3:12b", key="cc_ollama_model")
                base_url = st.text_input(
                    "Ollama CLI Command (optional)",
                    value="",
                    key="cc_ollama_cmd",
                    help="Leave empty to auto-run `ollama run <model>`. Override only if using a custom Ollama binary path.",
                )
            else:
                model_options = _provider_models(provider)
                if model_options:
                    preferred = _default_model_pick(provider, model_options)
                    picker_options = model_options + ["Custom"]
                    selected_model = st.selectbox(
                        "Model",
                        options=picker_options,
                        index=picker_options.index(preferred) if preferred in picker_options else 0,
                        key="cc_model_choice",
                    )
                    model = st.text_input("Custom Model", value="", key="cc_custom_model") if selected_model == "Custom" else selected_model
                else:
                    model = st.text_input("Model (optional)", value="", key="cc_model")
                llm_auth_1, llm_auth_2 = st.columns(2)
                api_key_label = "Groq API Key" if provider == "groq" else "API Key"
                api_key = llm_auth_1.text_input(api_key_label, value="", type="password", key="cc_api_key")
                base_url = llm_auth_2.text_input("Base URL (optional)", value="", key="cc_base_url")

        with input_tab:
            source_mode = st.radio(
                "Input Source",
                options=["Manual JSON", "Jira Issue", "Local Document"],
                horizontal=True,
                key="cc_source_mode",
            )
            if source_mode == "Manual JSON":
                st.session_state.payload_text = st.text_area(
                    "Payload JSON",
                    value=st.session_state.payload_text,
                    height=170,
                )
            elif source_mode == "Jira Issue":
                jira_c1, jira_c2 = st.columns(2)
                jira_base_url = jira_c1.text_input("Jira Base URL", value="", key="cc_jira_base_url")
                jira_issue_key = jira_c2.text_input("Issue Key", value="", key="cc_jira_issue_key")
                auth_mode = st.radio("Auth Mode", options=["Email + API Token", "Bearer Token"], horizontal=True, key="cc_jira_auth_mode")
                if auth_mode == "Email + API Token":
                    auth_c1, auth_c2 = st.columns(2)
                    jira_email = auth_c1.text_input("Jira Email", value="", key="cc_jira_email")
                    jira_api_token = auth_c2.text_input("Jira API Token", value="", type="password", key="cc_jira_api_token")
                else:
                    jira_bearer = st.text_input("Jira Bearer Token", value="", type="password", key="cc_jira_bearer")
                jira_c3, jira_c4 = st.columns(2)
                jira_verify_ssl = jira_c3.checkbox("Verify SSL", value=True, key="cc_jira_verify_ssl")
                jira_acceptance = jira_c4.text_input("Acceptance Field IDs (CSV)", value="", key="cc_jira_acceptance")
            else:
                local_u1, local_u2 = st.columns([1, 1])
                local_uploaded = local_u1.file_uploader(
                    "Upload local document",
                    type=["json", "pdf", "txt", "md", "rst", "log", "csv", "yaml", "yml", "html", "htm", "xml", "drawio", "puml", "mmd"],
                    key="cc_local_upload",
                )
                local_path = local_u2.text_input(
                    "Local path / URL",
                    value="",
                    key="cc_local_path",
                    help="You can paste a GitHub repository URL (e.g. https://github.com/org/repo).",
                )

        with scan_tab:
            _any_scan_selected = any(
                st.session_state.get(f"agent_enabled_{sid}", False)
                for sid in SCAN_AGENT_IDS
            )
            if not _any_scan_selected:
                st.info(
                    "Enable **API & Endpoint Vulnerability Testing** and select one or more scan agents "
                    "in the Agent Selection panel to configure scanner inputs here."
                )
            else:
                st.markdown("##### Global Scan Settings")
                _gs1, _gs2 = st.columns(2)
                scan_execution_enabled = _gs1.checkbox(
                    "Enable live scan execution",
                    value=False,
                    key="cc_scan_execution_enabled",
                    help="When enabled, scans will run against real targets. Otherwise dry-run mode is used.",
                )
                scan_dry_run = _gs2.checkbox(
                    "Dry-run mode",
                    value=True,
                    key="cc_scan_dry_run",
                    help="Produce synthetic findings without contacting any target.",
                )

                # --- ZAP inputs ---
                if st.session_state.get("agent_enabled_zap_scan", False):
                    st.markdown("---")
                    st.markdown("##### OWASP ZAP Configuration")
                    _zap1, _zap2 = st.columns(2)
                    zap_api_url = _zap1.text_input(
                        "ZAP API URL",
                        value="http://localhost:8080",
                        key="cc_zap_api_url",
                        help="Base URL of the ZAP proxy API.",
                    )
                    zap_api_key = _zap2.text_input(
                        "ZAP API Key",
                        value="",
                        type="password",
                        key="cc_zap_api_key",
                    )
                    zap_scan_depth = st.number_input(
                        "ZAP Scan Depth",
                        min_value=1,
                        max_value=20,
                        value=5,
                        key="cc_zap_scan_depth",
                    )

                # --- Nuclei inputs ---
                if st.session_state.get("agent_enabled_nuclei_scan", False):
                    st.markdown("---")
                    st.markdown("##### Nuclei Configuration")
                    nuclei_templates_dir = st.text_input(
                        "Nuclei Templates Directory",
                        value="",
                        key="cc_nuclei_templates_dir",
                        help="Custom templates directory. Leave empty for default templates.",
                    )

                # --- Burp inputs ---
                if st.session_state.get("agent_enabled_burp_scan", False):
                    st.markdown("---")
                    st.markdown("##### Burp Suite Enterprise Configuration")
                    _burp1, _burp2 = st.columns(2)
                    burp_enterprise_url = _burp1.text_input(
                        "Burp Enterprise URL",
                        value="",
                        key="cc_burp_enterprise_url",
                        help="Base URL of the Burp Suite Enterprise server.",
                    )
                    burp_api_key = _burp2.text_input(
                        "Burp API Key",
                        value="",
                        type="password",
                        key="cc_burp_api_key",
                    )

                # --- API Fuzz inputs ---
                if st.session_state.get("agent_enabled_api_fuzz", False):
                    st.markdown("---")
                    st.markdown("##### API Fuzzing Configuration")
                    _fuzz1, _fuzz2 = st.columns(2)
                    openapi_spec_url = _fuzz1.text_input(
                        "OpenAPI Spec URL",
                        value="",
                        key="cc_openapi_spec_url",
                        help="URL to the target OpenAPI/Swagger spec (JSON or YAML).",
                    )
                    fuzz_concurrency = _fuzz2.number_input(
                        "Fuzz Concurrency",
                        min_value=1,
                        max_value=50,
                        value=5,
                        key="cc_fuzz_concurrency",
                    )

    with right_col:
        st.markdown("#### Agent Selection")
        select_col_1, select_col_2 = st.columns(2)
        if select_col_1.button("Select All", use_container_width=True, key="cc_select_all_agents"):
            for _agent_id in ADVISORY_AGENT_IDS:
                st.session_state[f"agent_enabled_{_agent_id}"] = True
            st.rerun()
        if select_col_2.button("Clear", use_container_width=True, key="cc_clear_all_agents"):
            for _agent_id in ADVISORY_AGENT_IDS:
                st.session_state[f"agent_enabled_{_agent_id}"] = False
            for _agent_id in SCAN_AGENT_IDS:
                st.session_state[f"agent_enabled_{_agent_id}"] = False
            st.rerun()

        # --- Advisory agent checkboxes (excludes scan agents) ---
        check_col_1, check_col_2 = st.columns(2)
        for idx, agent_id in enumerate(ADVISORY_AGENT_IDS):
            prompt_hint = AGENT_PROMPTS.get(agent_id, "").strip().splitlines()[0] if AGENT_PROMPTS.get(agent_id, "") else ""
            with (check_col_1 if idx % 2 == 0 else check_col_2):
                st.checkbox(
                    _agent_label(agent_id),
                    key=f"agent_enabled_{agent_id}",
                    help=prompt_hint,
                )

        # --- Scan agent sub-selection (visible only when api_vulnerability_testing is enabled) ---
        api_vuln_enabled = st.session_state.get("agent_enabled_api_vulnerability_testing", False)
        if api_vuln_enabled:
            st.markdown("---")
            st.markdown("##### Active Scan Agents")
            st.caption("These scanning agents run under API & Endpoint Vulnerability Testing.")
            scan_sel_1, scan_sel_2 = st.columns(2)
            if scan_sel_1.button("Select All Scanners", use_container_width=True, key="cc_select_all_scan"):
                for _agent_id in SCAN_AGENT_IDS:
                    st.session_state[f"agent_enabled_{_agent_id}"] = True
                st.rerun()
            if scan_sel_2.button("Clear Scanners", use_container_width=True, key="cc_clear_all_scan"):
                for _agent_id in SCAN_AGENT_IDS:
                    st.session_state[f"agent_enabled_{_agent_id}"] = False
                st.rerun()

            for scan_id in SCAN_AGENT_IDS:
                prompt_hint = AGENT_PROMPTS.get(scan_id, "").strip().splitlines()[0] if AGENT_PROMPTS.get(scan_id, "") else ""
                st.checkbox(
                    f"↳ {_agent_label(scan_id)}",
                    key=f"agent_enabled_{scan_id}",
                    help=prompt_hint,
                )
        else:
            # Disable scan agents when parent is unchecked
            for _agent_id in SCAN_AGENT_IDS:
                st.session_state[f"agent_enabled_{_agent_id}"] = False

        selected_agents = [agent_id for agent_id in AGENT_ORDER if st.session_state.get(f"agent_enabled_{agent_id}", False)]
        coverage_ratio = len(selected_agents) / max(len(AGENT_ORDER), 1)
        st.progress(coverage_ratio)
        st.caption(f"Selected agents: {len(selected_agents)} / {len(AGENT_ORDER)}")

        run_clicked = st.button("Run and Open Dashboard", type="primary", use_container_width=True, key="cc_run")

    if run_clicked:
        try:
            if not selected_agents:
                raise ValueError("Select at least one agent before running analysis.")

            payload = _resolve_payload(
                source_mode=source_mode,
                payload_text=st.session_state.payload_text,
                jira_base_url=jira_base_url,
                jira_issue_key=jira_issue_key,
                jira_email=jira_email,
                jira_api_token=jira_api_token,
                jira_bearer=jira_bearer,
                jira_verify_ssl=jira_verify_ssl,
                jira_acceptance=jira_acceptance,
                local_uploaded=local_uploaded,
                local_path=local_path,
            )
            llm_client = _build_llm_client(provider, model, api_key, base_url, int(timeout_seconds))
            orchestrator = get_orchestrator(llm_client=llm_client)
            log_event(
                LOGGER,
                "ui_run_start",
                tenant_id=tenant_id,
                source_mode=source_mode,
                selected_agents=selected_agents,
                llm_provider=provider,
                llm_model=model,
            )
            progress_events: List[Dict[str, Any]] = []
            with st.status("Running selected agents...", expanded=True) as run_status:
                progress_bar = st.progress(0.0)
                current_agent_slot = st.empty()
                current_agent_slot.info("Initializing orchestration runtime...")

                def _ui_progress(event: Dict[str, Any]) -> None:
                    progress_events.append(dict(event))
                    stage = str(event.get("stage", ""))
                    total = int(event.get("total_agents", len(selected_agents) or 1) or 1)
                    index = int(event.get("agent_index", 0) or 0)
                    agent_id = str(event.get("agent_id", "") or "")
                    agent_label = _agent_label(agent_id) if agent_id else "N/A"
                    message = _safe_text(event.get("message", ""))

                    if stage == "run_started":
                        progress_bar.progress(0.0)
                        current_agent_slot.info("Pipeline initialization complete.")
                    elif stage == "agent_start":
                        progress_bar.progress(min(max((index - 1) / max(total, 1), 0.0), 1.0))
                        current_agent_slot.info(f"Running agent {index}/{total}: {agent_label}")
                        run_status.write(f"Started `{agent_id}`")
                    elif stage == "agent_retry":
                        retry_in = _safe_text(event.get("retry_in_seconds", ""))
                        run_status.write(f"Retrying `{agent_id}` in {retry_in}s")
                    elif stage == "agent_complete":
                        progress_bar.progress(min(max(index / max(total, 1), 0.0), 1.0))
                        status_text = _safe_text(event.get("status", "completed"))
                        finding_count = _safe_text(event.get("findings", ""))
                        run_status.write(f"Completed `{agent_id}` ({status_text}, findings={finding_count})")
                        current_agent_slot.info(f"Completed agent {index}/{total}: {agent_label}")
                    elif stage == "agent_failed":
                        progress_bar.progress(min(max(index / max(total, 1), 0.0), 1.0))
                        run_status.write(f"Failed `{agent_id}`: {_safe_text(event.get('error', 'unknown error'))}")
                        current_agent_slot.warning(f"Agent failed {index}/{total}: {agent_label}")
                    elif stage == "run_completed":
                        progress_bar.progress(1.0)
                        current_agent_slot.success("Agent orchestration completed.")
                        run_status.write(
                            f"Run status: {_safe_text(event.get('run_status', 'unknown'))} | "
                            f"Failed agents: {_safe_text(event.get('failed_agents', []))}"
                        )
                    elif message:
                        run_status.write(message)

                # Inject scan-agent configuration from UI into env vars
                _any_scan = any(aid in selected_agents for aid in SCAN_AGENT_IDS)
                if _any_scan:
                    os.environ["SCAN_EXECUTION_ENABLED"] = "true" if st.session_state.get("cc_scan_execution_enabled", False) else "false"
                    os.environ["SCAN_DRY_RUN"] = "true" if st.session_state.get("cc_scan_dry_run", True) else "false"
                    if "zap_scan" in selected_agents:
                        os.environ["ZAP_API_URL"] = st.session_state.get("cc_zap_api_url", "") or ""
                        os.environ["ZAP_API_KEY"] = st.session_state.get("cc_zap_api_key", "") or ""
                        os.environ["ZAP_SCAN_DEPTH"] = str(st.session_state.get("cc_zap_scan_depth", 5))
                    if "nuclei_scan" in selected_agents:
                        os.environ["NUCLEI_TEMPLATES_DIR"] = st.session_state.get("cc_nuclei_templates_dir", "") or ""
                    if "burp_scan" in selected_agents:
                        os.environ["BURP_ENTERPRISE_URL"] = st.session_state.get("cc_burp_enterprise_url", "") or ""
                        os.environ["BURP_API_KEY"] = st.session_state.get("cc_burp_api_key", "") or ""
                    if "api_fuzz" in selected_agents:
                        os.environ["OPENAPI_SPEC_URL"] = st.session_state.get("cc_openapi_spec_url", "") or ""
                        os.environ["FUZZ_CONCURRENCY"] = str(st.session_state.get("cc_fuzz_concurrency", 5))

                report = orchestrator.run(
                    payload,
                    tenant_id=tenant_id,
                    selected_agents=selected_agents,
                    progress_callback=_ui_progress,
                )
                run_status.update(label="Analysis completed", state="complete")

            st.session_state.report = report.model_dump(mode="json")
            st.session_state.last_source_payload = payload
            st.session_state.last_source_mode = source_mode
            st.session_state.last_run_events = progress_events
            log_event(
                LOGGER,
                "ui_run_complete",
                run_id=report.run_id,
                run_status=report.run_status,
                failed_agents=report.failed_agents,
                total_findings=report.total_findings,
                duration_seconds=report.duration_seconds,
            )
            st.session_state.requested_page = "Analysis Dashboard"
            st.rerun()
        except Exception as exc:  # noqa: BLE001
            log_event(LOGGER, "ui_run_failed", error=str(exc))
            st.error(f"Execution failed: {exc}")

    if st.session_state.report is not None:
        st.info("A previous analysis run is available.")
        if st.button("Open Existing Analysis Dashboard", use_container_width=True, key="cc_open_existing"):
            st.session_state.requested_page = "Analysis Dashboard"
            st.rerun()

    st.stop()


tab_exec, tab_findings, tab_vuln, tab_remediation, tab_strategy, tab_downloads, tab_source, tab_agents = st.tabs(
    [
        "Executive View",
        "Findings Explorer",
        "Vulnerability Findings",
        "Remediation Board",
        "Strategy Studio",
        "Download Center",
        "Source Trace",
        "Agent Sections",
    ]
)


report = st.session_state.report
display_ctx = _report_display(report) if report else {}
id_resolution = display_ctx.get("id_resolution", {}) if display_ctx else {}
findings_rows = _flatten_findings(report, id_resolution) if report else []
summary_rows = _summary_rows(report) if report else []
remediation_rows = report.get("remediation_backlog", []) if report else []
if not isinstance(remediation_rows, list):
    remediation_rows = []
if report and not remediation_rows:
    remediation_rows = _build_remediation_fallback_from_findings(findings_rows)
strategy_output = _agent_output(report, "security_strategy") if report else {}
strategy_doc = strategy_output.get("security_test_strategy_document", {}) if strategy_output else {}
test_plan_doc = strategy_output.get("security_test_plan_document", {}) if strategy_output else {}

with tab_exec:
    st.subheader("Executive View")
    if not report:
        st.info("No run loaded. Use the Control Center page to execute a run.")
    else:
        correlated_score = report["correlated_risk"].get("score", "N/A")
        c1, c2, c3, c4 = st.columns(4)
        c1.metric("Run ID", report["run_id"])
        c2.metric("Total Findings", report["total_findings"])
        c3.metric("Correlated Risk", str(report["correlated_risk"].get("severity", "")).upper())
        c4.metric("Risk Score", correlated_score)
        c4.markdown(_score_chip(correlated_score), unsafe_allow_html=True)
        e2e_duration = _duration_label(_report_duration_seconds(report))
        st.caption(
            f"Run Status: {report.get('run_status', 'success')} | "
            f"Content Source: {report.get('content_source_mode', 'deterministic')} | "
            f"LLM Provider: {report.get('llm_provider', 'none')} | "
            f"Model: {report.get('llm_model', '') or 'N/A'} | "
            f"End-to-End Time: {e2e_duration}"
        )

        st.markdown("### Routed Agents")
        agent_rows = _agent_touch_rows(report, id_resolution)
        st.dataframe(agent_rows, use_container_width=True, hide_index=True)
        if agent_rows:
            agent_options = [f"{row['agent_id']} ({row['status']})" for row in agent_rows]
            agent_pick = st.selectbox("Open Agent Touch Details", options=agent_options, key="exec_agent_touch_select")
            agent_id = agent_pick.split(" (")[0]
            agent_row = next(row for row in agent_rows if row["agent_id"] == agent_id)
            st.markdown(f"**Agent**: `{agent_row['agent_id']}`")
            st.markdown(f"**Content Source**: {agent_row.get('content_source', 'deterministic')}")
            if _safe_text(agent_row.get("llm_provider", "")):
                st.markdown(f"**LLM Provider**: {agent_row.get('llm_provider', '')}")
            if _safe_text(agent_row.get("llm_model", "")):
                st.markdown(f"**LLM Model**: {agent_row.get('llm_model', '')}")
            st.markdown(f"**Findings Produced**: {agent_row['findings']}")
            st.markdown(f"**Touched Assets**: {agent_row['touched_assets']}")
            st.markdown(f"**Touched Endpoints**: {agent_row['touched_endpoints']}")
            st.markdown(f"**Output Keys**: {agent_row['output_keys']}")
            st.markdown(f"**Duration (seconds)**: {agent_row['duration_sec']}")

        st.markdown("### Key Run Metrics")
        st.dataframe(summary_rows, use_container_width=True, hide_index=True)
        st.markdown("### Findings by Severity")
        severity_rows = _severity_chart_rows(report)
        st.vega_lite_chart(
            severity_rows,
            {
                "mark": {"type": "bar", "cornerRadiusTopLeft": 6, "cornerRadiusTopRight": 6},
                "encoding": {
                    "x": {
                        "field": "severity",
                        "type": "ordinal",
                        "sort": ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"],
                        "title": "Severity",
                    },
                    "y": {"field": "count", "type": "quantitative", "title": "Findings"},
                    "color": {
                        "field": "severity",
                        "type": "nominal",
                        "scale": {
                            "domain": ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"],
                            "range": ["#B91C1C", "#EA580C", "#CA8A04", "#16A34A", "#0284C7"],
                        },
                        "legend": None,
                    },
                    "tooltip": [
                        {"field": "severity", "type": "nominal", "title": "Severity"},
                        {"field": "count", "type": "quantitative", "title": "Count"},
                    ],
                },
            },
            use_container_width=True,
        )

with tab_findings:
    st.subheader("Findings Explorer")
    if not report:
        st.info("No findings to display.")
    else:
        severities = sorted({item["severity"] for item in findings_rows})
        selected_sev = st.multiselect("Severity Filter", options=severities, default=severities)
        selected_rows = [item for item in findings_rows if item["severity"] in selected_sev]

        preview_cols = [
            "finding_id",
            "severity",
            "title",
            "agent_id",
            "category",
            "confidence",
            "needs_human_review",
        ]
        st.dataframe([{k: row.get(k, "") for k in preview_cols} for row in selected_rows], use_container_width=True, hide_index=True)

        if selected_rows:
            options = [f"{row['finding_id']} | {row['title']}" for row in selected_rows]
            choice = st.selectbox("Open Finding Details", options=options)
            selected_id = choice.split(" | ")[0]
            finding = next((item for item in selected_rows if item["finding_id"] == selected_id), selected_rows[0])

            st.markdown(_badge(finding["severity"]), unsafe_allow_html=True)
            st.markdown(f"### {finding['title']}")
            d1, d2 = st.columns(2)
            d1.write(f"**Agent**: {finding['agent_id']}")
            d1.write(f"**Category**: {finding['category']}")
            d1.write(f"**Confidence**: {finding['confidence']}")
            d2.write(f"**Asset**: {finding['asset_display']}")
            d2.write(f"**Endpoint**: {finding['endpoint_display']}")
            d2.write(f"**Human Review**: {finding['needs_human_review']}")

            st.markdown("**Description**")
            st.write(finding["description"])
            st.markdown("**Remediation**")
            st.write(finding["remediation"])
            st.markdown("**Standards**")
            st.write(finding["standards_mapping"])
            st.markdown("**Evidence**")
            st.write(finding["evidence_refs"])

with tab_vuln:
    st.subheader("Vulnerability Findings")
    if not report:
        st.info("No vulnerability data available. Run analysis from the Control Center first.")
    else:
        # Collect agent results, group by agent
        _vuln_result_map: Dict[str, Dict[str, Any]] = {}
        for _result in report.get("agent_results", []):
            if isinstance(_result, dict) and _result.get("agent_id"):
                _vuln_result_map[_result["agent_id"]] = _result

        # Determine which agents produced findings
        _vuln_agents = [
            aid for aid in AGENT_ORDER
            if aid in _vuln_result_map
            and isinstance(_vuln_result_map[aid].get("findings", []), list)
            and len(_vuln_result_map[aid]["findings"]) > 0
        ]

        if not _vuln_agents:
            st.info("No agents produced vulnerability findings in this run.")
        else:
            # --- Overview metrics ---
            _all_vuln_findings = []
            for aid in _vuln_agents:
                for f in _vuln_result_map[aid].get("findings", []):
                    if isinstance(f, dict):
                        _all_vuln_findings.append({**f, "_source_agent": aid})

            _sev_counts = {"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0}
            for f in _all_vuln_findings:
                sev = str(f.get("severity", "info")).lower()
                if sev in _sev_counts:
                    _sev_counts[sev] += 1

            mc1, mc2, mc3, mc4, mc5, mc6 = st.columns(6)
            mc1.metric("Total Findings", len(_all_vuln_findings))
            mc2.metric("Critical", _sev_counts["critical"])
            mc3.metric("High", _sev_counts["high"])
            mc4.metric("Medium", _sev_counts["medium"])
            mc5.metric("Low", _sev_counts["low"])
            mc6.metric("Contributing Agents", len(_vuln_agents))

            # Severity distribution bar
            _sev_bar_html = ""
            _sev_colors = {"critical": "#B91C1C", "high": "#EA580C", "medium": "#CA8A04", "low": "#16A34A", "info": "#0284C7"}
            _total_f = max(len(_all_vuln_findings), 1)
            for sev_key in ["critical", "high", "medium", "low", "info"]:
                pct = (_sev_counts[sev_key] / _total_f) * 100
                if pct > 0:
                    _sev_bar_html += (
                        f"<div style='display:inline-block;height:8px;width:{pct}%;background:{_sev_colors[sev_key]};' "
                        f"title='{sev_key.upper()}: {_sev_counts[sev_key]}'></div>"
                    )
            st.markdown(
                f"<div style='border-radius:6px;overflow:hidden;margin:4px 0 12px 0;'>{_sev_bar_html}</div>",
                unsafe_allow_html=True,
            )

            # --- Per-agent sub-tabs ---
            _vuln_tab_labels = [_agent_label(aid) for aid in _vuln_agents]
            _vuln_sub_tabs = st.tabs(_vuln_tab_labels)

            for _vt_idx, _vt_agent_id in enumerate(_vuln_agents):
                with _vuln_sub_tabs[_vt_idx]:
                    _agent_result = _vuln_result_map[_vt_agent_id]
                    _agent_findings = _agent_result.get("findings", [])
                    _agent_outputs = _agent_result.get("outputs", {}) if isinstance(_agent_result.get("outputs", {}), dict) else {}
                    _agent_summary = _agent_outputs.get("summary", {}) if isinstance(_agent_outputs.get("summary", {}), dict) else {}
                    _agent_duration = _duration_seconds(_agent_result.get("started_at"), _agent_result.get("finished_at"))
                    _scan_mode = _agent_outputs.get("scan_mode", "")

                    # Agent header metrics
                    _ah1, _ah2, _ah3, _ah4 = st.columns(4)
                    _ah1.metric("Findings", len(_agent_findings))
                    _ah2.metric("Duration", _duration_label(_agent_duration))
                    if _scan_mode:
                        _ah3.metric("Scan Mode", str(_scan_mode).replace("_", " ").title())
                    else:
                        _ah3.metric("Agent", _vt_agent_id)
                    _content_src = _safe_text(_agent_outputs.get("_content_source", "deterministic")) or "deterministic"
                    _ah4.metric("Content Source", _content_src)

                    # Agent-specific summary info
                    if _agent_summary:
                        _summary_items = []
                        for _sk, _sv in _agent_summary.items():
                            if _sk != "total_findings":
                                _summary_items.append(f"**{_sk.replace('_', ' ').title()}**: {_sv}")
                        if _summary_items:
                            st.caption(" · ".join(_summary_items))

                    # Agent-specific extra outputs (endpoint_inventory, dedup_stats, etc.)
                    _extra_keys = [
                        k for k in sorted(_agent_outputs.keys())
                        if k not in {"summary", "scan_mode", "alerts_count", "targets_scanned",
                                     "_content_source", "llm_generation", "real_scan_findings"}
                    ]
                    if _extra_keys:
                        with st.expander("Agent Output Details", expanded=False):
                            for _ek in _extra_keys:
                                _ev = _agent_outputs[_ek]
                                st.markdown(f"**{_ek.replace('_', ' ').title()}**")
                                if isinstance(_ev, (dict, list)):
                                    st.json(_ev)
                                else:
                                    st.write(_safe_text(_ev))

                    # Severity filter for this agent
                    _agent_sevs = sorted({str(f.get("severity", "info")).lower() for f in _agent_findings if isinstance(f, dict)})
                    _selected_sevs = st.multiselect(
                        "Filter by Severity",
                        options=[s.upper() for s in _agent_sevs],
                        default=[s.upper() for s in _agent_sevs],
                        key=f"vuln_sev_filter_{_vt_agent_id}",
                    )
                    _selected_sevs_lower = {s.lower() for s in _selected_sevs}

                    _filtered = [
                        f for f in _agent_findings
                        if isinstance(f, dict) and str(f.get("severity", "info")).lower() in _selected_sevs_lower
                    ]

                    # Findings table
                    if _filtered:
                        _table_rows = []
                        for _f in _filtered:
                            _table_rows.append({
                                "Severity": str(_f.get("severity", "info")).upper(),
                                "Title": _f.get("title", ""),
                                "Category": _f.get("category", ""),
                                "Confidence": _f.get("confidence", ""),
                                "CWE": _safe_text(_f.get("cwe_ids", [])),
                                "CVE": _safe_text(_f.get("cve_ids", [])),
                                "Endpoint": _resolve_display(_f.get("endpoint_token", ""), id_resolution) or "N/A",
                                "Review": "Yes" if _f.get("needs_human_review") else "No",
                            })
                        st.dataframe(_table_rows, use_container_width=True, hide_index=True)

                        # Detail drill-down
                        _detail_options = [
                            f"{_f.get('finding_id', f'F-{i+1}')} | {_f.get('title', 'Untitled')}"
                            for i, _f in enumerate(_filtered)
                        ]
                        _detail_choice = st.selectbox(
                            "View Finding Details",
                            options=_detail_options,
                            key=f"vuln_detail_{_vt_agent_id}",
                        )
                        _detail_id = _detail_choice.split(" | ")[0]
                        _detail = next(
                            (_f for _f in _filtered if _f.get("finding_id") == _detail_id),
                            _filtered[0],
                        )

                        st.markdown(_badge(str(_detail.get("severity", "info"))), unsafe_allow_html=True)
                        st.markdown(f"### {_detail.get('title', '')}")

                        _d1, _d2 = st.columns(2)
                        with _d1:
                            st.write(f"**Finding ID**: {_detail.get('finding_id', 'N/A')}")
                            st.write(f"**Category**: {_detail.get('category', 'N/A')}")
                            st.write(f"**Confidence**: {_detail.get('confidence', 'N/A')}")
                            st.write(f"**CWE IDs**: {_safe_text(_detail.get('cwe_ids', []))}")
                            st.write(f"**CVE IDs**: {_safe_text(_detail.get('cve_ids', []))}")
                        with _d2:
                            st.write(f"**Asset**: {_resolve_display(_detail.get('asset_token', ''), id_resolution) or 'N/A'}")
                            st.write(f"**Endpoint**: {_resolve_display(_detail.get('endpoint_token', ''), id_resolution) or 'N/A'}")
                            st.write(f"**Human Review Required**: {'Yes' if _detail.get('needs_human_review') else 'No'}")
                            st.write(f"**Standards**: {_safe_text(_detail.get('standards_mapping', []))}")
                            st.write(f"**Evidence**: {_safe_text(_detail.get('evidence_refs', []))}")

                        st.markdown("**Description**")
                        st.info(_safe_text(_detail.get("description", "No description provided.")))
                        st.markdown("**Remediation**")
                        st.success(_safe_text(_detail.get("remediation", "No remediation guidance available.")))
                    else:
                        st.caption("No findings match the selected severity filter.")

with tab_remediation:
    st.subheader("Remediation Board")
    if not report:
        st.info("No remediation data available.")
    else:
        total = len(remediation_rows)
        high_critical = len([r for r in remediation_rows if str(r.get("severity", "")).lower() in {"critical", "high"}])
        c1, c2 = st.columns(2)
        c1.metric("Backlog Items", total)
        c2.metric("High/Critical", high_critical)

        st.dataframe(remediation_rows, use_container_width=True, hide_index=True)

        if remediation_rows:
            rem_keys = [f"{item.get('ticket_key', 'N/A')} | {item.get('title', '')}" for item in remediation_rows]
            rem_choice = st.selectbox("Open Remediation Item", options=rem_keys)
            rem_id = rem_choice.split(" | ")[0]
            rem_item = next(
                (item for item in remediation_rows if str(item.get("ticket_key", "")) == rem_id),
                remediation_rows[0],
            )

            st.markdown(f"### {rem_item.get('title', '')}")
            st.write(f"**Severity**: {str(rem_item.get('severity', '')).upper()}")
            st.write(f"**SLA**: {rem_item.get('sla', 'N/A')}")
            st.write(f"**Owner Role**: {rem_item.get('owner_role', 'N/A')}")
            st.write(f"**Verification**: {rem_item.get('verification', 'N/A')}")
            st.markdown("**Remediation Guidance**")
            st.write(rem_item.get("remediation", ""))

with tab_strategy:
    st.subheader("Strategy Studio")
    if not strategy_doc:
        st.info("Strategy output not available for this run.")
    else:
        overall_risk, overall_score, estimate_report, estimate = _strategy_risk_and_estimation(
            report=report,
            strategy_doc=strategy_doc if isinstance(strategy_doc, dict) else {},
            test_plan_doc=test_plan_doc if isinstance(test_plan_doc, dict) else {},
        )
        strategy_meta = strategy_doc.get("metadata", {})
        strategy_findings = test_plan_doc.get("vulnerability_findings_strategy_driven", []) if test_plan_doc else []
        if not strategy_findings and test_plan_doc:
            strategy_findings = _strategy_findings_rows(test_plan_doc)
        tool_rows = _tool_mapping_rows(strategy_doc)
        threat_rows = test_plan_doc.get("threat_mapping_to_features", []) if test_plan_doc else []
        coverage_rows = strategy_doc.get("coverage_matrix", [])
        phased_rows = strategy_doc.get("phased_strategy", [])
        resource_rows = estimate_report.get("resource_plan", [])
        effort_rows = estimate_report.get("phase_effort_breakdown", [])
        exports = strategy_output.get("exported_reports", {})

        c1, c2, c3, c4 = st.columns(4)
        c1.metric("Overall Risk", overall_risk.upper())
        c2.metric("Risk Score", overall_score)
        c2.markdown(_score_chip(overall_score), unsafe_allow_html=True)
        c3.metric("Effort (days)", estimate.get("total_effort_days", "N/A"))
        c4.metric("Timeline (weeks)", estimate.get("timeline_weeks", "N/A"))
        section_tabs = st.tabs(
            [
                "Overview",
                "Scope & Architecture",
                "Strategy Findings",
                "Threat Mapping",
                "Tool Matrix",
                "Coverage & Lessons",
                "Criteria",
                "Estimation",
                "Generated Files",
            ]
        )

        with section_tabs[0]:
            st.markdown(_score_chip(overall_score), unsafe_allow_html=True)
            strategy_duration_raw = strategy_meta.get("analysis_duration_seconds", "")
            try:
                strategy_duration_text = (
                    f"{float(strategy_duration_raw):.2f} sec"
                    if str(strategy_duration_raw).strip() not in {"", "None"}
                    else _duration_label(_report_duration_seconds(report))
                )
            except (TypeError, ValueError):
                strategy_duration_text = _duration_label(_report_duration_seconds(report))
            overview_rows = [
                {"Field": "Run ID", "Value": report.get("run_id", "")},
                {"Field": "Tenant", "Value": strategy_meta.get("tenant_id", "")},
                {"Field": "Source Type", "Value": strategy_meta.get("source_type", "")},
                {"Field": "Content Source", "Value": strategy_meta.get("content_source", report.get("content_source_mode", "deterministic"))},
                {"Field": "LLM Provider", "Value": strategy_meta.get("llm_provider", report.get("llm_provider", "none"))},
                {"Field": "LLM Model", "Value": strategy_meta.get("llm_model", report.get("llm_model", "") or "N/A")},
                {"Field": "End-to-End Analysis Time", "Value": strategy_duration_text},
                {"Field": "Project", "Value": strategy_meta.get("project", "")},
                {"Field": "Issue", "Value": strategy_meta.get("issue_token", "")},
                {"Field": "Application", "Value": strategy_meta.get("artifact_name", "")},
                {"Field": "Artifact Type", "Value": strategy_meta.get("artifact_type", "")},
                {"Field": "Overall Risk", "Value": f"{overall_risk.upper()} ({overall_score}/100)"},
            ]
            st.dataframe(overview_rows, use_container_width=True, hide_index=True)
            st.markdown("**Section Index**")
            section_index = [
                "Executive Summary",
                "Scope of Security Testing",
                "Architecture & Attack Surface Overview",
                "Vulnerability Findings (Strategy-Driven)",
                "Threat Mapping to Features",
                "Tool Recommendation Matrix",
                "Coverage Matrix",
                "Assumptions, Limitations, Exit & Acceptance Criteria",
                "Detailed Estimation",
            ]
            selected_section = st.selectbox(
                "Open Section Content",
                options=section_index,
                key="strategy_section_index_dropdown",
            )

            if selected_section == "Executive Summary":
                st.markdown(_score_chip(overall_score), unsafe_allow_html=True)
                st.write(
                    "The strategy baseline is generated from masked upstream metadata and prioritized for "
                    "risk-driven testing with measurable security gates."
                )
                st.dataframe(overview_rows, use_container_width=True, hide_index=True)
            elif selected_section == "Scope of Security Testing":
                scope_items = strategy_doc.get("scope_of_testing", [])
                if scope_items:
                    for item in scope_items:
                        st.markdown(f"- {item}")
                else:
                    st.caption("No scope items provided.")
            elif selected_section == "Architecture & Attack Surface Overview":
                st.write(strategy_doc.get("architecture_attack_surface_overview", ""))
            elif selected_section == "Vulnerability Findings (Strategy-Driven)":
                st.dataframe(strategy_findings, use_container_width=True, hide_index=True)
            elif selected_section == "Threat Mapping to Features":
                st.dataframe(threat_rows, use_container_width=True, hide_index=True)
            elif selected_section == "Tool Recommendation Matrix":
                st.dataframe(tool_rows, use_container_width=True, hide_index=True)
            elif selected_section == "Coverage Matrix":
                st.dataframe(coverage_rows, use_container_width=True, hide_index=True)
                st.markdown("**Historical Incident Lessons**")
                for lesson in strategy_doc.get("historical_incident_lessons", []):
                    st.markdown(f"- {lesson}")
            elif selected_section == "Assumptions, Limitations, Exit & Acceptance Criteria":
                col_a, col_b = st.columns(2)
                with col_a:
                    st.markdown("**Assumptions**")
                    for item in strategy_doc.get("assumptions", []):
                        st.markdown(f"- {item}")
                    st.markdown("**Global Exit Criteria**")
                    for item in strategy_doc.get("global_exit_criteria", []):
                        st.markdown(f"- {item}")
                with col_b:
                    st.markdown("**Limitations**")
                    for item in strategy_doc.get("limitations", []):
                        st.markdown(f"- {item}")
                    st.markdown("**Global Acceptance Criteria**")
                    for item in strategy_doc.get("global_acceptance_criteria", []):
                        st.markdown(f"- {item}")
            elif selected_section == "Detailed Estimation":
                estimate_summary_rows = [
                    {"Metric": "Risk Multiplier", "Value": estimate.get("risk_multiplier", "N/A")},
                    {"Metric": "Total Effort (days)", "Value": estimate.get("total_effort_days", "N/A")},
                    {"Metric": "Total Effort (hours)", "Value": estimate.get("total_effort_hours", "N/A")},
                    {"Metric": "Timeline (weeks)", "Value": estimate.get("timeline_weeks", "N/A")},
                    {"Metric": "Confidence", "Value": estimate.get("confidence", "N/A")},
                ]
                st.dataframe(estimate_summary_rows, use_container_width=True, hide_index=True)
                st.markdown("**Phase Effort Breakdown**")
                st.dataframe(effort_rows, use_container_width=True, hide_index=True)
                st.markdown("**Resource Plan**")
                st.dataframe(resource_rows, use_container_width=True, hide_index=True)

        with section_tabs[1]:
            scope_items = strategy_doc.get("scope_of_testing", [])
            if scope_items:
                for item in scope_items:
                    st.markdown(f"- {item}")
            else:
                st.caption("No scope items provided.")
            st.markdown("**Architecture & Attack Surface Overview**")
            st.write(strategy_doc.get("architecture_attack_surface_overview", ""))

        with section_tabs[2]:
            st.dataframe(strategy_findings, use_container_width=True, hide_index=True)
            if strategy_findings:
                options = [
                    f"{item.get('finding_id', item.get('id', 'N/A'))} | {item.get('feature', item.get('title', 'Feature'))}"
                    for item in strategy_findings
                ]
                selected = st.selectbox("Open Strategy Finding", options=options)
                selected_id = selected.split(" | ")[0]
                row = next(
                    (
                        item
                        for item in strategy_findings
                        if str(item.get("finding_id", item.get("id", ""))) == selected_id
                    ),
                    strategy_findings[0],
                )
                severity = str(row.get("severity", "info"))
                st.markdown(_badge(severity), unsafe_allow_html=True)
                st.markdown(f"**Feature**: {row.get('feature', row.get('title', 'N/A'))}")
                st.markdown(f"**Threat Indicator**: {row.get('threat', 'N/A')}")
                st.markdown(f"**Validation Plan**: {row.get('validation_plan', row.get('validation', 'N/A'))}")

        with section_tabs[3]:
            st.dataframe(threat_rows, use_container_width=True, hide_index=True)
            if threat_rows:
                feature_options = [str(item.get("feature", "")) for item in threat_rows]
                chosen_feature = st.selectbox("Open Feature Threat Details", options=feature_options)
                selected = next(
                    (item for item in threat_rows if str(item.get("feature", "")) == chosen_feature),
                    threat_rows[0],
                )
                st.markdown("**Mapped Threats**")
                for threat in selected.get("threats", []):
                    st.markdown(f"- {threat}")

        with section_tabs[4]:
            st.dataframe(tool_rows, use_container_width=True, hide_index=True)
            if tool_rows:
                tool_options = [f"{row['tool']} | {row['category']}" for row in tool_rows]
                tool_pick = st.selectbox("Open Tool Mapping", options=tool_options)
                tool_name = tool_pick.split(" | ")[0]
                selected = next((row for row in tool_rows if row["tool"] == tool_name), tool_rows[0])
                st.markdown(f"**Category**: {selected['category']}")
                st.markdown(f"**License Model**: {selected['license_model']}")
                st.markdown(f"**Related Tasks**: {selected['related_tasks']}")
                st.markdown(f"**Primary Use**: {selected['primary_use']}")
                st.markdown(f"**Rationale**: {selected['rationale']}")

        with section_tabs[5]:
            st.dataframe(coverage_rows, use_container_width=True, hide_index=True)
            st.markdown("**Historical Incident Lessons**")
            for lesson in strategy_doc.get("historical_incident_lessons", []):
                st.markdown(f"- {lesson}")

        with section_tabs[6]:
            c1, c2 = st.columns(2)
            with c1:
                st.markdown("**Assumptions**")
                for item in strategy_doc.get("assumptions", []):
                    st.markdown(f"- {item}")
                st.markdown("**Global Exit Criteria**")
                for item in strategy_doc.get("global_exit_criteria", []):
                    st.markdown(f"- {item}")
            with c2:
                st.markdown("**Limitations**")
                for item in strategy_doc.get("limitations", []):
                    st.markdown(f"- {item}")
                st.markdown("**Global Acceptance Criteria**")
                for item in strategy_doc.get("global_acceptance_criteria", []):
                    st.markdown(f"- {item}")

        with section_tabs[7]:
            estimate_summary_rows = [
                {"Metric": "Risk Multiplier", "Value": estimate.get("risk_multiplier", "N/A")},
                {"Metric": "Total Effort (days)", "Value": estimate.get("total_effort_days", "N/A")},
                {"Metric": "Total Effort (hours)", "Value": estimate.get("total_effort_hours", "N/A")},
                {"Metric": "Timeline (weeks)", "Value": estimate.get("timeline_weeks", "N/A")},
                {"Metric": "Confidence", "Value": estimate.get("confidence", "N/A")},
            ]
            st.dataframe(estimate_summary_rows, use_container_width=True, hide_index=True)
            st.markdown("**Phase Effort Breakdown**")
            st.dataframe(effort_rows, use_container_width=True, hide_index=True)
            st.markdown("**Resource Plan**")
            st.dataframe(resource_rows, use_container_width=True, hide_index=True)

        with section_tabs[8]:
            exports = strategy_output.get("exported_reports", {})
            documents = exports.get("documents", {}) if isinstance(exports.get("documents", {}), dict) else {}
            skipped = exports.get("skipped_exports", [])

            if documents:
                ordered_docs = [(doc_key, doc_info) for doc_key, doc_info in documents.items() if isinstance(doc_info, dict)]
                doc_labels = [str(doc_info.get("label", doc_key)) for doc_key, doc_info in ordered_docs]
                selected_doc_label = st.selectbox(
                    "Document",
                    options=["Select a document"] + doc_labels,
                    key="generated_files_document_dropdown",
                )

                selected_doc_key = ""
                selected_doc_info: Dict[str, Any] = {}
                for doc_key, doc_info in ordered_docs:
                    if str(doc_info.get("label", doc_key)) == selected_doc_label:
                        selected_doc_key = doc_key
                        selected_doc_info = doc_info
                        break

                format_map = (
                    selected_doc_info.get("formats", {})
                    if isinstance(selected_doc_info.get("formats", {}), dict)
                    else {}
                )
                ext_options = sorted(format_map.keys())
                selected_ext = st.selectbox(
                    "Extension",
                    options=["Select an extension"] + [ext.upper() for ext in ext_options],
                    key="generated_files_extension_dropdown",
                )

                selected_ext_key = selected_ext.lower() if selected_ext != "Select an extension" else ""
                selected_file = Path(str(format_map.get(selected_ext_key, ""))) if selected_ext_key else None
                can_download = bool(
                    selected_doc_key
                    and selected_ext_key
                    and selected_file
                    and selected_file.exists()
                )

                button_label = "Download Selected Document" if can_download else "Select document and extension"
                download_data = selected_file.read_bytes() if can_download and selected_file else b""
                download_name = selected_file.name if can_download and selected_file else "strategy_document.txt"
                st.download_button(
                    label=button_label,
                    data=download_data,
                    file_name=download_name,
                    key="generated_files_download_button",
                    disabled=not can_download,
                    type="primary" if can_download else "secondary",
                )
            else:
                created_files = exports.get("created_files", [])
                st.caption("Document index is unavailable for this run. Showing raw file artifacts.")
                for idx, file_path in enumerate(created_files):
                    path = Path(file_path)
                    if path.exists():
                        st.download_button(
                            label=f"Download {path.stem}",
                            data=path.read_bytes(),
                            file_name=path.name,
                            key=f"strategy_download_{idx}",
                        )
            if skipped:
                st.warning(f"Skipped exports: {skipped}")

with tab_downloads:
    st.subheader("Download Center")
    if not report:
        st.info("Run analysis first to enable downloads.")
    else:
        full_json_bytes = json.dumps(report, indent=2).encode("utf-8")
        summary_csv = _to_csv_bytes(summary_rows)
        findings_csv = _to_csv_bytes(findings_rows)
        remediation_csv = _to_csv_bytes(remediation_rows)
        strategy_bundle_doc = dict(strategy_doc) if isinstance(strategy_doc, dict) else {}
        if "risk_assessment" not in strategy_bundle_doc and isinstance(test_plan_doc, dict):
            strategy_bundle_doc["risk_assessment"] = test_plan_doc.get("risk_assessment", {})
            strategy_bundle_doc["threat_mapping_to_features"] = test_plan_doc.get("threat_mapping_to_features", [])

        excel_bytes, excel_err = _to_excel_bytes(summary_rows, findings_rows, remediation_rows, strategy_bundle_doc)
        pdf_bytes, pdf_err = _to_pdf_bytes(report, findings_rows, strategy_bundle_doc)
        docx_bytes, docx_err = _to_docx_bytes(report, findings_rows, strategy_bundle_doc)

        st.download_button(
            "Download Full Report (JSON)",
            data=full_json_bytes,
            file_name="security_full_report.json",
            mime="application/json",
        )
        st.download_button(
            "Download Summary (CSV)",
            data=summary_csv,
            file_name="run_summary.csv",
            mime="text/csv",
        )
        st.download_button(
            "Download Findings (CSV)",
            data=findings_csv,
            file_name="findings.csv",
            mime="text/csv",
        )
        st.download_button(
            "Download Remediation (CSV)",
            data=remediation_csv,
            file_name="remediation.csv",
            mime="text/csv",
        )

        if excel_bytes:
            st.download_button(
                "Download Demo Workbook (Excel)",
                data=excel_bytes,
                file_name="security_demo_bundle.xlsx",
                mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        else:
            st.info(f"Excel export unavailable: {excel_err}")

        if pdf_bytes:
            st.download_button(
                "Download Demo Report (PDF)",
                data=pdf_bytes,
                file_name="security_demo_bundle.pdf",
                mime="application/pdf",
            )
        else:
            st.info(f"PDF export unavailable: {pdf_err}")

        if docx_bytes:
            st.download_button(
                "Download Demo Report (Word)",
                data=docx_bytes,
                file_name="security_demo_bundle.docx",
                mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        else:
            st.info(f"Word export unavailable: {docx_err}")

with tab_source:
    st.subheader("Source Trace")
    st.write(
        {
            "source_mode": st.session_state.last_source_mode,
            "content_source_mode": report.get("content_source_mode", "deterministic") if report else "deterministic",
            "llm_provider": report.get("llm_provider", "none") if report else "none",
            "llm_model": report.get("llm_model", "") if report else "",
            "started_at": report.get("started_at", "") if report else "",
            "finished_at": report.get("finished_at", "") if report else "",
            "duration_seconds": report.get("duration_seconds", "") if report else "",
        }
    )
    if st.session_state.last_source_payload is None:
        st.info("No source payload captured yet.")
    else:
        st.json(st.session_state.last_source_payload)

with tab_agents:
    st.subheader("Agent Sections")
    if not report:
        st.info("No run loaded. Execute analysis from the Control Center page.")
    else:
        route_agents = report.get("route_plan", {}).get("selected_agents", [])
        if not route_agents:
            st.info("No agents were selected for this run.")
        else:
            result_map = {
                item.get("agent_id", ""): item
                for item in report.get("agent_results", [])
                if isinstance(item, dict) and item.get("agent_id")
            }
            agent_tabs = st.tabs([_agent_label(agent_id) for agent_id in route_agents])
            for idx, agent_id in enumerate(route_agents):
                with agent_tabs[idx]:
                    result = result_map.get(agent_id)
                    if not result:
                        st.warning("Agent selected but no execution result is available.")
                        continue

                    outputs = result.get("outputs", {}) if isinstance(result.get("outputs", {}), dict) else {}
                    findings = result.get("findings", []) if isinstance(result.get("findings", []), list) else []
                    llm_generation = outputs.get("llm_generation", {}) if isinstance(outputs.get("llm_generation", {}), dict) else {}
                    duration = _duration_seconds(result.get("started_at"), result.get("finished_at"))

                    m1, m2, m3, m4 = st.columns(4)
                    m1.metric("Agent ID", agent_id)
                    m2.metric("Findings", len(findings))
                    m3.metric("Content Source", _safe_text(outputs.get("_content_source", "deterministic")) or "deterministic")
                    m4.metric("Duration", _duration_label(duration))
                    st.caption(
                        f"LLM Provider: {_safe_text(llm_generation.get('provider', '')) or report.get('llm_provider', 'none')} | "
                        f"Model: {_safe_text(llm_generation.get('model', '')) or report.get('llm_model', '') or 'N/A'}"
                    )

                    if findings:
                        finding_rows = []
                        for finding in findings:
                            if not isinstance(finding, dict):
                                continue
                            finding_rows.append(
                                {
                                    "severity": str(finding.get("severity", "info")).upper(),
                                    "title": finding.get("title", ""),
                                    "category": finding.get("category", ""),
                                    "confidence": finding.get("confidence", ""),
                                    "asset": _resolve_display(finding.get("asset_token", ""), id_resolution) or "N/A",
                                    "endpoint": _resolve_display(finding.get("endpoint_token", ""), id_resolution) or "N/A",
                                }
                            )
                        st.markdown("#### Findings Produced")
                        st.dataframe(finding_rows, use_container_width=True, hide_index=True)
                    else:
                        st.markdown("#### Findings Produced")
                        st.caption("No findings produced by this agent.")

                    content_keys = [key for key in sorted(outputs.keys()) if not key.startswith("_")]
                    if content_keys:
                        st.markdown("#### Output Sections")
                        for key in content_keys:
                            with st.expander(key, expanded=False):
                                value = outputs.get(key)
                                if isinstance(value, dict):
                                    st.json(value)
                                elif isinstance(value, list):
                                    st.write(value)
                                else:
                                    st.write(_safe_text(value))
                    else:
                        st.markdown("#### Output Sections")
                        st.caption("No structured output sections were produced.")

st.markdown("---")
with st.expander("Prompt Registry (for technical review)", expanded=False):
    st.subheader("Global System Prompt")
    st.code(GLOBAL_SYSTEM_PROMPT)
    st.subheader("Agent Prompts")
    for agent_id, prompt in AGENT_PROMPTS.items():
        with st.expander(agent_id):
            st.code(prompt)
