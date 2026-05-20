"""
security_framework/v2_integration/remediation_agent.py
--------------------------------------------------------
Remediation & Security Dashboard Agent — ported from Security_V2.0/agents/remediation_agent.py.
Only import paths have been updated; all logic is unchanged.

Responsibility:
  - Enrich findings with LLM-style reasoning.
  - Assign OWASP categories and compute priority scores.
  - Apply CI/CD security gate logic (FAIL on CRITICAL or >2 HIGH).
  - Produce a ScanSummary.
"""

from __future__ import annotations

from typing import Any, Dict, List, Tuple, Union

from security_framework.v2_integration.models import (
    CVEFinding,
    EnrichedFinding,
    FuzzingFinding,
    GateStatus,
    LLMReasoning,
    SecurityGate,
    Severity,
    ScanSummary,
)
from security_framework.v2_integration.owasp_mapper import get_owasp_display_name, build_owasp_mapping
from security_framework.v2_integration.reasoning_engine import get_reasoning_engine, ReasoningBackend


# ---------------------------------------------------------------------------
# Severity ordering & scoring
# ---------------------------------------------------------------------------

_SEVERITY_SCORE: Dict[str, float] = {
    Severity.CRITICAL: 100.0,
    Severity.HIGH:      75.0,
    Severity.MEDIUM:    50.0,
    Severity.LOW:       20.0,
    Severity.INFO:       5.0,
}


def _severity_score(severity: Union[Severity, str]) -> float:
    return _SEVERITY_SCORE.get(str(severity).upper(), 0.0)


# ---------------------------------------------------------------------------
# Remediation Knowledge Base
# ---------------------------------------------------------------------------

_REMEDIATION_MAP: Dict[str, str] = {
    "BOLA": (
        "Enforce object-level authorization on every endpoint. Validate that the "
        "authenticated user's identity (from the JWT sub claim) matches the owner of "
        "the requested resource. Never rely solely on client-supplied IDs."
    ),
    "broken_auth": (
        "Implement account lockout after 5 failed attempts, rate-limit auth endpoints, "
        "enforce MFA for privileged accounts, and use RS256-signed short-lived JWTs."
    ),
    "missing_auth": (
        "Add authentication middleware to all sensitive routes. Require a valid Bearer "
        "token for every non-public endpoint. Return HTTP 401 for missing credentials."
    ),
    "rate_limit_bypass": (
        "Implement per-IP and per-user rate limiting using a token bucket algorithm. "
        "Return HTTP 429 with a Retry-After header."
    ),
    "mass_assignment": (
        "Use an explicit allowlist of permitted input fields. Never auto-bind request "
        "payloads to ORM models. Use separate request DTOs and map only safe fields."
    ),
    "admin_endpoint_exposed": (
        "Implement role-based access control (RBAC) and verify the caller's role at "
        "the function level. Admin routes should require an 'admin' role claim in the JWT."
    ),
    "ssrf": (
        "Validate all user-supplied URLs against an allowlist of permitted domains. "
        "Block requests to RFC-1918 private IP ranges and cloud metadata endpoints."
    ),
    "debug_endpoint": (
        "Disable debug, Swagger UI, and metrics endpoints in production. Use "
        "environment-based feature flags for internal tooling."
    ),
    "injection": (
        "Use parameterized queries / prepared statements for all database operations. "
        "Apply input validation with allowlist patterns. Deploy a WAF with SQLi rulesets."
    ),
    "cve": (
        "Upgrade the affected dependency to the patched version immediately. Integrate "
        "automated SCA scanning (pip-audit, Snyk, Dependabot) in your CI/CD pipeline."
    ),
    "default": (
        "Investigate the specific vulnerability, apply the principle of least privilege, "
        "add defence-in-depth controls, and introduce a regression test to prevent recurrence."
    ),
}


def _get_remediation(vuln_type: str) -> str:
    normalized = vuln_type.lower().replace("-", "_").replace(" ", "_")
    for key, advice in _REMEDIATION_MAP.items():
        if key in normalized or normalized in key:
            return advice
    return _REMEDIATION_MAP["default"]


# ---------------------------------------------------------------------------
# Agent
# ---------------------------------------------------------------------------

class RemediationAgent:
    """
    Remediation & Security Dashboard Agent.

    Enriches findings with LLM reasoning, computes a priority score,
    attaches remediation guidance, and enforces CI/CD security gate policy.
    """

    name: str = "RemediationAgent"
    version: str = "1.0.0"

    def __init__(self, reasoning_engine: ReasoningBackend | None = None):
        self._engine = reasoning_engine or get_reasoning_engine()
        # Load gate thresholds from settings at runtime
        try:
            from config import settings
            self.CRITICAL_THRESHOLD: int = settings.gate.v2_critical_threshold
            self.HIGH_THRESHOLD: int = settings.gate.v2_high_threshold
        except ImportError:
            self.CRITICAL_THRESHOLD = 1
            self.HIGH_THRESHOLD = 2

    def run(
        self,
        fuzzing_findings: List[FuzzingFinding],
        cve_findings: List[CVEFinding],
    ) -> Tuple[List[EnrichedFinding], SecurityGate, ScanSummary]:
        """
        Process all findings from both upstream agents.

        Returns:
            enriched_findings: Prioritised list of EnrichedFinding objects.
            gate:              CI/CD gate result (PASS / FAIL + exit code).
            summary:           Aggregated scan statistics.
        """
        enriched: List[EnrichedFinding] = []
        for finding in fuzzing_findings:
            enriched.append(self._enrich_fuzzing(finding))
        for finding in cve_findings:
            enriched.append(self._enrich_cve(finding))
        enriched.sort(key=lambda f: f.priority_score, reverse=True)
        gate = self._evaluate_gate(enriched)
        summary = self._build_summary(enriched)
        return enriched, gate, summary

    # ------------------------------------------------------------------

    def _enrich_fuzzing(self, finding: FuzzingFinding) -> EnrichedFinding:
        raw = finding.model_dump()
        reasoning = self._engine.reason(raw)
        remediation = _get_remediation(finding.vulnerability_type)
        priority = self._calculate_priority(finding.severity, source="fuzzing")
        return EnrichedFinding(
            finding_id=finding.finding_id,
            source="fuzzing",
            severity=finding.severity,
            title=self._build_title(finding.vulnerability_type, finding.endpoint),
            owasp_category=finding.owasp_category,
            raw_finding=raw,
            llm_reasoning=reasoning,
            remediation=remediation,
            priority_score=priority,
        )

    def _enrich_cve(self, finding: CVEFinding) -> EnrichedFinding:
        raw = finding.model_dump()
        reasoning = self._engine.reason({**raw, "vulnerability_type": "cve"})
        remediation = _get_remediation("cve") + (
            f" Upgrade {finding.dependency_name} from "
            f"{finding.dependency_version} to {finding.fixed_version or 'latest'}."
        )
        priority = self._calculate_priority(finding.severity, source="cve",
                                            cvss_score=finding.cvss_score)
        return EnrichedFinding(
            finding_id=finding.finding_id,
            source="cve",
            severity=finding.severity,
            title=f"{finding.cve_id} in {finding.dependency_name}@{finding.dependency_version}",
            owasp_category="API9:2023",
            raw_finding=raw,
            llm_reasoning=reasoning,
            remediation=remediation,
            priority_score=priority,
        )

    def _calculate_priority(
        self,
        severity: Severity,
        source: str = "fuzzing",
        cvss_score: float = 0.0,
    ) -> float:
        base = _severity_score(severity)
        cvss_bonus = (cvss_score / 10.0) * 10.0 if cvss_score else 0.0
        source_bonus = 5.0 if source == "fuzzing" else 0.0
        return min(round(base + cvss_bonus + source_bonus, 2), 100.0)

    def _evaluate_gate(self, findings: List[EnrichedFinding]) -> SecurityGate:
        counts: Dict[str, int] = {s.value: 0 for s in Severity}
        for f in findings:
            counts[str(f.severity)] = counts.get(str(f.severity), 0) + 1

        critical_count = counts.get(Severity.CRITICAL, 0)
        high_count = counts.get(Severity.HIGH, 0)

        reasons: List[str] = []
        if critical_count >= self.CRITICAL_THRESHOLD:
            reasons.append(f"{critical_count} CRITICAL finding(s) detected")
        if high_count > self.HIGH_THRESHOLD:
            reasons.append(f"{high_count} HIGH findings exceed threshold of {self.HIGH_THRESHOLD}")

        if reasons:
            return SecurityGate(
                status=GateStatus.FAIL,
                exit_code=1,
                reason="; ".join(reasons),
                critical_count=critical_count,
                high_count=high_count,
                medium_count=counts.get(Severity.MEDIUM, 0),
                low_count=counts.get(Severity.LOW, 0),
                info_count=counts.get(Severity.INFO, 0),
            )

        return SecurityGate(
            status=GateStatus.PASS,
            exit_code=0,
            reason="All security gate thresholds passed.",
            critical_count=critical_count,
            high_count=high_count,
            medium_count=counts.get(Severity.MEDIUM, 0),
            low_count=counts.get(Severity.LOW, 0),
            info_count=counts.get(Severity.INFO, 0),
        )

    def _build_summary(self, findings: List[EnrichedFinding]) -> ScanSummary:
        by_severity: Dict[str, int] = {}
        by_owasp: Dict[str, int] = {}
        for f in findings:
            sev = str(f.severity)
            by_severity[sev] = by_severity.get(sev, 0) + 1
            owasp = get_owasp_display_name(f.owasp_category)
            by_owasp[owasp] = by_owasp.get(owasp, 0) + 1
        top_risks = [f.title for f in findings[:3]]
        return ScanSummary(
            total_findings=len(findings),
            by_severity=by_severity,
            by_owasp_category=by_owasp,
            top_risks=top_risks,
        )

    @staticmethod
    def _build_title(vuln_type: str, endpoint: str) -> str:
        display = vuln_type.replace("_", " ").title()
        short_ep = endpoint if len(endpoint) <= 60 else endpoint[:57] + "..."
        return f"{display} on {short_ep}"
