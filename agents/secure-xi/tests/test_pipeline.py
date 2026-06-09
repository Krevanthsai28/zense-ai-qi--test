from __future__ import annotations

import json
import unittest
from pathlib import Path
from unittest.mock import patch

from security_framework.connectors import UpstreamNormalizer
from security_framework.orchestrator import SecurityOrchestrator


BASE_DIR = Path(__file__).resolve().parent.parent


class SecurityPipelineTests(unittest.TestCase):
    def setUp(self) -> None:
        self.payload = json.loads((BASE_DIR / "examples" / "jira_story_payload.json").read_text())
        self.normalizer = UpstreamNormalizer()
        self.orchestrator = SecurityOrchestrator()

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
        limitations = strategy_doc.get("limitations", [])
        self.assertTrue(
            any("Upstream evidence missing from agent outputs" in str(item) for item in limitations)
        )

        coverage_rows = strategy_doc.get("coverage_matrix", [])
        self.assertTrue(any(str(row.get("technique", "")).lower() == "pending" for row in coverage_rows if isinstance(row, dict)))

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
        self.assertTrue(str(meta.get("artifact_token", "")).startswith("APP_"))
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
        self.assertIn("- LLM Provider:", strategy_md)
        self.assertIn("- LLM Model:", strategy_md)
        self.assertIn("- End-to-End Analysis Time:", strategy_md)
        self.assertIn("- LLM Provider:", plan_md)
        self.assertIn("- LLM Model:", plan_md)
        self.assertIn("- End-to-End Analysis Time:", plan_md)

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
