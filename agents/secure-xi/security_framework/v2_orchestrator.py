"""
security_framework/v2_orchestrator.py
---------------------------------------
V2SecurityOrchestrator — extends SecurityOrchestrator with:

  1. ExtendedAgentRegistry (adds v2_dast_fuzzing, v2_sca_cve, v2_cicd_gate).
  2. Structured V2 input injection: when the payload contains a structured
     ``api_inventory`` (list of dicts) and/or ``dependencies`` (list of dicts),
     these are stored as extra fields on SecurityMetadata so the V2 adapter
     agents can access them directly.
  3. Extended ``_apply_selected_agents`` that uses V2_AGENT_ORDER (a superset
     of the original AGENT_ORDER) and enforces V2 dependency ordering.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from security_framework.constants import AGENT_ORDER
from security_framework.llm import LlmClient
from security_framework.orchestrator import SecurityOrchestrator
from security_framework.schemas import SecurityMetadata
from security_framework.v2_constants import V2_AGENT_DEPENDENCIES, V2_AGENT_ORDER
from security_framework.v2_registry import ExtendedAgentRegistry


class V2SecurityOrchestrator(SecurityOrchestrator):
    """
    Extended orchestrator that runs both the original SecureXi agent pipeline
    and the three V2.0 concrete security agents.

    Usage::

        orchestrator = V2SecurityOrchestrator()
        report = orchestrator.run(payload, selected_agents=V2_AGENT_ORDER)
    """

    def __init__(
        self,
        llm_client: LlmClient | None = None,
        **kwargs: Any,
    ) -> None:
        # Initialise the parent but immediately replace the registry with the
        # extended version that includes V2 agents.
        super().__init__(llm_client=llm_client, **kwargs)
        self.registry = ExtendedAgentRegistry(llm_client=self.llm_client)

    # ------------------------------------------------------------------
    # Input normalisation — inject V2-specific structured data
    # ------------------------------------------------------------------

    def normalize_input(
        self,
        payload: Dict[str, Any],
        tenant_id: str = "TENANT_DEFAULT",
    ) -> SecurityMetadata:
        """
        Normalise payload via the standard SecureXi normaliser, then inject
        V2-specific structured fields (v2_api_inventory, v2_dependencies)
        as Pydantic extras so the adapter agents can access them directly.
        """
        metadata = super().normalize_input(payload, tenant_id)

        # Inject structured api_inventory if it contains dicts (not strings)
        raw_inventory = payload.get("api_inventory", [])
        if (
            raw_inventory
            and isinstance(raw_inventory, list)
            and isinstance(raw_inventory[0], dict)
        ):
            if metadata.__pydantic_extra__ is None:
                object.__setattr__(metadata, "__pydantic_extra__", {})
            metadata.__pydantic_extra__["v2_api_inventory"] = raw_inventory

        # Inject structured dependencies if versioned packages are provided
        raw_deps = payload.get("dependencies", [])
        if (
            raw_deps
            and isinstance(raw_deps, list)
            and isinstance(raw_deps[0], dict)
            and raw_deps[0].get("version")
        ):
            if metadata.__pydantic_extra__ is None:
                object.__setattr__(metadata, "__pydantic_extra__", {})
            metadata.__pydantic_extra__["v2_dependencies"] = raw_deps

        return metadata

    # ------------------------------------------------------------------
    # Agent selection — use V2_AGENT_ORDER + enforce V2 dependencies
    # ------------------------------------------------------------------

    def _apply_selected_agents(
        self,
        route_plan: Any,
        selected_agents: Optional[List[str]],
    ) -> Any:
        """
        Like the base implementation but uses V2_AGENT_ORDER (which is a
        superset of AGENT_ORDER) and injects V2 dependency constraints.
        """
        if not selected_agents:
            # Auto-routing: add V2 agents only if the route_plan already contains them
            if len(route_plan.selected_agents) > self.runtime_policy.max_agents_per_run:
                route_plan.selected_agents = route_plan.selected_agents[
                    : self.runtime_policy.max_agents_per_run
                ]
            return route_plan

        selected = set(selected_agents)
        # Order agents according to V2_AGENT_ORDER (preserving original order first)
        selected_ordered = [agent_id for agent_id in V2_AGENT_ORDER if agent_id in selected]

        if not selected_ordered:
            raise ValueError("No valid agents selected for execution.")

        if len(selected_ordered) > self.runtime_policy.max_agents_per_run:
            selected_ordered = selected_ordered[: self.runtime_policy.max_agents_per_run]

        route_plan.selected_agents = selected_ordered

        # Merge existing dependencies with V2-specific ones
        existing_deps = route_plan.dependencies or {}
        filtered_deps: Dict[str, List[str]] = {}
        for agent_id, deps in existing_deps.items():
            if agent_id not in selected:
                continue
            filtered = [dep for dep in deps if dep in selected]
            if filtered:
                filtered_deps[agent_id] = filtered

        # Add V2-specific dependency constraints
        for agent_id, deps in V2_AGENT_DEPENDENCIES.items():
            if agent_id in selected:
                active_deps = [d for d in deps if d in selected]
                if active_deps:
                    filtered_deps[agent_id] = active_deps

        route_plan.dependencies = filtered_deps
        return route_plan
