"""
security_framework/v2_constants.py
------------------------------------
Extended agent order and labels that include the three V2.0 concrete agents.

V2_AGENT_ORDER preserves the original AGENT_ORDER and appends the V2 agents
at the end (after the existing pipeline). V2CicdGateAgent has explicit
dependencies on v2_dast_fuzzing and v2_sca_cve — enforced by V2SecurityOrchestrator.
"""

from __future__ import annotations

from typing import Dict, List

from security_framework.constants import AGENT_ORDER

# Extended pipeline: original agents + V2 concrete testing agents
V2_AGENT_ORDER: List[str] = AGENT_ORDER + [
    "v2_dast_fuzzing",   # V2 DAST FuzzingAgent — API endpoint fuzzing
    "v2_sca_cve",        # V2 CVEAgent — dependency vulnerability scanning
    "v2_cicd_gate",      # V2 RemediationAgent + CI/CD gate (runs after both above)
]

# Human-readable labels for the Streamlit UI
V2_AGENT_LABELS: Dict[str, str] = {
    "v2_dast_fuzzing": "V2 DAST Fuzzing – OWASP API Top 10 (2023) Checks",
    "v2_sca_cve": "V2 SCA / CVE Analysis – Dependency Vulnerability Scanning",
    "v2_cicd_gate": "V2 CI/CD Security Gate – Enrichment & Gate Enforcement",
}

# Agents that should run only when the V2 concrete pipeline is active
V2_ONLY_AGENTS: List[str] = ["v2_dast_fuzzing", "v2_sca_cve", "v2_cicd_gate"]

# Dependency graph for V2 agents (augments existing route-plan dependencies)
V2_AGENT_DEPENDENCIES: Dict[str, List[str]] = {
    "v2_cicd_gate": ["v2_dast_fuzzing", "v2_sca_cve"],
}
