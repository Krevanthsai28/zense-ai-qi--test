from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.schemas import AgentExecutionRequest, Finding, Severity


class SastDastOrchestrationAgent(SecurityAgent):
    agent_id = "sast_dast_orchestration"

    def output_contract(self) -> Dict[str, Any]:
        return {
            "scan_plan": {
                "sast_rulesets": [],
                "dast_profiles": [],
                "ci_stage": [],
            },
            "toolchain": [{"tool": "", "version": "", "purpose": "", "install": ""}],
            "failure_gates": {
                "sast": {"block_on_severity": "", "warn_on_severity": "", "max_new_findings": 0},
                "dast": {"block_on_auth_bypass": True, "block_on_injection": True, "block_on_privilege_escalation": True},
                "sca": {"block_on_cvss_gte": 0.0, "block_on_known_exploited": True},
                "pre_release": {"requires_manual_pentest_signoff": True, "requires_runtime_evidence": True},
            },
            "summary": {
                "total_findings": 0,
                "critical": 0,
                "high": 0,
                "medium": 0,
                "low": 0,
                "overall_risk": "medium",
                "needs_human_review": False,
            },
        }

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        metadata = request.metadata
        findings: List[Finding] = []

        languages = [l.lower() for l in metadata.tech_context.languages]
        frameworks = [f.lower() for f in metadata.tech_context.frameworks]
        env = metadata.security_context.deployment_env

        sast_rulesets: List[str] = []
        if any(l in languages for l in ["python", "fastapi", "django"]):
            sast_rulesets.append("python_secure_coding")
        if any(l in languages for l in ["java", "kotlin", "spring"]):
            sast_rulesets.append("jvm_secure_coding")
        if any(l in languages for l in ["javascript", "typescript", "node", "react"]):
            sast_rulesets.append("js_ts_secure_coding")
        if not sast_rulesets:
            sast_rulesets.append("generic_secure_coding")
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title="Unknown code stack for SAST tuning",
                    description="Stack context is incomplete, reducing precision of static analysis.",
                    severity=Severity.MEDIUM,
                    confidence=0.76,
                    category="scan_configuration",
                    remediation="Provide language/framework metadata to apply stack-specific SAST policies.",
                    asset_token=metadata.artifact.name_token,
                    standards_mapping=["NIST_SSDF_PO.1"],
                    evidence_refs=["tech_context.languages/frameworks incomplete"],
                    needs_human_review=True,
                )
            )

        dast_profiles = ["api_auth_flow", "input_validation", "session_management"]
        if metadata.security_context.internet_exposed:
            dast_profiles.append("external_attack_surface")

        if env in {"prod", "production"} and metadata.security_context.internet_exposed:
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title="Production internet-facing service requires pre-release dynamic gates",
                    description="High-risk deployment requires stricter release blocking on DAST results.",
                    severity=Severity.HIGH,
                    confidence=0.84,
                    category="release_gate",
                    remediation="Enforce CI/CD gates: block release on unresolved high/critical DAST findings.",
                    asset_token=metadata.artifact.name_token,
                    standards_mapping=["NIST_SSDF_PS.3", "OWASP_ASVS_14"],
                    evidence_refs=["deployment_env=production", "internet_exposed=true"],
                )
            )

        outputs = {
            "scan_plan": {
                "sast_rulesets": sorted(set(sast_rulesets)),
                "dast_profiles": sorted(set(dast_profiles)),
                "ci_stage": ["pre-merge", "nightly", "pre-release"],
            },
            "toolchain": [
                {
                    "tool": "Semgrep",
                    "version": "latest",
                    "purpose": "Static rule-based code scanning for common and custom security checks",
                    "install": "pipx install semgrep",
                },
                {
                    "tool": "CodeQL",
                    "version": "latest",
                    "purpose": "Data-flow and variant analysis for complex code vulnerabilities",
                    "install": "GitHub Actions codeql-action",
                },
                {
                    "tool": "OWASP ZAP",
                    "version": "stable",
                    "purpose": "Dynamic API/web testing for auth/session/input weaknesses",
                    "install": "docker pull ghcr.io/zaproxy/zaproxy:stable",
                },
            ],
            "failure_gates": {
                "sast": {
                    "block_on_severity": "critical",
                    "warn_on_severity": "medium",
                    "max_new_findings": 0,
                },
                "dast": {
                    "block_on_auth_bypass": True,
                    "block_on_injection": True,
                    "block_on_privilege_escalation": True,
                },
                "sca": {
                    "block_on_cvss_gte": 8.0,
                    "block_on_known_exploited": True,
                },
                "pre_release": {
                    "requires_manual_pentest_signoff": metadata.security_context.internet_exposed,
                    "requires_runtime_evidence": True,
                },
            },
            "summary": {
                "total_findings": len(findings),
                "critical": sum(1 for item in findings if item.severity.value == "critical"),
                "high": sum(1 for item in findings if item.severity.value == "high"),
                "medium": sum(1 for item in findings if item.severity.value == "medium"),
                "low": sum(1 for item in findings if item.severity.value == "low"),
                "overall_risk": "high" if any(item.severity.value in {"critical", "high"} for item in findings) else "medium",
                "needs_human_review": any(item.needs_human_review for item in findings),
            },
        }
        return findings, outputs
