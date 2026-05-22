from __future__ import annotations

from typing import Dict, List

from security_framework.constants import AGENT_ORDER
from security_framework.schemas import RoutePlan, SecurityMetadata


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

    selected_ordered = [agent for agent in AGENT_ORDER if agent in selected]

    dependencies: Dict[str, List[str]] = {
        "threat_modeling": ["asset_discovery"],
        "security_strategy": [
            "asset_discovery",
            "threat_modeling",
            "sast_dast_orchestration",
            "api_vulnerability_testing",
            "fuzzing_pentest_automation",
            "dependency_cve_analysis",
        ],
        "remediation_dashboarding": [
            "asset_discovery",
            "threat_modeling",
            "sast_dast_orchestration",
            "api_vulnerability_testing",
            "fuzzing_pentest_automation",
            "dependency_cve_analysis",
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
