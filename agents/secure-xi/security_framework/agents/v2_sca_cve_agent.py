"""
security_framework/agents/v2_sca_cve_agent.py
-----------------------------------------------
SecureXi adapter that wraps the V2.0 CVEAgent as a standard SecurityAgent.

Input resolution (in priority order):
  1. ``metadata.v2_dependencies`` (list of dicts) — injected by V2SecurityOrchestrator
     when the payload contains a ``dependencies`` field with versioned packages.
  2. ``metadata.tech_context.frameworks/languages/infra`` — if explicit dependencies
     are unavailable, no CVE scan is performed (version is required for matching).

When structured dependencies with versions are provided, each package is matched
against the built-in CVE database (Python / Node.js / Java ecosystems).

Outputs stored in shared_context["v2_sca_cve"]:
  - ``v2_cve_raw_findings``: serialised list for downstream V2CicdGateAgent.
  - ``vulnerable_packages``: summary of affected packages.
  - ``summary``: standard SecureXi summary dict.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.schemas import AgentExecutionRequest, Finding, Severity as SecureXiSeverity
from security_framework.v2_integration.cve_agent import CVEAgent
from security_framework.v2_integration.models import CVEFinding, Dependency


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
# Dependency extraction
# ---------------------------------------------------------------------------

def _build_dependency_list(metadata: Any) -> Tuple[List[Dependency], bool]:
    """
    Build a list of Dependency objects from SecurityMetadata.

    Returns:
        (dependencies, has_versioned_deps)
        has_versioned_deps=True only when at least one dependency has a real version,
        meaning CVE matching will be meaningful.
    """
    # Priority 1: structured v2_dependencies with explicit versions
    v2_deps = getattr(metadata, "v2_dependencies", None)
    if v2_deps and isinstance(v2_deps, list):
        deps = []
        for item in v2_deps:
            if isinstance(item, dict) and item.get("name") and item.get("version"):
                deps.append(Dependency(
                    name=item["name"],
                    version=item["version"],
                    ecosystem=item.get("ecosystem", "pip"),
                ))
        if deps:
            return deps, True

    # Priority 2: infer packages from tech_context (no versions → CVE scan skipped)
    return [], False


# ---------------------------------------------------------------------------
# SecureXi Adapter
# ---------------------------------------------------------------------------

class V2ScaCveAgent(SecurityAgent):
    """
    SecureXi adapter for the V2.0 Software Composition Analysis CVEAgent.

    Requires a structured ``dependencies`` list with package names and
    versions (provided either via v2_dependencies extra field or the raw
    payload). Without versions, no CVE matching is possible and an
    informational finding is raised instead.

    The raw V2 CVE findings are stored in shared_context["v2_sca_cve"]
    under the key "v2_cve_raw_findings" for use by V2CicdGateAgent.
    """

    agent_id = "v2_sca_cve"

    def output_contract(self) -> Dict[str, Any]:
        return {
            "v2_cve_raw_findings": [],
            "vulnerable_packages": [],
            "summary": {
                "total_findings": 0,
                "critical": 0,
                "high": 0,
                "medium": 0,
                "low": 0,
                "overall_risk": "low",
                "needs_human_review": False,
            },
        }

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        metadata = request.metadata
        dependencies, has_versioned = _build_dependency_list(metadata)

        if not has_versioned:
            # No versioned dependencies — emit informational finding and skip CVE scan
            info_finding = self.create_finding(
                run_id=request.run_id,
                title="SCA scan skipped: no versioned dependencies provided",
                description=(
                    "Dependency CVE scanning requires explicit package names and versions. "
                    "Supply a 'dependencies' list ([{\"name\": \"...\", \"version\": \"...\"}]) "
                    "in the payload to enable V2 SCA scanning."
                ),
                severity=SecureXiSeverity.INFO,
                confidence=1.0,
                category="sca_coverage",
                remediation=(
                    "Add a 'dependencies' field to the scan payload with package names "
                    "and installed versions to enable CVE matching."
                ),
                asset_token=metadata.artifact.name_token,
                standards_mapping=["OWASP_A06", "NIST_SSDF_PS.3"],
            )
            return [info_finding], {
                "v2_cve_raw_findings": [],
                "vulnerable_packages": [],
                "summary": {
                    "total_findings": 0,
                    "critical": 0, "high": 0, "medium": 0, "low": 0,
                    "overall_risk": "low",
                    "needs_human_review": False,
                    "note": "No versioned dependencies provided; SCA scan skipped.",
                },
            }

        v2_findings: List[CVEFinding] = CVEAgent().run(dependencies)

        # Convert V2 CVE findings → SecureXi findings
        securexi_findings: List[Finding] = []
        for v2f in v2_findings:
            securexi_findings.append(self.create_finding(
                run_id=request.run_id,
                title=f"{v2f.cve_id} in {v2f.dependency_name}@{v2f.dependency_version}",
                description=v2f.description,
                severity=_map_severity(v2f.severity),
                confidence=0.95,
                category="dependency_cve",
                cve_ids=[v2f.cve_id],
                standards_mapping=["OWASP_A06:2021", "API9:2023", "NIST_SSDF_PS.3"],
                evidence_refs=[
                    f"package={v2f.dependency_name}@{v2f.dependency_version}",
                    f"affected_versions={v2f.affected_versions}",
                    f"cvss_score={v2f.cvss_score}",
                ],
                remediation=(
                    f"Upgrade {v2f.dependency_name} from {v2f.dependency_version} "
                    f"to {v2f.fixed_version or 'latest patched version'}."
                ),
                asset_token=metadata.artifact.name_token,
                needs_human_review=(str(v2f.severity).upper() in {"CRITICAL", "HIGH"}),
            ))

        counts: Dict[str, int] = {"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0}
        vulnerable_packages: List[str] = []
        for v2f in v2_findings:
            sev_key = str(v2f.severity).lower()
            counts[sev_key] = counts.get(sev_key, 0) + 1
            pkg_label = f"{v2f.dependency_name}@{v2f.dependency_version} ({v2f.cve_id})"
            if pkg_label not in vulnerable_packages:
                vulnerable_packages.append(pkg_label)

        overall_risk = (
            "critical" if counts["critical"] > 0
            else "high" if counts["high"] > 0
            else "medium" if counts["medium"] > 0
            else "low"
        )

        outputs: Dict[str, Any] = {
            "v2_cve_raw_findings": [f.model_dump() for f in v2_findings],
            "vulnerable_packages": vulnerable_packages,
            "summary": {
                "total_findings": len(v2_findings),
                **counts,
                "overall_risk": overall_risk,
                "needs_human_review": counts["critical"] > 0 or counts["high"] > 0,
            },
        }
        return securexi_findings, outputs

    def _execute_llm_only(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any], Dict[str, Any]]:
        # V2 SCA is deterministic — delegate to _execute regardless of LLM mode
        findings, outputs = self._execute(request, shared_context)
        return findings, outputs, {"note": "V2 SCA scanning is deterministic; LLM-only mode ignored."}
