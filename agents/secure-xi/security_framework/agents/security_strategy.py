from __future__ import annotations

import json
import os
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.schemas import AgentExecutionRequest, Finding, Severity
from security_framework.strategy_reporting import export_strategy_reports


class SecurityStrategyAgent(SecurityAgent):
    agent_id = "security_strategy"

    def output_contract(self) -> Dict[str, Any]:
        return {
            "security_test_strategy_document": {},
            "security_test_plan_document": {},
            "exported_reports": {},
        }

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
            "llm_provider": str(policy.get("llm_provider", "none") or "none"),
            "llm_model": str(policy.get("llm_model", "") or ""),
            "content_source_mode": str(policy.get("llm_mode", content_source) or content_source),
        }
        for key in ["analysis_started_at", "analysis_finished_at", "analysis_duration_seconds"]:
            value = policy.get(key)
            if value is not None and value != "":
                payload[key] = value
        return payload

    def _normalize_estimation_report(self, value: Any) -> Dict[str, Any]:
        report = value if isinstance(value, dict) else {}
        summary = report.get("summary", {}) if isinstance(report.get("summary", {}), dict) else {}
        normalized_summary = {
            "risk_multiplier": summary.get("risk_multiplier", 1.0),
            "total_effort_days": summary.get("total_effort_days", "N/A"),
            "total_effort_hours": summary.get("total_effort_hours", "N/A"),
            "timeline_weeks": summary.get("timeline_weeks", "N/A"),
            "confidence": summary.get("confidence", "medium"),
        }
        return {
            "summary": normalized_summary,
            "phase_effort_breakdown": report.get("phase_effort_breakdown", []) if isinstance(report.get("phase_effort_breakdown", []), list) else [],
            "resource_plan": report.get("resource_plan", []) if isinstance(report.get("resource_plan", []), list) else [],
            "format_exports": report.get("format_exports", ["json", "markdown", "html", "csv", "xlsx", "pdf"]),
        }

    def _safe_text(self, value: Any, max_len: int = 400) -> str:
        text = str(value).strip() if value is not None else ""
        if len(text) <= max_len:
            return text
        return f"{text[: max_len - 3]}..."

    def _safe_text_list(self, value: Any, *, max_items: int = 40, max_len: int = 240) -> List[str]:
        if not isinstance(value, list):
            return []
        rows: List[str] = []
        for item in value[:max_items]:
            text = self._safe_text(item, max_len=max_len)
            if text:
                rows.append(text)
        return rows

    def _safe_dict_list(self, value: Any, *, max_items: int = 40) -> List[Dict[str, Any]]:
        if not isinstance(value, list):
            return []
        return [item for item in value[:max_items] if isinstance(item, dict)]

    def _normalize_coverage_rows(self, value: Any) -> List[Dict[str, str]]:
        rows: List[Dict[str, str]] = []
        if not isinstance(value, list):
            return rows
        for item in value[:80]:
            if isinstance(item, dict):
                area = self._safe_text(item.get("area", item.get("scenario", item.get("feature", ""))), max_len=220)
                technique = self._safe_text(item.get("technique", ""), max_len=180)
                phase = self._safe_text(item.get("phase", item.get("name", "")), max_len=120)
                coverage = self._safe_text(item.get("coverage", ""), max_len=180)
                exit_signal = self._safe_text(item.get("exit_signal", item.get("expected_outcome", "")), max_len=220)
            else:
                area = self._safe_text(item, max_len=220)
                technique = ""
                phase = ""
                coverage = ""
                exit_signal = ""
            if area or technique or phase or coverage or exit_signal:
                rows.append(
                    {
                        "area": area,
                        "technique": technique,
                        "phase": phase,
                        "coverage": coverage,
                        "exit_signal": exit_signal,
                    }
                )
        return rows

    def _normalize_phased_rows(self, value: Any) -> List[Dict[str, Any]]:
        rows: List[Dict[str, Any]] = []
        if not isinstance(value, list):
            return rows
        for idx, item in enumerate(value[:20], start=1):
            if isinstance(item, dict):
                phase = self._safe_text(item.get("phase", str(idx)), max_len=32) or str(idx)
                name = self._safe_text(item.get("name", item.get("phase_name", "")), max_len=160)
                objective = self._safe_text(item.get("objective", ""), max_len=320)
                activities = self._safe_text_list(item.get("activities", []), max_items=10, max_len=180)
                entry = self._safe_text_list(item.get("entry_criteria", []), max_items=8, max_len=180)
                exit_criteria = self._safe_text_list(item.get("exit_criteria", []), max_items=8, max_len=180)
                deliverables = self._safe_text_list(item.get("deliverables", []), max_items=8, max_len=180)
                effort = item.get("estimated_effort_days", 0)
                try:
                    effort_value = float(effort)
                except (TypeError, ValueError):
                    effort_value = 0.0
                rows.append(
                    {
                        "phase": phase,
                        "name": name,
                        "objective": objective,
                        "activities": activities,
                        "entry_criteria": entry,
                        "exit_criteria": exit_criteria,
                        "deliverables": deliverables,
                        "estimated_effort_days": round(max(0.0, effort_value), 2),
                    }
                )
            else:
                text = self._safe_text(item, max_len=180)
                if text:
                    rows.append(
                        {
                            "phase": str(idx),
                            "name": text,
                            "objective": "",
                            "activities": [],
                            "entry_criteria": [],
                            "exit_criteria": [],
                            "deliverables": [],
                            "estimated_effort_days": 0,
                        }
                    )
        return rows

    def _normalize_tool_recommendations(self, value: Any) -> List[Dict[str, Any]]:
        rows: List[Dict[str, Any]] = []
        if not isinstance(value, list):
            return rows
        for item in value[:20]:
            if isinstance(item, dict):
                tools_value = item.get("tools", [])
                normalized_tools: List[Dict[str, str]] = []
                if isinstance(tools_value, list):
                    for tool in tools_value[:12]:
                        if isinstance(tool, dict):
                            normalized_tools.append(
                                {
                                    "name": self._safe_text(tool.get("name", ""), max_len=120),
                                    "license_model": self._safe_text(tool.get("license_model", ""), max_len=180),
                                    "primary_use": self._safe_text(tool.get("primary_use", ""), max_len=240),
                                }
                            )
                        else:
                            name = self._safe_text(tool, max_len=120)
                            if name:
                                normalized_tools.append(
                                    {"name": name, "license_model": "", "primary_use": ""}
                                )
                category = self._safe_text(item.get("category", ""), max_len=160)
                related_tasks = self._safe_text_list(item.get("related_tasks", []), max_items=8, max_len=180)
                rationale = self._safe_text(item.get("rationale", ""), max_len=320)
                if category or related_tasks or rationale or normalized_tools:
                    rows.append(
                        {
                            "category": category,
                            "related_tasks": related_tasks,
                            "rationale": rationale,
                            "tools": normalized_tools,
                        }
                    )
            else:
                text = self._safe_text(item, max_len=180)
                if text:
                    rows.append({"category": text, "related_tasks": [], "rationale": "", "tools": []})
        return rows

    def _normalize_threat_mapping(self, value: Any) -> List[Dict[str, Any]]:
        rows: List[Dict[str, Any]] = []
        if not isinstance(value, list):
            return rows
        for item in value[:30]:
            if isinstance(item, dict):
                threats_raw = item.get("threats", [])
                if isinstance(threats_raw, list):
                    threats = self._safe_text_list(threats_raw, max_items=8, max_len=180)
                else:
                    single = self._safe_text(threats_raw, max_len=180)
                    threats = [single] if single else []
                feature = self._safe_text(item.get("feature", ""), max_len=220)
                if feature or threats:
                    rows.append({"feature": feature, "threats": threats})
            else:
                text = self._safe_text(item, max_len=220)
                if text:
                    rows.append({"feature": text, "threats": []})
        return rows

    def _normalize_roles(self, value: Any) -> List[Dict[str, str]]:
        rows: List[Dict[str, str]] = []
        if not isinstance(value, list):
            return rows
        for item in value[:20]:
            if isinstance(item, dict):
                rows.append(
                    {
                        "role": self._safe_text(item.get("role", ""), max_len=120),
                        "responsibility": self._safe_text(item.get("responsibility", ""), max_len=260),
                        "owner": self._safe_text(item.get("owner", ""), max_len=120),
                    }
                )
            else:
                text = self._safe_text(item, max_len=220)
                if text:
                    rows.append({"role": text, "responsibility": "", "owner": ""})
        return rows

    def _normalize_strategy_findings(self, value: Any) -> List[Dict[str, str]]:
        rows: List[Dict[str, str]] = []
        if not isinstance(value, list):
            return rows
        for idx, item in enumerate(value[:30], start=1):
            if isinstance(item, dict):
                rows.append(
                    {
                        "id": self._safe_text(item.get("id", item.get("finding_id", f"STRAT-F{idx:02d}")), max_len=32),
                        "title": self._safe_text(item.get("title", item.get("feature", "")), max_len=220),
                        "threat": self._safe_text(item.get("threat", ""), max_len=260),
                        "severity": self._safe_text(item.get("severity", "medium"), max_len=16).lower(),
                        "validation": self._safe_text(item.get("validation", item.get("validation_plan", "")), max_len=260),
                    }
                )
            else:
                text = self._safe_text(item, max_len=220)
                if text:
                    rows.append(
                        {
                            "id": f"STRAT-F{idx:02d}",
                            "title": text,
                            "threat": "",
                            "severity": "medium",
                            "validation": "",
                        }
                    )
        return rows

    def _sanitize_strategy_doc(self, strategy_doc: Dict[str, Any], test_plan_doc: Dict[str, Any]) -> Dict[str, Any]:
        strategy_doc["scope_of_testing"] = self._safe_text_list(
            strategy_doc.get("scope_of_testing", test_plan_doc.get("scope_of_security_testing", [])),
            max_items=30,
            max_len=220,
        )
        strategy_doc["architecture_attack_surface_overview"] = self._safe_text(
            strategy_doc.get("architecture_attack_surface_overview", ""),
            max_len=3200,
        )
        strategy_doc["tool_recommendations"] = self._normalize_tool_recommendations(
            strategy_doc.get("tool_recommendations", [])
        )
        strategy_doc["coverage_matrix"] = self._normalize_coverage_rows(
            strategy_doc.get("coverage_matrix", test_plan_doc.get("security_test_scenarios_coverage", []))
        )
        strategy_doc["historical_incident_lessons"] = self._safe_text_list(
            strategy_doc.get("historical_incident_lessons", []),
            max_items=20,
            max_len=220,
        )
        strategy_doc["assumptions"] = self._safe_text_list(strategy_doc.get("assumptions", []), max_items=25, max_len=220)
        strategy_doc["limitations"] = self._safe_text_list(strategy_doc.get("limitations", []), max_items=25, max_len=220)
        strategy_doc["phased_strategy"] = self._normalize_phased_rows(strategy_doc.get("phased_strategy", []))
        strategy_doc["global_exit_criteria"] = self._safe_text_list(
            strategy_doc.get("global_exit_criteria", []),
            max_items=20,
            max_len=220,
        )
        strategy_doc["global_acceptance_criteria"] = self._safe_text_list(
            strategy_doc.get("global_acceptance_criteria", []),
            max_items=20,
            max_len=220,
        )
        strategy_doc["detailed_estimation_report"] = self._normalize_estimation_report(
            strategy_doc.get("detailed_estimation_report", {})
        )
        risk_summary = strategy_doc.get("risk_summary", {})
        if not isinstance(risk_summary, dict):
            risk_summary = {}
        strategy_doc["risk_summary"] = {
            "overall_score": risk_summary.get("overall_score", "N/A"),
            "overall_risk": self._safe_text(risk_summary.get("overall_risk", "medium"), max_len=16).lower() or "medium",
        }
        return strategy_doc

    def _sanitize_test_plan_doc(
        self,
        test_plan_doc: Dict[str, Any],
        strategy_doc: Dict[str, Any],
        required_test_plan_headers: List[str],
    ) -> Dict[str, Any]:
        test_plan_doc["introduction"] = self._safe_text(test_plan_doc.get("introduction", ""), max_len=3600)
        test_plan_doc["scope_of_security_testing"] = self._safe_text_list(
            test_plan_doc.get("scope_of_security_testing", strategy_doc.get("scope_of_testing", [])),
            max_items=30,
            max_len=220,
        )
        test_plan_doc["out_of_scope"] = self._safe_text_list(test_plan_doc.get("out_of_scope", []), max_items=20, max_len=220)
        test_plan_doc["security_testing_objectives"] = self._safe_text_list(
            test_plan_doc.get("security_testing_objectives", []),
            max_items=20,
            max_len=220,
        )
        test_plan_doc["test_approach_strategy"] = self._normalize_phased_rows(
            test_plan_doc.get("test_approach_strategy", test_plan_doc.get("phased_strategy", strategy_doc.get("phased_strategy", [])))
        )
        test_plan_doc["test_data_requirements"] = self._safe_text_list(
            test_plan_doc.get("test_data_requirements", []),
            max_items=20,
            max_len=220,
        )
        test_plan_doc["entry_criteria"] = self._safe_text_list(test_plan_doc.get("entry_criteria", []), max_items=20, max_len=220)
        test_plan_doc["exit_criteria"] = self._safe_text_list(test_plan_doc.get("exit_criteria", []), max_items=20, max_len=220)

        scenario_rows = self._safe_dict_list(test_plan_doc.get("security_test_scenarios_coverage", []), max_items=80)
        normalized_scenarios: List[Dict[str, str]] = []
        for idx, item in enumerate(scenario_rows, start=1):
            normalized_scenarios.append(
                {
                    "scenario_id": self._safe_text(item.get("scenario_id", f"SCN-{idx:02d}"), max_len=32),
                    "scenario": self._safe_text(item.get("scenario", item.get("area", "")), max_len=220),
                    "technique": self._safe_text(item.get("technique", ""), max_len=180),
                    "phase": self._safe_text(item.get("phase", ""), max_len=120),
                    "coverage": self._safe_text(item.get("coverage", ""), max_len=180),
                    "expected_outcome": self._safe_text(item.get("expected_outcome", item.get("exit_signal", "")), max_len=220),
                }
            )
        test_plan_doc["security_test_scenarios_coverage"] = normalized_scenarios

        threat_model = test_plan_doc.get("threat_model_attack_surface", {})
        if not isinstance(threat_model, dict):
            threat_model = {}
        threat_model["overview"] = self._safe_text(
            threat_model.get("overview", strategy_doc.get("architecture_attack_surface_overview", "")),
            max_len=3200,
        )
        threat_model["threat_mapping"] = self._normalize_threat_mapping(
            threat_model.get("threat_mapping", test_plan_doc.get("threat_mapping_to_features", []))
        )
        threat_model["critical_attack_paths"] = self._safe_text_list(
            threat_model.get("critical_attack_paths", []),
            max_items=20,
            max_len=220,
        )
        test_plan_doc["threat_model_attack_surface"] = threat_model

        test_plan_doc["tools_and_automation"] = self._normalize_tool_recommendations(
            test_plan_doc.get("tools_and_automation", strategy_doc.get("tool_recommendations", []))
        )
        alias_tools = test_plan_doc.get("tool_recommendations", [])
        normalized_alias = self._normalize_tool_recommendations(alias_tools) if isinstance(alias_tools, list) else []
        if normalized_alias:
            test_plan_doc["tool_recommendations"] = normalized_alias
        else:
            test_plan_doc["tool_recommendations"] = test_plan_doc["tools_and_automation"]
        strategy_risk_summary = strategy_doc.get("risk_summary", {})
        if not isinstance(strategy_risk_summary, dict):
            strategy_risk_summary = {}
        risk = test_plan_doc.get("risk_assessment", {})
        if not isinstance(risk, dict):
            risk = {}
        dimensions = risk.get("dimensions", {})
        risk["dimensions"] = dimensions if isinstance(dimensions, dict) else {}
        risk["overall_risk"] = self._safe_text(
            risk.get("overall_risk", strategy_risk_summary.get("overall_risk", "medium")),
            max_len=16,
        ).lower()
        risk["overall_score"] = risk.get("overall_score", strategy_risk_summary.get("overall_score", "N/A"))
        risk["scoring_method"] = self._safe_text(risk.get("scoring_method", "Weighted risk scoring"), max_len=320)
        test_plan_doc["risk_assessment"] = risk

        test_plan_doc["vulnerability_management_process"] = self._safe_text_list(
            test_plan_doc.get("vulnerability_management_process", []),
            max_items=20,
            max_len=220,
        )
        test_plan_doc["compliance_requirements"] = self._safe_text_list(
            test_plan_doc.get("compliance_requirements", []),
            max_items=20,
            max_len=220,
        )
        test_plan_doc["roles_and_responsibilities"] = self._normalize_roles(
            test_plan_doc.get("roles_and_responsibilities", [])
        )
        assumptions_dependencies = test_plan_doc.get("assumptions_and_dependencies", {})
        if not isinstance(assumptions_dependencies, dict):
            assumptions_dependencies = {}
        assumptions_dependencies["assumptions"] = self._safe_text_list(
            assumptions_dependencies.get("assumptions", test_plan_doc.get("assumptions", strategy_doc.get("assumptions", []))),
            max_items=25,
            max_len=220,
        )
        assumptions_dependencies["dependencies"] = self._safe_text_list(
            assumptions_dependencies.get("dependencies", test_plan_doc.get("limitations", strategy_doc.get("limitations", []))),
            max_items=25,
            max_len=220,
        )
        test_plan_doc["assumptions_and_dependencies"] = assumptions_dependencies
        test_plan_doc["appendix"] = self._safe_text_list(test_plan_doc.get("appendix", []), max_items=30, max_len=220)

        test_plan_doc["threat_mapping_to_features"] = self._normalize_threat_mapping(
            test_plan_doc.get("threat_mapping_to_features", threat_model.get("threat_mapping", []))
        )
        test_plan_doc["coverage_matrix"] = self._normalize_coverage_rows(
            test_plan_doc.get("coverage_matrix", test_plan_doc.get("security_test_scenarios_coverage", []))
        )
        test_plan_doc["vulnerability_findings_strategy_driven"] = self._normalize_strategy_findings(
            test_plan_doc.get("vulnerability_findings_strategy_driven", [])
        )
        test_plan_doc["detailed_estimation_report"] = self._normalize_estimation_report(
            test_plan_doc.get("detailed_estimation_report", strategy_doc.get("detailed_estimation_report", {}))
        )

        for key in required_test_plan_headers:
            if key not in test_plan_doc:
                if key in {"introduction"}:
                    test_plan_doc[key] = ""
                elif key in {"threat_model_attack_surface", "risk_assessment", "assumptions_and_dependencies"}:
                    test_plan_doc[key] = {}
                else:
                    test_plan_doc[key] = []

        return test_plan_doc

    def _is_missing_scalar(self, value: Any) -> bool:
        text = self._safe_text(value, max_len=160).strip().lower()
        return text in {"", "n/a", "na", "none", "null", "unknown"}

    def _is_missing_estimation(self, report: Any) -> bool:
        if not isinstance(report, dict):
            return True
        summary = report.get("summary", {})
        if not isinstance(summary, dict):
            return True
        days = summary.get("total_effort_days", "N/A")
        weeks = summary.get("timeline_weeks", "N/A")
        return self._is_missing_scalar(days) and self._is_missing_scalar(weeks)

    def _is_empty_test_plan_section(self, key: str, value: Any) -> bool:
        if key == "introduction":
            return self._is_missing_scalar(value)
        if key in {"threat_model_attack_surface", "risk_assessment", "assumptions_and_dependencies"}:
            if not isinstance(value, dict):
                return True
            if key == "threat_model_attack_surface":
                return (
                    self._is_missing_scalar(value.get("overview", ""))
                    and not value.get("threat_mapping")
                    and not value.get("critical_attack_paths")
                )
            if key == "risk_assessment":
                return self._is_missing_scalar(value.get("overall_risk", "")) or self._is_missing_scalar(
                    value.get("overall_score", "")
                )
            assumptions = value.get("assumptions", [])
            dependencies = value.get("dependencies", [])
            return not assumptions and not dependencies
        return not isinstance(value, list) or len(value) == 0

    def _build_llm_backfill_documents(
        self,
        *,
        request: AgentExecutionRequest,
        shared_context: Dict[str, Any],
        display_ctx: Dict[str, Any],
        required_test_plan_headers: List[str],
    ) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        metadata = request.metadata
        asset_output = shared_context.get("asset_discovery", {})
        threat_output = shared_context.get("threat_modeling", {})
        sast_dast_output = shared_context.get("sast_dast_orchestration", {})
        api_output = shared_context.get("api_vulnerability_testing", {})
        fuzz_output = shared_context.get("fuzzing_pentest_automation", {})
        dependency_output = shared_context.get("dependency_cve_analysis", {})

        scope_of_testing = self._build_scope(metadata)
        architecture_overview = self._build_architecture_overview(metadata, asset_output, display_ctx)
        risk_assessment = self._build_risk_assessment(metadata)
        threat_mapping = self._build_threat_mapping(metadata, threat_output, display_ctx)
        tool_recommendations = self._build_tool_recommendations(
            metadata,
            sast_dast_output,
            api_output,
            fuzz_output,
            dependency_output,
        )
        coverage_matrix = self._build_coverage_matrix(
            metadata=metadata,
            asset_output=asset_output,
            threat_output=threat_output,
            sast_dast_output=sast_dast_output,
            api_output=api_output,
            fuzz_output=fuzz_output,
            dependency_output=dependency_output,
        )
        historical_lessons = self._build_historical_lessons(metadata)
        assumptions, limitations = self._build_assumptions_limitations(metadata=metadata, shared_context=shared_context)
        phased_strategy = self._build_phased_strategy(metadata)
        global_exit_criteria, global_acceptance_criteria = self._build_global_criteria(risk_assessment)
        estimation_report = self._build_estimation_report(phased_strategy, risk_assessment)
        strategy_findings = self._build_strategy_findings(risk_assessment, threat_mapping, coverage_matrix)

        strategy_doc = {
            "run_id": request.run_id,
            "metadata": self._strategy_metadata_base(
                metadata,
                display_ctx,
                content_source="llm_context_backfill",
                run_context=request.policy_context,
            ),
            "scope_of_testing": scope_of_testing,
            "architecture_attack_surface_overview": architecture_overview,
            "tool_recommendations": tool_recommendations,
            "coverage_matrix": coverage_matrix,
            "historical_incident_lessons": historical_lessons,
            "assumptions": assumptions,
            "limitations": limitations,
            "phased_strategy": phased_strategy,
            "global_exit_criteria": global_exit_criteria,
            "global_acceptance_criteria": global_acceptance_criteria,
            "detailed_estimation_report": estimation_report,
            "risk_summary": {
                "overall_score": risk_assessment.get("overall_score", "N/A"),
                "overall_risk": risk_assessment.get("overall_risk", "medium"),
            },
        }
        test_plan_doc = self._build_test_plan_payload(
            run_id=request.run_id,
            metadata=metadata,
            display_ctx=display_ctx,
            scope_of_testing=scope_of_testing,
            architecture_overview=architecture_overview,
            risk_assessment=risk_assessment,
            threat_mapping=threat_mapping,
            tool_recommendations=tool_recommendations,
            coverage_matrix=coverage_matrix,
            assumptions=assumptions,
            limitations=limitations,
            phased_strategy=phased_strategy,
            global_exit_criteria=global_exit_criteria,
            global_acceptance_criteria=global_acceptance_criteria,
            estimation_report=estimation_report,
            strategy_findings=strategy_findings,
            content_source="llm_context_backfill",
            run_context=request.policy_context,
        )

        test_plan_doc = self._sanitize_test_plan_doc(
            test_plan_doc=test_plan_doc,
            strategy_doc=strategy_doc,
            required_test_plan_headers=required_test_plan_headers,
        )
        strategy_doc = self._sanitize_strategy_doc(strategy_doc=strategy_doc, test_plan_doc=test_plan_doc)
        return strategy_doc, test_plan_doc

    def _apply_llm_content_backfill(
        self,
        *,
        strategy_doc: Dict[str, Any],
        test_plan_doc: Dict[str, Any],
        baseline_strategy_doc: Dict[str, Any],
        baseline_test_plan_doc: Dict[str, Any],
        required_test_plan_headers: List[str],
    ) -> Tuple[Dict[str, Any], Dict[str, Any], List[str]]:
        backfilled_sections: List[str] = []

        strategy_keys = [
            "scope_of_testing",
            "architecture_attack_surface_overview",
            "tool_recommendations",
            "coverage_matrix",
            "historical_incident_lessons",
            "assumptions",
            "limitations",
            "phased_strategy",
            "global_exit_criteria",
            "global_acceptance_criteria",
        ]
        for key in strategy_keys:
            value = strategy_doc.get(key)
            baseline_value = baseline_strategy_doc.get(key)
            if key == "architecture_attack_surface_overview":
                missing = self._is_missing_scalar(value)
            else:
                missing = not isinstance(value, list) or len(value) == 0
            if missing and baseline_value:
                strategy_doc[key] = baseline_value
                backfilled_sections.append(f"strategy.{key}")

        risk_summary = strategy_doc.get("risk_summary", {})
        if not isinstance(risk_summary, dict):
            risk_summary = {}
        baseline_risk_summary = (
            baseline_strategy_doc.get("risk_summary", {})
            if isinstance(baseline_strategy_doc.get("risk_summary", {}), dict)
            else {}
        )
        if (
            self._is_missing_scalar(risk_summary.get("overall_risk", ""))
            or self._is_missing_scalar(risk_summary.get("overall_score", ""))
        ) and baseline_risk_summary:
            strategy_doc["risk_summary"] = baseline_risk_summary
            backfilled_sections.append("strategy.risk_summary")

        if self._is_missing_estimation(strategy_doc.get("detailed_estimation_report", {})):
            baseline_estimation = baseline_strategy_doc.get("detailed_estimation_report", {})
            if baseline_estimation:
                strategy_doc["detailed_estimation_report"] = baseline_estimation
                backfilled_sections.append("strategy.detailed_estimation_report")

        for key in required_test_plan_headers:
            value = test_plan_doc.get(key)
            baseline_value = baseline_test_plan_doc.get(key)
            if self._is_empty_test_plan_section(key, value) and baseline_value:
                test_plan_doc[key] = baseline_value
                backfilled_sections.append(f"test_plan.{key}")

        compatibility_keys = [
            "scope_of_testing",
            "architecture_attack_surface_overview",
            "threat_mapping_to_features",
            "tool_recommendations",
            "coverage_matrix",
            "vulnerability_findings_strategy_driven",
            "historical_incident_lessons",
            "assumptions",
            "limitations",
            "phased_strategy",
            "global_exit_criteria",
            "global_acceptance_criteria",
        ]
        for key in compatibility_keys:
            value = test_plan_doc.get(key)
            baseline_value = baseline_test_plan_doc.get(key)
            missing = not value
            if key == "architecture_attack_surface_overview":
                missing = self._is_missing_scalar(value)
            if missing and baseline_value:
                test_plan_doc[key] = baseline_value
                backfilled_sections.append(f"test_plan.{key}")

        if self._is_missing_estimation(test_plan_doc.get("detailed_estimation_report", {})):
            baseline_estimation = baseline_test_plan_doc.get("detailed_estimation_report", {})
            if baseline_estimation:
                test_plan_doc["detailed_estimation_report"] = baseline_estimation
                backfilled_sections.append("test_plan.detailed_estimation_report")

        return strategy_doc, test_plan_doc, backfilled_sections

    def _llm_provider(self) -> str:
        if self.llm_client and getattr(self.llm_client, "config", None):
            return str(self.llm_client.config.normalized_provider or "none")
        return "none"

    def _strategy_llm_token_budget(self) -> Tuple[int, int]:
        provider = self._llm_provider()
        if provider in {"copilot_cli", "ollama_cli"}:
            return 2000, 1200
        if provider == "groq":
            return 2200, 1400
        if provider in {"anthropic", "gemini"}:
            return 5000, 3000
        if provider == "openai_compatible":
            # Local Ollama: generous budget since there's no cost and the context window is large
            return 6000, 3500
        return 3600, 2000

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

    def _strategy_user_prompt(self, prompt_input: Dict[str, Any]) -> str:
        return (
            "Generate the complete strategy and test plan content from the provided metadata and upstream context. "
            "Return strict JSON with keys: security_test_strategy_document(object), security_test_plan_document(object), "
            "findings(list), notes(list). "
            "Each finding must include title, description, severity, confidence, category, remediation, asset_token, "
            "endpoint_token, cwe_ids(list), cve_ids(list), standards_mapping(list), evidence_refs(list), "
            "needs_human_review(bool). "
            "Do not leave any required section empty. If evidence is limited, infer pragmatic enterprise-grade content "
            "from metadata and upstream outputs instead of returning empty strings/lists. "
            "Minimum expectations: scope_of_testing>=6 items, tool_recommendations>=4 categories, coverage_matrix>=8 rows, "
            "phased_strategy>=4 phases, and all test plan headers populated with meaningful text or rows. "
            "Do not output markdown, commentary, or prose outside JSON.\n\n"
            f"INPUT:\n{json.dumps(prompt_input)}"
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

        required_test_plan_headers = [
            "introduction",
            "scope_of_security_testing",
            "out_of_scope",
            "security_testing_objectives",
            "test_approach_strategy",
            "test_data_requirements",
            "entry_criteria",
            "exit_criteria",
            "security_test_scenarios_coverage",
            "threat_model_attack_surface",
            "tools_and_automation",
            "risk_assessment",
            "vulnerability_management_process",
            "compliance_requirements",
            "roles_and_responsibilities",
            "assumptions_and_dependencies",
            "appendix",
        ]

        compact_upstream_context = self._compact_upstream_context(shared_context)
        minimal_upstream_context = self._minimal_upstream_context(compact_upstream_context)
        llm_display_context = self._llm_display_context(display_ctx)
        requirements = {
            "strategy_exclude": [
                "risk_assessment",
                "threat_mapping_to_features",
                "vulnerability_findings_strategy_driven",
            ],
            "strategy_include": [
                "scope_of_testing",
                "architecture_attack_surface_overview",
                "tool_recommendations",
                "coverage_matrix",
                "historical_incident_lessons",
                "assumptions",
                "limitations",
                "phased_strategy",
                "global_exit_criteria",
                "global_acceptance_criteria",
                "detailed_estimation_report",
                "risk_summary",
            ],
        }
        prompt_input = {
            "run_id": request.run_id,
            "metadata": self._strategy_prompt_metadata(metadata, display_ctx),
            "display_context": llm_display_context,
            "upstream_agent_outputs": compact_upstream_context,
            "required_test_plan_headers": required_test_plan_headers,
            "requirements": requirements,
        }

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
                "display_context": llm_display_context,
                "upstream_agent_outputs": minimal_upstream_context,
                "required_test_plan_headers": required_test_plan_headers,
                "requirements": requirements,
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

        strategy_doc = response.get("security_test_strategy_document", {})
        test_plan_doc = response.get("security_test_plan_document", {})
        if not isinstance(strategy_doc, dict) or not isinstance(test_plan_doc, dict):
            raise RuntimeError("LLM response missing `security_test_strategy_document` or `security_test_plan_document`.")

        strategy_doc["run_id"] = request.run_id
        strategy_doc["metadata"] = self._strategy_metadata_base(
            metadata,
            display_ctx,
            content_source="llm",
            run_context=request.policy_context,
        )
        for key in ["risk_assessment", "threat_mapping_to_features", "vulnerability_findings_strategy_driven"]:
            strategy_doc.pop(key, None)

        test_plan_doc["run_id"] = request.run_id
        test_plan_doc["metadata"] = self._strategy_metadata_base(
            metadata,
            display_ctx,
            content_source="llm",
            run_context=request.policy_context,
        )

        for key in required_test_plan_headers:
            if key not in test_plan_doc:
                if key in {"introduction"}:
                    test_plan_doc[key] = ""
                elif key in {"threat_model_attack_surface", "risk_assessment", "assumptions_and_dependencies"}:
                    test_plan_doc[key] = {}
                else:
                    test_plan_doc[key] = []

        test_plan_doc.setdefault(
            "scope_of_testing",
            test_plan_doc.get("scope_of_security_testing", strategy_doc.get("scope_of_testing", [])),
        )
        test_plan_doc.setdefault(
            "architecture_attack_surface_overview",
            test_plan_doc.get("threat_model_attack_surface", {}).get(
                "overview",
                strategy_doc.get("architecture_attack_surface_overview", ""),
            )
            if isinstance(test_plan_doc.get("threat_model_attack_surface", {}), dict)
            else strategy_doc.get("architecture_attack_surface_overview", ""),
        )
        test_plan_doc.setdefault(
            "threat_mapping_to_features",
            test_plan_doc.get("threat_model_attack_surface", {}).get("threat_mapping", [])
            if isinstance(test_plan_doc.get("threat_model_attack_surface", {}), dict)
            else [],
        )
        test_plan_doc.setdefault("tool_recommendations", test_plan_doc.get("tools_and_automation", []))
        test_plan_doc.setdefault(
            "coverage_matrix",
            [
                {
                    "area": str(item.get("scenario", "")),
                    "technique": str(item.get("technique", "")),
                    "phase": str(item.get("phase", "")),
                    "coverage": str(item.get("coverage", "")),
                    "exit_signal": str(item.get("expected_outcome", "")),
                }
                for item in test_plan_doc.get("security_test_scenarios_coverage", [])
                if isinstance(item, dict)
            ],
        )
        test_plan_doc.setdefault("vulnerability_findings_strategy_driven", [])
        test_plan_doc.setdefault("historical_incident_lessons", strategy_doc.get("historical_incident_lessons", []))
        test_plan_doc.setdefault(
            "assumptions",
            test_plan_doc.get("assumptions_and_dependencies", {}).get("assumptions", [])
            if isinstance(test_plan_doc.get("assumptions_and_dependencies", {}), dict)
            else [],
        )
        test_plan_doc.setdefault("limitations", strategy_doc.get("limitations", []))
        test_plan_doc.setdefault("phased_strategy", test_plan_doc.get("test_approach_strategy", []))
        test_plan_doc.setdefault("global_exit_criteria", test_plan_doc.get("exit_criteria", []))
        test_plan_doc.setdefault("global_acceptance_criteria", [])
        test_plan_doc.setdefault(
            "detailed_estimation_report",
            strategy_doc.get(
                "detailed_estimation_report",
                {
                    "summary": {"total_effort_days": "N/A", "timeline_weeks": "N/A"},
                    "phase_effort_breakdown": [],
                    "resource_plan": [],
                },
            ),
        )

        test_plan_doc = self._sanitize_test_plan_doc(
            test_plan_doc=test_plan_doc,
            strategy_doc=strategy_doc,
            required_test_plan_headers=required_test_plan_headers,
        )
        strategy_doc = self._sanitize_strategy_doc(strategy_doc=strategy_doc, test_plan_doc=test_plan_doc)
        backfilled_sections: List[str] = []

        baseline_strategy_doc, baseline_test_plan_doc = self._build_llm_backfill_documents(
            request=request,
            shared_context=shared_context,
            display_ctx=display_ctx,
            required_test_plan_headers=required_test_plan_headers,
        )
        strategy_doc, test_plan_doc, backfilled_sections = self._apply_llm_content_backfill(
            strategy_doc=strategy_doc,
            test_plan_doc=test_plan_doc,
            baseline_strategy_doc=baseline_strategy_doc,
            baseline_test_plan_doc=baseline_test_plan_doc,
            required_test_plan_headers=required_test_plan_headers,
        )

        # Re-sanitize after backfill to keep output contracts consistent.
        test_plan_doc = self._sanitize_test_plan_doc(
            test_plan_doc=test_plan_doc,
            strategy_doc=strategy_doc,
            required_test_plan_headers=required_test_plan_headers,
        )
        strategy_doc = self._sanitize_strategy_doc(strategy_doc=strategy_doc, test_plan_doc=test_plan_doc)

        if "risk_summary" not in strategy_doc:
            risk = test_plan_doc.get("risk_assessment", {}) if isinstance(test_plan_doc.get("risk_assessment", {}), dict) else {}
            strategy_doc["risk_summary"] = {
                "overall_score": risk.get("overall_score", "N/A"),
                "overall_risk": risk.get("overall_risk", "medium"),
            }
        strategy_doc.setdefault("detailed_estimation_report", test_plan_doc.get("detailed_estimation_report", {}))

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
            "backfilled_sections": backfilled_sections,
        }
        return findings, outputs, notes

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        shared_context = shared_context or {}
        metadata = request.metadata

        asset_output = shared_context.get("asset_discovery", {})
        threat_output = shared_context.get("threat_modeling", {})
        sast_dast_output = shared_context.get("sast_dast_orchestration", {})
        api_output = shared_context.get("api_vulnerability_testing", {})
        fuzz_output = shared_context.get("fuzzing_pentest_automation", {})
        dependency_output = shared_context.get("dependency_cve_analysis", {})
        display_ctx = self._display_context(metadata)
        content_source = "deterministic"

        scope_of_testing = self._build_scope(metadata)
        architecture_overview = self._build_architecture_overview(metadata, asset_output, display_ctx)
        risk_assessment = self._build_risk_assessment(metadata)
        threat_mapping = self._build_threat_mapping(metadata, threat_output, display_ctx)
        tool_recommendations = self._build_tool_recommendations(metadata, sast_dast_output, api_output, fuzz_output, dependency_output)
        coverage_matrix = self._build_coverage_matrix(
            metadata=metadata,
            asset_output=asset_output,
            threat_output=threat_output,
            sast_dast_output=sast_dast_output,
            api_output=api_output,
            fuzz_output=fuzz_output,
            dependency_output=dependency_output,
        )
        historical_lessons = self._build_historical_lessons(metadata)
        assumptions, limitations = self._build_assumptions_limitations(
            metadata=metadata,
            shared_context=shared_context,
        )
        phased_strategy = self._build_phased_strategy(metadata)
        global_exit_criteria, global_acceptance_criteria = self._build_global_criteria(risk_assessment)
        estimation_report = self._build_estimation_report(phased_strategy, risk_assessment)
        strategy_findings = self._build_strategy_findings(risk_assessment, threat_mapping, coverage_matrix)

        strategy_payload = {
            "run_id": request.run_id,
            "metadata": self._strategy_metadata_base(
                metadata,
                display_ctx,
                content_source=content_source,
                run_context=request.policy_context,
            ),
            "scope_of_testing": scope_of_testing,
            "architecture_attack_surface_overview": architecture_overview,
            "risk_assessment": risk_assessment,
            "threat_mapping_to_features": threat_mapping,
            "tool_recommendations": tool_recommendations,
            "coverage_matrix": coverage_matrix,
            "historical_incident_lessons": historical_lessons,
            "assumptions": assumptions,
            "limitations": limitations,
            "phased_strategy": phased_strategy,
            "global_exit_criteria": global_exit_criteria,
            "global_acceptance_criteria": global_acceptance_criteria,
            "detailed_estimation_report": estimation_report,
        }
        test_plan_payload = self._build_test_plan_payload(
            run_id=request.run_id,
            metadata=metadata,
            display_ctx=display_ctx,
            scope_of_testing=scope_of_testing,
            architecture_overview=architecture_overview,
            risk_assessment=risk_assessment,
            threat_mapping=threat_mapping,
            tool_recommendations=tool_recommendations,
            coverage_matrix=coverage_matrix,
            assumptions=assumptions,
            limitations=limitations,
            phased_strategy=phased_strategy,
            global_exit_criteria=global_exit_criteria,
            global_acceptance_criteria=global_acceptance_criteria,
            estimation_report=estimation_report,
            strategy_findings=strategy_findings,
            content_source=content_source,
            run_context=request.policy_context,
        )

        strategy_core_payload = dict(strategy_payload)
        strategy_core_payload["risk_summary"] = {
            "overall_score": risk_assessment.get("overall_score", "N/A"),
            "overall_risk": risk_assessment.get("overall_risk", "medium"),
        }
        strategy_core_payload.pop("risk_assessment", None)
        strategy_core_payload.pop("threat_mapping_to_features", None)
        strategy_core_payload.pop("vulnerability_findings_strategy_driven", None)

        report_dir = request.policy_context.get("strategy_report_dir") or os.getenv("STRATEGY_REPORT_DIR", "reports")
        exports = export_strategy_reports(
            strategy_document=strategy_core_payload,
            test_plan_document=test_plan_payload,
            base_dir=report_dir,
            run_id=request.run_id,
            tenant_id=metadata.tenant_id,
        )

        findings: List[Finding] = []
        overall = risk_assessment["overall_risk"]
        if overall in {"high", "critical"}:
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title="Comprehensive security strategy execution is mandatory",
                    description="Risk scoring indicates high-impact exposure. Execute full phased strategy before release.",
                    severity=Severity.HIGH if overall == "high" else Severity.CRITICAL,
                    confidence=0.89,
                    category="strategy_governance",
                    remediation="Apply phased strategy, enforce exit criteria, and require executive signoff for residual risk.",
                    asset_token=metadata.artifact.name_token,
                    standards_mapping=["NIST_SSDF_PO.4", "OWASP_ASVS_1"],
                    evidence_refs=[f"overall_risk={overall}", f"overall_score={risk_assessment['overall_score']}"],
                )
            )

        if limitations:
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title="Strategy confidence constrained by missing context",
                    description="The strategy includes assumptions due to partial architecture/runtime evidence.",
                    severity=Severity.MEDIUM,
                    confidence=0.77,
                    category="strategy_limitations",
                    remediation="Add architecture diagram, trust boundaries, and runtime telemetry evidence for tighter strategy calibration.",
                    asset_token=metadata.artifact.name_token,
                    standards_mapping=["NIST_SSDF_PO.1"],
                    evidence_refs=[f"limitations_count={len(limitations)}"],
                    needs_human_review=True,
                )
            )

        outputs = {
            "security_test_strategy_document": strategy_core_payload,
            "security_test_plan_document": test_plan_payload,
            "exported_reports": exports,
        }
        return findings, outputs

    def _build_strategy_findings(
        self,
        risk_assessment: Dict[str, Any],
        threat_mapping: List[Dict[str, Any]],
        coverage_matrix: List[Dict[str, Any]],
    ) -> List[Dict[str, str]]:
        risk = str(risk_assessment.get("overall_risk", "medium")).lower()
        findings: List[Dict[str, str]] = []

        for idx, item in enumerate(threat_mapping[:10], start=1):
            feature = str(item.get("feature", "Feature"))
            threats = item.get("threats", [])
            threat_text = ", ".join(str(value) for value in threats) if isinstance(threats, list) else str(threats)
            lowered = feature.lower()

            severity = "medium"
            if any(marker in lowered for marker in ["admin", "auth", "login", "token", "payment", "transfer"]):
                severity = "high"
            if risk in {"critical"}:
                severity = "critical" if severity == "high" else "high"
            if risk in {"low"} and severity == "medium":
                severity = "low"

            validation = "Manual verification and abuse-case validation"
            if coverage_matrix:
                linked = coverage_matrix[(idx - 1) % len(coverage_matrix)]
                validation = (
                    f"{str(linked.get('technique', 'Control verification'))} "
                    f"in {str(linked.get('phase', 'planned phase'))}"
                )

            findings.append(
                {
                    "id": f"STRAT-F{idx:02d}",
                    "title": feature,
                    "threat": threat_text,
                    "severity": severity,
                    "validation": validation,
                }
            )

        return findings

    def _build_scope(self, metadata: Any) -> List[str]:
        scope = [
            "Application asset discovery and external attack surface validation",
            "Threat modeling and misuse-case mapping from story context",
            "SAST/SCA orchestration in CI and release gates",
            "API security validation (OWASP API Top 10)",
            "Dynamic security testing (DAST) for auth/session/input flaws",
            "Fuzzing and adversarial abuse simulation",
            "Remediation validation and closure verification",
        ]
        if metadata.security_context.internet_exposed:
            scope.append("External recon and perimeter hardening checks for internet-facing assets")
        if metadata.security_context.data_classification in {"confidential", "restricted"}:
            scope.append("Sensitive-data handling validation (encryption, tokenization, least privilege)")
        return scope

    def _build_architecture_overview(self, metadata: Any, asset_output: Dict[str, Any], display_ctx: Dict[str, Any]) -> str:
        graph = asset_output.get("asset_graph", {})
        nodes = graph.get("nodes", [])
        edges = graph.get("edges", [])
        edge_count = len(edges)
        endpoint_count = len(display_ctx.get("endpoints", []))
        if endpoint_count == 0:
            endpoint_count = len(metadata.artifact.endpoint_tokens)
        display_nodes = [self._resolve_display(str(node), display_ctx) for node in nodes[:12]]
        artifact_name = display_ctx.get("artifact_name", metadata.artifact.name_token)

        return (
            f"The target `{artifact_name}` is treated as `{metadata.artifact.type.value}` with "
            f"{endpoint_count} discovered endpoint(s) and {edge_count} modeled trust relationship(s). "
            f"Internet exposure is set to `{metadata.security_context.internet_exposed}`. "
            f"Observed architecture nodes include: {', '.join(display_nodes) if display_nodes else 'limited evidence available'}."
        )

    def _build_risk_assessment(self, metadata: Any) -> Dict[str, Any]:
        classification_weights = {
            "public": 20,
            "internal": 35,
            "confidential": 65,
            "restricted": 80,
            "financial": 80,
        }
        criticality_weights = {
            "low": 20,
            "medium": 45,
            "high": 70,
            "critical": 85,
        }

        data_score = classification_weights.get(metadata.security_context.data_classification.lower(), 45)
        criticality_score = criticality_weights.get(metadata.security_context.business_criticality.lower(), 45)
        exposure_score = 80 if metadata.security_context.internet_exposed else 35

        auth = [item.lower() for item in metadata.tech_context.auth]
        auth_score = 40
        if not auth:
            auth_score = 75
        elif any(item in auth for item in ["oauth2", "jwt", "mfa", "sso"]):
            auth_score = 35

        endpoint_surface_score = min(85, 25 + len(metadata.artifact.endpoint_tokens) * 8)

        overall_score = round(
            (data_score * 0.25)
            + (criticality_score * 0.25)
            + (exposure_score * 0.2)
            + (auth_score * 0.15)
            + (endpoint_surface_score * 0.15),
            2,
        )

        if overall_score >= 80:
            overall_risk = "critical"
        elif overall_score >= 65:
            overall_risk = "high"
        elif overall_score >= 45:
            overall_risk = "medium"
        else:
            overall_risk = "low"

        return {
            "overall_score": overall_score,
            "overall_risk": overall_risk,
            "dimensions": {
                "data_sensitivity": data_score,
                "business_criticality": criticality_score,
                "internet_exposure": exposure_score,
                "authentication_strength": auth_score,
                "endpoint_surface": endpoint_surface_score,
            },
            "scoring_method": "Weighted composite (data 25%, business 25%, exposure 20%, auth 15%, endpoint 15%)",
        }

    def _build_threat_mapping(self, metadata: Any, threat_output: Dict[str, Any], display_ctx: Dict[str, Any]) -> List[Dict[str, Any]]:
        features: List[str] = []
        display_endpoints = display_ctx.get("endpoints", []) if isinstance(display_ctx.get("endpoints", []), list) else []
        if display_endpoints:
            features.extend([str(item) for item in display_endpoints[:10]])
        else:
            features.extend([self._resolve_display(endpoint, display_ctx) for endpoint in metadata.artifact.endpoint_tokens[:10]])
        features.extend(metadata.story.acceptance_criteria_masked[:6])
        if metadata.story.summary_masked:
            features.append(metadata.story.summary_masked)

        threat_matrix = threat_output.get("threat_matrix", [])
        generic_threats = [item.get("threat") for item in threat_matrix if isinstance(item, dict) and item.get("threat")]
        if not generic_threats:
            generic_threats = [
                "Broken authentication/session control",
                "Broken object-level authorization",
                "Injection/data tampering",
                "Privilege escalation",
            ]

        mapping: List[Dict[str, Any]] = []
        for feature in features:
            low = str(feature).lower()
            threats = list(generic_threats[:2])

            if any(marker in low for marker in ["auth", "login", "token", "oauth", "jwt"]):
                threats = ["Credential/session abuse", "Token replay or scope escalation"]
            elif any(marker in low for marker in ["transfer", "payment", "wallet", "transaction"]):
                threats = ["Transaction tampering", "Fraud and replay abuse"]
            elif any(marker in low for marker in ["admin", "role", "permission"]):
                threats = ["Privilege escalation", "Broken function-level authorization"]
            elif any(marker in low for marker in ["upload", "import", "file"]):
                threats = ["Malicious file ingestion", "Deserialization / parser abuse"]

            mapping.append({"feature": str(feature), "threats": threats})

        # Deduplicate by feature label
        seen = set()
        unique: List[Dict[str, Any]] = []
        for item in mapping:
            key = item["feature"]
            if key in seen:
                continue
            seen.add(key)
            unique.append(item)
        return unique[:15]

    def _build_tool_recommendations(
        self,
        metadata: Any,
        sast_dast_output: Dict[str, Any],
        api_output: Dict[str, Any],
        fuzz_output: Dict[str, Any],
        dependency_output: Dict[str, Any],
    ) -> List[Dict[str, Any]]:
        languages = [item.lower() for item in metadata.tech_context.languages]
        sast_tools: List[Dict[str, str]] = [
            {
                "name": "Semgrep",
                "license_model": "Open Source (Community) / Paid (Semgrep AppSec Platform)",
                "primary_use": "Rule-based SAST checks and custom policy enforcement in CI gates",
            },
            {
                "name": "CodeQL",
                "license_model": "Open Source for OSS / Paid with GitHub Advanced Security",
                "primary_use": "Dataflow-driven static analysis for complex vulnerability variants",
            },
        ]
        if "java" in languages:
            sast_tools.append(
                {
                    "name": "SpotBugs",
                    "license_model": "Open Source",
                    "primary_use": "Java bytecode security bug pattern detection",
                }
            )
        if any(item in languages for item in ["javascript", "typescript"]):
            sast_tools.append(
                {
                    "name": "ESLint Security Plugin",
                    "license_model": "Open Source",
                    "primary_use": "JavaScript/TypeScript insecure code pattern linting",
                }
            )

        dependency_tools: List[Dict[str, str]] = [
            {
                "name": "OSV-Scanner",
                "license_model": "Open Source",
                "primary_use": "Dependency and SBOM vulnerability resolution using OSV data",
            },
            {
                "name": "Trivy",
                "license_model": "Open Source",
                "primary_use": "Container, IaC, and dependency CVE scanning in build pipelines",
            },
            {
                "name": "Snyk",
                "license_model": "Freemium / Paid",
                "primary_use": "Developer workflow integration with policy-based remediation guidance",
            },
        ]
        if dependency_output.get("dependency_risks"):
            dependency_tools.append(
                {
                    "name": "Dependency-Track",
                    "license_model": "Open Source",
                    "primary_use": "Continuous portfolio-level component risk governance",
                }
            )

        return [
            {
                "category": "SAST",
                "related_tasks": [
                    "Static code security scanning",
                    "Pull-request security gates",
                    "Custom secure-coding policy enforcement",
                ],
                "tools": sast_tools,
                "rationale": "Static analysis is required for early defect prevention before runtime testing.",
            },
            {
                "category": "DAST",
                "related_tasks": [
                    "Authenticated dynamic testing",
                    "Session/authentication misuse validation",
                    "Runtime misconfiguration detection",
                ],
                "tools": [
                    {
                        "name": "OWASP ZAP",
                        "license_model": "Open Source",
                        "primary_use": "Automated baseline and authenticated DAST scanning",
                    },
                    {
                        "name": "Burp Suite Enterprise",
                        "license_model": "Paid",
                        "primary_use": "Enterprise-grade scanning and verification workflows",
                    },
                ],
                "rationale": "DAST validates exploitability in deployed environments where static checks are insufficient.",
            },
            {
                "category": "API Security",
                "related_tasks": [
                    "OpenAPI contract and negative-case testing",
                    "BOLA/BFLA-style authorization validation",
                    "Schema and payload abuse testing",
                ],
                "tools": [
                    {
                        "name": "Schemathesis",
                        "license_model": "Open Source",
                        "primary_use": "Specification-driven API fuzzing and contract conformance testing",
                    },
                    {
                        "name": "Postman/Newman",
                        "license_model": "Freemium / Paid",
                        "primary_use": "Reusable authenticated API regression and security suites",
                    },
                    {
                        "name": "42Crunch",
                        "license_model": "Paid",
                        "primary_use": "API posture scoring and shift-left governance on API definitions",
                    },
                ],
                "rationale": "Dedicated API tooling improves OWASP API Top 10 coverage and authorization abuse detection.",
            },
            {
                "category": "Fuzzing and Pentest Automation",
                "related_tasks": [
                    "Stateful protocol/API fuzzing",
                    "Crash and parser abuse detection",
                    "Adversarial payload resilience validation",
                ],
                "tools": [
                    {
                        "name": "boofuzz",
                        "license_model": "Open Source",
                        "primary_use": "Mutation-based fuzzing for protocol and parser robustness testing",
                    },
                    {
                        "name": "RESTler",
                        "license_model": "Open Source",
                        "primary_use": "Stateful REST API fuzzing with sequence-aware payload generation",
                    },
                ],
                "rationale": "Fuzzing plus pentest automation reveals edge-case exploit paths missed by scripted tests.",
            },
            {
                "category": "Dependency and Supply Chain",
                "related_tasks": [
                    "SBOM and dependency risk scanning",
                    "Container/image vulnerability controls",
                    "Risk-based patch prioritization",
                ],
                "tools": dependency_tools,
                "rationale": "Supply-chain exposure is a major attack path and must be continuously governed.",
            },
            {
                "category": "Orchestration and Reporting",
                "related_tasks": [
                    "Agent execution orchestration",
                    "Evidence aggregation and reporting",
                    "Ticketed remediation tracking",
                ],
                "tools": [
                    {
                        "name": "Security Agent Mesh",
                        "license_model": "Internal Platform",
                        "primary_use": "Cross-agent execution, result correlation, and policy-based routing",
                    },
                    {
                        "name": "Streamlit / FastAPI",
                        "license_model": "Open Source",
                        "primary_use": "Dashboarding, analyst workflows, and API-first integration",
                    },
                    {
                        "name": "Jira Integration",
                        "license_model": "Paid",
                        "primary_use": "Defect intake, remediation assignment, and closure evidence workflows",
                    },
                ],
                "rationale": "Orchestration ensures repeatability, auditability, and operational governance at scale.",
            },
        ]

    def _build_coverage_matrix(
        self,
        *,
        metadata: Any,
        asset_output: Dict[str, Any],
        threat_output: Dict[str, Any],
        sast_dast_output: Dict[str, Any],
        api_output: Dict[str, Any],
        fuzz_output: Dict[str, Any],
        dependency_output: Dict[str, Any],
    ) -> List[Dict[str, Any]]:
        matrix: List[Dict[str, Any]] = []

        graph = asset_output.get("asset_graph", {}) if isinstance(asset_output.get("asset_graph", {}), dict) else {}
        node_count = len(graph.get("nodes", [])) if isinstance(graph.get("nodes", []), list) else 0
        trust_boundary_count = (
            len(asset_output.get("trust_boundaries", []))
            if isinstance(asset_output.get("trust_boundaries", []), list)
            else 0
        )
        unknown_asset_count = (
            len(asset_output.get("unknown_assets", []))
            if isinstance(asset_output.get("unknown_assets", []), list)
            else 0
        )
        if node_count > 0 or trust_boundary_count > 0:
            matrix.append(
                {
                    "area": "Asset Discovery",
                    "technique": "Attack surface graphing and trust-boundary analysis",
                    "phase": "Phase 1",
                    "coverage": (
                        f"{node_count} assets modeled, {trust_boundary_count} trust boundaries, "
                        f"{unknown_asset_count} unknown assets"
                    ),
                    "exit_signal": "Unknown asset backlog triaged and perimeter exposure validated",
                }
            )
        else:
            matrix.append(
                {
                    "area": "Asset Discovery",
                    "technique": "Pending",
                    "phase": "Phase 1",
                    "coverage": "Awaiting asset_discovery output for accurate attack-surface coverage",
                    "exit_signal": "Execute asset_discovery agent and refresh scope baseline",
                }
            )

        threat_matrix = threat_output.get("threat_matrix", [])
        threat_count = len(threat_matrix) if isinstance(threat_matrix, list) else 0
        if threat_count > 0:
            matrix.append(
                {
                    "area": "Threat Modeling",
                    "technique": "STRIDE + abuse-case mapping",
                    "phase": "Phase 2",
                    "coverage": f"{threat_count} threat hypotheses mapped to features/endpoints",
                    "exit_signal": "Threat model reviewed with control-gap owners",
                }
            )
        else:
            matrix.append(
                {
                    "area": "Threat Modeling",
                    "technique": "Pending",
                    "phase": "Phase 2",
                    "coverage": "Threat matrix not available from threat_modeling agent",
                    "exit_signal": "Run threat_modeling agent before finalizing risk-driven test design",
                }
            )

        scan_plan = sast_dast_output.get("scan_plan", {}) if isinstance(sast_dast_output.get("scan_plan", {}), dict) else {}
        sast_rulesets = scan_plan.get("sast_rulesets", [])
        dast_profiles = scan_plan.get("dast_profiles", [])
        has_scan_data = isinstance(sast_rulesets, list) and isinstance(dast_profiles, list) and (sast_rulesets or dast_profiles)
        dependency_risks = dependency_output.get("dependency_risks", [])
        dependency_count = len(dependency_risks) if isinstance(dependency_risks, list) else 0
        if has_scan_data or dependency_count > 0:
            matrix.append(
                {
                    "area": "SAST/SCA",
                    "technique": "Static analysis + dependency risk triage",
                    "phase": "Phase 3",
                    "coverage": (
                        f"SAST rulesets: {len(sast_rulesets) if isinstance(sast_rulesets, list) else 0}, "
                        f"DAST profiles: {len(dast_profiles) if isinstance(dast_profiles, list) else 0}, "
                        f"dependency risks: {dependency_count}"
                    ),
                    "exit_signal": "No unresolved critical code or supply-chain findings",
                }
            )
        else:
            matrix.append(
                {
                    "area": "SAST/SCA",
                    "technique": "Pending",
                    "phase": "Phase 3",
                    "coverage": "Scan orchestration/dependency evidence not available from upstream agents",
                    "exit_signal": "Run sast_dast_orchestration and dependency_cve_analysis agents",
                }
            )

        priority_endpoints = api_output.get("priority_endpoints", [])
        endpoint_count = len(priority_endpoints) if isinstance(priority_endpoints, list) else 0
        if endpoint_count > 0:
            matrix.append(
                {
                    "area": "DAST/API",
                    "technique": "Authenticated endpoint abuse testing",
                    "phase": "Phase 4",
                    "coverage": f"{endpoint_count} prioritized endpoints for OWASP API Top 10 validation",
                    "exit_signal": "High-risk API test cases executed with evidence",
                }
            )
        else:
            matrix.append(
                {
                    "area": "DAST/API",
                    "technique": "Pending",
                    "phase": "Phase 4",
                    "coverage": "No prioritized API endpoint list found in api_vulnerability_testing output",
                    "exit_signal": "Run api_vulnerability_testing agent for endpoint-level coverage planning",
                }
            )

        fuzz_plan = fuzz_output.get("fuzz_plan", {}) if isinstance(fuzz_output.get("fuzz_plan", {}), dict) else {}
        fuzz_targets = fuzz_plan.get("targets", [])
        fuzz_target_count = len(fuzz_targets) if isinstance(fuzz_targets, list) else 0
        if fuzz_target_count > 0:
            matrix.append(
                {
                    "area": "Fuzzing/Pentest",
                    "technique": "Stateful fuzzing and adversarial simulation",
                    "phase": "Phase 4",
                    "coverage": f"{fuzz_target_count} fuzz targets with payload strategy planning",
                    "exit_signal": "No unretriaged crash, parser abuse, or auth-logic bypass",
                }
            )
        else:
            matrix.append(
                {
                    "area": "Fuzzing/Pentest",
                    "technique": "Pending",
                    "phase": "Phase 4",
                    "coverage": "Fuzzing target plan is not available from fuzzing_pentest_automation",
                    "exit_signal": "Run fuzzing_pentest_automation agent to establish adversarial coverage",
                }
            )

        matrix.append(
            {
                "area": "Remediation Verification",
                "technique": "Retest and closure evidence validation",
                "phase": "Phase 5",
                "coverage": "Critical/high findings closure verification and residual risk governance",
                "exit_signal": "Release criteria met with accountable risk acceptance",
            }
        )

        if metadata.security_context.internet_exposed:
            matrix.append(
                {
                    "area": "Perimeter Hardening",
                    "technique": "External reconnaissance and edge-control validation",
                    "phase": "Phase 1",
                    "coverage": "Public entry points and gateway/WAF posture",
                    "exit_signal": "No exposed sensitive debug/admin paths",
                }
            )

        return matrix

    def _build_historical_lessons(self, metadata: Any) -> List[str]:
        lessons = [
            "Broken object-level authorization defects often evade unit tests and require dedicated abuse-case checks.",
            "Token/session misconfiguration in public APIs leads to lateral privilege drift under load and retries.",
            "Dependency vulnerabilities become high-risk when internet exposure and reachable code paths align.",
        ]

        summary_text = (metadata.story.summary_masked + " " + metadata.story.description_masked).lower()
        if any(marker in summary_text for marker in ["payment", "transfer", "wallet", "transaction"]):
            lessons.append("Transaction workflows need anti-replay and tamper-resistant state validation to prevent fraud abuse.")
        if any(marker in summary_text for marker in ["admin", "role", "permission"]):
            lessons.append("Administrative endpoints need stronger role boundary tests and independent negative authorization suites.")

        return lessons

    def _build_assumptions_limitations(
        self,
        metadata: Any,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[str], List[str]]:
        assumptions = [
            "Masked metadata preserves correct business and technical semantics from upstream systems.",
            "CI/CD can enforce security gates for critical and high findings.",
            "Test environments provide representative auth and data-flow behavior.",
        ]

        limitations = []
        if not metadata.artifact.endpoint_tokens:
            limitations.append("Endpoint inventory is limited; API coverage may miss undocumented routes.")
        if not metadata.tech_context.languages and not metadata.tech_context.frameworks:
            limitations.append("Technology stack details are incomplete, reducing tool tuning precision.")
        if not metadata.story.acceptance_criteria_masked:
            limitations.append("Acceptance criteria are sparse; threat-to-feature mapping is partially inferred.")

        context = shared_context if isinstance(shared_context, dict) else {}
        required_agents = [
            "asset_discovery",
            "threat_modeling",
            "sast_dast_orchestration",
            "api_vulnerability_testing",
            "fuzzing_pentest_automation",
            "dependency_cve_analysis",
        ]
        missing_agents = [agent_id for agent_id in required_agents if not isinstance(context.get(agent_id), dict)]
        if missing_agents:
            limitations.append(
                "Upstream evidence missing from agent outputs: "
                + ", ".join(missing_agents)
                + ". Coverage and estimations are provisional until those agents are executed."
            )

        return assumptions, limitations

    def _build_phased_strategy(self, metadata: Any) -> List[Dict[str, Any]]:
        return [
            {
                "phase": 1,
                "name": "Discovery and Scope Finalization",
                "objective": "Establish complete attack surface and testing boundaries.",
                "activities": [
                    "Ingest Jira stories and architectural context",
                    "Validate asset inventory and internet exposure",
                    "Finalize in-scope/out-of-scope components",
                ],
                "entry_criteria": ["Story intake complete", "Environment access approved"],
                "exit_criteria": ["Scope signed off", "Attack-surface baseline published"],
                "deliverables": ["Scope statement", "Attack-surface overview"],
                "estimated_effort_days": 2,
            },
            {
                "phase": 2,
                "name": "Threat Modeling and Test Design",
                "objective": "Map threats to features and define evidence-backed test cases.",
                "activities": [
                    "STRIDE modeling",
                    "Misuse-case derivation from Jira stories",
                    "Coverage matrix and risk scoring finalization",
                ],
                "entry_criteria": ["Phase 1 complete"],
                "exit_criteria": ["Threat model approved", "Coverage matrix baselined"],
                "deliverables": ["Threat model", "Coverage matrix", "Risk assessment"],
                "estimated_effort_days": 3,
            },
            {
                "phase": 3,
                "name": "Shift-left Static and Dependency Validation",
                "objective": "Detect vulnerable patterns early in build and dependency lifecycle.",
                "activities": ["Run SAST", "Run SCA/SBOM checks", "Define CI/CD fail gates"],
                "entry_criteria": ["Threat model available", "Repository/build pipeline access available"],
                "exit_criteria": ["No unresolved critical SAST/SCA issues"],
                "deliverables": ["SAST/SCA findings", "Gate policy"],
                "estimated_effort_days": 3,
            },
            {
                "phase": 4,
                "name": "Dynamic/API/Fuzzing and Pentest Automation",
                "objective": "Validate runtime behavior under adversarial and abusive conditions.",
                "activities": ["DAST execution", "API abuse tests", "Fuzzing and exploit simulation"],
                "entry_criteria": ["Deployable test build", "Test credentials and safe scope controls"],
                "exit_criteria": ["Critical/high runtime issues triaged and assigned"],
                "deliverables": ["Runtime findings report", "Exploitability evidence"],
                "estimated_effort_days": 4,
            },
            {
                "phase": 5,
                "name": "Remediation, Retest, and Release Governance",
                "objective": "Close findings with evidence and align release to security exit gates.",
                "activities": ["Remediation tracking", "Retest", "Residual risk review"],
                "entry_criteria": ["Fixes deployed to validation environment"],
                "exit_criteria": ["Exit criteria met", "Stakeholder signoff"],
                "deliverables": ["Closure report", "Residual risk register", "Go/No-go recommendation"],
                "estimated_effort_days": 3,
            },
        ]

    def _build_global_criteria(self, risk_assessment: Dict[str, Any]) -> Tuple[List[str], List[str]]:
        global_exit_criteria = [
            "All critical findings resolved and retested.",
            "High findings either resolved or formally risk-accepted by accountable owner.",
            "Security test evidence attached to release artifacts.",
            "No open exploitable authz/authn bypass in scoped critical paths.",
        ]

        if risk_assessment["overall_risk"] in {"high", "critical"}:
            global_exit_criteria.append("Executive security signoff completed for production deployment.")

        global_acceptance_criteria = [
            "Threat-to-feature mapping complete and reviewed.",
            "Coverage matrix demonstrates required depth for in-scope attack classes.",
            "Tooling execution logs and reproducible evidence retained.",
            "Residual risk decisions are documented with business owners.",
        ]

        return global_exit_criteria, global_acceptance_criteria

    def _build_estimation_report(self, phased_strategy: List[Dict[str, Any]], risk_assessment: Dict[str, Any]) -> Dict[str, Any]:
        multiplier = 1.0
        if risk_assessment["overall_risk"] == "high":
            multiplier = 1.15
        elif risk_assessment["overall_risk"] == "critical":
            multiplier = 1.3

        phase_effort_breakdown: List[Dict[str, Any]] = []
        total_days = 0.0
        for phase in phased_strategy:
            adjusted = round(phase["estimated_effort_days"] * multiplier, 2)
            total_days += adjusted
            phase_effort_breakdown.append(
                {
                    "phase": phase["phase"],
                    "name": phase["name"],
                    "base_effort_days": phase["estimated_effort_days"],
                    "risk_adjusted_effort_days": adjusted,
                    "roles": "Security Lead, AppSec Engineer, QA Security Analyst",
                }
            )

        total_hours = round(total_days * 8, 2)
        timeline_weeks = round(total_days / 5, 2)

        return {
            "summary": {
                "risk_multiplier": multiplier,
                "total_effort_days": round(total_days, 2),
                "total_effort_hours": total_hours,
                "timeline_weeks": timeline_weeks,
                "confidence": "medium-high",
            },
            "phase_effort_breakdown": phase_effort_breakdown,
            "resource_plan": [
                {"role": "Security Lead", "allocation": "0.5 FTE"},
                {"role": "AppSec Engineer", "allocation": "1.0 FTE"},
                {"role": "QA Security Analyst", "allocation": "0.5 FTE"},
                {"role": "Dev Team SME", "allocation": "0.25 FTE"},
            ],
            "format_exports": ["json", "markdown", "html", "csv", "xlsx", "pdf"],
        }

    def _build_test_plan_payload(
        self,
        *,
        run_id: str,
        metadata: Any,
        display_ctx: Dict[str, Any],
        content_source: str,
        run_context: Optional[Dict[str, Any]] = None,
        scope_of_testing: List[str],
        architecture_overview: str,
        risk_assessment: Dict[str, Any],
        threat_mapping: List[Dict[str, Any]],
        tool_recommendations: List[Dict[str, Any]],
        coverage_matrix: List[Dict[str, Any]],
        assumptions: List[str],
        limitations: List[str],
        phased_strategy: List[Dict[str, Any]],
        global_exit_criteria: List[str],
        global_acceptance_criteria: List[str],
        estimation_report: Dict[str, Any],
        strategy_findings: List[Dict[str, str]],
    ) -> Dict[str, Any]:
        approach_rows: List[Dict[str, Any]] = []
        for phase in phased_strategy:
            approach_rows.append(
                {
                    "phase": f"Phase {phase.get('phase', '')}",
                    "name": str(phase.get("name", "")),
                    "objective": str(phase.get("objective", "")),
                    "activities": list(phase.get("activities", [])),
                    "deliverables": list(phase.get("deliverables", [])),
                }
            )

        scenario_rows: List[Dict[str, Any]] = []
        for idx, row in enumerate(coverage_matrix, start=1):
            mapped = threat_mapping[(idx - 1) % len(threat_mapping)] if threat_mapping else {}
            scenario_rows.append(
                {
                    "scenario_id": f"SCN-{idx:02d}",
                    "scenario": str(mapped.get("feature", row.get("area", "Security control validation"))),
                    "technique": str(row.get("technique", "")),
                    "phase": str(row.get("phase", "")),
                    "coverage": str(row.get("coverage", "")),
                    "expected_outcome": str(row.get("exit_signal", "")),
                }
            )

        introduction = (
            f"This security test plan governs execution for `{display_ctx.get('artifact_name', metadata.artifact.name_token)}` "
            f"mapped from `{display_ctx.get('project', metadata.source.project)}` / "
            f"`{display_ctx.get('issue_key', metadata.source.issue_token)}`. "
            f"The application is currently rated `{risk_assessment.get('overall_risk', 'medium')}` "
            f"({risk_assessment.get('overall_score', 'N/A')}/100), requiring phased security verification "
            "before production approval."
        )

        metadata_payload = self._strategy_metadata_base(
            metadata,
            display_ctx,
            content_source=content_source,
            run_context=run_context,
        )

        assumptions_with_context = list(assumptions)
        assumptions_with_context.extend(
            [
                "Security test credentials provide role-based access to all in-scope flows.",
                "Test environment mirrors production control-plane configurations for auth and network policy.",
            ]
        )

        dependencies = self._build_dependencies(metadata, limitations)
        out_of_scope = self._build_out_of_scope(metadata)
        compliance_requirements = self._build_compliance_requirements(metadata)
        objectives = self._build_security_testing_objectives(risk_assessment)
        test_data_requirements = self._build_test_data_requirements(metadata)
        vulnerability_management_process = self._build_vulnerability_management_process()
        roles = self._build_roles_and_responsibilities(display_ctx)
        appendix = self._build_test_plan_appendix(metadata, estimation_report)

        return {
            "run_id": run_id,
            "metadata": metadata_payload,
            "introduction": introduction,
            "scope_of_security_testing": scope_of_testing,
            "out_of_scope": out_of_scope,
            "security_testing_objectives": objectives,
            "test_approach_strategy": approach_rows,
            "test_data_requirements": test_data_requirements,
            "entry_criteria": sorted({item for phase in phased_strategy for item in phase.get("entry_criteria", [])}),
            "exit_criteria": list(global_exit_criteria),
            "security_test_scenarios_coverage": scenario_rows,
            "threat_model_attack_surface": {
                "overview": architecture_overview,
                "threat_mapping": threat_mapping,
                "critical_attack_paths": [item.get("threat", "") for item in strategy_findings[:5]],
            },
            "tools_and_automation": tool_recommendations,
            "risk_assessment": risk_assessment,
            "vulnerability_management_process": vulnerability_management_process,
            "compliance_requirements": compliance_requirements,
            "roles_and_responsibilities": roles,
            "assumptions_and_dependencies": {
                "assumptions": assumptions_with_context,
                "dependencies": dependencies,
            },
            "appendix": appendix,
            # Compatibility fields used by dashboard and downstream exports.
            "scope_of_testing": scope_of_testing,
            "architecture_attack_surface_overview": architecture_overview,
            "threat_mapping_to_features": threat_mapping,
            "tool_recommendations": tool_recommendations,
            "coverage_matrix": coverage_matrix,
            "vulnerability_findings_strategy_driven": strategy_findings,
            "historical_incident_lessons": self._build_historical_lessons(metadata),
            "assumptions": assumptions_with_context,
            "limitations": limitations,
            "phased_strategy": phased_strategy,
            "global_exit_criteria": global_exit_criteria,
            "global_acceptance_criteria": global_acceptance_criteria,
            "detailed_estimation_report": estimation_report,
        }

    def _build_out_of_scope(self, metadata: Any) -> List[str]:
        out_of_scope = [
            "Physical security testing and social engineering campaigns.",
            "Load/performance testing unrelated to security control behavior.",
            "Third-party SaaS platforms without explicit testing authorization.",
            "Production destructive testing without approved maintenance windows.",
        ]
        if not metadata.security_context.internet_exposed:
            out_of_scope.append("Unapproved external internet reconnaissance against non-public assets.")
        return out_of_scope

    def _build_security_testing_objectives(self, risk_assessment: Dict[str, Any]) -> List[str]:
        objectives = [
            "Validate authentication and authorization controls across critical user journeys.",
            "Identify exploitable vulnerabilities in code, APIs, runtime behavior, and dependencies.",
            "Confirm security controls for sensitive-data handling, integrity, and auditability.",
            "Produce evidence-based go/no-go recommendations tied to risk thresholds.",
        ]
        if str(risk_assessment.get("overall_risk", "medium")).lower() in {"high", "critical"}:
            objectives.append("Enforce enhanced executive review and risk acceptance for residual high exposure.")
        return objectives

    def _build_test_data_requirements(self, metadata: Any) -> List[str]:
        requirements = [
            "Representative synthetic datasets for normal, boundary, and abuse-case requests.",
            "Role-specific test identities (user, privileged user, admin, service account).",
            "Token/session artifacts for positive and negative authorization checks.",
            "Sanitized logs/telemetry to validate detection and forensic traceability.",
        ]
        if metadata.security_context.data_classification in {"confidential", "restricted", "financial"}:
            requirements.append("Masked production-like data fixtures with deterministic tokenization for sensitive records.")
        return requirements

    def _build_vulnerability_management_process(self) -> List[str]:
        return [
            "Intake and normalize findings from SAST/DAST/API/Fuzzing/dependency scans.",
            "Deduplicate and assign severity using CVSS, exploitability, and business impact context.",
            "Create remediation tickets with owner, SLA, and verification requirements.",
            "Track remediation progress with risk-based prioritization and governance checkpoints.",
            "Retest resolved items and capture objective closure evidence before release decisioning.",
            "Escalate residual critical/high risks for formal risk acceptance and executive signoff.",
        ]

    def _build_compliance_requirements(self, metadata: Any) -> List[str]:
        tag_map = {
            "pci": "PCI DSS security control validation for payment data processing paths.",
            "gdpr": "GDPR-focused controls for data minimization, access control, and deletion workflows.",
            "hipaa": "HIPAA safeguards for confidentiality, integrity, and audit controls of protected data.",
            "soc2": "SOC 2 trust service criteria validation for security and availability controls.",
            "iso27001": "ISO 27001-aligned control evidence for risk treatment and continuous improvement.",
        }
        requirements = ["OWASP ASVS and OWASP API Top 10 mapped test evidence for in-scope features."]
        for tag in metadata.security_context.compliance_tags:
            key = str(tag).lower()
            requirements.append(tag_map.get(key, f"{str(tag).upper()} control verification as defined by policy owners."))
        if not metadata.security_context.compliance_tags:
            requirements.append("NIST SSDF-aligned secure development and verification checkpoints.")
        return requirements

    def _build_roles_and_responsibilities(self, display_ctx: Dict[str, Any]) -> List[Dict[str, str]]:
        project = str(display_ctx.get("project", "Project"))
        return [
            {
                "role": "Security Lead",
                "responsibility": "Approve scope, severity model, and release security decision.",
                "owner": f"{project} Security Team",
            },
            {
                "role": "AppSec Engineer",
                "responsibility": "Execute SAST/DAST/API/fuzzing orchestration and validate findings.",
                "owner": f"{project} AppSec",
            },
            {
                "role": "QA Security Analyst",
                "responsibility": "Run abuse-case tests, capture evidence, and support retest closure.",
                "owner": f"{project} QA",
            },
            {
                "role": "Development Lead",
                "responsibility": "Own remediation implementation and timeline commitments.",
                "owner": f"{project} Engineering",
            },
            {
                "role": "Product Owner",
                "responsibility": "Accept residual risks and ensure business alignment for release decisions.",
                "owner": f"{project} Product",
            },
        ]

    def _build_dependencies(self, metadata: Any, limitations: List[str]) -> List[str]:
        dependencies = [
            "Stable non-production environment with logging, monitoring, and API gateway controls enabled.",
            "Authorized access to CI/CD, repository metadata, and test credentials.",
            "Availability of current architecture diagrams and API specifications.",
        ]
        if metadata.tech_context.frameworks:
            dependencies.append(f"Framework-specific security baselines for: {', '.join(metadata.tech_context.frameworks)}.")
        if metadata.tech_context.infra:
            dependencies.append(f"Infrastructure security baselines for: {', '.join(metadata.tech_context.infra)}.")
        for limitation in limitations:
            dependencies.append(f"Mitigation dependency: {limitation}")
        return dependencies

    def _build_test_plan_appendix(self, metadata: Any, estimation_report: Dict[str, Any]) -> List[str]:
        estimate_summary = estimation_report.get("summary", {}) if isinstance(estimation_report, dict) else {}
        return [
            f"Data Classification: {metadata.security_context.data_classification}",
            f"Business Criticality: {metadata.security_context.business_criticality}",
            f"Deployment Environment: {metadata.security_context.deployment_env}",
            f"Estimated Effort (person-days): {estimate_summary.get('total_effort_days', 'N/A')}",
            f"Estimated Timeline (weeks): {estimate_summary.get('timeline_weeks', 'N/A')}",
            "Evidence retention includes scan outputs, retest proofs, and risk acceptance records.",
        ]
