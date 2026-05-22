from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.internal_logging import get_logger, log_event
from security_framework.schemas import AgentExecutionRequest, Finding, Severity

LOGGER = get_logger(__name__)

_CVE_CWE_MAP_PATH = Path(__file__).resolve().parents[1] / "data" / "cve_cwe_map.json"

_NUCLEI_SEVERITY_MAP: Dict[str, Severity] = {
    "critical": Severity.CRITICAL,
    "high": Severity.HIGH,
    "medium": Severity.MEDIUM,
    "low": Severity.LOW,
    "info": Severity.INFO,
}


def _load_cve_cwe_map() -> Dict[str, str]:
    if _CVE_CWE_MAP_PATH.exists():
        try:
            return json.loads(_CVE_CWE_MAP_PATH.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {}


class NucleiScanAgent(SecurityAgent):
    agent_id: str = "nuclei_scan"

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        dry_run = os.getenv("SCAN_DRY_RUN", "true").strip().lower() in {"1", "true", "yes"}
        scan_enabled = os.getenv("SCAN_EXECUTION_ENABLED", "false").strip().lower() in {"1", "true", "yes"}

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

        if dry_run or not scan_enabled:
            return self._dry_run(request, endpoints)

        return self._live_scan(request, endpoints)

    def _dry_run(
        self,
        request: AgentExecutionRequest,
        endpoints: List[str],
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        findings: List[Finding] = []
        synthetic = [
            {
                "template-id": "CVE-2023-44487",
                "name": "HTTP/2 Rapid Reset Attack",
                "severity": "high",
                "matched-at": endpoints[0] if endpoints else "https://target.example.com",
                "description": "HTTP/2 rapid reset vulnerability allowing DoS.",
                "cve_id": "CVE-2023-44487",
                "cwe_id": "CWE-400",
            },
            {
                "template-id": "misconfiguration-cors",
                "name": "CORS Misconfiguration",
                "severity": "medium",
                "matched-at": endpoints[0] if endpoints else "https://target.example.com",
                "description": "Permissive CORS policy allows arbitrary origins.",
                "cwe_id": "CWE-942",
            },
            {
                "template-id": "exposed-panels-login",
                "name": "Exposed Admin Panel",
                "severity": "low",
                "matched-at": endpoints[0] if endpoints else "https://target.example.com/admin",
                "description": "Administrative login page publicly accessible.",
                "cwe_id": "CWE-200",
            },
        ]
        for item in synthetic:
            sev = _NUCLEI_SEVERITY_MAP.get(item["severity"], Severity.INFO)
            cwe = item.get("cwe_id", "")
            cve = item.get("cve_id", "")
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title=f"Nuclei (dry-run): {item['name']}",
                    description=item.get("description", ""),
                    severity=sev,
                    confidence=0.5,
                    category="nuclei_scan",
                    remediation="Enable live scanning for real detection.",
                    asset_token=request.metadata.artifact.name_token,
                    endpoint_token=item.get("matched-at"),
                    cwe_ids=[cwe] if cwe else [],
                    cve_ids=[cve] if cve else [],
                    evidence_refs=[f"nuclei_template={item['template-id']}"],
                )
            )
        outputs = {
            "scan_mode": "dry_run",
            "templates_matched": len(findings),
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
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        from security_framework.gateway.auth import GatewayAuthContext
        from security_framework.gateway.executor import ToolExecutor

        cve_cwe = _load_cve_cwe_map()
        findings: List[Finding] = []
        executor = ToolExecutor()
        auth_ctx = GatewayAuthContext(
            caller_id=self.agent_id,
            roles=["scanner"],
            tenant_id=request.metadata.tenant_id,
            correlation_id=request.run_id,
        )

        templates_dir = os.getenv("NUCLEI_TEMPLATES_DIR", "")
        targets = [ep if ep.startswith("http") else f"https://{ep}" for ep in endpoints[:10]]

        if not targets:
            return findings, {"scan_mode": "live", "templates_matched": 0, "summary": {"total_findings": 0}}

        import tempfile
        with tempfile.NamedTemporaryFile(mode="w", suffix=".txt", delete=False) as f:
            f.write("\n".join(targets))
            targets_file = f.name

        try:
            args = ["-l", targets_file, "-jsonl", "-silent"]
            if templates_dir:
                args.extend(["-t", templates_dir])
            result = executor.invoke(auth_ctx, "nuclei", args, timeout=600)
            if result.exit_code == 0 and result.stdout:
                for line in result.stdout.strip().split("\n"):
                    if not line.strip():
                        continue
                    try:
                        item = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    info = item.get("info", {})
                    sev_str = info.get("severity", "info").lower()
                    sev = _NUCLEI_SEVERITY_MAP.get(sev_str, Severity.INFO)
                    template_id = item.get("template-id", "unknown")
                    matched_at = item.get("matched-at", "")
                    cve_id = ""
                    cwe_id = ""
                    classification = info.get("classification", {})
                    if isinstance(classification, dict):
                        cve_ids_raw = classification.get("cve-id") or []
                        cwe_ids_raw = classification.get("cwe-id") or []
                        if cve_ids_raw and isinstance(cve_ids_raw, list):
                            cve_id = cve_ids_raw[0]
                        if cwe_ids_raw and isinstance(cwe_ids_raw, list):
                            cwe_id = cwe_ids_raw[0]
                    if cve_id and not cwe_id:
                        cwe_id = cve_cwe.get(cve_id, "")
                    findings.append(
                        self.create_finding(
                            run_id=request.run_id,
                            title=f"Nuclei: {info.get('name', template_id)}",
                            description=info.get("description", "")[:800],
                            severity=sev,
                            confidence=0.8,
                            category="nuclei_scan",
                            remediation=info.get("remediation", "Review finding and apply fix."),
                            asset_token=request.metadata.artifact.name_token,
                            endpoint_token=matched_at,
                            cwe_ids=[cwe_id] if cwe_id else [],
                            cve_ids=[cve_id] if cve_id else [],
                            evidence_refs=[f"nuclei_template={template_id}"],
                        )
                    )
            elif result.error:
                log_event(LOGGER, "nuclei_scan_error", error=result.error)
        finally:
            try:
                os.unlink(targets_file)
            except OSError:
                pass

        outputs = {
            "scan_mode": "live",
            "templates_matched": len(findings),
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
            "templates_matched": 0,
            "summary": {"total_findings": 0, "critical": 0, "high": 0, "medium": 0, "low": 0},
        }
