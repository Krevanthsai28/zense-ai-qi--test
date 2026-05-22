from __future__ import annotations

import json
import unittest
from pathlib import Path
from typing import Any, Dict
from unittest.mock import patch

from security_framework.agents.asset_discovery import AssetDiscoveryAgent
from security_framework.agents.remediation_dashboarding import RemediationDashboardingAgent
from security_framework.llm import LlmClient, LlmConfig
from security_framework.orchestrator import SecurityOrchestrator


BASE_DIR = Path(__file__).resolve().parent.parent


def _strict_strategy_payload(user_prompt: str) -> Dict[str, Any]:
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

    document_control = {
        "run_id": run_id,
        "tenant": tenant,
        "source_type": source_type,
        "content_source": "llm",
        "llm_provider": llm_provider,
        "llm_model": llm_model,
        "end_to_end_analysis_time": f"{float(duration_seconds):.2f} sec",
        "analysis_window": f"{started_at} -> {finished_at}",
        "analysis_started_at": started_at,
        "analysis_finished_at": finished_at,
        "analysis_duration_seconds": duration_seconds,
        "issue_story_token": issue_key,
        "artifact_type": artifact_type,
        "generated_on": request_time,
        "classification": "Confidential",
        "project": project,
        "artifact_name": artifact_name,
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
                "summary_text": "Security strategy generated from current run evidence and upstream agent outputs.",
                "overall_risk": "medium",
                "overall_score": 57,
                "interpretation": "Auth and transaction flows require priority validation.",
            },
            "scope_of_security_testing": ["Authentication, authorization, API transfer, and audit controls"],
            "architecture_attack_surface_overview": {
                "description": "The service exposes internet-facing OAuth and transfer endpoints through an API gateway.",
                "attack_surface": ["/v1/auth/login", "/v1/payments/transfer", "/v1/admin/users"],
            },
            "tool_recommendations": [
                {
                    "category": "SAST",
                    "related_tasks": ["Secure code review", "CI gate checks"],
                    "tools": [{"name": "Semgrep", "license_model": "Open Source", "primary_use": "Static analysis"}],
                    "rationale": "Fast CI feedback for auth and injection controls.",
                }
            ],
            "coverage_matrix": [
                {
                    "area": "Authorization",
                    "technique": "BOLA/BFLA tests",
                    "phase": "Phase 1",
                    "coverage": "Critical authz paths",
                    "exit_signal": "No exploitable bypass",
                }
            ],
            "action_plan_and_phased_approach": [
                {
                    "phase": "1",
                    "name": "Threat-focused baseline",
                    "objective": "Validate highest-risk flows first.",
                    "activities": ["Threat-model walkthrough", "Priority endpoint testing"],
                    "entry_criteria": ["Environment ready", "Test identities available"],
                    "exit_criteria": ["Critical paths validated"],
                    "deliverables": ["Initial findings register"],
                    "estimated_effort_days": 2,
                }
            ],
            "assumptions": ["Test environment mirrors production auth controls."],
            "limitations": ["Third-party provider internals are not directly testable."],
            "global_exit_criteria": ["All critical findings remediated and retested."],
            "global_acceptance_criteria": ["Residual high risk formally accepted by accountable owner."],
            "detailed_estimation_report": {
                "summary": {
                    "total_effort_days": 4,
                    "total_effort_hours": 32,
                    "timeline_weeks": 1.5,
                    "confidence": "medium",
                },
                "phase_effort_breakdown": [{"phase": "1", "name": "Threat-focused baseline", "effort_days": 2}],
                "resource_plan": [{"role": "Security Engineer", "allocation": "1 FTE"}],
            },
            "conclusion": "Proceed with phased execution and enforce release gates on critical controls.",
            "appendix": ["Generated from strict LLM strategy contract."],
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
            "introduction": "This test plan defines phase-wise security validation for the scoped release.",
            "scope_of_security_testing": ["Auth, authorization, transfer workflow, and audit trails"],
            "out_of_scope": ["Physical security testing", "Corporate network scanning"],
            "security_testing_objectives": ["Identify exploitable flaws before release approval"],
            "test_approach_strategy": [
                {
                    "phase": "Phase 1",
                    "name": "High-risk validation",
                    "objective": "Exercise high-impact attack paths.",
                    "activities": ["API abuse tests", "Token/session tests"],
                    "entry_criteria": ["Test data loaded"],
                    "exit_criteria": ["No open critical auth findings"],
                    "deliverables": ["Evidence-backed findings"],
                    "estimated_effort_days": 2,
                }
            ],
            "test_data_requirements": ["Role-specific accounts", "Synthetic payment payloads"],
            "entry_criteria": ["Build deployed", "Observability enabled"],
            "exit_criteria": ["Critical findings closed or risk-accepted"],
            "security_test_scenarios_coverage": [
                {
                    "scenario_id": "SCN-01",
                    "scenario": "Token replay attempt on transfer endpoint",
                    "technique": "Negative authorization testing",
                    "phase": "Phase 1",
                    "coverage": "Transfer API",
                    "expected_outcome": "Replay blocked and logged",
                }
            ],
            "threat_model_attack_surface": {
                "overview": "Primary threats center on token misuse and privilege escalation.",
                "attack_surface": ["/v1/auth/login", "/v1/payments/transfer", "/v1/admin/users"],
                "threat_mapping": [{"feature": "/v1/payments/transfer", "threats": ["BOLA", "Token replay"]}],
                "critical_attack_paths": ["Compromised token -> unauthorized transfer"],
            },
            "tools_and_automation": [
                {
                    "category": "DAST",
                    "related_tasks": ["Runtime API validation"],
                    "tools": [{"name": "OWASP ZAP", "license_model": "Open Source", "primary_use": "DAST scanning"}],
                    "rationale": "Validate runtime behavior under adversarial inputs.",
                }
            ],
            "risk_assessment": {
                "overall_risk": "medium",
                "overall_score": 57,
                "interpretation": "Medium overall risk with concentrated high-risk auth paths.",
                "dimensions": {"authentication_strength": 62, "authorization_enforcement": 58},
                "scoring_method": "Weighted composite scoring across risk dimensions",
            },
            "vulnerability_management_process": ["Log findings, assign owner, retest fixes before closure."],
            "compliance_requirements": ["OWASP ASVS mapping", "NIST SSDF evidence tracking"],
            "roles_and_responsibilities": [
                {"role": "Security Lead", "responsibility": "Risk sign-off", "owner": "SECOPS"}
            ],
            "assumptions_and_dependencies": {
                "assumptions": ["Upstream API gateway policies remain stable during testing"],
                "dependencies": ["CI artifacts", "Test credentials"],
            },
            "appendix": ["Threat model and coverage matrix references."],
            "vulnerability_findings_strategy_driven": [
                {
                    "id": "STRAT-F01",
                    "title": "Potential token replay window",
                    "threat": "Replay",
                    "severity": "medium",
                    "validation": "Replay attempt with expired and reused tokens",
                }
            ],
            "detailed_estimation_report": {
                "summary": {
                    "total_effort_days": 4,
                    "total_effort_hours": 32,
                    "timeline_weeks": 1.5,
                    "confidence": "medium",
                },
                "phase_effort_breakdown": [{"phase": "1", "name": "High-risk validation", "effort_days": 2}],
                "resource_plan": [{"role": "Security Tester", "allocation": "1 FTE"}],
            },
        },
        "findings": [
            {
                "title": "LLM-only strategy governance decision",
                "description": "Strategy produced fully from LLM context.",
                "severity": "medium",
                "confidence": 0.82,
                "category": "strategy_governance",
                "remediation": "Review and approve governance controls.",
                "asset_token": "APP_TEST",
                "endpoint_token": "",
                "cwe_ids": [],
                "cve_ids": [],
                "standards_mapping": ["NIST_SSDF_PO.4"],
                "evidence_refs": ["llm_generated"],
                "needs_human_review": True,
            }
        ],
        "notes": ["strategy and plan generated"],
        "_provider": "openai",
        "_model": "gpt-4o-mini",
    }


class LlmExecutionModeTests(unittest.TestCase):
    def setUp(self) -> None:
        self.payload = json.loads((BASE_DIR / "examples" / "jira_story_payload.json").read_text())

    def test_missing_llm_provider_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            SecurityOrchestrator().run(self.payload, tenant_id="TENANT_TEST")

    def test_llm_provider_forces_llm_only_outputs(self) -> None:
        llm_client = LlmClient(
            LlmConfig(
                provider="openai",
                model="gpt-4o-mini",
                api_key="sk-test",
                base_url="https://api.example.invalid/v1",
            )
        )

        def _fake_generate_json(*, system_prompt: str, user_prompt: str, **kwargs):  # noqa: ANN001
            if "security_test_strategy_document" in user_prompt and "security_test_plan_document" in user_prompt:
                return _strict_strategy_payload(user_prompt)

            return {
                "findings": [
                    {
                        "title": "LLM-only finding",
                        "description": "Generated from LLM-only execution path.",
                        "severity": "medium",
                        "confidence": 0.8,
                        "category": "llm_only",
                        "remediation": "Validate and remediate.",
                        "asset_token": "APP_TEST",
                        "endpoint_token": "",
                        "cwe_ids": [],
                        "cve_ids": [],
                        "standards_mapping": [],
                        "evidence_refs": ["llm_generated"],
                        "needs_human_review": True,
                    }
                ],
                "outputs": {},
                "notes": ["ok"],
                "_provider": "openai",
                "_model": "gpt-4o-mini",
            }

        with (
            patch.object(LlmClient, "generate_json", side_effect=_fake_generate_json),
            patch.object(AssetDiscoveryAgent, "_execute", side_effect=AssertionError("deterministic execution should not be used")),
        ):
            report = SecurityOrchestrator(llm_client=llm_client).run(self.payload, tenant_id="TENANT_TEST")

        self.assertEqual(report.content_source_mode, "llm_only")
        self.assertEqual(report.llm_provider, "openai")
        self.assertGreater(report.total_findings, 0)

        for result in report.agent_results:
            self.assertEqual(result.outputs.get("_content_source"), "llm")

    def test_llm_strategy_malformed_shapes_fail_after_strict_retries(self) -> None:
        llm_client = LlmClient(
            LlmConfig(
                provider="openai",
                model="gpt-4o-mini",
                api_key="sk-test",
                base_url="https://api.example.invalid/v1",
            )
        )
        strategy_calls = {"count": 0}

        def _fake_generate_json(*, system_prompt: str, user_prompt: str, **kwargs):  # noqa: ANN001
            if "security_test_strategy_document" in user_prompt and "security_test_plan_document" in user_prompt:
                strategy_calls["count"] += 1
                return {
                    "security_test_strategy_document": {
                        "scope_of_testing": "string-not-list",
                        "architecture_attack_surface_overview": ["list-not-string"],
                        "tool_recommendations": ["Semgrep", {"category": "SAST", "tools": "bad-shape"}],
                        "coverage_matrix": ["single coverage row"],
                        "historical_incident_lessons": "bad-shape",
                        "assumptions": "bad-shape",
                        "limitations": {"unexpected": "object"},
                        "phased_strategy": ["Phase A"],
                        "global_exit_criteria": "bad-shape",
                        "global_acceptance_criteria": "bad-shape",
                        "detailed_estimation_report": "bad-shape",
                        "risk_summary": "bad-shape",
                    },
                    "security_test_plan_document": {
                        "introduction": {"unexpected": "object"},
                        "scope_of_security_testing": "bad-shape",
                        "test_approach_strategy": ["Phase B"],
                        "security_test_scenarios_coverage": ["Scenario one"],
                        "threat_model_attack_surface": "bad-shape",
                        "tools_and_automation": "bad-shape",
                        "risk_assessment": "bad-shape",
                        "roles_and_responsibilities": ["Security Lead"],
                        "assumptions_and_dependencies": "bad-shape",
                        "appendix": "bad-shape",
                    },
                    "findings": [
                        {
                            "title": "Shape mismatch tolerated",
                            "description": "LLM returned malformed structure.",
                            "severity": "low",
                            "confidence": 0.72,
                            "category": "schema_resilience",
                            "remediation": "Normalize before export.",
                            "asset_token": "APP_TEST",
                            "endpoint_token": "",
                            "cwe_ids": [],
                            "cve_ids": [],
                            "standards_mapping": [],
                            "evidence_refs": ["synthetic_test"],
                            "needs_human_review": True,
                        }
                    ],
                    "notes": ["malformed payload test"],
                    "_provider": "openai",
                    "_model": "gpt-4o-mini",
                }

            return {
                "findings": [],
                "outputs": {},
                "notes": ["ok"],
                "_provider": "openai",
                "_model": "gpt-4o-mini",
            }

        with (
            patch.object(LlmClient, "generate_json", side_effect=_fake_generate_json),
            patch.dict("os.environ", {"ORCH_MAX_AGENT_RETRIES": "0"}, clear=False),
        ):
            report = SecurityOrchestrator(llm_client=llm_client).run(
                self.payload,
                tenant_id="TENANT_TEST",
                selected_agents=["security_strategy"],
            )

        self.assertEqual(report.run_status, "failed")
        self.assertIn("security_strategy", report.failed_agents)
        self.assertEqual(strategy_calls["count"], 3)

    def test_llm_findings_normalize_structured_standards_and_evidence(self) -> None:
        llm_client = LlmClient(
            LlmConfig(
                provider="openai",
                model="gpt-4o-mini",
                api_key="sk-test",
                base_url="https://api.example.invalid/v1",
            )
        )

        def _fake_generate_json(*, system_prompt: str, user_prompt: str, **kwargs):  # noqa: ANN001
            return {
                "findings": [
                    {
                        "title": "Dependency risk from vulnerable package",
                        "description": "Dependency inventory indicates vulnerable transitive component.",
                        "severity": "high",
                        "confidence": 0.9,
                        "category": "dependency_cve",
                        "remediation": "Upgrade the dependency and validate transitive chain.",
                        "asset_token": "APP_TEST",
                        "endpoint_token": "",
                        "cwe_ids": [{"id": "CWE-1104"}],
                        "cve_ids": [{"id": "CVE-2024-12345"}],
                        "standards_mapping": [
                            {"standard": "OWASP ASVS", "requirement": "V9 - Components"},
                            {"standard": "NIST SSDF", "requirement": "A.10.4"},
                        ],
                        "evidence_refs": [
                            {"source": "Dependency Report", "reference": "vulnerable transitive package present"},
                            {"source": "SBOM", "details": "component omitted in baseline inventory"},
                        ],
                        "needs_human_review": True,
                    }
                ],
                "outputs": {},
                "notes": ["structured finding payload test"],
                "_provider": "openai",
                "_model": "gpt-4o-mini",
            }

        with patch.object(LlmClient, "generate_json", side_effect=_fake_generate_json):
            report = SecurityOrchestrator(llm_client=llm_client).run(
                self.payload,
                tenant_id="TENANT_TEST",
                selected_agents=["dependency_cve_analysis"],
            )

        self.assertEqual(len(report.agent_results), 1)
        result = report.agent_results[0]
        self.assertEqual(result.agent_id, "dependency_cve_analysis")
        self.assertEqual(result.status, "completed")
        self.assertEqual(len(result.findings), 1)
        finding = result.findings[0]

        self.assertEqual(finding.standards_mapping, ["OWASP ASVS: V9 - Components", "NIST SSDF: A.10.4"])
        self.assertEqual(
            finding.evidence_refs,
            [
                "Dependency Report: vulnerable transitive package present",
                "SBOM: component omitted in baseline inventory",
            ],
        )
        self.assertEqual(finding.cwe_ids, ["CWE-1104"])
        self.assertEqual(finding.cve_ids, ["CVE-2024-12345"])

    def test_llm_strategy_sparse_response_is_rejected(self) -> None:
        llm_client = LlmClient(
            LlmConfig(
                provider="openai",
                model="gpt-4o-mini",
                api_key="sk-test",
                base_url="https://api.example.invalid/v1",
            )
        )

        def _fake_generate_json(*, system_prompt: str, user_prompt: str, **kwargs):  # noqa: ANN001
            if "security_test_strategy_document" in user_prompt and "security_test_plan_document" in user_prompt:
                return {
                    "security_test_strategy_document": {
                        "scope_of_testing": [],
                        "architecture_attack_surface_overview": "",
                        "tool_recommendations": [],
                        "coverage_matrix": [],
                        "historical_incident_lessons": [],
                        "assumptions": [],
                        "limitations": [],
                        "phased_strategy": [],
                        "global_exit_criteria": [],
                        "global_acceptance_criteria": [],
                        "detailed_estimation_report": {"summary": {"total_effort_days": "N/A", "timeline_weeks": "N/A"}},
                        "risk_summary": {"overall_risk": "", "overall_score": "N/A"},
                    },
                    "security_test_plan_document": {
                        "introduction": "",
                        "scope_of_security_testing": [],
                        "out_of_scope": [],
                        "security_testing_objectives": [],
                        "test_approach_strategy": [],
                        "test_data_requirements": [],
                        "entry_criteria": [],
                        "exit_criteria": [],
                        "security_test_scenarios_coverage": [],
                        "threat_model_attack_surface": {"overview": "", "threat_mapping": [], "critical_attack_paths": []},
                        "tools_and_automation": [],
                        "risk_assessment": {"overall_risk": "", "overall_score": "N/A"},
                        "vulnerability_management_process": [],
                        "compliance_requirements": [],
                        "roles_and_responsibilities": [],
                        "assumptions_and_dependencies": {"assumptions": [], "dependencies": []},
                        "appendix": [],
                        "detailed_estimation_report": {"summary": {"total_effort_days": "N/A", "timeline_weeks": "N/A"}},
                    },
                    "findings": [],
                    "notes": ["sparse strategy response"],
                    "_provider": "openai",
                    "_model": "gpt-4o-mini",
                }
            return {
                "findings": [],
                "outputs": {},
                "notes": ["ok"],
                "_provider": "openai",
                "_model": "gpt-4o-mini",
            }

        with patch.object(LlmClient, "generate_json", side_effect=_fake_generate_json):
            report = SecurityOrchestrator(llm_client=llm_client).run(
                self.payload,
                tenant_id="TENANT_TEST",
                selected_agents=["security_strategy"],
            )

        self.assertEqual(report.run_status, "failed")
        self.assertIn("security_strategy", report.failed_agents)

    def test_llm_strategy_validation_retry_recovers(self) -> None:
        llm_client = LlmClient(
            LlmConfig(
                provider="openai",
                model="gpt-4o-mini",
                api_key="sk-test",
                base_url="https://api.example.invalid/v1",
            )
        )
        strategy_calls = {"count": 0}

        def _fake_generate_json(*, system_prompt: str, user_prompt: str, **kwargs):  # noqa: ANN001
            if "security_test_strategy_document" in user_prompt and "security_test_plan_document" in user_prompt:
                strategy_calls["count"] += 1
                if strategy_calls["count"] == 1:
                    return {
                        "security_test_strategy_document": {
                            "scope_of_testing": ["invalid-first-pass"],
                        },
                        "security_test_plan_document": {},
                        "findings": [],
                        "notes": ["first pass invalid for retry test"],
                        "_provider": "openai",
                        "_model": "gpt-4o-mini",
                    }
                return _strict_strategy_payload(user_prompt)
            return {
                "findings": [],
                "outputs": {},
                "notes": ["ok"],
                "_provider": "openai",
                "_model": "gpt-4o-mini",
            }

        with patch.object(LlmClient, "generate_json", side_effect=_fake_generate_json):
            report = SecurityOrchestrator(llm_client=llm_client).run(
                self.payload,
                tenant_id="TENANT_TEST",
                selected_agents=["security_strategy"],
            )

        self.assertEqual(report.run_status, "success")
        self.assertEqual(strategy_calls["count"], 2)
        strategy_results = [item for item in report.agent_results if item.agent_id == "security_strategy"]
        self.assertEqual(len(strategy_results), 1)
        strategy_doc = strategy_results[0].outputs.get("security_test_strategy_document", {})
        self.assertEqual(strategy_doc.get("document_control", {}).get("content_source"), "llm")
        self.assertIsInstance(strategy_doc.get("table_of_contents", []), list)

    def test_remediation_prompt_enforces_realtime_llm_only(self) -> None:
        remediation_agent = RemediationDashboardingAgent()
        remediation_prompt = remediation_agent.prompt("LLM-only execution")
        self.assertIn("REAL-TIME LLM ONLY", remediation_prompt)
        self.assertIn("never use cached, templated, or hardcoded remediation text", remediation_prompt)

        remediation_user_prompt = remediation_agent._build_llm_user_prompt(
            prompt_input={
                "run_id": "RUN_TEST",
                "request_time_utc": "2026-03-25T00:00:00+00:00",
                "agent_id": remediation_agent.agent_id,
                "metadata": {},
                "shared_context": {},
                "required_output_contract": {},
            },
            include_testcase_quality_gate=False,
        )
        self.assertIn("REAL-TIME LLM ONLY for remediation board", remediation_user_prompt)
        self.assertIn("\"request_time_utc\": \"2026-03-25T00:00:00+00:00\"", remediation_user_prompt)

        non_remediation_user_prompt = AssetDiscoveryAgent()._build_llm_user_prompt(
            prompt_input={
                "run_id": "RUN_TEST",
                "request_time_utc": "2026-03-25T00:00:00+00:00",
                "agent_id": "asset_discovery",
                "metadata": {},
                "shared_context": {},
                "required_output_contract": {},
            },
            include_testcase_quality_gate=False,
        )
        self.assertNotIn("REAL-TIME LLM ONLY for remediation board", non_remediation_user_prompt)


if __name__ == "__main__":
    unittest.main()
