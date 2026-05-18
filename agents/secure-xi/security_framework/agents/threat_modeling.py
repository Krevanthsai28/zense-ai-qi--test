from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.schemas import AgentExecutionRequest, Finding, Severity


class ThreatModelingAgent(SecurityAgent):
    agent_id = "threat_modeling"

    def output_contract(self) -> Dict[str, Any]:
        return {
            "threat_matrix": [
                {
                    "stride_category": "",
                    "threat": "",
                    "attack_path": "",
                    "likelihood": "",
                    "impact": "",
                    "control_gaps": [],
                    "endpoint_token": "",
                }
            ],
            "methodology": [],
            "assumptions": [],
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

        auth = [a.lower() for a in metadata.tech_context.auth]
        classification = metadata.security_context.data_classification.lower()
        exposed = metadata.security_context.internet_exposed

        threat_matrix: List[Dict[str, Any]] = []

        if not auth:
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title="Authentication model undefined",
                    description="No authentication context was provided for the in-scope service.",
                    severity=Severity.CRITICAL if exposed else Severity.HIGH,
                    confidence=0.92,
                    category="threat_model_gap",
                    remediation="Define mandatory authentication and token validation model before release.",
                    asset_token=metadata.artifact.name_token,
                    cwe_ids=["CWE-306"],
                    standards_mapping=["OWASP_ASVS_2", "NIST_SSDF_PS.3"],
                    evidence_refs=["tech_context.auth=[]"],
                    needs_human_review=True,
                )
            )

        if exposed and classification in {"confidential", "restricted", "financial", "pii"}:
            threat_matrix.append(
                {
                    "stride_category": "information_disclosure",
                    "threat": "Data exfiltration via compromised API",
                    "attack_path": "Internet endpoint -> token/session abuse -> bulk object enumeration -> data extraction",
                    "likelihood": "high",
                    "impact": "high",
                    "control_gaps": ["anomaly_detection", "field_level_data_controls"],
                    "endpoint_token": metadata.artifact.endpoint_tokens[0] if metadata.artifact.endpoint_tokens else "",
                }
            )
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title="High-value data exposed through internet-facing surface",
                    description="Sensitive data class combined with internet exposure increases breach impact.",
                    severity=Severity.HIGH,
                    confidence=0.85,
                    category="data_exposure_risk",
                    remediation="Apply field-level encryption, strict data minimization, and anomaly detection on access patterns.",
                    asset_token=metadata.artifact.name_token,
                    cwe_ids=["CWE-200"],
                    standards_mapping=["OWASP_TOP10_A01", "OWASP_ASVS_8"],
                    evidence_refs=[
                        f"data_classification={classification}",
                        "internet_exposed=true",
                    ],
                )
            )

        if any(item in auth for item in ["jwt", "oauth2", "oauth"]):
            desc = metadata.story.description_masked.lower()
            criteria_text = " ".join(metadata.story.acceptance_criteria_masked).lower()
            if "mfa" not in desc and "mfa" not in criteria_text:
                findings.append(
                    self.create_finding(
                        run_id=request.run_id,
                        title="Strong authentication hardening missing",
                        description="Token-based auth detected without explicit MFA or privileged session hardening requirements.",
                        severity=Severity.MEDIUM,
                        confidence=0.73,
                        category="authentication_hardening",
                        remediation="Require MFA for privileged operations and enforce short-lived tokens with rotation.",
                        asset_token=metadata.artifact.name_token,
                        cwe_ids=["CWE-287"],
                        standards_mapping=["OWASP_ASVS_2.1", "OWASP_API2"],
                        evidence_refs=["auth includes JWT/OAuth but MFA not found in story"],
                    )
                )

        threat_matrix.extend(
            [
                {
                    "stride_category": "tampering",
                    "threat": "Tampering through insecure update path",
                    "attack_path": "Input boundary -> weak validation -> unsafe write/processing path",
                    "likelihood": "medium",
                    "impact": "high",
                    "control_gaps": ["strong_input_validation", "integrity_controls"],
                    "endpoint_token": metadata.artifact.endpoint_tokens[0] if metadata.artifact.endpoint_tokens else "",
                },
                {
                    "stride_category": "elevation_of_privilege",
                    "threat": "Privilege escalation via broken authorization",
                    "attack_path": "Role boundary endpoint -> missing server-side authorization check",
                    "likelihood": "medium",
                    "impact": "high",
                    "control_gaps": ["server_side_rbac_enforcement", "authorization_negative_tests"],
                    "endpoint_token": metadata.artifact.endpoint_tokens[0] if metadata.artifact.endpoint_tokens else "",
                },
            ]
        )

        severity_counts = {level: 0 for level in ["critical", "high", "medium", "low"]}
        for finding in findings:
            level = finding.severity.value.lower()
            if level in severity_counts:
                severity_counts[level] += 1
        overall_risk = "low"
        if severity_counts["critical"] > 0:
            overall_risk = "critical"
        elif severity_counts["high"] > 0:
            overall_risk = "high"
        elif severity_counts["medium"] > 0:
            overall_risk = "medium"

        outputs = {
            "threat_matrix": threat_matrix,
            "methodology": ["STRIDE", "Abuse-case analysis", "OWASP Threat Modeling"],
            "assumptions": [
                "Architecture diagram and data flow details are not fully present in upstream payload.",
            ],
            "summary": {
                "total_findings": len(findings),
                "critical": severity_counts["critical"],
                "high": severity_counts["high"],
                "medium": severity_counts["medium"],
                "low": severity_counts["low"],
                "overall_risk": overall_risk,
                "needs_human_review": any(f.needs_human_review for f in findings),
            },
        }
        return findings, outputs
