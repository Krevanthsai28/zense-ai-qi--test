from __future__ import annotations

import os
from typing import Dict, List

from security_framework.constants import AGENT_ORDER
from security_framework.schemas import RoutePlan, SecurityMetadata


def _scan_execution_enabled() -> bool:
    return os.getenv("SCAN_EXECUTION_ENABLED", "false").strip().lower() in {"1", "true", "yes"}


def build_route_plan(metadata: SecurityMetadata, run_id: str) -> RoutePlan:
    selected = set(["asset_discovery", "threat_modeling", "security_strategy", "remediation_dashboarding"])

    has_endpoints = bool(metadata.artifact.endpoint_tokens)
    is_api_like = metadata.artifact.type.value in {"api", "microservice"} or has_endpoints

    # API testing branch
    if is_api_like:
        selected.add("api_vulnerability_testing")

    # CI secure scanning branch
    has_code_signal = any(
        marker in (metadata.story.summary_masked + " " + metadata.story.description_masked).lower()
        for marker in ["build", "release", "deploy", "api", "service", "auth", "feature", "code"]
    )
    if has_code_signal:
        selected.add("sast_dast_orchestration")

    # Supply chain risk branch
    if metadata.tech_context.languages or metadata.tech_context.frameworks or metadata.tech_context.infra:
        selected.add("dependency_cve_analysis")

    # Fuzzing branch
    if metadata.security_context.internet_exposed or metadata.security_context.business_criticality in {"high", "critical"}:
        selected.add("fuzzing_pentest_automation")

    # --- Execution Engine Agents ---
    scan_enabled = _scan_execution_enabled()
    dry_run = os.getenv("SCAN_DRY_RUN", "true").strip().lower() in {"1", "true", "yes"}

    # Recon: always run when endpoints exist or scan mode is active
    if has_endpoints or is_api_like or scan_enabled:
        selected.add("recon")

    # ZAP: run when endpoints exist and scanning is enabled (or dry-run)
    if (has_endpoints or is_api_like) and (scan_enabled or dry_run):
        selected.add("zap_scan")

    # Nuclei: run when endpoints exist and scanning is enabled (or dry-run)
    if (has_endpoints or is_api_like) and (scan_enabled or dry_run):
        selected.add("nuclei_scan")

    # Burp: run when configured or in dry-run mode
    if (has_endpoints or is_api_like) and (scan_enabled or dry_run):
        selected.add("burp_scan")

    # API Fuzz: run for API-like artifacts
    if is_api_like and (scan_enabled or dry_run):
        selected.add("api_fuzz")

    # Findings Analysis: always run when any scan agent is selected
    scan_agents_selected = selected & {"recon", "zap_scan", "nuclei_scan", "burp_scan", "api_fuzz"}
    if scan_agents_selected:
        selected.add("findings_analysis")

    selected_ordered = [agent for agent in AGENT_ORDER if agent in selected]

    dependencies: Dict[str, List[str]] = {
        "threat_modeling": ["asset_discovery"],
        "zap_scan": ["recon"],
        "nuclei_scan": ["recon"],
        "burp_scan": ["recon"],
        "api_fuzz": ["recon"],
        "findings_analysis": list(scan_agents_selected),
        "security_strategy": [
            "asset_discovery",
            "threat_modeling",
            "sast_dast_orchestration",
            "api_vulnerability_testing",
            "fuzzing_pentest_automation",
            "dependency_cve_analysis",
            "findings_analysis",
        ],
        "remediation_dashboarding": [
            "asset_discovery",
            "threat_modeling",
            "sast_dast_orchestration",
            "api_vulnerability_testing",
            "fuzzing_pentest_automation",
            "dependency_cve_analysis",
            "findings_analysis",
            "security_strategy",
        ],
    }

    review_gates: List[str] = []
    if metadata.security_context.internet_exposed:
        review_gates.append("block_release_on_unresolved_high_critical")
    if metadata.security_context.data_classification in {"confidential", "restricted"}:
        review_gates.append("mandatory_human_review_for_auth_and_data_controls")

    return RoutePlan(
        run_id=run_id,
        selected_agents=selected_ordered,
        dependencies=dependencies,
        sla_target_hours=24,
        review_gates=review_gates,
    )
