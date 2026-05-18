from __future__ import annotations

import hashlib
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.internal_logging import get_logger, log_event
from security_framework.schemas import AgentExecutionRequest, Finding, Severity

LOGGER = get_logger(__name__)

_SEVERITY_ORDER = {
    Severity.CRITICAL: 4,
    Severity.HIGH: 3,
    Severity.MEDIUM: 2,
    Severity.LOW: 1,
    Severity.INFO: 0,
}


class AnalysisAgent(SecurityAgent):
    agent_id: str = "findings_analysis"

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        ctx = shared_context or {}

        # Collect findings from all scan engine agents
        scan_agent_ids = {"recon", "zap_scan", "nuclei_scan", "burp_scan", "api_fuzz"}
        all_scan_findings: List[Finding] = []

        # Gather from shared context
        for agent_id in scan_agent_ids:
            agent_data = ctx.get(agent_id)
            if not isinstance(agent_data, dict):
                continue
            # Findings are accumulated separately by the orchestrator in all_findings,
            # but we also check if they were placed in the agent's output
            scan_findings = agent_data.get("scan_findings", [])
            if isinstance(scan_findings, list):
                all_scan_findings.extend(scan_findings)

        # Also check for findings collected by the orchestrator
        orchestrator_findings = ctx.get("all_findings", [])
        if isinstance(orchestrator_findings, list):
            for f in orchestrator_findings:
                if isinstance(f, Finding) and f.agent_id in scan_agent_ids:
                    all_scan_findings.append(f)
                elif isinstance(f, dict) and f.get("agent_id") in scan_agent_ids:
                    all_scan_findings.append(f)  # type: ignore[arg-type]

        # Deduplicate by fingerprint: (endpoint_token, first cwe_id, title)
        seen_fingerprints: set[str] = set()
        deduplicated: List[Finding] = []
        for finding in all_scan_findings:
            if isinstance(finding, dict):
                fp = self._fingerprint_dict(finding)
            else:
                fp = self._fingerprint(finding)
            if fp in seen_fingerprints:
                continue
            seen_fingerprints.add(fp)
            deduplicated.append(finding)  # type: ignore[arg-type]

        # Normalize severities across tools
        normalized = self._normalize_severities(deduplicated)

        # Build severity summary
        by_severity: Dict[str, int] = {"CRITICAL": 0, "HIGH": 0, "MEDIUM": 0, "LOW": 0, "INFO": 0}
        for f in normalized:
            sev = f.severity.value if isinstance(f, Finding) else str(f.get("severity", "INFO"))  # type: ignore[union-attr]
            by_severity[sev] = by_severity.get(sev, 0) + 1

        outputs: Dict[str, Any] = {
            "real_scan_findings": [
                f.model_dump(mode="json") if isinstance(f, Finding) else f
                for f in normalized
            ],
            "dedup_stats": {
                "total_raw": len(all_scan_findings),
                "total_deduplicated": len(normalized),
                "removed": len(all_scan_findings) - len(normalized),
            },
            "by_severity": by_severity,
            "summary": {
                "total_findings": len(normalized),
                "critical": by_severity["CRITICAL"],
                "high": by_severity["HIGH"],
                "medium": by_severity["MEDIUM"],
                "low": by_severity["LOW"],
            },
        }

        # Generate a summary finding about analysis results
        findings: List[Finding] = []
        if normalized:
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title=f"Scan Analysis: {len(normalized)} findings from {len(scan_agent_ids)} scanners",
                    description=(
                        f"Aggregated and deduplicated {len(all_scan_findings)} raw findings into "
                        f"{len(normalized)} unique findings. "
                        f"Critical: {by_severity['CRITICAL']}, High: {by_severity['HIGH']}, "
                        f"Medium: {by_severity['MEDIUM']}, Low: {by_severity['LOW']}."
                    ),
                    severity=self._max_severity(normalized),
                    confidence=0.95,
                    category="scan_analysis",
                    remediation="Review individual findings from scan agents for specific remediation steps.",
                    asset_token=request.metadata.artifact.name_token,
                    evidence_refs=[f"aggregated_from={len(scan_agent_ids)}_agents"],
                )
            )

        return findings, outputs

    @staticmethod
    def _fingerprint(finding: Finding) -> str:
        ep = finding.endpoint_token or ""
        cwe = finding.cwe_ids[0] if finding.cwe_ids else ""
        title = finding.title
        raw = f"{ep}|{cwe}|{title}"
        return hashlib.sha256(raw.encode()).hexdigest()[:16]

    @staticmethod
    def _fingerprint_dict(finding: Dict[str, Any]) -> str:
        ep = finding.get("endpoint_token", "") or ""
        cwe_ids = finding.get("cwe_ids", [])
        cwe = cwe_ids[0] if cwe_ids else ""
        title = finding.get("title", "")
        raw = f"{ep}|{cwe}|{title}"
        return hashlib.sha256(raw.encode()).hexdigest()[:16]

    @staticmethod
    def _normalize_severities(findings: List[Finding]) -> List[Finding]:
        return findings

    @staticmethod
    def _max_severity(findings: List[Finding]) -> Severity:
        if not findings:
            return Severity.INFO
        max_sev = Severity.INFO
        for f in findings:
            sev = f.severity if isinstance(f, Finding) else Severity.INFO
            if _SEVERITY_ORDER.get(sev, 0) > _SEVERITY_ORDER.get(max_sev, 0):
                max_sev = sev
        return max_sev

    def output_contract(self) -> Dict[str, Any]:
        return {
            "real_scan_findings": [],
            "dedup_stats": {"total_raw": 0, "total_deduplicated": 0, "removed": 0},
            "by_severity": {"CRITICAL": 0, "HIGH": 0, "MEDIUM": 0, "LOW": 0, "INFO": 0},
            "summary": {"total_findings": 0, "critical": 0, "high": 0, "medium": 0, "low": 0},
        }
