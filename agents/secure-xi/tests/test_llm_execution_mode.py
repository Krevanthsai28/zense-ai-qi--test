from __future__ import annotations

import json
import unittest
from pathlib import Path
from unittest.mock import patch

from security_framework.agents.asset_discovery import AssetDiscoveryAgent
from security_framework.llm import LlmClient, LlmConfig
from security_framework.orchestrator import SecurityOrchestrator


BASE_DIR = Path(__file__).resolve().parent.parent


class LlmExecutionModeTests(unittest.TestCase):
    def setUp(self) -> None:
        self.payload = json.loads((BASE_DIR / "examples" / "jira_story_payload.json").read_text())

    def test_none_provider_uses_deterministic_content(self) -> None:
        report = SecurityOrchestrator().run(self.payload, tenant_id="TENANT_TEST")

        self.assertEqual(report.content_source_mode, "deterministic")
        self.assertIn(report.llm_provider, {"none", ""})
        self.assertGreater(len(report.agent_results), 0)
        for result in report.agent_results:
            self.assertEqual(result.outputs.get("_content_source"), "deterministic")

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
                return {
                    "security_test_strategy_document": {
                        "scope_of_testing": ["LLM-driven scope definition"],
                        "architecture_attack_surface_overview": "LLM-generated architecture and attack surface overview.",
                        "tool_recommendations": [],
                        "coverage_matrix": [],
                        "historical_incident_lessons": [],
                        "assumptions": [],
                        "limitations": [],
                        "phased_strategy": [],
                        "global_exit_criteria": [],
                        "global_acceptance_criteria": [],
                        "detailed_estimation_report": {
                            "summary": {"total_effort_days": 3, "timeline_weeks": 1},
                            "phase_effort_breakdown": [],
                            "resource_plan": [],
                        },
                        "risk_summary": {"overall_risk": "medium", "overall_score": 55},
                    },
                    "security_test_plan_document": {
                        "introduction": "LLM-generated introduction.",
                        "scope_of_security_testing": ["LLM-generated scope item"],
                        "out_of_scope": [],
                        "security_testing_objectives": [],
                        "test_approach_strategy": [],
                        "test_data_requirements": [],
                        "entry_criteria": [],
                        "exit_criteria": [],
                        "security_test_scenarios_coverage": [],
                        "threat_model_attack_surface": {
                            "overview": "LLM-generated threat model overview.",
                            "threat_mapping": [],
                            "critical_attack_paths": [],
                        },
                        "tools_and_automation": [],
                        "risk_assessment": {
                            "overall_risk": "medium",
                            "overall_score": 55,
                            "dimensions": {},
                            "scoring_method": "LLM-derived scoring model",
                        },
                        "vulnerability_management_process": [],
                        "compliance_requirements": [],
                        "roles_and_responsibilities": [],
                        "assumptions_and_dependencies": {"assumptions": [], "dependencies": []},
                        "appendix": [],
                        "detailed_estimation_report": {
                            "summary": {"total_effort_days": 3, "timeline_weeks": 1},
                            "phase_effort_breakdown": [],
                            "resource_plan": [],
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

    def test_llm_strategy_malformed_shapes_are_sanitized(self) -> None:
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

        with patch.object(LlmClient, "generate_json", side_effect=_fake_generate_json):
            report = SecurityOrchestrator(llm_client=llm_client).run(self.payload, tenant_id="TENANT_TEST")

        strategy_results = [item for item in report.agent_results if item.agent_id == "security_strategy"]
        self.assertEqual(len(strategy_results), 1)
        outputs = strategy_results[0].outputs
        strategy_doc = outputs.get("security_test_strategy_document", {})
        test_plan_doc = outputs.get("security_test_plan_document", {})
        exports = outputs.get("exported_reports", {})

        self.assertIsInstance(strategy_doc.get("coverage_matrix", []), list)
        self.assertIsInstance(test_plan_doc.get("security_test_scenarios_coverage", []), list)
        self.assertIsInstance(exports.get("created_files", []), list)
        self.assertGreater(len(exports.get("created_files", [])), 0)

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

    def test_llm_strategy_empty_sections_are_backfilled_with_context(self) -> None:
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

        self.assertEqual(len(report.agent_results), 1)
        result = report.agent_results[0]
        outputs = result.outputs
        strategy_doc = outputs.get("security_test_strategy_document", {})
        test_plan_doc = outputs.get("security_test_plan_document", {})
        strategy_meta = strategy_doc.get("metadata", {})

        self.assertGreater(len(strategy_doc.get("scope_of_testing", [])), 0)
        self.assertTrue(str(strategy_doc.get("architecture_attack_surface_overview", "")).strip())
        self.assertGreater(len(strategy_doc.get("tool_recommendations", [])), 0)
        self.assertGreater(len(strategy_doc.get("coverage_matrix", [])), 0)
        self.assertGreater(len(strategy_doc.get("phased_strategy", [])), 0)
        self.assertNotEqual(strategy_doc.get("risk_summary", {}).get("overall_score", "N/A"), "N/A")
        self.assertNotEqual(
            strategy_doc.get("detailed_estimation_report", {}).get("summary", {}).get("total_effort_days", "N/A"),
            "N/A",
        )

        self.assertTrue(str(test_plan_doc.get("introduction", "")).strip())
        self.assertGreater(len(test_plan_doc.get("scope_of_security_testing", [])), 0)
        self.assertGreater(len(test_plan_doc.get("security_test_scenarios_coverage", [])), 0)
        self.assertGreater(len(test_plan_doc.get("tools_and_automation", [])), 0)
        self.assertGreater(len(test_plan_doc.get("tool_recommendations", [])), 0)
        self.assertNotEqual(test_plan_doc.get("risk_assessment", {}).get("overall_score", "N/A"), "N/A")
        self.assertNotEqual(
            test_plan_doc.get("detailed_estimation_report", {}).get("summary", {}).get("total_effort_days", "N/A"),
            "N/A",
        )
        self.assertEqual(strategy_meta.get("content_source"), "llm")


if __name__ == "__main__":
    unittest.main()
