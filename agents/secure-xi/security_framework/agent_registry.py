from __future__ import annotations

from typing import Dict

from security_framework.agents import (
    AnalysisAgent,
    ApiFuzzAgent,
    SsoPlanningAgent,
    SsoVulnScanAgent,
    SsoAuthExecutorAgent,
    AuthenticatedApiTestingAgent,
    ApiVulnerabilityTestingAgent,
    AssetDiscoveryAgent,
    BurpScanAgent,
    DependencyCveAnalysisAgent,
    FuzzingPentestAutomationAgent,
    NucleiScanAgent,
    ReconAgent,
    RemediationDashboardingAgent,
    SecurityStrategyAgent,
    SastDastOrchestrationAgent,
    ThreatModelingAgent,
    ZapScanAgent,
)
from security_framework.agents.base import SecurityAgent
from security_framework.llm import LlmClient


class AgentRegistry:
    def __init__(self, llm_client: LlmClient | None = None) -> None:
        self._agents: Dict[str, SecurityAgent] = {
            "asset_discovery": AssetDiscoveryAgent(llm_client=llm_client),
            "threat_modeling": ThreatModelingAgent(llm_client=llm_client),
            "sast_dast_orchestration": SastDastOrchestrationAgent(llm_client=llm_client),
            "api_vulnerability_testing": ApiVulnerabilityTestingAgent(llm_client=llm_client),
            "fuzzing_pentest_automation": FuzzingPentestAutomationAgent(llm_client=llm_client),
            "dependency_cve_analysis": DependencyCveAnalysisAgent(llm_client=llm_client),
            "recon": ReconAgent(llm_client=llm_client),
            "sso_auth_executor": SsoAuthExecutorAgent(llm_client=llm_client),
            "authenticated_api_testing": AuthenticatedApiTestingAgent(llm_client=llm_client),
            "zap_scan": ZapScanAgent(llm_client=llm_client),
            "nuclei_scan": NucleiScanAgent(llm_client=llm_client),
            "burp_scan": BurpScanAgent(llm_client=llm_client),
            "api_fuzz": ApiFuzzAgent(llm_client=llm_client),
            "findings_analysis": AnalysisAgent(llm_client=llm_client),
            "security_strategy": SecurityStrategyAgent(llm_client=llm_client),
            "remediation_dashboarding": RemediationDashboardingAgent(llm_client=llm_client),
            "sso_planning": SsoPlanningAgent(llm_client=llm_client),
            "sso_vuln_scan": SsoVulnScanAgent(llm_client=llm_client),
        }

    def get(self, agent_id: str) -> SecurityAgent:
        if agent_id not in self._agents:
            raise KeyError(f"Agent not found: {agent_id}")
        return self._agents[agent_id]

    def list_agents(self) -> Dict[str, SecurityAgent]:
        return dict(self._agents)
