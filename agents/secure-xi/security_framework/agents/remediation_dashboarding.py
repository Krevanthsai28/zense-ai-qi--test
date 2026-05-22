from __future__ import annotations

from collections import defaultdict
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.schemas import AgentExecutionRequest, Finding, Severity


SLA_BY_SEVERITY = {
    Severity.CRITICAL.value: "24h",
    Severity.HIGH.value: "72h",
    Severity.MEDIUM.value: "14d",
    Severity.LOW.value: "30d",
    Severity.INFO.value: "90d",
}


class RemediationDashboardingAgent(SecurityAgent):
    agent_id = "remediation_dashboarding"

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        shared_context = shared_context or {}
        all_findings = shared_context.get("all_findings", [])
        findings: List[Finding] = []

        grouped: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
        for finding in all_findings:
            key = f"{finding.category}:{finding.title.lower()}"
            grouped[key].append(
                {
                    "finding_id": finding.finding_id,
                    "severity": finding.severity.value,
                    "category": finding.category,
                    "title": finding.title,
                    "remediation": finding.remediation,
                }
            )

        remediation_backlog: List[Dict[str, Any]] = []
        for idx, (_, bucket) in enumerate(grouped.items(), start=1):
            highest = sorted(bucket, key=lambda f: ["critical", "high", "medium", "low", "info"].index(f["severity"]))[0]
            severity = highest["severity"]
            remediation_backlog.append(
                {
                    "ticket_key": f"SEC-{1000 + idx}",
                    "title": highest["title"],
                    "severity": severity,
                    "sla": SLA_BY_SEVERITY[severity],
                    "owner_role": "appsec_champion",
                    "verification": "security_retest_required",
                    "linked_findings": [item["finding_id"] for item in bucket],
                    "remediation": highest["remediation"],
                }
            )

        critical_open = [item for item in remediation_backlog if item["severity"] in {"critical", "high"}]
        if critical_open and "owner" not in request.metadata.story.description_masked.lower():
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title="High-severity remediation ownership not explicit",
                    description="Critical/high remediation items exist but no clear owner was detected in story context.",
                    severity=Severity.MEDIUM,
                    confidence=0.74,
                    category="remediation_governance",
                    remediation="Assign owner and due date in ticketing system before release checkpoint.",
                    asset_token=request.metadata.artifact.name_token,
                    standards_mapping=["NIST_SSDF_PO.4"],
                    evidence_refs=[f"high_priority_tickets={len(critical_open)}"],
                )
            )

        outputs = {
            "remediation_backlog": remediation_backlog,
            "sla_policy": SLA_BY_SEVERITY,
            "executive_summary": {
                "total_items": len(remediation_backlog),
                "critical_high_items": len(critical_open),
                "status": "action_required" if critical_open else "on_track",
            },
        }
        return findings, outputs
