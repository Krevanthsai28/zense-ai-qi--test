from __future__ import annotations

import json
import os
import time
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.internal_logging import get_logger, log_event
from security_framework.schemas import AgentExecutionRequest, Finding, Severity

LOGGER = get_logger(__name__)

_ZAP_CWE_MAP: Dict[int, str] = {
    0: "CWE-200",
    1: "CWE-209",
    2: "CWE-352",
    3: "CWE-79",
    4: "CWE-89",
    5: "CWE-94",
    6: "CWE-78",
    7: "CWE-22",
    10: "CWE-16",
    40012: "CWE-79",
    40014: "CWE-89",
    40018: "CWE-89",
    40019: "CWE-94",
    90020: "CWE-22",
}

_ZAP_SEVERITY_MAP: Dict[str, Severity] = {
    "High": Severity.HIGH,
    "Medium": Severity.MEDIUM,
    "Low": Severity.LOW,
    "Informational": Severity.INFO,
    "3": Severity.HIGH,
    "2": Severity.MEDIUM,
    "1": Severity.LOW,
    "0": Severity.INFO,
}


class ZapScanAgent(SecurityAgent):
    agent_id: str = "zap_scan"

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        findings: List[Finding] = []
        dry_run = os.getenv("SCAN_DRY_RUN", "true").strip().lower() in {"1", "true", "yes"}
        scan_enabled = os.getenv("SCAN_EXECUTION_ENABLED", "false").strip().lower() in {"1", "true", "yes"}
        zap_url = os.getenv("ZAP_API_URL", "").strip()
        zap_key = os.getenv("ZAP_API_KEY", "").strip()

        endpoints = list(request.metadata.artifact.endpoint_tokens or [])

        # Try to get real endpoint list from recon
        ctx = shared_context or {}
        recon_data = ctx.get("recon", {})
        if isinstance(recon_data, dict):
            inv = recon_data.get("endpoint_inventory", {})
            if isinstance(inv, dict):
                probed = inv.get("probed_endpoints", [])
                live_eps = [p["endpoint"] for p in probed if p.get("alive")]
                if live_eps:
                    endpoints = live_eps

        if dry_run or not scan_enabled or not zap_url:
            return self._dry_run(request, endpoints)

        return self._live_scan(request, endpoints, zap_url, zap_key)

    def _dry_run(
        self,
        request: AgentExecutionRequest,
        endpoints: List[str],
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        findings: List[Finding] = []
        synthetic_alerts = [
            {
                "name": "Cross Site Scripting (Reflected)",
                "risk": "High",
                "cweid": 79,
                "url": endpoints[0] if endpoints else "https://target.example.com",
                "description": "The response reflects user input without proper encoding.",
                "solution": "Apply output encoding and Content-Security-Policy headers.",
            },
            {
                "name": "SQL Injection",
                "risk": "High",
                "cweid": 89,
                "url": endpoints[0] if endpoints else "https://target.example.com/api",
                "description": "SQL injection vulnerability detected in query parameter.",
                "solution": "Use parameterized queries. Never concatenate user input into SQL.",
            },
            {
                "name": "Missing Anti-CSRF Tokens",
                "risk": "Medium",
                "cweid": 352,
                "url": endpoints[0] if endpoints else "https://target.example.com/form",
                "description": "No anti-CSRF tokens found in form submissions.",
                "solution": "Implement synchronizer token pattern or SameSite cookie attribute.",
            },
        ]
        for alert in synthetic_alerts:
            sev = _ZAP_SEVERITY_MAP.get(alert["risk"], Severity.INFO)
            cwe = f"CWE-{alert['cweid']}" if alert.get("cweid") else ""
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title=f"ZAP (dry-run): {alert['name']}",
                    description=alert.get("description", ""),
                    severity=sev,
                    confidence=0.5,
                    category="dast_scan",
                    remediation=alert.get("solution", "Review and remediate."),
                    asset_token=request.metadata.artifact.name_token,
                    endpoint_token=alert.get("url"),
                    cwe_ids=[cwe] if cwe else [],
                    evidence_refs=["zap_dry_run"],
                )
            )
        outputs = {
            "scan_mode": "dry_run",
            "alerts_count": len(findings),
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
        zap_url: str,
        zap_key: str,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        import requests

        findings: List[Finding] = []
        base = zap_url.rstrip("/")
        params: Dict[str, str] = {}
        if zap_key:
            params["apikey"] = zap_key

        scan_depth = int(os.getenv("ZAP_SCAN_DEPTH", "5"))
        all_alerts: List[Dict[str, Any]] = []

        for target in endpoints[:10]:
            target_url = target if target.startswith("http") else f"https://{target}"

            # Spider
            try:
                resp = requests.get(
                    f"{base}/JSON/spider/action/scan/",
                    params={**params, "url": target_url, "maxChildren": str(scan_depth)},
                    timeout=30,
                )
                spider_id = resp.json().get("scan", "0")
                self._poll_progress(base, "spider", spider_id, params)
            except Exception as exc:
                log_event(LOGGER, "zap_spider_error", target=target_url, error=str(exc))
                continue

            # Passive scan waits
            try:
                for _ in range(60):
                    resp = requests.get(
                        f"{base}/JSON/pscan/view/recordsToScan/",
                        params=params,
                        timeout=10,
                    )
                    remaining = int(resp.json().get("recordsToScan", "0"))
                    if remaining == 0:
                        break
                    time.sleep(2)
            except Exception as exc:
                log_event(LOGGER, "zap_passive_wait_error", error=str(exc))

            # Active scan
            try:
                resp = requests.get(
                    f"{base}/JSON/ascan/action/scan/",
                    params={**params, "url": target_url, "recurse": "true"},
                    timeout=30,
                )
                scan_id = resp.json().get("scan", "0")
                self._poll_progress(base, "ascan", scan_id, params)
            except Exception as exc:
                log_event(LOGGER, "zap_active_scan_error", target=target_url, error=str(exc))

            # Fetch alerts
            try:
                resp = requests.get(
                    f"{base}/JSON/core/view/alerts/",
                    params={**params, "baseurl": target_url, "start": "0", "count": "200"},
                    timeout=30,
                )
                alerts = resp.json().get("alerts", [])
                all_alerts.extend(alerts)
            except Exception as exc:
                log_event(LOGGER, "zap_fetch_alerts_error", target=target_url, error=str(exc))

        for alert in all_alerts:
            risk_str = str(alert.get("risk", "Informational"))
            sev = _ZAP_SEVERITY_MAP.get(risk_str, Severity.INFO)
            cweid = alert.get("cweid", 0)
            cwe_label = _ZAP_CWE_MAP.get(int(cweid), f"CWE-{cweid}") if cweid else ""
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title=f"ZAP: {alert.get('name', 'Unknown')}",
                    description=alert.get("description", "")[:800],
                    severity=sev,
                    confidence=0.8 if sev in (Severity.HIGH, Severity.CRITICAL) else 0.6,
                    category="dast_scan",
                    remediation=alert.get("solution", "Review ZAP alert details."),
                    asset_token=request.metadata.artifact.name_token,
                    endpoint_token=alert.get("url"),
                    cwe_ids=[cwe_label] if cwe_label else [],
                    evidence_refs=[f"zap_alert_id={alert.get('id', '')}"],
                )
            )

        outputs = {
            "scan_mode": "live",
            "alerts_count": len(all_alerts),
            "targets_scanned": min(len(endpoints), 10),
            "summary": {
                "total_findings": len(findings),
                "critical": sum(1 for f in findings if f.severity == Severity.CRITICAL),
                "high": sum(1 for f in findings if f.severity == Severity.HIGH),
                "medium": sum(1 for f in findings if f.severity == Severity.MEDIUM),
                "low": sum(1 for f in findings if f.severity == Severity.LOW),
            },
        }
        return findings, outputs

    @staticmethod
    def _poll_progress(base: str, scan_type: str, scan_id: str, params: Dict[str, str]) -> None:
        import requests

        for _ in range(120):
            try:
                resp = requests.get(
                    f"{base}/JSON/{scan_type}/view/status/",
                    params={**params, "scanId": scan_id},
                    timeout=10,
                )
                status = int(resp.json().get("status", "0"))
                if status >= 100:
                    return
            except Exception:
                pass
            time.sleep(5)

    def output_contract(self) -> Dict[str, Any]:
        return {
            "scan_mode": "dry_run",
            "alerts_count": 0,
            "summary": {"total_findings": 0, "critical": 0, "high": 0, "medium": 0, "low": 0},
        }
