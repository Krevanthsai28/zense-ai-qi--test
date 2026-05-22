from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agent_schemas import (
    load_agent_input_schema,
    load_agent_output_schema,
    load_agent_prompt_output_schema,
    load_agent_validation_rules,
)
from security_framework.agents.base import SecurityAgent
from security_framework.prompts import build_testcase_self_evaluation_guidance
from security_framework.schemas import AgentExecutionRequest, Finding
from security_framework.strategy_reporting import export_strategy_reports


class SecurityStrategyAgent(SecurityAgent):
    agent_id = "security_strategy"

    def input_schema(self) -> Dict[str, Any]:
        return load_agent_input_schema(self.agent_id)

    def prompt_output_schema(self) -> Dict[str, Any]:
        return load_agent_prompt_output_schema(self.agent_id)

    def _schema_bundle(self) -> Dict[str, Any]:
        return load_agent_output_schema(self.agent_id)

    def _validation_rules(self) -> Dict[str, Any]:
        return load_agent_validation_rules(self.agent_id)

    def _doc_control_required(self) -> List[str]:
        rows = self._validation_rules().get("doc_control_required", [])
        return [str(item) for item in rows] if isinstance(rows, list) else []

    def _strategy_toc(self) -> List[str]:
        rows = self._validation_rules().get("strategy_toc", [])
        return [str(item) for item in rows] if isinstance(rows, list) else []

    def _test_plan_toc(self) -> List[str]:
        rows = self._validation_rules().get("test_plan_toc", [])
        return [str(item) for item in rows] if isinstance(rows, list) else []

    def _strategy_required_keys(self) -> List[str]:
        rows = self._validation_rules().get("strategy_required_keys", [])
        return [str(item) for item in rows] if isinstance(rows, list) else []

    def _test_plan_required_keys(self) -> List[str]:
        rows = self._validation_rules().get("test_plan_required_keys", [])
        return [str(item) for item in rows] if isinstance(rows, list) else []

    def _display_context(self, metadata: Any) -> Dict[str, Any]:
        raw_trace = metadata.raw_trace if isinstance(metadata.raw_trace, dict) else {}
        display = raw_trace.get("display", {}) if isinstance(raw_trace, dict) else {}
        source = display.get("source", {}) if isinstance(display.get("source", {}), dict) else {}
        artifact = display.get("artifact", {}) if isinstance(display.get("artifact", {}), dict) else {}
        id_resolution = display.get("id_resolution", {}) if isinstance(display.get("id_resolution", {}), dict) else {}

        return {
            "project": str(source.get("project") or metadata.source.project),
            "issue_key": str(source.get("issue_key") or metadata.source.issue_token),
            "artifact_name": str(artifact.get("name") or metadata.artifact.name_token),
            "artifact_repo": str(artifact.get("repo") or (metadata.artifact.repo_token or "")),
            "services": [str(item) for item in artifact.get("services", [])] if artifact.get("services") else list(metadata.artifact.service_tokens),
            "endpoints": [str(item) for item in artifact.get("endpoints", [])] if artifact.get("endpoints") else list(metadata.artifact.endpoint_tokens),
            "id_resolution": id_resolution,
        }

    def _resolve_display(self, value: str, display_ctx: Dict[str, Any]) -> str:
        id_resolution = display_ctx.get("id_resolution", {})
        if isinstance(id_resolution, dict):
            return str(id_resolution.get(value, value))
        return str(value)

    def _strategy_metadata_base(
        self,
        metadata: Any,
        display_ctx: Dict[str, Any],
        content_source: str,
        run_context: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        policy = run_context if isinstance(run_context, dict) else {}
        payload = {
            "tenant_id": metadata.tenant_id,
            "source_type": metadata.source.type.value,
            "project": display_ctx["project"],
            "issue_token": display_ctx["issue_key"],
            "artifact_name": display_ctx["artifact_name"],
            "artifact_type": metadata.artifact.type.value,
            "project_token": metadata.source.project,
            "issue_token_masked": metadata.source.issue_token,
            "artifact_token": metadata.artifact.name_token,
            "content_source": content_source,
            "llm_provider": str(policy.get("llm_provider", "") or ""),
            "llm_model": str(policy.get("llm_model", "") or ""),
            "content_source_mode": str(policy.get("llm_mode", content_source) or content_source),
        }
        for key in ["analysis_started_at", "analysis_finished_at", "analysis_duration_seconds"]:
            value = policy.get(key)
            if value is not None and value != "":
                payload[key] = value
        return payload

    def _llm_provider(self) -> str:
        if self.llm_client and getattr(self.llm_client, "config", None):
            return str(self.llm_client.config.normalized_provider or "")
        return ""

    def _strategy_llm_token_budget(self) -> Tuple[int, int]:
        provider = self._llm_provider()
        if provider in {"copilot_cli", "ollama_cli"}:
            return 2000, 1200
        if provider == "grok":
            return 2200, 1400
        if provider == "claude":
            return 2400, 1500
        return 2800, 1600

    def _should_retry_with_minimal_prompt(self, error_text: str) -> bool:
        if self._llm_provider() not in {"copilot_cli", "ollama_cli"}:
            return False
        lowered = str(error_text).lower()
        return "timed out" in lowered or "timeout" in lowered or "deadline exceeded" in lowered

    def _clip_text(self, value: Any, max_len: int = 180) -> str:
        text = str(value) if value is not None else ""
        if len(text) <= max_len:
            return text
        return f"{text[: max_len - 3]}..."

    def _clip_text_list(self, values: Any, *, max_items: int, max_len: int = 180) -> List[str]:
        if not isinstance(values, list):
            return []
        return [self._clip_text(item, max_len=max_len) for item in values[:max_items]]

    def _as_dict(self, value: Any) -> Dict[str, Any]:
        return value if isinstance(value, dict) else {}

    def _dict_list(self, value: Any) -> List[Dict[str, Any]]:
        if not isinstance(value, list):
            return []
        return [item for item in value if isinstance(item, dict)]

    def _str_list(self, value: Any) -> List[str]:
        if not isinstance(value, list):
            return []
        rows: List[str] = []
        for item in value:
            text = str(item).strip()
            if text:
                rows.append(text)
        return rows

    def _is_placeholder_text(self, value: Any) -> bool:
        text = str(value).strip().lower()
        return text in {"", "n/a", "na", "none", "null", "unknown", "tbd", "not available"}

    def _is_non_empty_string(self, value: Any) -> bool:
        return isinstance(value, str) and not self._is_placeholder_text(value)

    def _non_empty_str_list(self, value: Any) -> List[str]:
        rows = self._str_list(value)
        return [item for item in rows if not self._is_placeholder_text(item)]

    def _validate_document_control(self, document_control: Any, section_name: str) -> List[str]:
        errors: List[str] = []
        if not isinstance(document_control, dict):
            return [f"{section_name}.document_control must be an object"]
        for key in self._doc_control_required():
            if key not in document_control:
                errors.append(f"{section_name}.document_control.{key} is required")
            elif self._is_placeholder_text(document_control.get(key)):
                errors.append(f"{section_name}.document_control.{key} must be non-empty")
        content_source = str(document_control.get("content_source", "")).strip().lower()
        if content_source != "llm":
            errors.append(f"{section_name}.document_control.content_source must be 'llm'")
        return errors

    def _validate_tool_recommendations(self, recommendations: Any, section_name: str) -> List[str]:
        errors: List[str] = []
        if not isinstance(recommendations, list) or not recommendations:
            return [f"{section_name} must be a non-empty list"]
        for idx, item in enumerate(recommendations, start=1):
            if not isinstance(item, dict):
                errors.append(f"{section_name}[{idx}] must be an object")
                continue
            if not self._is_non_empty_string(item.get("category", "")):
                errors.append(f"{section_name}[{idx}].category must be non-empty")
            related_tasks = self._non_empty_str_list(item.get("related_tasks", []))
            if not related_tasks:
                errors.append(f"{section_name}[{idx}].related_tasks must be non-empty")
            tools = item.get("tools", [])
            if not isinstance(tools, list) or not tools:
                errors.append(f"{section_name}[{idx}].tools must be non-empty")
                continue
            for tool_idx, tool in enumerate(tools, start=1):
                if not isinstance(tool, dict):
                    errors.append(f"{section_name}[{idx}].tools[{tool_idx}] must be an object")
                    continue
                for key in ["name", "license_model", "primary_use"]:
                    if not self._is_non_empty_string(tool.get(key, "")):
                        errors.append(f"{section_name}[{idx}].tools[{tool_idx}].{key} must be non-empty")
            if not self._is_non_empty_string(item.get("rationale", "")):
                errors.append(f"{section_name}[{idx}].rationale must be non-empty")
        return errors

    def _validate_coverage_matrix(self, coverage_matrix: Any, section_name: str) -> List[str]:
        errors: List[str] = []
        if not isinstance(coverage_matrix, list) or not coverage_matrix:
            return [f"{section_name} must be a non-empty list"]
        for idx, row in enumerate(coverage_matrix, start=1):
            if not isinstance(row, dict):
                errors.append(f"{section_name}[{idx}] must be an object")
                continue
            for key in ["area", "technique", "phase", "coverage", "exit_signal"]:
                if not self._is_non_empty_string(row.get(key, "")):
                    errors.append(f"{section_name}[{idx}].{key} must be non-empty")
        return errors

    def _validate_phased_approach(self, phases: Any, section_name: str) -> List[str]:
        errors: List[str] = []
        if not isinstance(phases, list) or not phases:
            return [f"{section_name} must be a non-empty list"]
        for idx, row in enumerate(phases, start=1):
            if not isinstance(row, dict):
                errors.append(f"{section_name}[{idx}] must be an object")
                continue
            for key in ["phase", "name", "objective", "estimated_effort_days"]:
                if self._is_placeholder_text(row.get(key)):
                    errors.append(f"{section_name}[{idx}].{key} must be non-empty")
            for key in ["activities", "entry_criteria", "exit_criteria", "deliverables"]:
                if not self._non_empty_str_list(row.get(key, [])):
                    errors.append(f"{section_name}[{idx}].{key} must be non-empty")
        return errors

    def _validate_roles(self, roles: Any, section_name: str) -> List[str]:
        errors: List[str] = []
        if not isinstance(roles, list) or not roles:
            return [f"{section_name} must be a non-empty list"]
        for idx, row in enumerate(roles, start=1):
            if not isinstance(row, dict):
                errors.append(f"{section_name}[{idx}] must be an object")
                continue
            for key in ["role", "responsibility", "owner"]:
                if not self._is_non_empty_string(row.get(key, "")):
                    errors.append(f"{section_name}[{idx}].{key} must be non-empty")
        return errors

    def _validate_strategy_document(self, document: Any) -> List[str]:
        errors: List[str] = []
        if not isinstance(document, dict):
            return ["security_test_strategy_document must be an object"]

        required_keys = self._strategy_required_keys()
        if not required_keys:
            errors.append("Schema validation config missing strategy_required_keys for security_strategy")
        for key in required_keys:
            if key not in document:
                errors.append(f"security_test_strategy_document.{key} is required")

        errors.extend(self._validate_document_control(document.get("document_control", {}), "security_test_strategy_document"))

        toc = document.get("table_of_contents", [])
        if toc != self._strategy_toc():
            errors.append("security_test_strategy_document.table_of_contents must exactly match required order")

        executive = document.get("executive_summary", {})
        if not isinstance(executive, dict):
            errors.append("security_test_strategy_document.executive_summary must be an object")
        else:
            for key in ["summary_text", "overall_risk", "overall_score", "interpretation"]:
                if self._is_placeholder_text(executive.get(key)):
                    errors.append(f"security_test_strategy_document.executive_summary.{key} must be non-empty")

        if not self._non_empty_str_list(document.get("scope_of_security_testing", [])):
            errors.append("security_test_strategy_document.scope_of_security_testing must be non-empty")

        overview = document.get("architecture_attack_surface_overview", {})
        if not isinstance(overview, dict):
            errors.append("security_test_strategy_document.architecture_attack_surface_overview must be an object")
        else:
            if self._is_placeholder_text(overview.get("description")):
                errors.append("security_test_strategy_document.architecture_attack_surface_overview.description must be non-empty")
            if not self._non_empty_str_list(overview.get("attack_surface", [])):
                errors.append("security_test_strategy_document.architecture_attack_surface_overview.attack_surface must be non-empty")

        errors.extend(self._validate_tool_recommendations(document.get("tool_recommendations", []), "security_test_strategy_document.tool_recommendations"))
        errors.extend(self._validate_coverage_matrix(document.get("coverage_matrix", []), "security_test_strategy_document.coverage_matrix"))
        errors.extend(
            self._validate_phased_approach(
                document.get("action_plan_and_phased_approach", []),
                "security_test_strategy_document.action_plan_and_phased_approach",
            )
        )
        for key in ["assumptions", "limitations", "global_exit_criteria", "global_acceptance_criteria", "appendix"]:
            if not self._non_empty_str_list(document.get(key, [])):
                errors.append(f"security_test_strategy_document.{key} must be non-empty")
        if self._is_placeholder_text(document.get("conclusion")):
            errors.append("security_test_strategy_document.conclusion must be non-empty")

        estimation = document.get("detailed_estimation_report", {})
        if not isinstance(estimation, dict):
            errors.append("security_test_strategy_document.detailed_estimation_report must be an object")
        else:
            summary = estimation.get("summary", {})
            if not isinstance(summary, dict):
                errors.append("security_test_strategy_document.detailed_estimation_report.summary must be an object")
            else:
                for key in ["total_effort_days", "total_effort_hours", "timeline_weeks", "confidence"]:
                    if self._is_placeholder_text(summary.get(key)):
                        errors.append(
                            "security_test_strategy_document.detailed_estimation_report.summary."
                            f"{key} must be non-empty"
                        )
            phase_breakdown = estimation.get("phase_effort_breakdown", [])
            if not isinstance(phase_breakdown, list) or not phase_breakdown:
                errors.append("security_test_strategy_document.detailed_estimation_report.phase_effort_breakdown must be non-empty")
            else:
                for idx, row in enumerate(phase_breakdown, start=1):
                    if not isinstance(row, dict):
                        errors.append(
                            "security_test_strategy_document.detailed_estimation_report.phase_effort_breakdown"
                            f"[{idx}] must be an object"
                        )
                        continue
                    for key in ["phase", "name", "effort_days"]:
                        if self._is_placeholder_text(row.get(key)):
                            errors.append(
                                "security_test_strategy_document.detailed_estimation_report.phase_effort_breakdown"
                                f"[{idx}].{key} must be non-empty"
                            )
        return errors

    def _validate_test_plan_document(self, document: Any) -> List[str]:
        errors: List[str] = []
        if not isinstance(document, dict):
            return ["security_test_plan_document must be an object"]

        required_keys = self._test_plan_required_keys()
        if not required_keys:
            errors.append("Schema validation config missing test_plan_required_keys for security_strategy")
        for key in required_keys:
            if key not in document:
                errors.append(f"security_test_plan_document.{key} is required")

        errors.extend(self._validate_document_control(document.get("document_control", {}), "security_test_plan_document"))

        toc = document.get("table_of_contents", [])
        if toc != self._test_plan_toc():
            errors.append("security_test_plan_document.table_of_contents must exactly match required order")

        if self._is_placeholder_text(document.get("introduction")):
            errors.append("security_test_plan_document.introduction must be non-empty")
        for key in [
            "scope_of_security_testing",
            "out_of_scope",
            "security_testing_objectives",
            "test_data_requirements",
            "entry_criteria",
            "exit_criteria",
            "vulnerability_management_process",
            "compliance_requirements",
            "appendix",
        ]:
            if not self._non_empty_str_list(document.get(key, [])):
                errors.append(f"security_test_plan_document.{key} must be non-empty")

        errors.extend(self._validate_phased_approach(document.get("test_approach_strategy", []), "security_test_plan_document.test_approach_strategy"))

        scenarios = document.get("security_test_scenarios_coverage", [])
        if not isinstance(scenarios, list) or not scenarios:
            errors.append("security_test_plan_document.security_test_scenarios_coverage must be non-empty")
        else:
            for idx, row in enumerate(scenarios, start=1):
                if not isinstance(row, dict):
                    errors.append(f"security_test_plan_document.security_test_scenarios_coverage[{idx}] must be an object")
                    continue
                for key in ["scenario_id", "scenario", "technique", "coverage", "expected_outcome"]:
                    if self._is_placeholder_text(row.get(key)):
                        errors.append(f"security_test_plan_document.security_test_scenarios_coverage[{idx}].{key} must be non-empty")

        threat = document.get("threat_model_attack_surface", {})
        if not isinstance(threat, dict):
            errors.append("security_test_plan_document.threat_model_attack_surface must be an object")
        else:
            for key in ["overview"]:
                if self._is_placeholder_text(threat.get(key)):
                    errors.append(f"security_test_plan_document.threat_model_attack_surface.{key} must be non-empty")
            if not self._non_empty_str_list(threat.get("attack_surface", [])):
                errors.append("security_test_plan_document.threat_model_attack_surface.attack_surface must be non-empty")
            mapping = threat.get("threat_mapping", [])
            if not isinstance(mapping, list) or not mapping:
                errors.append("security_test_plan_document.threat_model_attack_surface.threat_mapping must be non-empty")
            else:
                for idx, row in enumerate(mapping, start=1):
                    if not isinstance(row, dict):
                        errors.append(f"security_test_plan_document.threat_model_attack_surface.threat_mapping[{idx}] must be an object")
                        continue
                    if self._is_placeholder_text(row.get("feature")):
                        errors.append(f"security_test_plan_document.threat_model_attack_surface.threat_mapping[{idx}].feature must be non-empty")
                    threats = row.get("threats", [])
                    if not self._non_empty_str_list(threats):
                        errors.append(f"security_test_plan_document.threat_model_attack_surface.threat_mapping[{idx}].threats must be non-empty")

        errors.extend(self._validate_tool_recommendations(document.get("tools_and_automation", []), "security_test_plan_document.tools_and_automation"))

        risk = document.get("risk_assessment", {})
        if not isinstance(risk, dict):
            errors.append("security_test_plan_document.risk_assessment must be an object")
        else:
            for key in ["overall_risk", "overall_score", "interpretation", "scoring_method"]:
                if self._is_placeholder_text(risk.get(key)):
                    errors.append(f"security_test_plan_document.risk_assessment.{key} must be non-empty")
            dimensions = risk.get("dimensions", {})
            if not isinstance(dimensions, dict) or not dimensions:
                errors.append("security_test_plan_document.risk_assessment.dimensions must be non-empty")
            else:
                for dim_key, dim_value in dimensions.items():
                    if self._is_placeholder_text(dim_key):
                        errors.append("security_test_plan_document.risk_assessment.dimensions keys must be non-empty")
                    if self._is_placeholder_text(dim_value):
                        errors.append(
                            f"security_test_plan_document.risk_assessment.dimensions.{dim_key} must be non-empty"
                        )

        errors.extend(self._validate_roles(document.get("roles_and_responsibilities", []), "security_test_plan_document.roles_and_responsibilities"))

        assumptions_deps = document.get("assumptions_and_dependencies", {})
        if not isinstance(assumptions_deps, dict):
            errors.append("security_test_plan_document.assumptions_and_dependencies must be an object")
        else:
            if not self._non_empty_str_list(assumptions_deps.get("assumptions", [])):
                errors.append("security_test_plan_document.assumptions_and_dependencies.assumptions must be non-empty")
            if not self._non_empty_str_list(assumptions_deps.get("dependencies", [])):
                errors.append("security_test_plan_document.assumptions_and_dependencies.dependencies must be non-empty")

        return errors

    def _validate_strategy_response(self, response: Any, run_id: str) -> List[str]:
        errors: List[str] = []
        if not isinstance(response, dict):
            return ["LLM response must be an object"]
        if "security_test_strategy_document" not in response:
            errors.append("LLM response missing security_test_strategy_document")
        if "security_test_plan_document" not in response:
            errors.append("LLM response missing security_test_plan_document")

        errors.extend(self._validate_strategy_document(response.get("security_test_strategy_document", {})))
        errors.extend(self._validate_test_plan_document(response.get("security_test_plan_document", {})))

        for key in ["security_test_strategy_document", "security_test_plan_document"]:
            doc = response.get(key, {})
            if isinstance(doc, dict):
                dc = doc.get("document_control", {})
                if isinstance(dc, dict):
                    doc_run_id = str(dc.get("run_id", "")).strip()
                    if doc_run_id != str(run_id):
                        errors.append(f"{key}.document_control.run_id must equal runtime run_id {run_id}")
        return errors

    def _legacy_metadata_from_document_control(self, document_control: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "tenant_id": str(document_control.get("tenant", "")),
            "source_type": str(document_control.get("source_type", "")),
            "project": str(document_control.get("project", "")),
            "issue_token": str(document_control.get("issue_story_token", "")),
            "artifact_name": str(document_control.get("artifact_name", "")),
            "artifact_type": str(document_control.get("artifact_type", "")),
            "project_token": str(document_control.get("project", "")),
            "issue_token_masked": str(document_control.get("issue_story_token", "")),
            "artifact_token": str(document_control.get("artifact_name", "")),
            "content_source": str(document_control.get("content_source", "")),
            "llm_provider": str(document_control.get("llm_provider", "")),
            "llm_model": str(document_control.get("llm_model", "")),
            "content_source_mode": "llm_only",
            "analysis_started_at": str(document_control.get("analysis_started_at", "")),
            "analysis_finished_at": str(document_control.get("analysis_finished_at", "")),
            "analysis_duration_seconds": str(document_control.get("analysis_duration_seconds", "")),
            "analysis_window": str(document_control.get("analysis_window", "")),
            "end_to_end_analysis_time": str(document_control.get("end_to_end_analysis_time", "")),
            "classification": str(document_control.get("classification", "")),
            "generated_on": str(document_control.get("generated_on", "")),
        }

    def _sanitize_strategy_export_document(self, document: Dict[str, Any]) -> Dict[str, Any]:
        doc = dict(document)
        document_control = self._as_dict(doc.get("document_control", {}))
        executive_summary = self._as_dict(doc.get("executive_summary", {}))
        architecture = self._as_dict(doc.get("architecture_attack_surface_overview", {}))
        estimation = self._as_dict(doc.get("detailed_estimation_report", {}))
        risk_summary = {
            "overall_risk": executive_summary.get("overall_risk", ""),
            "overall_score": executive_summary.get("overall_score", ""),
            "interpretation": executive_summary.get("interpretation", ""),
        }
        legacy = {
            "run_id": str(document_control.get("run_id", "")),
            "metadata": self._legacy_metadata_from_document_control(document_control),
            "document_control": document_control,
            "table_of_contents": self._str_list(doc.get("table_of_contents", [])),
            "executive_summary": executive_summary,
            "scope_of_security_testing": self._str_list(doc.get("scope_of_security_testing", [])),
            "scope_of_testing": self._str_list(doc.get("scope_of_security_testing", [])),
            "architecture_attack_surface_overview": architecture,
            "architecture_attack_surface_overview_text": str(architecture.get("description", "") or ""),
            "tool_recommendations": self._dict_list(doc.get("tool_recommendations", [])),
            "coverage_matrix": self._dict_list(doc.get("coverage_matrix", [])),
            "action_plan_and_phased_approach": self._dict_list(doc.get("action_plan_and_phased_approach", [])),
            "phased_strategy": self._dict_list(doc.get("action_plan_and_phased_approach", [])),
            "assumptions": self._str_list(doc.get("assumptions", [])),
            "limitations": self._str_list(doc.get("limitations", [])),
            "global_exit_criteria": self._str_list(doc.get("global_exit_criteria", [])),
            "global_acceptance_criteria": self._str_list(doc.get("global_acceptance_criteria", [])),
            "detailed_estimation_report": {
                "summary": self._as_dict(estimation.get("summary", {})),
                "phase_effort_breakdown": self._dict_list(estimation.get("phase_effort_breakdown", [])),
                "resource_plan": self._dict_list(estimation.get("resource_plan", [])),
            },
            "risk_summary": risk_summary,
            "conclusion": str(doc.get("conclusion", "") or ""),
            "appendix": self._str_list(doc.get("appendix", [])),
        }
        return legacy

    def _sanitize_test_plan_export_document(self, document: Dict[str, Any]) -> Dict[str, Any]:
        doc = dict(document)
        document_control = self._as_dict(doc.get("document_control", {}))
        threat_model = self._as_dict(doc.get("threat_model_attack_surface", {}))
        assumptions_deps = self._as_dict(doc.get("assumptions_and_dependencies", {}))
        estimation = self._as_dict(doc.get("detailed_estimation_report", {}))
        risk = self._as_dict(doc.get("risk_assessment", {}))
        tools = self._dict_list(doc.get("tools_and_automation", []))
        threat_mapping = self._dict_list(threat_model.get("threat_mapping", []))
        legacy = {
            "run_id": str(document_control.get("run_id", "")),
            "metadata": self._legacy_metadata_from_document_control(document_control),
            "document_control": document_control,
            "table_of_contents": self._str_list(doc.get("table_of_contents", [])),
            "introduction": str(doc.get("introduction", "") or ""),
            "scope_of_security_testing": self._str_list(doc.get("scope_of_security_testing", [])),
            "out_of_scope": self._str_list(doc.get("out_of_scope", [])),
            "security_testing_objectives": self._str_list(doc.get("security_testing_objectives", [])),
            "test_approach_strategy": self._dict_list(doc.get("test_approach_strategy", [])),
            "test_data_requirements": self._str_list(doc.get("test_data_requirements", [])),
            "entry_criteria": self._str_list(doc.get("entry_criteria", [])),
            "exit_criteria": self._str_list(doc.get("exit_criteria", [])),
            "security_test_scenarios_coverage": self._dict_list(doc.get("security_test_scenarios_coverage", [])),
            "threat_model_attack_surface": {
                "overview": str(threat_model.get("overview", "") or ""),
                "attack_surface": self._str_list(threat_model.get("attack_surface", [])),
                "threat_mapping": threat_mapping,
                "critical_attack_paths": self._str_list(threat_model.get("critical_attack_paths", [])),
            },
            "tools_and_automation": tools,
            "tool_recommendations": tools,
            "risk_assessment": risk,
            "vulnerability_management_process": self._str_list(doc.get("vulnerability_management_process", [])),
            "compliance_requirements": self._str_list(doc.get("compliance_requirements", [])),
            "roles_and_responsibilities": self._dict_list(doc.get("roles_and_responsibilities", [])),
            "assumptions_and_dependencies": {
                "assumptions": self._str_list(assumptions_deps.get("assumptions", [])),
                "dependencies": self._str_list(assumptions_deps.get("dependencies", [])),
            },
            "appendix": self._str_list(doc.get("appendix", [])),
            "threat_mapping_to_features": threat_mapping,
            "coverage_matrix": self._dict_list(doc.get("security_test_scenarios_coverage", [])),
            "vulnerability_findings_strategy_driven": self._dict_list(doc.get("vulnerability_findings_strategy_driven", [])),
            "detailed_estimation_report": {
                "summary": self._as_dict(estimation.get("summary", {})),
                "phase_effort_breakdown": self._dict_list(estimation.get("phase_effort_breakdown", [])),
                "resource_plan": self._dict_list(estimation.get("resource_plan", [])),
            },
        }
        return legacy

    def _llm_display_context(self, display_ctx: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "project": self._clip_text(display_ctx.get("project", ""), max_len=120),
            "issue_key": self._clip_text(display_ctx.get("issue_key", ""), max_len=120),
            "artifact_name": self._clip_text(display_ctx.get("artifact_name", ""), max_len=140),
            "artifact_repo": self._clip_text(display_ctx.get("artifact_repo", ""), max_len=180),
            "services": self._clip_text_list(display_ctx.get("services", []), max_items=8, max_len=120),
            "endpoints": self._clip_text_list(display_ctx.get("endpoints", []), max_items=12, max_len=140),
        }

    def _estimate_tokens(self, text: str) -> int:
        if not text:
            return 0
        return max(1, len(text) // 4)

    def _strategy_context_limit_tokens(self, request: AgentExecutionRequest) -> int:
        explicit = str(request.policy_context.get("llm_context_limit_tokens", "")).strip()
        if explicit:
            try:
                return max(1200, int(float(explicit)))
            except ValueError:
                pass
        env_value = os.getenv("LLM_CONTEXT_LIMIT_TOKENS", "6000").strip()
        try:
            return max(1200, int(float(env_value)))
        except ValueError:
            return 6000

    def _fit_output_budget(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        desired_max_tokens: int,
        context_limit_tokens: int,
    ) -> int:
        prompt_tokens = self._estimate_tokens(system_prompt) + self._estimate_tokens(user_prompt)
        allowance = context_limit_tokens - prompt_tokens - 120
        if allowance < 256:
            return 0
        return int(min(max(256, desired_max_tokens), allowance))

    def _strategy_prompt_metadata(self, metadata: Any, display_ctx: Dict[str, Any]) -> Dict[str, Any]:
        id_resolution = display_ctx.get("id_resolution", {}) if isinstance(display_ctx.get("id_resolution", {}), dict) else {}
        deployment_env_masked = str(metadata.security_context.deployment_env or "")
        deployment_env = str(id_resolution.get(deployment_env_masked, deployment_env_masked))
        return {
            "schema_version": str(metadata.schema_version),
            "tenant_id": str(metadata.tenant_id),
            "source": {
                "type": metadata.source.type.value,
                "project": self._clip_text(display_ctx.get("project", metadata.source.project), max_len=120),
                "issue_key": self._clip_text(display_ctx.get("issue_key", metadata.source.issue_token), max_len=120),
                "project_token": self._clip_text(metadata.source.project, max_len=120),
                "issue_token": self._clip_text(metadata.source.issue_token, max_len=120),
            },
            "artifact": {
                "type": metadata.artifact.type.value,
                "name": self._clip_text(display_ctx.get("artifact_name", metadata.artifact.name_token), max_len=140),
                "repo": self._clip_text(display_ctx.get("artifact_repo", metadata.artifact.repo_token or ""), max_len=180),
                "name_token": self._clip_text(metadata.artifact.name_token, max_len=120),
                "service_tokens": self._clip_text_list(metadata.artifact.service_tokens, max_items=8, max_len=120),
                "endpoint_tokens": self._clip_text_list(metadata.artifact.endpoint_tokens, max_items=12, max_len=140),
                "services": self._clip_text_list(display_ctx.get("services", []) or [], max_items=8, max_len=120),
                "endpoints": self._clip_text_list(display_ctx.get("endpoints", []) or [], max_items=12, max_len=140),
            },
            "story": {
                "summary": self._clip_text(metadata.story.summary_masked, max_len=220),
                "description": self._clip_text(metadata.story.description_masked, max_len=520),
                "acceptance_criteria": self._clip_text_list(
                    metadata.story.acceptance_criteria_masked,
                    max_items=10,
                    max_len=180,
                ),
                "labels": self._clip_text_list(metadata.story.labels, max_items=15, max_len=72),
            },
            "tech_context": {
                "languages": self._clip_text_list(metadata.tech_context.languages, max_items=10, max_len=80),
                "frameworks": self._clip_text_list(metadata.tech_context.frameworks, max_items=10, max_len=80),
                "infra": self._clip_text_list(metadata.tech_context.infra, max_items=10, max_len=80),
                "auth": self._clip_text_list(metadata.tech_context.auth, max_items=10, max_len=80),
            },
            "security_context": {
                "data_classification": str(metadata.security_context.data_classification),
                "compliance_tags": self._clip_text_list(metadata.security_context.compliance_tags, max_items=12, max_len=80),
                "internet_exposed": bool(metadata.security_context.internet_exposed),
                "business_criticality": str(metadata.security_context.business_criticality),
                "deployment_env": self._clip_text(deployment_env, max_len=80),
                "deployment_env_token": self._clip_text(deployment_env_masked, max_len=80),
            },
            "mask_report": {
                "token_count": metadata.mask_report.get("token_count"),
                "quality_score": metadata.mask_report.get("quality_score"),
                "masked_field_count": len(metadata.mask_report.get("masked_fields", []))
                if isinstance(metadata.mask_report.get("masked_fields", []), list)
                else 0,
            },
        }

    def _compact_upstream_context(self, shared_context: Dict[str, Any]) -> Dict[str, Any]:
        compact: Dict[str, Any] = {}
        if not isinstance(shared_context, dict):
            return compact

        for agent_id, payload in shared_context.items():
            if agent_id == "all_findings":
                continue
            if not isinstance(payload, dict):
                compact[agent_id] = {"summary": self._clip_text(payload, max_len=180)}
                continue

            item: Dict[str, Any] = {
                "content_source": self._clip_text(payload.get("_content_source", "unknown"), max_len=32),
            }
            summary = payload.get("summary", {})
            if isinstance(summary, dict):
                summary_subset = {
                    "total_findings": summary.get("total_findings"),
                    "critical": summary.get("critical"),
                    "high": summary.get("high"),
                    "medium": summary.get("medium"),
                    "low": summary.get("low"),
                    "overall_risk": summary.get("overall_risk"),
                    "overall_score": summary.get("overall_score"),
                    "needs_human_review": summary.get("needs_human_review"),
                }
                item["summary"] = {key: value for key, value in summary_subset.items() if value is not None}

            if agent_id == "asset_discovery":
                graph = payload.get("asset_graph", {}) if isinstance(payload.get("asset_graph", {}), dict) else {}
                nodes = graph.get("nodes", []) if isinstance(graph.get("nodes", []), list) else []
                edges = graph.get("edges", []) if isinstance(graph.get("edges", []), list) else []
                item["asset_graph"] = {"node_count": len(nodes), "edge_count": len(edges)}
                trust_boundaries = payload.get("trust_boundaries", [])
                unknown_assets = payload.get("unknown_assets", [])
                item["trust_boundary_count"] = len(trust_boundaries) if isinstance(trust_boundaries, list) else 0
                item["unknown_asset_count"] = len(unknown_assets) if isinstance(unknown_assets, list) else 0

            elif agent_id == "threat_modeling":
                matrix = payload.get("threat_matrix", [])
                samples: List[Dict[str, Any]] = []
                if isinstance(matrix, list):
                    for entry in matrix[:6]:
                        if not isinstance(entry, dict):
                            continue
                        samples.append(
                            {
                                "stride_category": entry.get("stride_category"),
                                "threat": entry.get("threat"),
                                "likelihood": entry.get("likelihood"),
                                "impact": entry.get("impact"),
                                "endpoint_token": entry.get("endpoint_token"),
                            }
                        )
                item["threat_samples"] = samples
                methodology = payload.get("methodology", [])
                assumptions = payload.get("assumptions", [])
                item["methodology"] = self._clip_text_list(methodology, max_items=6, max_len=120)
                item["assumptions"] = self._clip_text_list(assumptions, max_items=6, max_len=180)

            elif agent_id == "sast_dast_orchestration":
                scan_plan = payload.get("scan_plan", {}) if isinstance(payload.get("scan_plan", {}), dict) else {}
                item["scan_plan"] = {
                    "sast_rulesets": self._clip_text_list(scan_plan.get("sast_rulesets", []), max_items=5, max_len=120),
                    "dast_profiles": self._clip_text_list(scan_plan.get("dast_profiles", []), max_items=5, max_len=120),
                    "ci_stage": self._clip_text_list(scan_plan.get("ci_stage", []), max_items=6, max_len=120),
                }
                gates = payload.get("failure_gates", {})
                item["failure_gates"] = self._json_safe(gates, depth=0) if isinstance(gates, dict) else {}
                toolchain = payload.get("toolchain", [])
                if isinstance(toolchain, list):
                    item["toolchain"] = [
                        {
                            "tool": self._clip_text(entry.get("tool", ""), max_len=100),
                            "purpose": self._clip_text(entry.get("purpose", ""), max_len=180),
                        }
                        for entry in toolchain[:6]
                        if isinstance(entry, dict)
                    ]

            elif agent_id == "api_vulnerability_testing":
                priority_endpoints = payload.get("priority_endpoints", [])
                if isinstance(priority_endpoints, list):
                    item["priority_endpoints"] = [
                        {
                            "endpoint": self._clip_text(entry.get("endpoint", ""), max_len=140),
                            "risk": self._clip_text(entry.get("risk", ""), max_len=24),
                            "primary_owasp_class": self._clip_text(entry.get("primary_owasp_class", ""), max_len=120),
                            "test_priority": self._clip_text(entry.get("test_priority", ""), max_len=24),
                        }
                        for entry in priority_endpoints[:6]
                        if isinstance(entry, dict)
                    ]
                coverage_focus = payload.get("coverage_focus", [])
                item["coverage_focus"] = self._clip_text_list(coverage_focus, max_items=8, max_len=180)

            elif agent_id == "fuzzing_pentest_automation":
                fuzz_plan = payload.get("fuzz_plan", {}) if isinstance(payload.get("fuzz_plan", {}), dict) else {}
                pentest = payload.get("pentest_automation", {}) if isinstance(payload.get("pentest_automation", {}), dict) else {}
                item["fuzz_targets"] = self._clip_text_list(fuzz_plan.get("targets", []), max_items=6, max_len=140)
                item["payload_strategy"] = self._clip_text_list(fuzz_plan.get("payload_strategy", []), max_items=6, max_len=160)
                item["pentest_phases"] = self._clip_text_list(pentest.get("phases", []), max_items=6, max_len=120)

            elif agent_id == "dependency_cve_analysis":
                dependency_risks = payload.get("dependency_risks", [])
                if isinstance(dependency_risks, list):
                    item["dependency_risks"] = [
                        {
                            "package": self._clip_text(entry.get("package", ""), max_len=120),
                            "cve_ids": self._clip_text(entry.get("cve_ids", ""), max_len=120),
                            "cvss_max": entry.get("cvss_max"),
                            "reachable": self._clip_text(entry.get("reachable", ""), max_len=20),
                            "exploitability": self._clip_text(entry.get("exploitability", ""), max_len=80),
                        }
                        for entry in dependency_risks[:6]
                        if isinstance(entry, dict)
                    ]
                upgrade_paths = payload.get("upgrade_paths", [])
                if isinstance(upgrade_paths, list):
                    item["upgrade_paths"] = [
                        {
                            "package": self._clip_text(entry.get("package", ""), max_len=120),
                            "to_version": self._clip_text(entry.get("to_version", ""), max_len=60),
                            "priority": self._clip_text(entry.get("priority", ""), max_len=24),
                        }
                        for entry in upgrade_paths[:6]
                        if isinstance(entry, dict)
                    ]

            else:
                item["keys"] = [str(key) for key in sorted(payload.keys()) if not str(key).startswith("_")][:12]

            compact[agent_id] = item

        return compact

    def _minimal_upstream_context(self, compact_context: Dict[str, Any]) -> Dict[str, Any]:
        minimal: Dict[str, Any] = {}
        for agent_id, payload in compact_context.items():
            if not isinstance(payload, dict):
                continue
            item: Dict[str, Any] = {"content_source": payload.get("content_source", "unknown")}
            if isinstance(payload.get("summary"), dict):
                item["summary"] = payload["summary"]
            if agent_id == "asset_discovery" and isinstance(payload.get("asset_graph"), dict):
                item["asset_graph"] = payload.get("asset_graph", {})
                item["trust_boundary_count"] = payload.get("trust_boundary_count", 0)
                item["unknown_asset_count"] = payload.get("unknown_asset_count", 0)
            if agent_id == "threat_modeling":
                samples = payload.get("threat_samples", [])
                item["threat_sample_count"] = len(samples) if isinstance(samples, list) else 0
            if agent_id == "api_vulnerability_testing":
                endpoints = payload.get("priority_endpoints", [])
                item["priority_endpoint_count"] = len(endpoints) if isinstance(endpoints, list) else 0
            if agent_id == "dependency_cve_analysis":
                deps = payload.get("dependency_risks", [])
                item["dependency_risk_count"] = len(deps) if isinstance(deps, list) else 0
            minimal[agent_id] = item
        return minimal

    def _strategy_response_schema(self) -> Dict[str, Any]:
        schema = self._schema_bundle().get("llm_response_schema", {})
        if not isinstance(schema, dict) or not schema:
            raise RuntimeError("Missing llm_response_schema in output schema for security_strategy")
        return schema

    def _strategy_user_prompt(self, prompt_input: Dict[str, Any]) -> str:
        return (
            "Generate the complete security strategy and test plan strictly from current INPUT. "
            "REAL-TIME LLM ONLY. Do not use cached memory, templates, placeholders, boilerplate narrative, "
            "or deterministic hardcoded text. "
            "LLM output is the source of truth for every displayed/exported semantic value.\n"
            "Return only valid JSON matching REQUIRED_SCHEMA exactly, with all required keys populated and non-empty.\n"
            "Table of contents must match required labels/order exactly.\n"
            "Document control values must be generated from runtime/input context and echoed accurately.\n"
            "Do not output markdown, prose wrappers, or code fences.\n\n"
            "REQUIRED_SCHEMA:\n"
            f"{json.dumps(self._strategy_response_schema())}\n\n"
            "QUALITY_GUARD:\n"
            "- reject blanks/placeholder values (N/A, unknown, empty arrays/strings) for required fields.\n"
            "- ensure tool matrix, coverage matrix, phased approach, risk dimensions, and role matrix are fully populated.\n"
            "- include evidence gaps in notes when uncertainty exists.\n\n"
            "SECURITY_TESTCASE_SELF_EVAL_RUBRIC:\n"
            f"{build_testcase_self_evaluation_guidance()}\n\n"
            f"INPUT:\n{json.dumps(prompt_input)}"
        )

    def _strategy_correction_prompt(
        self,
        *,
        prompt_input: Dict[str, Any],
        current_response: Dict[str, Any],
        validation_errors: List[str],
    ) -> str:
        correction_payload = {
            "validation_errors": validation_errors,
            "previous_response_subset": {
                "security_test_strategy_document": current_response.get("security_test_strategy_document", {}),
                "security_test_plan_document": current_response.get("security_test_plan_document", {}),
                "findings": current_response.get("findings", []),
                "notes": current_response.get("notes", []),
            },
        }
        return (
            "Your previous response failed strict schema/quality validation. "
            "Correct all listed errors and return the FULL JSON object again. "
            "Do not omit any required section. Do not include placeholders or empty required values. "
            "Return only valid JSON.\n\n"
            "REQUIRED_SCHEMA:\n"
            f"{json.dumps(self._strategy_response_schema())}\n\n"
            f"VALIDATION_INPUT:\n{json.dumps(correction_payload)}\n\n"
            f"ORIGINAL_INPUT_CONTEXT:\n{json.dumps(prompt_input)}"
        )

    def _execute_llm_only(
        self,
        request: AgentExecutionRequest,
        shared_context: Dict[str, Any],
    ) -> Tuple[List[Finding], Dict[str, Any], Dict[str, Any]]:
        if not self.llm_client:
            raise RuntimeError("LLM client is not configured.")

        metadata = request.metadata
        display_ctx = self._display_context(metadata)

        compact_upstream_context = self._compact_upstream_context(shared_context)
        minimal_upstream_context = self._minimal_upstream_context(compact_upstream_context)
        llm_display_context = self._llm_display_context(display_ctx)
        runtime_context = {
            "run_id": request.run_id,
            "tenant_id": metadata.tenant_id,
            "llm_provider": str(request.policy_context.get("llm_provider", "")),
            "llm_model": str(request.policy_context.get("llm_model", "")),
            "analysis_started_at": str(request.policy_context.get("analysis_started_at", "")),
            "analysis_finished_at": str(request.policy_context.get("analysis_finished_at", "")),
            "analysis_duration_seconds": request.policy_context.get("analysis_duration_seconds", ""),
        }
        prompt_input = {
            "run_id": request.run_id,
            "request_time_utc": datetime.now(timezone.utc).isoformat(),
            "metadata": self._strategy_prompt_metadata(metadata, display_ctx),
            "runtime_context": runtime_context,
            "display_context": llm_display_context,
            "upstream_agent_outputs": compact_upstream_context,
            "required_input_schema": self.input_schema(),
            "required_strategy_toc": self._strategy_toc(),
            "required_test_plan_toc": self._test_plan_toc(),
        }
        # Inject Knowledge Base context if available (RAG)
        kb_ctx = shared_context.get("kb_context", "")
        if kb_ctx:
            prompt_input["knowledge_base_context"] = kb_ctx

        primary_tokens, fallback_tokens = self._strategy_llm_token_budget()
        context_limit_tokens = self._strategy_context_limit_tokens(request)
        system_prompt = self.prompt("LLM-only strategy and test plan generation")
        user_prompt = self._strategy_user_prompt(prompt_input)
        budgeted_primary_tokens = self._fit_output_budget(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            desired_max_tokens=primary_tokens,
            context_limit_tokens=context_limit_tokens,
        )
        if budgeted_primary_tokens <= 0:
            prompt_input["upstream_agent_outputs"] = minimal_upstream_context
            user_prompt = self._strategy_user_prompt(prompt_input)
            budgeted_primary_tokens = self._fit_output_budget(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                desired_max_tokens=primary_tokens,
                context_limit_tokens=context_limit_tokens,
            )
        if budgeted_primary_tokens <= 0:
            prompt_input["upstream_agent_outputs"] = {}
            user_prompt = self._strategy_user_prompt(prompt_input)
            budgeted_primary_tokens = self._fit_output_budget(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                desired_max_tokens=max(700, min(primary_tokens, 1000)),
                context_limit_tokens=context_limit_tokens,
            )
        if budgeted_primary_tokens <= 0:
            raise RuntimeError(
                f"Strategy prompt exceeds configured context limit ({context_limit_tokens} tokens) even after compression."
            )

        response = self.llm_client.generate_json(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=0.1,
            max_tokens=budgeted_primary_tokens,
        )
        if "_error" in response and self._should_retry_with_minimal_prompt(str(response.get("_error", ""))):
            retry_prompt_input = {
                "run_id": request.run_id,
                "metadata": self._strategy_prompt_metadata(metadata, display_ctx),
                "runtime_context": runtime_context,
                "display_context": llm_display_context,
                "upstream_agent_outputs": minimal_upstream_context,
                "required_input_schema": self.input_schema(),
                "required_strategy_toc": self._strategy_toc(),
                "required_test_plan_toc": self._test_plan_toc(),
                "retry_mode": "minimal_context_timeout_recovery",
            }
            retry_system_prompt = self.prompt("LLM-only strategy and test plan generation (minimal context retry)")
            retry_user_prompt = self._strategy_user_prompt(retry_prompt_input)
            budgeted_fallback_tokens = self._fit_output_budget(
                system_prompt=retry_system_prompt,
                user_prompt=retry_user_prompt,
                desired_max_tokens=fallback_tokens,
                context_limit_tokens=context_limit_tokens,
            )
            if budgeted_fallback_tokens <= 0:
                retry_prompt_input["upstream_agent_outputs"] = {}
                retry_user_prompt = self._strategy_user_prompt(retry_prompt_input)
                budgeted_fallback_tokens = self._fit_output_budget(
                    system_prompt=retry_system_prompt,
                    user_prompt=retry_user_prompt,
                    desired_max_tokens=max(500, min(fallback_tokens, 900)),
                    context_limit_tokens=context_limit_tokens,
                )
            if budgeted_fallback_tokens <= 0:
                raise RuntimeError(
                    f"Strategy retry prompt exceeds configured context limit ({context_limit_tokens} tokens)."
                )
            response = self.llm_client.generate_json(
                system_prompt=retry_system_prompt,
                user_prompt=retry_user_prompt,
                temperature=0.1,
                max_tokens=budgeted_fallback_tokens,
            )
        if "_error" in response:
            raise RuntimeError(str(response.get("_error", "LLM strategy generation failed")))

        validation_errors = self._validate_strategy_response(response, request.run_id)
        correction_attempts = 0
        while validation_errors and correction_attempts < 2:
            correction_attempts += 1
            correction_prompt = self._strategy_correction_prompt(
                prompt_input=prompt_input,
                current_response=response if isinstance(response, dict) else {},
                validation_errors=validation_errors[:25],
            )
            correction_max_tokens = self._fit_output_budget(
                system_prompt=system_prompt,
                user_prompt=correction_prompt,
                desired_max_tokens=max(900, min(primary_tokens, 1800)),
                context_limit_tokens=context_limit_tokens,
            )
            if correction_max_tokens <= 0:
                raise RuntimeError(
                    f"Strategy correction prompt exceeds configured context limit ({context_limit_tokens} tokens)."
                )
            response = self.llm_client.generate_json(
                system_prompt=system_prompt,
                user_prompt=correction_prompt,
                temperature=0.0,
                max_tokens=correction_max_tokens,
            )
            if "_error" in response:
                raise RuntimeError(str(response.get("_error", "LLM strategy correction generation failed")))
            validation_errors = self._validate_strategy_response(response, request.run_id)

        if validation_errors:
            raise RuntimeError(
                "Strategy/Test Plan response failed strict validation after retries: " + " | ".join(validation_errors[:25])
            )

        strategy_doc = self._sanitize_strategy_export_document(response.get("security_test_strategy_document", {}))
        test_plan_doc = self._sanitize_test_plan_export_document(response.get("security_test_plan_document", {}))

        if "risk_assessment" in strategy_doc:
            strategy_doc.pop("risk_assessment", None)
        if "threat_mapping_to_features" in strategy_doc:
            strategy_doc.pop("threat_mapping_to_features", None)
        if "vulnerability_findings_strategy_driven" in strategy_doc:
            strategy_doc.pop("vulnerability_findings_strategy_driven", None)

        report_dir = request.policy_context.get("strategy_report_dir") or os.getenv("STRATEGY_REPORT_DIR", "reports")
        exports = export_strategy_reports(
            strategy_document=strategy_doc,
            test_plan_document=test_plan_doc,
            base_dir=report_dir,
            run_id=request.run_id,
            tenant_id=metadata.tenant_id,
        )

        findings = self._parse_llm_findings(
            request,
            response.get("findings", []),
            max_findings=8,
            title_prefix="",
        )

        outputs = {
            "security_test_strategy_document": strategy_doc,
            "security_test_plan_document": test_plan_doc,
            "exported_reports": exports,
        }
        notes = {
            "status": "ok",
            "provider": response.get("_provider"),
            "model": response.get("_model"),
            "notes": response.get("notes", []),
            "generated_findings": len(findings),
        }
        return findings, outputs, notes

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        raise RuntimeError("Deterministic strategy execution is disabled. Use llm_only mode.")
