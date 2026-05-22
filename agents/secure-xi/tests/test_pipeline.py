from __future__ import annotations

import json
import unittest
from pathlib import Path
from typing import Any, Dict
from unittest.mock import patch

from security_framework.connectors import UpstreamNormalizer
from security_framework.llm import LlmClient, LlmConfig
from security_framework.orchestrator import SecurityOrchestrator


BASE_DIR = Path(__file__).resolve().parent.parent


class SecurityPipelineTests(unittest.TestCase):
    def setUp(self) -> None:
        self.payload = json.loads((BASE_DIR / "examples" / "jira_story_payload.json").read_text())
        self.normalizer = UpstreamNormalizer()
        self.llm_client = LlmClient(
            LlmConfig(
                provider="openai",
                model="gpt-4o-mini",
                api_key="sk-test",
                base_url="https://api.example.invalid/v1",
            )
        )
        self._patch_generate_json = patch.object(LlmClient, "generate_json", side_effect=self._fake_generate_json)
        self._patch_generate_json.start()
        self.addCleanup(self._patch_generate_json.stop)
        self.orchestrator = SecurityOrchestrator(llm_client=self.llm_client)

    def _fake_generate_json(self, *, system_prompt: str, user_prompt: str, **kwargs):  # noqa: ANN001
        del system_prompt, kwargs
        if "security_test_strategy_document" in user_prompt and "security_test_plan_document" in user_prompt:
            prompt_payload: Dict[str, Any] = {}
            for marker in ["INPUT:\n", "ORIGINAL_INPUT_CONTEXT:\n"]:
                if marker not in user_prompt:
                    continue
                try:
                    prompt_payload = json.loads(user_prompt.split(marker, 1)[1])
                    break
                except json.JSONDecodeError:
                    continue

            runtime = prompt_payload.get("runtime_context", {}) if isinstance(prompt_payload.get("runtime_context", {}), dict) else {}
            metadata = prompt_payload.get("metadata", {}) if isinstance(prompt_payload.get("metadata", {}), dict) else {}
            source = metadata.get("source", {}) if isinstance(metadata.get("source", {}), dict) else {}
            artifact = metadata.get("artifact", {}) if isinstance(metadata.get("artifact", {}), dict) else {}

            run_id = str(prompt_payload.get("run_id") or runtime.get("run_id") or "RUN_TEST")
            tenant = str(runtime.get("tenant_id") or metadata.get("tenant_id") or "TENANT_TEST")
            source_type = str(source.get("type") or "jira")
            project = str(source.get("project") or "SECOPS")
            issue_key = str(source.get("issue_key") or "SECOPS-4451")
            artifact_name = str(artifact.get("name") or "WalletPlatform")
            artifact_type = str(artifact.get("type") or "api")
            llm_provider = str(runtime.get("llm_provider") or "openai")
            llm_model = str(runtime.get("llm_model") or "gpt-4o-mini")
            started_at = str(runtime.get("analysis_started_at") or "2026-04-06T10:00:00+00:00")
            finished_at = str(runtime.get("analysis_finished_at") or "2026-04-06T10:04:20+00:00")
            duration_seconds = runtime.get("analysis_duration_seconds") or 260
            request_time = str(prompt_payload.get("request_time_utc") or finished_at)
            analysis_window = f"{started_at} -> {finished_at}"
            end_to_end_time = f"{float(duration_seconds):.2f} sec"

            document_control = {
                "run_id": run_id,
                "tenant": tenant,
                "source_type": source_type,
                "content_source": "llm",
                "llm_provider": llm_provider,
                "llm_model": llm_model,
                "end_to_end_analysis_time": end_to_end_time,
                "analysis_window": analysis_window,
                "analysis_started_at": started_at,
                "analysis_finished_at": finished_at,
                "analysis_duration_seconds": duration_seconds,
                "issue_story_token": issue_key,
                "artifact_type": artifact_type,
                "generated_on": request_time,
                "classification": "Confidential",
                "project": project,
                "artifact_name": artifact_name,
                "prepared_by": "SecureXi Strategy Agent",
            }
            return {
                "security_test_strategy_document": {
                    "document_control": document_control,
                    "table_of_contents": [
                        "1. Executive Summary",
                        "2. Scope of Security Testing",
                        "3. Architecture & Attack Surface Overview",
                        "4. Tool Recommendations",
                        "5. Coverage Matrix",
                        "6. Action Plan and Phased Approach",
                        "7. Assumptions, Limitations, Exit & Acceptance Criteria",
                        "8. Detailed Estimation",
                        "9. Conclusion and Appendix",
                    ],
                    "executive_summary": {
                        "summary_text": "Risk-driven strategy prepared from current Jira story context and upstream agent evidence.",
                        "overall_risk": "medium",
                        "overall_score": 55,
                        "interpretation": "Core auth and transfer paths require focused validation in early phases.",
                    },
                    "scope_of_security_testing": ["Application/API attack-surface validation"],
                    "architecture_attack_surface_overview": {
                        "description": "Gateway and service trust boundaries were reviewed.",
                        "attack_surface": ["/v1/auth/login", "/v1/payments/transfer", "/v1/admin/users"],
                    },
                    "tool_recommendations": [
                        {
                            "category": "SAST",
                            "related_tasks": ["Static code scanning"],
                            "tools": [
                                {
                                    "name": "Semgrep",
                                    "license_model": "Open Source",
                                    "primary_use": "Static analysis",
                                }
                            ],
                            "rationale": "Shift-left coverage for high-risk code paths.",
                        }
                    ],
                    "coverage_matrix": [
                        {
                            "area": "Authentication",
                            "technique": "Token/session validation",
                            "phase": "Phase 1",
                            "coverage": "OAuth/JWT misuse checks",
                            "exit_signal": "No critical auth bypass",
                        }
                    ],
                    "assumptions": ["Staging environment mirrors production auth controls."],
                    "limitations": ["External partner gateway controls are partially out of scope for direct testing."],
                    "action_plan_and_phased_approach": [
                        {
                            "phase": "1",
                            "name": "Risk-aligned testing",
                            "objective": "Validate critical controls first.",
                            "activities": ["Threat-driven test selection"],
                            "entry_criteria": ["Stories finalized"],
                            "exit_criteria": ["Critical paths tested"],
                            "deliverables": ["Phase evidence"],
                            "estimated_effort_days": 2,
                        }
                    ],
                    "global_exit_criteria": ["Critical findings remediated and retested."],
                    "global_acceptance_criteria": ["Risk owners approve residual risk."],
                    "detailed_estimation_report": {
                        "summary": {"total_effort_days": 3, "timeline_weeks": 1, "total_effort_hours": 24, "confidence": "medium"},
                        "phase_effort_breakdown": [{"phase": "1", "name": "Risk-aligned testing", "effort_days": 2}],
                        "resource_plan": [{"role": "AppSec Engineer", "allocation": "1 FTE for 1 week"}],
                    },
                    "conclusion": "Proceed with phased execution and release gating tied to remediation verification.",
                    "appendix": ["Input source: Jira story and upstream agent evidence snapshot."],
                },
                "security_test_plan_document": {
                    "document_control": document_control,
                    "table_of_contents": [
                        "1. Introduction",
                        "2. Scope of Security Testing",
                        "3. Out of Scope",
                        "4. Security Testing Objectives",
                        "5. Test Approach / Strategy",
                        "6. Test Data Requirements",
                        "7. Entry Criteria",
                        "8. Exit Criteria",
                        "9. Security Test Scenarios / Coverage",
                        "10. Threat Model / Attack Surface",
                        "11. Tools and Automation",
                        "12. Risk Assessment",
                        "13. Vulnerability Management Process",
                        "14. Compliance Requirements",
                        "15. Roles and Responsibilities",
                        "16. Assumptions and Dependencies",
                        "17. Appendix",
                    ],
                    "introduction": "Security test plan generated from LLM output.",
                    "scope_of_security_testing": ["API and auth controls"],
                    "out_of_scope": ["Physical security", "Third-party network perimeter outside tenant ownership"],
                    "security_testing_objectives": ["Detect exploitable flaws pre-release"],
                    "test_approach_strategy": [
                        {
                            "phase": "Phase 1",
                            "name": "Core control validation",
                            "objective": "Validate auth and access controls.",
                            "activities": ["AuthN/AuthZ tests", "Token abuse simulation"],
                            "entry_criteria": ["Build deployed to test env"],
                            "exit_criteria": ["Critical auth controls verified"],
                            "deliverables": ["Findings log", "Evidence package"],
                            "estimated_effort_days": 2,
                        }
                    ],
                    "test_data_requirements": ["Role-based test identities"],
                    "entry_criteria": ["Build deployed to test env"],
                    "exit_criteria": ["No open critical findings"],
                    "security_test_scenarios_coverage": [
                        {
                            "scenario_id": "SCN-01",
                            "scenario": "OAuth token abuse validation",
                            "technique": "Negative testing",
                            "phase": "Phase 1",
                            "coverage": "OAuth endpoints",
                            "expected_outcome": "Unauthorized requests blocked",
                        }
                    ],
                    "threat_model_attack_surface": {
                        "overview": "Primary attack path is token and permission misuse.",
                        "attack_surface": ["/v1/auth/login", "/v1/payments/transfer", "/v1/admin/users"],
                        "threat_mapping": [{"feature": "/v1/auth/login", "threats": ["Token replay"]}],
                        "critical_attack_paths": ["Token replay path"],
                    },
                    "tools_and_automation": [
                        {
                            "category": "DAST",
                            "related_tasks": ["Runtime scanning"],
                            "tools": [{"name": "OWASP ZAP", "license_model": "Open Source", "primary_use": "DAST"}],
                            "rationale": "Runtime validation",
                        }
                    ],
                    "tool_recommendations": [
                        {
                            "category": "DAST",
                            "related_tasks": ["Runtime scanning"],
                            "tools": [{"name": "OWASP ZAP", "license_model": "Open Source", "primary_use": "DAST"}],
                            "rationale": "Runtime validation",
                        }
                    ],
                    "risk_assessment": {
                        "overall_risk": "medium",
                        "overall_score": 55,
                        "interpretation": "Targeted testing required for auth and transfer workflows.",
                        "dimensions": {"authentication_strength": 60},
                        "scoring_method": "Weighted risk model",
                    },
                    "vulnerability_management_process": ["Track findings in Jira and retest fixes."],
                    "compliance_requirements": ["OWASP ASVS evidence mapping"],
                    "roles_and_responsibilities": [{"role": "Security Lead", "responsibility": "Approve release", "owner": "SECOPS"}],
                    "assumptions_and_dependencies": {"assumptions": ["Stable test env"], "dependencies": ["CI access"]},
                    "appendix": ["Generated by orchestrator"],
                    "threat_mapping_to_features": [{"feature": "/v1/auth/login", "threats": ["Token replay"]}],
                    "coverage_matrix": [
                        {
                            "area": "Authentication",
                            "technique": "Token/session validation",
                            "phase": "Phase 1",
                            "coverage": "OAuth/JWT misuse checks",
                            "exit_signal": "No critical auth bypass",
                        }
                    ],
                    "vulnerability_findings_strategy_driven": [
                        {
                            "id": "STRAT-F01",
                            "title": "Token replay risk",
                            "threat": "Replay",
                            "severity": "medium",
                            "validation": "Session replay tests",
                        }
                    ],
                    "detailed_estimation_report": {
                        "summary": {"total_effort_days": 3, "timeline_weeks": 1, "total_effort_hours": 24, "confidence": "medium"},
                        "phase_effort_breakdown": [{"phase": "1", "name": "Core control validation", "effort_days": 2}],
                        "resource_plan": [{"role": "Security Tester", "allocation": "1 FTE for 1 week"}],
                    },
                },
                "findings": [
                    {
                        "title": "LLM strategy output",
                        "description": "Strategy generated from mocked LLM response.",
                        "severity": "medium",
                        "confidence": 0.8,
                        "category": "strategy",
                        "remediation": "Proceed with phased execution.",
                        "asset_token": "APP_TEST",
                        "endpoint_token": "",
                        "cwe_ids": [],
                        "cve_ids": [],
                        "standards_mapping": [],
                        "evidence_refs": ["llm_mock"],
                        "needs_human_review": True,
                    }
                ],
                "notes": ["ok"],
                "_provider": "openai",
                "_model": "gpt-4o-mini",
            }

        payload = {}
        if "INPUT:\n" in user_prompt:
            try:
                payload = json.loads(user_prompt.split("INPUT:\n", 1)[1])
            except json.JSONDecodeError:
                payload = {}
        outputs = payload.get("required_output_contract", {})
        if not isinstance(outputs, dict):
            outputs = {}
        return {
            "findings": [
                {
                    "title": "LLM agent finding",
                    "description": "Mocked LLM output for pipeline tests.",
                    "severity": "medium",
                    "confidence": 0.75,
                    "category": "mock",
                    "remediation": "Validate findings.",
                    "asset_token": "APP_TEST",
                    "endpoint_token": "",
                    "cwe_ids": [],
                    "cve_ids": [],
                    "standards_mapping": [],
                    "evidence_refs": ["llm_mock"],
                    "needs_human_review": True,
                }
            ],
            "outputs": outputs,
            "notes": ["ok"],
            "_provider": "openai",
            "_model": "gpt-4o-mini",
        }

    def test_normalization_masks_sensitive_fields(self) -> None:
        metadata = self.normalizer.normalize(self.payload, tenant_id="TENANT_TEST")
        self.assertEqual(metadata.tenant_id, "TENANT_TEST")
        self.assertTrue(metadata.artifact.name_token.startswith("APP_"))
        self.assertTrue(metadata.source.issue_token.startswith("ISSUE_") or metadata.source.issue_token == "ISSUE_UNKNOWN")
        self.assertGreaterEqual(metadata.mask_report.get("token_count", 0), 1)
        self.assertGreaterEqual(len(metadata.tech_context.auth), 1)

    def test_orchestrator_returns_report_with_expected_sections(self) -> None:
        report = self.orchestrator.run(self.payload, tenant_id="TENANT_TEST")
        self.assertTrue(report.run_id.startswith("RUN_"))
        self.assertGreater(report.total_findings, 0)
        self.assertGreaterEqual(len(report.agent_results), 5)
        self.assertIn("security_strategy", report.route_plan.selected_agents)
        self.assertIn("remediation_dashboarding", report.route_plan.selected_agents)
        self.assertIsNotNone(report.started_at)
        self.assertIsNotNone(report.finished_at)
        self.assertGreaterEqual(report.duration_seconds, 0.0)

    def test_severity_counts_match_total_findings(self) -> None:
        report = self.orchestrator.run(self.payload, tenant_id="TENANT_TEST")
        self.assertEqual(sum(report.findings_by_severity.values()), report.total_findings)
        self.assertIsInstance(report.remediation_backlog, list)

    def test_orchestrator_respects_selected_agents(self) -> None:
        selected_agents = ["asset_discovery", "security_strategy"]
        report = self.orchestrator.run(self.payload, tenant_id="TENANT_TEST", selected_agents=selected_agents)

        self.assertEqual(report.route_plan.selected_agents, selected_agents)
        executed = [item.agent_id for item in report.agent_results]
        self.assertEqual(executed, selected_agents)

    def test_strategy_only_run_marks_upstream_gaps_in_coverage(self) -> None:
        report = self.orchestrator.run(self.payload, tenant_id="TENANT_TEST", selected_agents=["security_strategy"])
        strategy_results = [item for item in report.agent_results if item.agent_id == "security_strategy"]
        self.assertEqual(len(strategy_results), 1)

        strategy_doc = strategy_results[0].outputs.get("security_test_strategy_document", {})
        self.assertIsInstance(strategy_doc.get("limitations", []), list)
        self.assertIsInstance(strategy_doc.get("coverage_matrix", []), list)
        self.assertEqual(strategy_doc.get("metadata", {}).get("content_source"), "llm")

    def test_strategy_agent_exports_reports(self) -> None:
        report = self.orchestrator.run(self.payload, tenant_id="TENANT_TEST")
        strategy_results = [item for item in report.agent_results if item.agent_id == "security_strategy"]
        self.assertEqual(len(strategy_results), 1)
        exports = strategy_results[0].outputs.get("exported_reports", {})
        created = exports.get("created_files", [])
        self.assertGreaterEqual(len(created), 5)

    def test_report_contains_readable_display_trace_for_ids(self) -> None:
        report = self.orchestrator.run(self.payload, tenant_id="TENANT_TEST").model_dump(mode="json")
        display = report["metadata"]["raw_trace"]["display"]
        id_resolution = display.get("id_resolution", {})

        self.assertEqual(display["artifact"]["name"], "WalletPlatform")
        self.assertEqual(display["source"]["project"], "SECOPS")
        self.assertEqual(display["source"]["issue_key"], "SECOPS-4451")

        masked_artifact = report["metadata"]["artifact"]["name_token"]
        self.assertIn(masked_artifact, id_resolution)
        self.assertEqual(id_resolution[masked_artifact], "WalletPlatform")

    def test_strategy_metadata_uses_readable_names(self) -> None:
        report = self.orchestrator.run(self.payload, tenant_id="TENANT_TEST")
        strategy_results = [item for item in report.agent_results if item.agent_id == "security_strategy"]
        self.assertEqual(len(strategy_results), 1)
        strategy_doc = strategy_results[0].outputs.get("security_test_strategy_document", {})
        meta = strategy_doc.get("metadata", {})

        self.assertEqual(meta.get("artifact_name"), "WalletPlatform")
        self.assertEqual(meta.get("project"), "SECOPS")
        self.assertEqual(meta.get("issue_token"), "SECOPS-4451")
        self.assertEqual(meta.get("artifact_token"), "WalletPlatform")
        self.assertEqual(meta.get("llm_provider"), report.llm_provider)
        self.assertEqual(meta.get("llm_model"), report.llm_model)
        self.assertIn("analysis_duration_seconds", meta)

    def test_strategy_tool_recommendation_matrix_has_license_and_task_mapping(self) -> None:
        report = self.orchestrator.run(self.payload, tenant_id="TENANT_TEST")
        strategy_results = [item for item in report.agent_results if item.agent_id == "security_strategy"]
        self.assertEqual(len(strategy_results), 1)
        strategy_doc = strategy_results[0].outputs.get("security_test_strategy_document", {})
        recommendations = strategy_doc.get("tool_recommendations", [])
        self.assertGreater(len(recommendations), 0)

        first_category = recommendations[0]
        self.assertIn("related_tasks", first_category)
        self.assertIsInstance(first_category.get("related_tasks"), list)
        self.assertGreater(len(first_category.get("related_tasks", [])), 0)

        first_tool = first_category.get("tools", [])[0]
        self.assertIn("name", first_tool)
        self.assertIn("license_model", first_tool)
        self.assertIn("primary_use", first_tool)
        license_text = str(first_tool.get("license_model", "")).lower()
        self.assertTrue("open source" in license_text or "paid" in license_text or "freemium" in license_text)

    def test_individual_agents_emit_structured_outputs_needed_by_strategy_reports(self) -> None:
        report = self.orchestrator.run(self.payload, tenant_id="TENANT_TEST")
        result_map = {item.agent_id: item for item in report.agent_results}

        asset_outputs = result_map["asset_discovery"].outputs
        self.assertIsInstance(asset_outputs.get("trust_boundaries", []), list)
        self.assertIsInstance(asset_outputs.get("summary", {}), dict)

        threat_outputs = result_map["threat_modeling"].outputs
        self.assertIsInstance(threat_outputs.get("threat_matrix", []), list)
        self.assertIsInstance(threat_outputs.get("summary", {}), dict)

        sast_outputs = result_map["sast_dast_orchestration"].outputs
        self.assertIsInstance(sast_outputs.get("toolchain", []), list)
        self.assertIsInstance(sast_outputs.get("failure_gates", {}), dict)

        api_outputs = result_map["api_vulnerability_testing"].outputs
        self.assertIsInstance(api_outputs.get("priority_endpoints", []), list)
        self.assertIsInstance(api_outputs.get("test_cases", []), list)

        fuzz_outputs = result_map["fuzzing_pentest_automation"].outputs
        self.assertIsInstance(fuzz_outputs.get("fuzz_plan", {}), dict)
        self.assertIsInstance(fuzz_outputs.get("summary", {}), dict)

        dependency_outputs = result_map["dependency_cve_analysis"].outputs
        self.assertIsInstance(dependency_outputs.get("dependency_risks", []), list)
        self.assertIsInstance(dependency_outputs.get("upgrade_paths", []), list)

    def test_strategy_and_test_plan_documents_are_segregated(self) -> None:
        report = self.orchestrator.run(self.payload, tenant_id="TENANT_TEST")
        strategy_results = [item for item in report.agent_results if item.agent_id == "security_strategy"]
        self.assertEqual(len(strategy_results), 1)
        outputs = strategy_results[0].outputs

        strategy_doc = outputs.get("security_test_strategy_document", {})
        test_plan_doc = outputs.get("security_test_plan_document", {})

        self.assertIsInstance(strategy_doc, dict)
        self.assertIsInstance(test_plan_doc, dict)

        self.assertNotIn("risk_assessment", strategy_doc)
        self.assertNotIn("threat_mapping_to_features", strategy_doc)
        self.assertIn("risk_summary", strategy_doc)

        self.assertIn("risk_assessment", test_plan_doc)
        self.assertIn("threat_mapping_to_features", test_plan_doc)
        self.assertIn("vulnerability_findings_strategy_driven", test_plan_doc)
        self.assertIn("introduction", test_plan_doc)
        self.assertIn("scope_of_security_testing", test_plan_doc)
        self.assertIn("test_approach_strategy", test_plan_doc)
        self.assertIn("roles_and_responsibilities", test_plan_doc)

    def test_export_index_contains_documents_and_formats(self) -> None:
        report = self.orchestrator.run(self.payload, tenant_id="TENANT_TEST")
        strategy_results = [item for item in report.agent_results if item.agent_id == "security_strategy"]
        self.assertEqual(len(strategy_results), 1)
        exports = strategy_results[0].outputs.get("exported_reports", {})

        docs = exports.get("documents", {})
        self.assertIn("test_strategy", docs)
        self.assertIn("test_plan", docs)
        self.assertIn("json", docs["test_strategy"].get("formats", {}))
        self.assertIn("pdf", docs["test_plan"].get("formats", {}))

    def test_generated_markdown_uses_new_test_plan_headers(self) -> None:
        report = self.orchestrator.run(self.payload, tenant_id="TENANT_TEST")
        strategy_results = [item for item in report.agent_results if item.agent_id == "security_strategy"]
        self.assertEqual(len(strategy_results), 1)

        exports = strategy_results[0].outputs.get("exported_reports", {})
        docs = exports.get("documents", {})
        strategy_md_path = Path(docs.get("test_strategy", {}).get("formats", {}).get("md", ""))
        plan_md_path = Path(docs.get("test_plan", {}).get("formats", {}).get("md", ""))

        self.assertTrue(strategy_md_path.exists())
        self.assertTrue(plan_md_path.exists())

        strategy_md = strategy_md_path.read_text()
        plan_md = plan_md_path.read_text()

        self.assertNotIn("## Risk Assessment & Scoring", strategy_md)
        self.assertNotIn("## Vulnerability Findings (Strategy-Driven)", strategy_md)
        self.assertNotIn("## Threat Mapping to Features", strategy_md)
        self.assertNotIn("Score Band:", strategy_md)
        self.assertNotIn("Score Band:", plan_md)
        self.assertNotIn("Elevated monitoring required", strategy_md)
        self.assertNotIn("Standard validation coverage", strategy_md)
        self.assertIn("- LLM Provider:", strategy_md)
        self.assertIn("- LLM Model:", strategy_md)
        self.assertIn("- End-to-End Analysis Time:", strategy_md)
        self.assertIn("- LLM Provider:", plan_md)
        self.assertIn("- LLM Model:", plan_md)
        self.assertIn("- End-to-End Analysis Time:", plan_md)

        expected_strategy_headers = [
            "## Executive Summary",
            "## Scope of Security Testing",
            "## Architecture and Attack Surface Overview",
            "## Tool Recommendations",
            "## Coverage Matrix",
            "## Phased Test Strategy and Approach",
            "## Assumptions and Limitations",
            "## Global Exit Criteria",
            "## Global Acceptance Criteria",
            "## Detailed Estimation",
            "## Conclusion",
            "## Appendix",
        ]
        for heading in expected_strategy_headers:
            self.assertIn(heading, strategy_md)
        strategy_positions = [strategy_md.index(heading) for heading in expected_strategy_headers]
        self.assertEqual(strategy_positions, sorted(strategy_positions))

        expected_plan_headers = [
            "## Introduction",
            "## Scope of Security Testing",
            "## Out of Scope",
            "## Security Testing Objectives",
            "## Test Approach / Strategy",
            "## Test Data Requirements",
            "## Entry Criteria",
            "## Exit Criteria",
            "## Security Test Scenarios / Coverage",
            "## Threat Model / Attack Surface",
            "## Tools and Automation",
            "## Risk Assessment",
            "## Vulnerability Management Process",
            "## Compliance Requirements",
            "## Roles and Responsibilities",
            "## Assumptions and Dependencies",
            "## Appendix",
        ]
        for heading in expected_plan_headers:
            self.assertIn(heading, plan_md)
        plan_positions = [plan_md.index(heading) for heading in expected_plan_headers]
        self.assertEqual(plan_positions, sorted(plan_positions))

    def test_orchestrator_emits_progress_events(self) -> None:
        events = []

        def _progress(event: dict) -> None:
            events.append(event)

        report = self.orchestrator.run(
            self.payload,
            tenant_id="TENANT_TEST",
            selected_agents=["asset_discovery", "security_strategy"],
            progress_callback=_progress,
        )
        self.assertGreater(len(events), 0)
        stages = {str(item.get("stage", "")) for item in events}
        self.assertIn("run_started", stages)
        self.assertIn("agent_start", stages)
        self.assertIn("run_completed", stages)
        self.assertEqual(report.run_status, "success")

    def test_orchestrator_isolates_agent_failure_with_partial_success(self) -> None:
        with patch.object(
            self.orchestrator.registry.get("asset_discovery"),
            "run",
            side_effect=RuntimeError("forced test failure"),
        ):
            with patch.dict("os.environ", {"ORCH_CONTINUE_ON_AGENT_ERROR": "1", "ORCH_MAX_AGENT_RETRIES": "0"}, clear=False):
                report = self.orchestrator.run(
                    self.payload,
                    tenant_id="TENANT_TEST",
                    selected_agents=["asset_discovery", "security_strategy"],
                )
        self.assertEqual(report.run_status, "partial_success")
        self.assertIn("asset_discovery", report.failed_agents)
        self.assertGreater(report.total_findings, 0)


if __name__ == "__main__":
    unittest.main()
