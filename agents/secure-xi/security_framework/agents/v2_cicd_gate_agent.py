"""
security_framework/agents/v2_cicd_gate_agent.py
-------------------------------------------------
SecureXi adapter for the V2.0 RemediationAgent — CI/CD security gate enforcer.

This agent MUST run AFTER v2_dast_fuzzing and v2_sca_cve. It reads the raw V2
findings stored by those agents from shared_context, runs the V2 RemediationAgent
to enrich findings with LLM reasoning and compute the CI/CD gate status.

Reads from shared_context:
  - shared_context["v2_dast_fuzzing"]["v2_fuzzing_raw_findings"]
  - shared_context["v2_sca_cve"]["v2_cve_raw_findings"]

Outputs stored in shared_context["v2_cicd_gate"]:
  - ``cicd_gate``:        SecurityGate dict (status, exit_code, reason, counts).
  - ``enriched_findings``: top enriched findings (up to 20, serialised).
  - ``owasp_mapping``:    per-category finding IDs.
  - ``summary``:          scan summary stats.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.schemas import AgentExecutionRequest, Finding, Severity as SecureXiSeverity
from security_framework.v2_integration.models import (
    CVEFinding,
    FuzzingFinding,
    GateStatus,
)
from security_framework.v2_integration.owasp_mapper import build_owasp_mapping
from security_framework.v2_integration.remediation_agent import RemediationAgent


# ---------------------------------------------------------------------------
# Severity bridge
# ---------------------------------------------------------------------------

_V2_TO_SECUREXI_SEVERITY: Dict[str, SecureXiSeverity] = {
    "CRITICAL": SecureXiSeverity.CRITICAL,
    "HIGH":     SecureXiSeverity.HIGH,
    "MEDIUM":   SecureXiSeverity.MEDIUM,
    "LOW":      SecureXiSeverity.LOW,
    "INFO":     SecureXiSeverity.INFO,
}


def _map_severity(v2_severity: Any) -> SecureXiSeverity:
    return _V2_TO_SECUREXI_SEVERITY.get(str(v2_severity).upper(), SecureXiSeverity.MEDIUM)


# ---------------------------------------------------------------------------
# SecureXi Adapter
# ---------------------------------------------------------------------------

class V2CicdGateAgent(SecurityAgent):
    """
    SecureXi adapter exposing V2.0 RemediationAgent as a CI/CD gate.

    Reads raw V2 findings from shared_context (produced by v2_dast_fuzzing
    and v2_sca_cve), enriches them, evaluates the gate, and emits a gate
    status finding when the pipeline should FAIL.

    Gate rules (inherited from V2.0):
      - FAIL if any CRITICAL finding exists.
      - FAIL if more than 2 HIGH findings exist.
      - PASS otherwise.
    """

    agent_id = "v2_cicd_gate"

    def output_contract(self) -> Dict[str, Any]:
        return {
            "cicd_gate": {
                "status": "PASS",
                "exit_code": 0,
                "reason": "",
                "critical_count": 0,
                "high_count": 0,
                "medium_count": 0,
                "low_count": 0,
                "info_count": 0,
            },
            "enriched_findings": [],
            "owasp_mapping": {},
            "summary": {
                "total_findings": 0,
                "by_severity": {},
                "by_owasp_category": {},
                "top_risks": [],
            },
        }

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        shared_context = shared_context or {}
        metadata = request.metadata

        # ── Reconstruct V2 findings from shared_context ─────────────────────
        fuzzing_raw: List[Dict[str, Any]] = (
            shared_context.get("v2_dast_fuzzing", {}).get("v2_fuzzing_raw_findings", [])
        )
        cve_raw: List[Dict[str, Any]] = (
            shared_context.get("v2_sca_cve", {}).get("v2_cve_raw_findings", [])
        )

        fuzzing_findings: List[FuzzingFinding] = []
        for item in fuzzing_raw:
            try:
                fuzzing_findings.append(FuzzingFinding(**item))
            except Exception:  # noqa: BLE001
                pass

        cve_findings: List[CVEFinding] = []
        for item in cve_raw:
            try:
                cve_findings.append(CVEFinding(**item))
            except Exception:  # noqa: BLE001
                pass

        if not fuzzing_findings and not cve_findings:
            # No V2 findings available — v2_dast_fuzzing / v2_sca_cve may not have run
            info_finding = self.create_finding(
                run_id=request.run_id,
                title="V2 CI/CD gate: no upstream V2 findings to evaluate",
                description=(
                    "v2_cicd_gate requires v2_dast_fuzzing and v2_sca_cve to run first. "
                    "Ensure both agents are included in the selected agent list."
                ),
                severity=SecureXiSeverity.INFO,
                confidence=1.0,
                category="cicd_gate",
                remediation="Run v2_dast_fuzzing and v2_sca_cve before v2_cicd_gate.",
                asset_token=metadata.artifact.name_token,
                standards_mapping=["NIST_SSDF_PO.4"],
            )
            return [info_finding], {
                "cicd_gate": {
                    "status": "PASS", "exit_code": 0,
                    "reason": "No V2 findings to evaluate.",
                    "critical_count": 0, "high_count": 0,
                    "medium_count": 0, "low_count": 0, "info_count": 0,
                },
                "enriched_findings": [],
                "owasp_mapping": {},
                "summary": {
                    "total_findings": 0,
                    "by_severity": {},
                    "by_owasp_category": {},
                    "top_risks": [],
                },
            }

        # ── Run V2 RemediationAgent ──────────────────────────────────────────
        enriched_findings, gate, summary = RemediationAgent().run(fuzzing_findings, cve_findings)

        # ── Build OWASP mapping ──────────────────────────────────────────────
        findings_for_mapping = [
            {"finding_id": f.finding_id, "owasp_category": f.owasp_category}
            for f in enriched_findings
        ]
        owasp_mapping = build_owasp_mapping(findings_for_mapping)

        # ── Convert to SecureXi findings ─────────────────────────────────────
        securexi_findings: List[Finding] = []

        if gate.status == GateStatus.FAIL:
            securexi_findings.append(self.create_finding(
                run_id=request.run_id,
                title=f"CI/CD Security Gate FAILED — {gate.reason}",
                description=(
                    f"The V2 security gate has FAILED. Reason: {gate.reason}. "
                    f"Critical: {gate.critical_count}, High: {gate.high_count}, "
                    f"Medium: {gate.medium_count}. "
                    "The pipeline should be blocked from deploying until findings are resolved."
                ),
                severity=SecureXiSeverity.CRITICAL if gate.critical_count > 0 else SecureXiSeverity.HIGH,
                confidence=1.0,
                category="cicd_gate",
                remediation=(
                    "Resolve all CRITICAL findings and reduce HIGH findings to ≤2 before re-running "
                    "the pipeline. Refer to the enriched_findings in agent outputs for details."
                ),
                asset_token=metadata.artifact.name_token,
                standards_mapping=["NIST_SSDF_PO.4", "OWASP_ASVS_14"],
                evidence_refs=[
                    f"critical_count={gate.critical_count}",
                    f"high_count={gate.high_count}",
                    f"gate_status={gate.status.value}",
                    f"exit_code={gate.exit_code}",
                ],
                needs_human_review=True,
            ))
        else:
            securexi_findings.append(self.create_finding(
                run_id=request.run_id,
                title="CI/CD Security Gate PASSED",
                description=(
                    f"The V2 security gate has PASSED. {gate.reason} "
                    f"Total findings: {summary.total_findings} "
                    f"(Critical: {gate.critical_count}, High: {gate.high_count})."
                ),
                severity=SecureXiSeverity.INFO,
                confidence=1.0,
                category="cicd_gate",
                remediation="Continue monitoring. Schedule medium/low findings for remediation.",
                asset_token=metadata.artifact.name_token,
                standards_mapping=["NIST_SSDF_PO.4"],
                evidence_refs=[f"gate_status={gate.status.value}", "exit_code=0"],
            ))

        # Emit individual findings for top enriched results (up to 10)
        for ef in enriched_findings[:10]:
            securexi_findings.append(self.create_finding(
                run_id=request.run_id,
                title=ef.title,
                description=ef.llm_reasoning.why_it_matters,
                severity=_map_severity(ef.severity),
                confidence=0.90,
                category=f"v2_enriched_{ef.source}",
                standards_mapping=[ef.owasp_category],
                evidence_refs=[
                    f"priority_score={ef.priority_score}",
                    f"source={ef.source}",
                    f"attacker_perspective={ef.llm_reasoning.attacker_perspective[:200]}",
                ],
                remediation=ef.remediation,
                asset_token=metadata.artifact.name_token,
                needs_human_review=(str(ef.severity).upper() in {"CRITICAL", "HIGH"}),
            ))

        outputs: Dict[str, Any] = {
            "cicd_gate": gate.model_dump(),
            "enriched_findings": [ef.model_dump() for ef in enriched_findings[:20]],
            "owasp_mapping": owasp_mapping,
            "summary": summary.model_dump(),
        }
        return securexi_findings, outputs

    def _execute_llm_only(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any], Dict[str, Any]]:
        # CI/CD gate evaluation is deterministic — always use _execute with raw context
        findings, outputs = self._execute(request, shared_context)
        return findings, outputs, {"note": "V2 CI/CD gate is deterministic; LLM-only mode ignored."}
