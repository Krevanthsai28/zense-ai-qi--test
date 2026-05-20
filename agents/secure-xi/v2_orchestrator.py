"""
v2_orchestrator.py
-------------------
Top-level public API for running the extended SecureXi + V2.0 pipeline.

This module mirrors the interface of orchestrator.py but uses the
V2SecurityOrchestrator (ExtendedAgentRegistry + V2 input injection) so
that all three V2 concrete agents are available in addition to the
14 original SecureXi agents.

Quick-start
-----------
Run the full extended pipeline (all original + V2 agents auto-selected)::

    from v2_orchestrator import run_extended_pipeline
    report = run_extended_pipeline(payload)

Run only the V2 concrete agents::

    from v2_orchestrator import run_v2_only_pipeline
    report = run_v2_only_pipeline(payload)

Run a custom mix of agents::

    from v2_orchestrator import get_v2_orchestrator
    from security_framework.v2_constants import V2_AGENT_ORDER
    orch = get_v2_orchestrator()
    report = orch.run(payload, selected_agents=["v2_dast_fuzzing", "v2_sca_cve", "v2_cicd_gate"])

Payload for V2 concrete agents
-------------------------------
The payload should include:

    {
        "application_name": "PaymentService",
        "api_inventory": [
            {"method": "GET", "path": "/api/v1/orders/{id}", "auth_required": true, "parameters": ["id"]},
            {"method": "POST", "path": "/api/v1/auth/login", "auth_required": false, "parameters": ["username", "password"]}
        ],
        "dependencies": [
            {"name": "flask", "version": "2.1.0", "ecosystem": "pip"},
            {"name": "requests", "version": "2.28.0", "ecosystem": "pip"}
        ]
    }

Standard SecureXi fields (source_type, tech_stack, security_context, etc.)
are also accepted and are processed as usual by the SecureXi normaliser.
"""

from __future__ import annotations

from typing import Any, Callable, Dict, List

from security_framework.llm import LlmClient, LlmConfig
from security_framework.v2_constants import V2_AGENT_ORDER, V2_ONLY_AGENTS
from security_framework.v2_orchestrator import V2SecurityOrchestrator

ProgressCallback = Callable[[Dict[str, Any]], None]


# ---------------------------------------------------------------------------
# Public helpers
# ---------------------------------------------------------------------------

def get_v2_orchestrator(llm_config: LlmConfig | None = None) -> V2SecurityOrchestrator:
    """Return a configured V2SecurityOrchestrator instance."""
    llm_client = LlmClient(llm_config) if llm_config else None
    return V2SecurityOrchestrator(llm_client=llm_client)


def run_extended_pipeline(
    payload: Dict[str, Any],
    tenant_id: str = "TENANT_DEFAULT",
    llm_config: LlmConfig | None = None,
    selected_agents: List[str] | None = None,
    progress_callback: ProgressCallback | None = None,
) -> Dict[str, Any]:
    """
    Run the complete extended pipeline — all original SecureXi agents PLUS
    the three V2.0 concrete agents (DAST fuzzing, SCA/CVE, CI/CD gate).

    Args:
        payload:          Input dict (see module docstring for expected shape).
        tenant_id:        Tenant identifier for correlation and reports.
        llm_config:       Optional LLM configuration. When omitted the pipeline
                          runs in deterministic mode (no API keys required).
        selected_agents:  Optional explicit list of agent IDs to run. When None,
                          all agents appropriate for the payload are auto-selected.
        progress_callback: Optional callback receiving progress event dicts.

    Returns:
        PipelineReport as a plain dict (model_dump).
    """
    orchestrator = get_v2_orchestrator(llm_config)
    report = orchestrator.run(
        payload,
        tenant_id=tenant_id,
        selected_agents=selected_agents or V2_AGENT_ORDER,
        progress_callback=progress_callback,
    )
    return report.model_dump(mode="json")


def run_v2_only_pipeline(
    payload: Dict[str, Any],
    tenant_id: str = "TENANT_DEFAULT",
    llm_config: LlmConfig | None = None,
    progress_callback: ProgressCallback | None = None,
) -> Dict[str, Any]:
    """
    Run ONLY the three V2 concrete agents (skipping the original SecureXi agents).

    Useful for standalone API security testing without the full LLM-augmented
    strategy pipeline. The payload must contain ``api_inventory`` and/or
    ``dependencies`` for meaningful results.

    Args:
        payload:          Input dict with ``api_inventory`` and ``dependencies``.
        tenant_id:        Tenant identifier.
        llm_config:       Optional LLM configuration.
        progress_callback: Optional progress callback.

    Returns:
        PipelineReport as a plain dict.
    """
    orchestrator = get_v2_orchestrator(llm_config)
    report = orchestrator.run(
        payload,
        tenant_id=tenant_id,
        selected_agents=V2_ONLY_AGENTS,
        progress_callback=progress_callback,
    )
    return report.model_dump(mode="json")
