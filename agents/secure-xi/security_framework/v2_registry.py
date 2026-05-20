"""
security_framework/v2_registry.py
-----------------------------------
ExtendedAgentRegistry — adds the three V2.0 concrete agents to the
standard SecureXi AgentRegistry without modifying any existing agent files.

New agents registered:
  v2_dast_fuzzing  → V2DastFuzzingAgent
  v2_sca_cve       → V2ScaCveAgent
  v2_cicd_gate     → V2CicdGateAgent
"""

from __future__ import annotations

from security_framework.agent_registry import AgentRegistry
from security_framework.agents.v2_dast_fuzzing_agent import V2DastFuzzingAgent
from security_framework.agents.v2_sca_cve_agent import V2ScaCveAgent
from security_framework.agents.v2_cicd_gate_agent import V2CicdGateAgent
from security_framework.llm import LlmClient


class ExtendedAgentRegistry(AgentRegistry):
    """
    Superset of AgentRegistry that includes the V2.0 concrete security agents.

    All 14 original SecureXi agents remain registered and unchanged.
    Three additional agents are added under new agent IDs:

      v2_dast_fuzzing  — OWASP API Top 10 (2023) rule-based DAST fuzzer
      v2_sca_cve       — Software Composition Analysis / CVE scanner
      v2_cicd_gate     — Enrichment, LLM reasoning & CI/CD gate enforcement
    """

    def __init__(self, llm_client: LlmClient | None = None) -> None:
        super().__init__(llm_client=llm_client)
        # V2 agents are deterministic — they accept an llm_client but don't require one
        self._agents["v2_dast_fuzzing"] = V2DastFuzzingAgent(llm_client=llm_client)
        self._agents["v2_sca_cve"] = V2ScaCveAgent(llm_client=llm_client)
        self._agents["v2_cicd_gate"] = V2CicdGateAgent(llm_client=llm_client)
