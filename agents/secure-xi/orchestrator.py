from __future__ import annotations

from typing import Any, Callable, Dict, Optional, List

from security_framework.llm import LlmClient, LlmConfig
from security_framework.orchestrator import SecurityOrchestrator

ProgressCallback = Callable[[Dict[str, Any]], None]


def run_security_pipeline(
    payload: Dict[str, Any],
    tenant_id: str = "TENANT_DEFAULT",
    llm_config: Optional[LlmConfig] = None,
    selected_agents: Optional[List[str]] = None,
    progress_callback: Optional[ProgressCallback] = None,
) -> Dict[str, Any]:
    """Backwards-compatible wrapper used by the Streamlit app."""
    llm_client = LlmClient(llm_config) if llm_config else None
    orchestrator = SecurityOrchestrator(llm_client=llm_client)
    report = orchestrator.run(
        payload,
        tenant_id=tenant_id,
        selected_agents=selected_agents,
        progress_callback=progress_callback,
    )
    return report.model_dump(mode="json")


def get_orchestrator(llm_client: Optional[LlmClient] = None) -> SecurityOrchestrator:
    return SecurityOrchestrator(llm_client=llm_client)
