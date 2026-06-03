from __future__ import annotations

import json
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

    def output_contract(self) -> Dict[str, Any]:
        return {
            "remediation_backlog": [],
            "sla_policy": SLA_BY_SEVERITY,
            "executive_summary": {
                "total_items": 0,
                "critical_high_items": 0,
                "status": "action_required",
            },
        }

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

    def _execute_llm_only(
        self,
        request: AgentExecutionRequest,
        shared_context: Dict[str, Any],
    ) -> Tuple[List[Finding], Dict[str, Any], Dict[str, Any]]:
        """Override LLM-only to first build programmatic backlog, then enhance via LLM."""
        # Step 1: Build programmatic backlog from all_findings
        prog_findings, prog_outputs = self._execute(request, shared_context)

        backlog = prog_outputs.get("remediation_backlog", [])
        if not backlog:
            # No findings to work with — fall back to pure base LLM path
            return super()._execute_llm_only(request, shared_context)

        if not self.llm_client:
            prog_outputs["_content_source"] = "deterministic"
            return prog_findings, prog_outputs, {"status": "ok", "detail": "no_llm_client"}

        # Step 2: Ask LLM to enhance the backlog with detailed steps, epics, and summary
        condensed_backlog = json.dumps(backlog[:30], indent=None)  # cap to 30 tickets for context
        system_prompt = self.prompt("LLM-only execution")
        user_prompt = (
            "You are a senior DevSecOps engineer. Enhance the REMEDIATION_BACKLOG below into a structured JSON object.\n"
            "Return a single valid JSON object with these top-level keys:\n"
            '1. "outputs": {\n'
            '     "remediation_backlog": [ ... enhanced tickets with: ticket_key, title, severity, sla, priority_label (P1/P2/P3), '
            "owner_role, effort_hours, affected_components (list), remediation_steps (numbered list, 3-5 steps), "
            "verification_steps (list of concrete test commands), standards_addressed (OWASP/CWE refs), "
            "epic_link, linked_findings (copy from input) ],\n"
            '     "epics": { "Authentication Hardening": [], "API Authorization Controls": [], "Dependency & SCA Remediation": [], '
            '"Security Monitoring & Logging": [], "Security Pipeline & Tooling": [] },\n'
            '     "dashboard_summary": { "total_tickets": N, "by_severity": {Critical: N, High: N, Medium: N, Low: N}, '
            '"total_effort_hours": N, "sla_compliance_note": "..." },\n'
            '     "deduplication_notes": [],\n'
            '     "executive_summary": { "total_items": N, "critical_high_items": N, "status": "action_required", "key_risks": "..." }\n'
            "   }\n"
            '2. "findings": []\n'
            '3. "notes": []\n'
            "CRITICAL: Preserve ALL ticket_key and linked_findings values from input. Add specific steps for reqres.in Node.js/Express app.\n"
            "Do NOT include markdown fences or text outside the JSON object.\n\n"
            f"REMEDIATION_BACKLOG:\n{condensed_backlog}"
        )

        context_limit = self._context_limit_tokens(request)
        max_tokens = self._fit_output_budget(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            desired_max_tokens=4096,
            context_limit_tokens=context_limit,
        )
        if max_tokens <= 0:
            prog_outputs["_content_source"] = "deterministic"
            return prog_findings, prog_outputs, {"status": "ok", "detail": "context_limit_exceeded"}

        try:
            response = self.llm_client.generate_json(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                temperature=0.1,
                max_tokens=max_tokens,
            )
        except Exception as exc:  # noqa: BLE001
            prog_outputs["_content_source"] = "deterministic_fallback"
            return prog_findings, prog_outputs, {"status": "error", "detail": str(exc)}

        if "_error" in response:
            prog_outputs["_content_source"] = "deterministic_fallback"
            return prog_findings, prog_outputs, {"status": "error", "detail": str(response.get("_error"))}

        llm_outputs = response.get("outputs", {})
        if isinstance(llm_outputs, dict) and llm_outputs.get("remediation_backlog"):
            # LLM enhanced successfully — merge programmatic sla_policy into LLM outputs
            llm_outputs.setdefault("sla_policy", SLA_BY_SEVERITY)
            # Ensure executive_summary is populated
            if not llm_outputs.get("executive_summary", {}).get("total_items"):
                llm_outputs["executive_summary"] = prog_outputs["executive_summary"]
            llm_outputs["_content_source"] = "llm_enhanced"
            notes = {
                "status": "ok",
                "provider": response.get("_provider"),
                "model": response.get("_model"),
                "programmatic_tickets": len(backlog),
                "llm_enhanced_tickets": len(llm_outputs.get("remediation_backlog", [])),
            }
            return prog_findings, llm_outputs, notes
        else:
            # LLM didn't produce valid backlog — use programmatic result
            prog_outputs["_content_source"] = "deterministic_fallback"
            return prog_findings, prog_outputs, {"status": "ok", "detail": "llm_output_invalid_using_programmatic"}
