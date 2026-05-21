from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.schemas import AgentExecutionRequest, Finding, Severity


KNOWN_HIGH_RISK_TECH = {
    "log4j": ("CVE-2021-44228", Severity.CRITICAL),
    "struts": ("CVE-2017-5638", Severity.CRITICAL),
    "openssl-1.0": ("CVE-2016-2107", Severity.HIGH),
}


class DependencyCveAnalysisAgent(SecurityAgent):
    agent_id = "dependency_cve_analysis"

    def output_contract(self) -> Dict[str, Any]:
        return {
            "dependency_risks": [
                {
                    "package": "",
                    "ecosystem": "",
                    "affected_versions": "",
                    "cve_ids": [],
                    "cvss_max": 0.0,
                    "reachable": "unknown",
                    "endpoint_tokens": [],
                    "exploitability": "",
                }
            ],
            "upgrade_paths": [
                {
                    "package": "",
                    "from_version": "",
                    "to_version": "",
                    "breaking_changes": "",
                    "priority": "",
                    "notes": "",
                }
            ],
            "compensating_controls": [{"control": "", "mitigates": "", "effort": ""}],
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

        stack_strings = [
            *metadata.tech_context.languages,
            *metadata.tech_context.frameworks,
            *metadata.tech_context.infra,
            *metadata.story.labels,
            metadata.story.description_masked,
        ]
        haystack = " ".join(v.lower() for v in stack_strings if isinstance(v, str))

        dependency_risks: List[Dict[str, Any]] = []

        for keyword, (cve, severity) in KNOWN_HIGH_RISK_TECH.items():
            if keyword in haystack:
                dependency_risks.append(
                    {
                        "package": keyword,
                        "ecosystem": "inferred_from_metadata",
                        "affected_versions": "unknown",
                        "cve_ids": [cve],
                        "cvss_max": 9.8 if severity == Severity.CRITICAL else 8.1,
                        "reachable": "likely",
                        "endpoint_tokens": list(metadata.artifact.endpoint_tokens[:4]),
                        "exploitability": "high",
                    }
                )
                findings.append(
                    self.create_finding(
                        run_id=request.run_id,
                        title=f"Known vulnerable component pattern detected: {keyword}",
                        description="Metadata suggests dependency family with historically critical CVE exposure.",
                        severity=severity,
                        confidence=0.69,
                        category="dependency_risk",
                        remediation="Generate SBOM and verify exact version, then patch to vendor-supported release immediately.",
                        asset_token=metadata.artifact.name_token,
                        cve_ids=[cve],
                        standards_mapping=["NIST_SSDF_PS.3", "OWASP_A06"],
                        evidence_refs=[f"keyword_match={keyword}"],
                        needs_human_review=True,
                    )
                )

        upgrade_paths: List[Dict[str, Any]] = []
        for item in dependency_risks:
            package = str(item.get("package", "unknown"))
            upgrade_paths.append(
                {
                    "package": package,
                    "from_version": "unknown",
                    "to_version": "latest_secure",
                    "breaking_changes": "review_release_notes",
                    "priority": "p1" if str(item.get("exploitability", "")).lower() == "high" else "p2",
                    "notes": "Prioritize reachable/internet-facing components first.",
                }
            )

        if "sbom" not in haystack:
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title="SBOM evidence missing",
                    description="Dependency/CVE confidence is reduced because no SBOM artifact was referenced.",
                    severity=Severity.MEDIUM,
                    confidence=0.82,
                    category="supply_chain_visibility",
                    remediation="Publish SBOM (CycloneDX or SPDX) per build and link it in issue metadata.",
                    asset_token=metadata.artifact.name_token,
                    standards_mapping=["NIST_SSDF_PO.3", "SLSA"],
                    evidence_refs=["no sbom indication in metadata"],
                    needs_human_review=True,
                )
            )

        outputs = {
            "dependency_risks": dependency_risks,
            "upgrade_paths": upgrade_paths,
            "compensating_controls": [
                {
                    "control": "Runtime egress filtering and restrictive outbound policy",
                    "mitigates": "Exploit callback channels and post-exploit beaconing",
                    "effort": "medium",
                },
                {
                    "control": "Virtual patching at edge (WAF/RASP signatures)",
                    "mitigates": "Known exploit payload patterns before full patch rollout",
                    "effort": "low",
                },
                {
                    "control": "Behavior-based anomaly detection on vulnerable flows",
                    "mitigates": "Abnormal request patterns targeting known CVE vectors",
                    "effort": "medium",
                },
            ],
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
