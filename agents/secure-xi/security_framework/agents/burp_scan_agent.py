from __future__ import annotations

import json
import os
import time
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.internal_logging import get_logger, log_event
from security_framework.schemas import AgentExecutionRequest, Finding, Severity

LOGGER = get_logger(__name__)

_BURP_SEVERITY_MAP: Dict[str, Severity] = {
    "high": Severity.HIGH,
    "medium": Severity.MEDIUM,
    "low": Severity.LOW,
    "info": Severity.INFO,
    "information": Severity.INFO,
}


class BurpScanAgent(SecurityAgent):
    agent_id: str = "burp_scan"

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        dry_run = os.getenv("SCAN_DRY_RUN", "true").strip().lower() in {"1", "true", "yes"}
        scan_enabled = os.getenv("SCAN_EXECUTION_ENABLED", "false").strip().lower() in {"1", "true", "yes"}
        burp_url = os.getenv("BURP_ENTERPRISE_URL", "").strip()
        burp_key = os.getenv("BURP_API_KEY", "").strip()

        endpoints = list(request.metadata.artifact.endpoint_tokens or [])
        ctx = shared_context or {}
        recon_data = ctx.get("recon", {})
        if isinstance(recon_data, dict):
            inv = recon_data.get("endpoint_inventory", {})
            if isinstance(inv, dict):
                probed = inv.get("probed_endpoints", [])
                live_eps = [p["endpoint"] for p in probed if p.get("alive")]
                if live_eps:
                    endpoints = live_eps

        if not burp_url or not burp_key:
            if dry_run or not scan_enabled:
                return self._dry_run(request, endpoints)
            log_event(LOGGER, "burp_not_configured", agent_id=self.agent_id)
            return [], {
                "scan_mode": "skipped",
                "reason": "BURP_ENTERPRISE_URL or BURP_API_KEY not configured",
                "summary": {"total_findings": 0},
            }

        if dry_run or not scan_enabled:
            return self._dry_run(request, endpoints)

        return self._live_scan(request, endpoints, burp_url, burp_key)

    def _dry_run(
        self,
        request: AgentExecutionRequest,
        endpoints: List[str],
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        findings: List[Finding] = []
        synthetic = [
            {
                "name": "TLS certificate not trusted",
                "severity": "low",
                "description": "The server's TLS certificate is not trusted by the client.",
                "remediation": "Install a TLS certificate from a trusted Certificate Authority.",
                "cwe_id": "CWE-295",
            },
            {
                "name": "Strict transport security not enforced",
                "severity": "medium",
                "description": "The HSTS header is missing or max-age is too short.",
                "remediation": "Set Strict-Transport-Security header with min 1-year max-age.",
                "cwe_id": "CWE-319",
            },
            {
                "name": "Cross-origin resource sharing: arbitrary origin trusted",
                "severity": "high",
                "description": "CORS policy reflects arbitrary Origin header values.",
                "remediation": "Restrict CORS to specific trusted origins.",
                "cwe_id": "CWE-942",
            },
        ]
        for item in synthetic:
            sev = _BURP_SEVERITY_MAP.get(item["severity"], Severity.INFO)
            cwe = item.get("cwe_id", "")
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title=f"Burp (dry-run): {item['name']}",
                    description=item.get("description", ""),
                    severity=sev,
                    confidence=0.5,
                    category="burp_scan",
                    remediation=item.get("remediation", "Review and remediate."),
                    asset_token=request.metadata.artifact.name_token,
                    endpoint_token=endpoints[0] if endpoints else None,
                    cwe_ids=[cwe] if cwe else [],
                    evidence_refs=["burp_dry_run"],
                )
            )
        outputs = {
            "scan_mode": "dry_run",
            "issues_count": len(findings),
            "summary": {
                "total_findings": len(findings),
                "critical": 0,
                "high": sum(1 for f in findings if f.severity == Severity.HIGH),
                "medium": sum(1 for f in findings if f.severity == Severity.MEDIUM),
                "low": sum(1 for f in findings if f.severity == Severity.LOW),
            },
        }
        return findings, outputs

    def _live_scan(
        self,
        request: AgentExecutionRequest,
        endpoints: List[str],
        burp_url: str,
        burp_key: str,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        import requests as http

        findings: List[Finding] = []
        base = burp_url.rstrip("/")
        headers = {
            "Authorization": f"Bearer {burp_key}",
            "Content-Type": "application/json",
        }
        targets = [ep if ep.startswith("http") else f"https://{ep}" for ep in endpoints[:5]]

        all_issues: List[Dict[str, Any]] = []
        for target_url in targets:
            # Create scan
            scan_config = {
                "scan_configurations": [{"name": "Crawl and Audit - Lightweight", "type": "NamedConfiguration"}],
                "scope": {"include": [{"rule": target_url}]},
                "urls": [target_url],
            }
            try:
                resp = http.post(f"{base}/api-internal/scan", json=scan_config, headers=headers, timeout=30)
                if resp.status_code not in (200, 201):
                    log_event(LOGGER, "burp_scan_create_failed", status=resp.status_code, target=target_url)
                    continue
                scan_data = resp.json()
                scan_id = scan_data.get("scan_id") or scan_data.get("id")
                if not scan_id:
                    continue
            except Exception as exc:
                log_event(LOGGER, "burp_scan_create_error", target=target_url, error=str(exc))
                continue

            # Poll status
            for _ in range(120):
                try:
                    status_resp = http.get(f"{base}/api-internal/scan/{scan_id}", headers=headers, timeout=10)
                    status_data = status_resp.json()
                    scan_status = status_data.get("scan_status", "").lower()
                    if scan_status in ("succeeded", "finished", "completed", "failed"):
                        break
                except Exception:
                    pass
                time.sleep(5)

            # Fetch issues
            try:
                issues_resp = http.get(
                    f"{base}/api-internal/scan/{scan_id}/issues",
                    headers=headers,
                    timeout=30,
                )
                if issues_resp.status_code == 200:
                    issues = issues_resp.json().get("issues", issues_resp.json() if isinstance(issues_resp.json(), list) else [])
                    all_issues.extend(issues)
            except Exception as exc:
                log_event(LOGGER, "burp_fetch_issues_error", scan_id=scan_id, error=str(exc))

        for issue in all_issues:
            sev_str = str(issue.get("severity", "info")).lower()
            sev = _BURP_SEVERITY_MAP.get(sev_str, Severity.INFO)
            name = issue.get("name") or issue.get("issue_type_name", "Unknown Burp Issue")
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title=f"Burp: {name}",
                    description=str(issue.get("description", ""))[:800],
                    severity=sev,
                    confidence=0.85,
                    category="burp_scan",
                    remediation=str(issue.get("remediation", "Review Burp issue details.")),
                    asset_token=request.metadata.artifact.name_token,
                    endpoint_token=issue.get("origin") or issue.get("url"),
                    cwe_ids=[],
                    evidence_refs=[f"burp_issue_type={issue.get('type_index', '')}"],
                )
            )

        outputs = {
            "scan_mode": "live",
            "issues_count": len(all_issues),
            "targets_scanned": len(targets),
            "summary": {
                "total_findings": len(findings),
                "critical": sum(1 for f in findings if f.severity == Severity.CRITICAL),
                "high": sum(1 for f in findings if f.severity == Severity.HIGH),
                "medium": sum(1 for f in findings if f.severity == Severity.MEDIUM),
                "low": sum(1 for f in findings if f.severity == Severity.LOW),
            },
        }
        return findings, outputs

    def output_contract(self) -> Dict[str, Any]:
        return {
            "scan_mode": "dry_run",
            "issues_count": 0,
            "summary": {"total_findings": 0, "critical": 0, "high": 0, "medium": 0, "low": 0},
        }
