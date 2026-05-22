from __future__ import annotations

import hashlib
import os
import random
from copy import deepcopy
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from datetime import datetime, timezone
from time import sleep
from typing import Any, Callable, Dict, List

from security_framework.agent_registry import AgentRegistry
from security_framework.connectors import UpstreamNormalizer
from security_framework.constants import AGENT_ORDER
from security_framework.internal_logging import (
    get_logger,
    log_event,
    set_correlation_id,
    trace_event,
)
from security_framework.llm import LlmClient
from security_framework.observability.metrics import MetricsRegistry
from security_framework.observability.siem import SiemForwarder
from security_framework.risk_engine import correlate_risk
from security_framework.routing import build_route_plan
from security_framework.schemas import (
    AgentExecutionRequest,
    AgentExecutionResult,
    Finding,
    PipelineReport,
    SecurityMetadata,
    Severity,
)
from security_framework.strategy_reporting import export_strategy_reports
from security_framework.agent_reporting import export_all_agent_reports


LOGGER = get_logger(__name__)
ProgressCallback = Callable[[Dict[str, Any]], None]


@dataclass
class _AgentReportBundle:
    """Lightweight bundle passed to export_all_agent_reports."""
    run_id: str
    metadata: Any
    run_status: str
    total_findings: int
    findings_by_severity: Dict[str, int]
    failed_agents: List[str]
    duration_seconds: float
    started_at: Any
    finished_at: Any
    llm_provider: str
    llm_model: str
    agent_results: List[Any]
    remediation_backlog: List[Any]


@dataclass
class OrchestratorRuntimePolicy:
    continue_on_agent_error: bool = True
    max_agent_retries: int = 1
    agent_retry_backoff_seconds: float = 1.0
    max_agents_per_run: int = 12


class SecurityOrchestrator:
    def __init__(
        self,
        normalizer: UpstreamNormalizer | None = None,
        registry: AgentRegistry | None = None,
        llm_client: LlmClient | None = None,
    ) -> None:
        self.normalizer = normalizer or UpstreamNormalizer()
        self.llm_client = llm_client or LlmClient.from_env()
        self.registry = registry or AgentRegistry(llm_client=self.llm_client)
        self.runtime_policy = self._load_runtime_policy()

    def _new_run_id(self, tenant_id: str) -> str:
        digest = hashlib.sha256(
            f"{tenant_id}:{datetime.now(timezone.utc).isoformat()}".encode("utf-8")
        ).hexdigest()[:10]
        return f"RUN_{digest.upper()}"

    def normalize_input(self, payload: Dict[str, Any], tenant_id: str = "TENANT_DEFAULT") -> SecurityMetadata:
        # If payload is already close to canonical schema, normalization still enforces defaults and masking.
        return self.normalizer.normalize(payload, tenant_id=tenant_id)

    def _bool_env(self, key: str, default: bool) -> bool:
        raw = os.getenv(key, str(int(default))).strip().lower()
        if raw in {"1", "true", "yes", "on"}:
            return True
        if raw in {"0", "false", "no", "off"}:
            return False
        return default

    def _int_env(self, key: str, default: int, minimum: int, maximum: int) -> int:
        raw = os.getenv(key, str(default)).strip()
        try:
            value = int(float(raw))
        except ValueError:
            value = default
        return max(minimum, min(maximum, value))

    def _float_env(self, key: str, default: float, minimum: float, maximum: float) -> float:
        raw = os.getenv(key, str(default)).strip()
        try:
            value = float(raw)
        except ValueError:
            value = default
        return max(minimum, min(maximum, value))

    def _load_runtime_policy(self) -> OrchestratorRuntimePolicy:
        return OrchestratorRuntimePolicy(
            continue_on_agent_error=self._bool_env("ORCH_CONTINUE_ON_AGENT_ERROR", True),
            max_agent_retries=self._int_env("ORCH_MAX_AGENT_RETRIES", 1, 0, 6),
            agent_retry_backoff_seconds=self._float_env("ORCH_AGENT_RETRY_BACKOFF_SECONDS", 1.0, 0.1, 60.0),
            max_agents_per_run=self._int_env("ORCH_MAX_AGENTS_PER_RUN", len(AGENT_ORDER), 1, 64),
        )

    def _emit_progress(
        self,
        *,
        execution_events: List[Dict[str, Any]],
        progress_callback: ProgressCallback | None,
        event: Dict[str, Any],
    ) -> None:
        payload = dict(event)
        payload.setdefault("timestamp_utc", datetime.now(timezone.utc).isoformat())
        execution_events.append(payload)
        trace_event("orchestrator_progress", payload)
        if progress_callback is not None:
            try:
                progress_callback(dict(payload))
            except Exception as exc:  # noqa: BLE001
                log_event(
                    LOGGER,
                    "orchestrator_progress_callback_failed",
                    error=str(exc),
                    stage=payload.get("stage", ""),
                )

    def _agent_throttle_seconds(self, *, llm_mode: str, llm_provider: str, llm_model: str) -> float:
        explicit = os.getenv("LLM_AGENT_THROTTLE_SECONDS", "").strip()
        if explicit:
            try:
                return max(0.0, float(explicit))
            except ValueError:
                pass

        if llm_mode != "llm_only":
            return 0.0

        provider_defaults = {
            "groq": 1.5,
            "anthropic": 1.0,
            "gemini": 0.9,
            "openai": 0.8,
            "openai_compatible": 0.6,
            "copilot_cli": 0.0,
            "ollama_cli": 0.0,
        }
        base = provider_defaults.get(llm_provider, 0.7)
        model = (llm_model or "").lower()

        if any(marker in model for marker in ["120b", "70b", "opus", "pro"]):
            base += 0.6
        if any(marker in model for marker in ["8b", "mini", "haiku", "flash", "lite", "instant"]):
            base = max(0.2, base - 0.5)

        return round(max(0.0, base), 2)

    def _agent_throttle_wait(self, base_seconds: float, *, agent_id: str, llm_provider: str, llm_model: str) -> None:
        if base_seconds <= 0:
            return
        jitter = 0.0
        try:
            jitter_max = max(0.0, float(os.getenv("LLM_THROTTLE_JITTER_SECONDS", "0.25")))
            jitter = random.uniform(0.0, jitter_max)
        except ValueError:
            jitter = random.uniform(0.0, 0.25)
        wait_seconds = round(base_seconds + jitter, 3)
        log_event(
            LOGGER,
            "agent_throttle_wait",
            agent_id=agent_id,
            llm_provider=llm_provider,
            llm_model=llm_model,
            wait_seconds=wait_seconds,
        )
        sleep(wait_seconds)

    def _apply_selected_agents(self, route_plan: Any, selected_agents: List[str] | None) -> Any:
        if not selected_agents:
            if len(route_plan.selected_agents) > self.runtime_policy.max_agents_per_run:
                route_plan.selected_agents = route_plan.selected_agents[: self.runtime_policy.max_agents_per_run]
            return route_plan
        selected = set(selected_agents)
        selected_ordered = [agent_id for agent_id in AGENT_ORDER if agent_id in selected]
        if not selected_ordered:
            raise ValueError("No valid agents selected for execution.")
        if len(selected_ordered) > self.runtime_policy.max_agents_per_run:
            selected_ordered = selected_ordered[: self.runtime_policy.max_agents_per_run]
        route_plan.selected_agents = selected_ordered
        filtered_dependencies: Dict[str, List[str]] = {}
        for agent_id, deps in route_plan.dependencies.items():
            if agent_id not in selected:
                continue
            filtered = [dep for dep in deps if dep in selected]
            if filtered:
                filtered_dependencies[agent_id] = filtered
        route_plan.dependencies = filtered_dependencies
        return route_plan

    def _refresh_strategy_exports(
        self,
        *,
        all_results: List[AgentExecutionResult],
        run_id: str,
        tenant_id: str,
        llm_provider: str,
        llm_model: str,
        content_source_mode: str,
        analysis_started_at: datetime,
        analysis_finished_at: datetime,
        analysis_duration_seconds: float,
        strategy_report_dir: str,
        run_status: str,
    ) -> None:
        strategy_result = next((item for item in all_results if item.agent_id == "security_strategy"), None)
        if not strategy_result:
            return
        outputs = strategy_result.outputs if isinstance(strategy_result.outputs, dict) else {}
        strategy_doc = outputs.get("security_test_strategy_document")
        test_plan_doc = outputs.get("security_test_plan_document")
        if not isinstance(strategy_doc, dict) or not isinstance(test_plan_doc, dict):
            return

        run_meta = {
            "llm_provider": llm_provider or "none",
            "llm_model": llm_model or "",
            "content_source_mode": content_source_mode,
            "analysis_started_at": analysis_started_at.isoformat(),
            "analysis_finished_at": analysis_finished_at.isoformat(),
            "analysis_duration_seconds": round(max(0.0, analysis_duration_seconds), 2),
            "run_status": run_status,
        }

        for document in (strategy_doc, test_plan_doc):
            metadata = document.get("metadata", {})
            if not isinstance(metadata, dict):
                metadata = {}
                document["metadata"] = metadata
            metadata.update(run_meta)

        try:
            exports = export_strategy_reports(
                strategy_document=strategy_doc,
                test_plan_document=test_plan_doc,
                base_dir=strategy_report_dir,
                run_id=run_id,
                tenant_id=tenant_id,
            )
            outputs["exported_reports"] = exports
        except Exception as exc:  # noqa: BLE001
            export_info = outputs.get("exported_reports", {})
            if not isinstance(export_info, dict):
                export_info = {}
            skipped = export_info.get("skipped_exports", [])
            if not isinstance(skipped, list):
                skipped = []
            skipped.append(
                {
                    "document": "strategy_bundle",
                    "format": "all",
                    "reason": f"post_run_export_refresh_failed: {exc}",
                }
            )
            export_info["skipped_exports"] = skipped
            outputs["exported_reports"] = export_info

    def _error_finding(self, *, run_id: str, agent_id: str, metadata: SecurityMetadata, error_text: str) -> Finding:
        digest = hashlib.sha256(f"{agent_id}:{run_id}:agent_execution_error".encode("utf-8")).hexdigest()[:12]
        return Finding(
            finding_id=f"FDG_{digest.upper()}",
            agent_id=agent_id,
            title=f"Agent execution failed: {agent_id}",
            description=error_text[:800],
            severity=Severity.HIGH,
            confidence=1.0,
            category="agent_execution_failure",
            remediation="Review agent logs, fix the runtime/configuration issue, and rerun affected agents.",
            asset_token=metadata.artifact.name_token,
            endpoint_token=None,
            cwe_ids=[],
            cve_ids=[],
            standards_mapping=["NIST_SSDF_PO.4"],
            evidence_refs=[f"agent_id={agent_id}"],
            needs_human_review=True,
        )

    def _failed_agent_result(
        self,
        *,
        agent_id: str,
        run_id: str,
        metadata: SecurityMetadata,
        started_at: datetime,
        attempts: int,
        error_text: str,
        prompt_used: str,
    ) -> AgentExecutionResult:
        finished = datetime.now(timezone.utc)
        finding = self._error_finding(
            run_id=run_id,
            agent_id=agent_id,
            metadata=metadata,
            error_text=error_text,
        )
        outputs: Dict[str, Any] = {
            "_content_source": "agent_error",
            "error": {
                "type": "agent_execution_failure",
                "message": error_text,
                "attempts": attempts,
            },
            "summary": {
                "total_findings": 1,
                "critical": 0,
                "high": 1,
                "medium": 0,
                "low": 0,
                "overall_risk": "high",
                "needs_human_review": True,
            },
        }
        return AgentExecutionResult(
            agent_id=agent_id,
            run_id=run_id,
            started_at=started_at,
            finished_at=finished,
            status="failed",
            attempts=max(1, attempts),
            error=error_text,
            findings=[finding],
            outputs=outputs,
            prompt_used=prompt_used,
        )

    def _build_policy_context(
        self,
        *,
        route_plan: Any,
        llm_enabled: bool,
        llm_provider: str,
        llm_model: str,
        llm_mode: str,
        llm_requested: bool,
        strategy_report_dir: str,
        pipeline_started_at: datetime,
    ) -> Dict[str, Any]:
        return {
            "review_gates": route_plan.review_gates,
            "llm_enabled": llm_enabled,
            "llm_provider": llm_provider,
            "llm_model": llm_model,
            "llm_mode": llm_mode,
            "llm_strict_mode": llm_requested,
            "strategy_report_dir": strategy_report_dir,
            "analysis_started_at": pipeline_started_at.isoformat(),
            "orchestrator_policy": {
                "continue_on_agent_error": self.runtime_policy.continue_on_agent_error,
                "max_agent_retries": self.runtime_policy.max_agent_retries,
                "agent_retry_backoff_seconds": self.runtime_policy.agent_retry_backoff_seconds,
                "max_agents_per_run": self.runtime_policy.max_agents_per_run,
            },
        }

    def _execute_agent_with_retry(
        self,
        *,
        agent_id: str,
        run_id: str,
        metadata: SecurityMetadata,
        policy_context: Dict[str, Any],
        shared_context: Dict[str, Any],
        execution_events: List[Dict[str, Any]],
        progress_callback: ProgressCallback | None,
        agent_index: int,
        total_agents: int,
    ) -> AgentExecutionResult:
        agent = self.registry.get(agent_id)
        started_at = datetime.now(timezone.utc)
        max_attempts = self.runtime_policy.max_agent_retries + 1
        last_error = ""

        for attempt in range(1, max_attempts + 1):
            self._emit_progress(
                execution_events=execution_events,
                progress_callback=progress_callback,
                event={
                    "stage": "agent_start",
                    "run_id": run_id,
                    "tenant_id": metadata.tenant_id,
                    "agent_id": agent_id,
                    "agent_index": agent_index,
                    "total_agents": total_agents,
                    "attempt": attempt,
                    "message": f"Running {agent_id}",
                },
            )
            log_event(
                LOGGER,
                "agent_run_start",
                run_id=run_id,
                tenant_id=metadata.tenant_id,
                agent_id=agent_id,
                attempt=attempt,
                total_agents=total_agents,
                agent_index=agent_index,
            )

            try:
                result = agent.run(
                    AgentExecutionRequest(
                        agent_id=agent_id,
                        run_id=run_id,
                        metadata=metadata,
                        policy_context=policy_context,
                    ),
                    shared_context=shared_context,
                )
                result.attempts = attempt
                result.status = result.status or "completed"
                if result.status == "failed" and result.error:
                    last_error = result.error

                self._emit_progress(
                    execution_events=execution_events,
                    progress_callback=progress_callback,
                    event={
                        "stage": "agent_complete",
                        "run_id": run_id,
                        "tenant_id": metadata.tenant_id,
                        "agent_id": agent_id,
                        "agent_index": agent_index,
                        "total_agents": total_agents,
                        "attempt": attempt,
                        "status": result.status,
                        "findings": len(result.findings),
                        "message": f"Completed {agent_id}",
                    },
                )
                log_event(
                    LOGGER,
                    "agent_run_complete",
                    run_id=run_id,
                    tenant_id=metadata.tenant_id,
                    agent_id=agent_id,
                    attempt=attempt,
                    status=result.status,
                    findings=len(result.findings),
                )
                return result
            except Exception as exc:  # noqa: BLE001
                last_error = str(exc)
                log_event(
                    LOGGER,
                    "agent_run_error",
                    run_id=run_id,
                    tenant_id=metadata.tenant_id,
                    agent_id=agent_id,
                    attempt=attempt,
                    error=last_error,
                )
                trace_event(
                    "agent_run_error",
                    {
                        "run_id": run_id,
                        "tenant_id": metadata.tenant_id,
                        "agent_id": agent_id,
                        "attempt": attempt,
                        "error": last_error,
                    },
                )
                if attempt < max_attempts:
                    wait_seconds = round(self.runtime_policy.agent_retry_backoff_seconds * (2 ** (attempt - 1)), 3)
                    self._emit_progress(
                        execution_events=execution_events,
                        progress_callback=progress_callback,
                        event={
                            "stage": "agent_retry",
                            "run_id": run_id,
                            "tenant_id": metadata.tenant_id,
                            "agent_id": agent_id,
                            "agent_index": agent_index,
                            "total_agents": total_agents,
                            "attempt": attempt,
                            "retry_in_seconds": wait_seconds,
                            "message": f"Retrying {agent_id} after error",
                        },
                    )
                    sleep(wait_seconds)
                    continue

                if not self.runtime_policy.continue_on_agent_error:
                    raise RuntimeError(f"Agent {agent_id} failed after {max_attempts} attempts: {last_error}") from exc

        failed = self._failed_agent_result(
            agent_id=agent_id,
            run_id=run_id,
            metadata=metadata,
            started_at=started_at,
            attempts=max_attempts,
            error_text=last_error or "Unknown agent execution failure.",
            prompt_used=agent.prompt(),
        )
        self._emit_progress(
            execution_events=execution_events,
            progress_callback=progress_callback,
            event={
                "stage": "agent_failed",
                "run_id": run_id,
                "tenant_id": metadata.tenant_id,
                "agent_id": agent_id,
                "agent_index": agent_index,
                "total_agents": total_agents,
                "attempt": max_attempts,
                "status": "failed",
                "error": failed.error,
                "message": f"{agent_id} failed",
            },
        )
        return failed

    def run(
        self,
        payload: Dict[str, Any],
        tenant_id: str = "TENANT_DEFAULT",
        selected_agents: List[str] | None = None,
        progress_callback: ProgressCallback | None = None,
    ) -> PipelineReport:
        pipeline_started_at = datetime.now(timezone.utc)
        correlation_id = set_correlation_id()
        metadata = self.normalize_input(payload, tenant_id=tenant_id)
        run_id = self._new_run_id(metadata.tenant_id)

        # Extract request-scoped SSO + scan-mode hints from raw payload so they
        # can drive routing and reach the auth/api-testing agents (these fields
        # are stripped during canonical normalization).
        raw_sso_creds: Dict[str, Any] = {}
        raw_scan_mode: Dict[str, Any] = {}
        if isinstance(payload, dict):
            sc = payload.get("sso_credentials") or payload.get("test_credentials")
            if isinstance(sc, dict):
                raw_sso_creds = sc
            sm = payload.get("scan_mode")
            if isinstance(sm, dict):
                raw_scan_mode = sm

        route_plan = build_route_plan(
            metadata,
            run_id,
            sso_credentials=raw_sso_creds,
            scan_mode=raw_scan_mode,
        )
        route_plan = self._apply_selected_agents(route_plan, selected_agents)
        strategy_report_dir = os.getenv("STRATEGY_REPORT_DIR", "reports")
        llm_provider = self.llm_client.config.normalized_provider
        llm_model = self.llm_client.config.model
        llm_requested = llm_provider not in {"none", ""}
        llm_enabled = self.llm_client.is_enabled and llm_requested
        llm_mode = "llm_only" if llm_requested else "deterministic"
        agent_throttle_seconds = self._agent_throttle_seconds(
            llm_mode=llm_mode,
            llm_provider=llm_provider,
            llm_model=llm_model,
        )

        metrics = MetricsRegistry.get()
        siem = SiemForwarder()

        all_results: List[AgentExecutionResult] = []
        all_findings: List[Finding] = []
        shared_context: Dict[str, Any] = {}
        if raw_sso_creds:
            shared_context["sso_credentials"] = raw_sso_creds
        if raw_scan_mode:
            shared_context["scan_mode"] = raw_scan_mode
        failed_agents: List[str] = []
        execution_events: List[Dict[str, Any]] = []
        aborted = False

        log_event(
            LOGGER,
            "pipeline_start",
            run_id=run_id,
            tenant_id=metadata.tenant_id,
            correlation_id=correlation_id,
            selected_agents=route_plan.selected_agents,
            llm_mode=llm_mode,
            llm_provider=llm_provider,
            llm_model=llm_model,
            runtime_policy={
                "continue_on_agent_error": self.runtime_policy.continue_on_agent_error,
                "max_agent_retries": self.runtime_policy.max_agent_retries,
                "agent_retry_backoff_seconds": self.runtime_policy.agent_retry_backoff_seconds,
                "max_agents_per_run": self.runtime_policy.max_agents_per_run,
            },
        )
        self._emit_progress(
            execution_events=execution_events,
            progress_callback=progress_callback,
            event={
                "stage": "run_started",
                "run_id": run_id,
                "tenant_id": metadata.tenant_id,
                "total_agents": len(route_plan.selected_agents),
                "message": "Pipeline run started",
            },
        )

        base_policy_context = self._build_policy_context(
            route_plan=route_plan,
            llm_enabled=llm_enabled,
            llm_provider=llm_provider,
            llm_model=llm_model,
            llm_mode=llm_mode,
            llm_requested=llm_requested,
            strategy_report_dir=strategy_report_dir,
            pipeline_started_at=pipeline_started_at,
        )

        # Separate terminal agents from the execution pool
        terminal_agents = {"remediation_dashboarding"}
        non_terminal_agents = [
            agent_id for agent_id in route_plan.selected_agents if agent_id not in terminal_agents
        ]
        total_agents = len(route_plan.selected_agents)

        # Build dependency graph for determining parallelism
        deps = route_plan.dependencies
        completed_agents: set[str] = set()
        pending = list(non_terminal_agents)
        executed_count = 0

        def _deps_met(agent_id: str) -> bool:
            agent_deps = deps.get(agent_id, [])
            return all(d in completed_agents or d not in set(route_plan.selected_agents) for d in agent_deps)

        while pending and not aborted:
            # Find agents whose dependencies are satisfied
            ready = [a for a in pending if _deps_met(a)]
            if not ready:
                # All remaining agents have unmet deps — shouldn't happen, but avoid infinite loop
                ready = pending[:1]

            if len(ready) == 1 or agent_throttle_seconds > 0:
                # Execute sequentially (LLM throttling or single agent)
                for agent_id in ready:
                    if executed_count > 0 and agent_throttle_seconds > 0:
                        self._agent_throttle_wait(
                            agent_throttle_seconds,
                            agent_id=agent_id,
                            llm_provider=llm_provider,
                            llm_model=llm_model,
                        )
                    agent_context = deepcopy(shared_context)
                    result = self._execute_agent_with_retry(
                        agent_id=agent_id,
                        run_id=run_id,
                        metadata=metadata,
                        policy_context=base_policy_context,
                        shared_context=agent_context,
                        execution_events=execution_events,
                        progress_callback=progress_callback,
                        agent_index=executed_count + 1,
                        total_agents=total_agents,
                    )
                    all_results.append(result)
                    all_findings.extend(result.findings)
                    shared_context[agent_id] = result.outputs
                    completed_agents.add(agent_id)
                    pending.remove(agent_id)
                    if result.status == "failed":
                        failed_agents.append(agent_id)
                        metrics.agent_error_total.inc({"agent": agent_id})
                    executed_count += 1

                    # Record scan duration
                    if result.finished_at and result.started_at:
                        dur = (result.finished_at - result.started_at).total_seconds()
                        metrics.scan_duration_seconds.observe(dur, {"agent": agent_id})

                    # Circuit breaker: abort if >50% of executed agents have failed
                    if executed_count >= 2 and len(failed_agents) / executed_count > 0.5:
                        aborted = True
                        log_event(LOGGER, "circuit_breaker_triggered", run_id=run_id,
                                  failed=len(failed_agents), executed=executed_count)
                        break
            else:
                # Execute ready agents in parallel
                with ThreadPoolExecutor(max_workers=min(len(ready), 4)) as pool:
                    futures = {}
                    for agent_id in ready:
                        agent_context = deepcopy(shared_context)
                        future = pool.submit(
                            self._execute_agent_with_retry,
                            agent_id=agent_id,
                            run_id=run_id,
                            metadata=metadata,
                            policy_context=base_policy_context,
                            shared_context=agent_context,
                            execution_events=execution_events,
                            progress_callback=progress_callback,
                            agent_index=executed_count + 1,
                            total_agents=total_agents,
                        )
                        futures[future] = agent_id

                    for future in as_completed(futures):
                        agent_id = futures[future]
                        result = future.result()
                        all_results.append(result)
                        all_findings.extend(result.findings)
                        shared_context[agent_id] = result.outputs
                        completed_agents.add(agent_id)
                        pending.remove(agent_id)
                        if result.status == "failed":
                            failed_agents.append(agent_id)
                            metrics.agent_error_total.inc({"agent": agent_id})
                        executed_count += 1

                        if result.finished_at and result.started_at:
                            dur = (result.finished_at - result.started_at).total_seconds()
                            metrics.scan_duration_seconds.observe(dur, {"agent": agent_id})

                # Circuit breaker check after parallel batch
                if executed_count >= 2 and len(failed_agents) / executed_count > 0.5:
                    aborted = True
                    log_event(LOGGER, "circuit_breaker_triggered", run_id=run_id,
                              failed=len(failed_agents), executed=executed_count)

        if "remediation_dashboarding" in route_plan.selected_agents and not aborted:
            remediation_agent_id = "remediation_dashboarding"
            if executed_count > 0:
                self._agent_throttle_wait(
                    agent_throttle_seconds,
                    agent_id=remediation_agent_id,
                    llm_provider=llm_provider,
                    llm_model=llm_model,
                )
            shared_context["all_findings"] = all_findings
            remediation_result = self._execute_agent_with_retry(
                agent_id=remediation_agent_id,
                run_id=run_id,
                metadata=metadata,
                policy_context=base_policy_context,
                shared_context=shared_context,
                execution_events=execution_events,
                progress_callback=progress_callback,
                agent_index=executed_count + 1,
                total_agents=total_agents,
            )
            all_results.append(remediation_result)
            all_findings.extend(remediation_result.findings)
            shared_context[remediation_agent_id] = remediation_result.outputs
            if remediation_result.status == "failed":
                failed_agents.append(remediation_agent_id)

        severity_counts = {s.value: 0 for s in Severity}
        for finding in all_findings:
            severity_counts[finding.severity.value] += 1

        correlated = correlate_risk(
            findings=all_findings,
            business_criticality=metadata.security_context.business_criticality,
            internet_exposed=metadata.security_context.internet_exposed,
        )

        remediation_backlog = shared_context.get("remediation_dashboarding", {}).get("remediation_backlog", [])
        pipeline_finished_at = datetime.now(timezone.utc)
        pipeline_duration_seconds = round(
            max(0.0, (pipeline_finished_at - pipeline_started_at).total_seconds()),
            2,
        )

        run_status = "success"
        if aborted:
            run_status = "aborted"
        elif failed_agents:
            if len(failed_agents) >= len(route_plan.selected_agents):
                run_status = "failed"
            else:
                run_status = "partial_success"

        # Record findings metrics
        for finding in all_findings:
            metrics.findings_total.inc({"severity": finding.severity.value, "agent": finding.agent_id})

        self._refresh_strategy_exports(
            all_results=all_results,
            run_id=run_id,
            tenant_id=metadata.tenant_id,
            llm_provider=llm_provider,
            llm_model=llm_model,
            content_source_mode=llm_mode,
            analysis_started_at=pipeline_started_at,
            analysis_finished_at=pipeline_finished_at,
            analysis_duration_seconds=pipeline_duration_seconds,
            strategy_report_dir=strategy_report_dir,
            run_status=run_status,
        )

        try:
            export_all_agent_reports(
                pipeline_report=_AgentReportBundle(
                    run_id=run_id,
                    metadata=metadata,
                    run_status=run_status,
                    total_findings=len(all_findings),
                    findings_by_severity=severity_counts,
                    failed_agents=failed_agents,
                    duration_seconds=pipeline_duration_seconds,
                    started_at=pipeline_started_at,
                    finished_at=pipeline_finished_at,
                    llm_provider=llm_provider,
                    llm_model=llm_model,
                    agent_results=all_results,
                    remediation_backlog=remediation_backlog,
                ),
                base_dir=strategy_report_dir,
            )
        except Exception as _exp:  # noqa: BLE001
            log_event(LOGGER, "agent_report_export_failed", run_id=run_id, error=str(_exp))

        self._emit_progress(
            execution_events=execution_events,
            progress_callback=progress_callback,
            event={
                "stage": "run_completed",
                "run_id": run_id,
                "tenant_id": metadata.tenant_id,
                "total_agents": len(route_plan.selected_agents),
                "failed_agents": failed_agents,
                "run_status": run_status,
                "duration_seconds": pipeline_duration_seconds,
                "message": "Pipeline run completed",
            },
        )
        log_event(
            LOGGER,
            "pipeline_complete",
            run_id=run_id,
            tenant_id=metadata.tenant_id,
            run_status=run_status,
            total_findings=len(all_findings),
            failed_agents=failed_agents,
            duration_seconds=pipeline_duration_seconds,
        )

        # SIEM alert threshold checks
        if siem.enabled:
            siem.check_thresholds(
                total_agents=total_agents,
                failed_agents=len(failed_agents),
                scan_duration_seconds=pipeline_duration_seconds,
                critical_findings=severity_counts.get("CRITICAL", 0),
            )

        return PipelineReport(
            run_id=run_id,
            metadata=metadata,
            route_plan=route_plan,
            agent_results=all_results,
            total_findings=len(all_findings),
            findings_by_severity=severity_counts,
            correlated_risk=correlated,
            remediation_backlog=remediation_backlog,
            content_source_mode=llm_mode,
            llm_provider=llm_provider,
            llm_model=llm_model,
            started_at=pipeline_started_at,
            finished_at=pipeline_finished_at,
            duration_seconds=pipeline_duration_seconds,
            run_status=run_status,
            failed_agents=failed_agents,
            execution_events=execution_events,
        )
