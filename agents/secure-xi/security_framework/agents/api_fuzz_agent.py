from __future__ import annotations

import json
import os
import random
import string
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.internal_logging import get_logger, log_event
from security_framework.schemas import AgentExecutionRequest, Finding, Severity

LOGGER = get_logger(__name__)

_INJECTION_PAYLOADS = [
    "' OR '1'='1",
    '" OR "1"="1',
    "<script>alert(1)</script>",
    "{{7*7}}",
    "${7*7}",
    "../../../etc/passwd",
    "admin'--",
    "%00",
    "\r\nX-Injected: true",
    '{"$gt":""}',
]

_BOUNDARY_VALUES = [
    "",
    " ",
    None,
    0,
    -1,
    2**31,
    2**63,
    "A" * 10000,
    [],
    {},
    True,
    "null",
    "undefined",
    "\x00",
]


class ApiFuzzAgent(SecurityAgent):
    agent_id: str = "api_fuzz"

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        dry_run = os.getenv("SCAN_DRY_RUN", "true").strip().lower() in {"1", "true", "yes"}
        scan_enabled = os.getenv("SCAN_EXECUTION_ENABLED", "false").strip().lower() in {"1", "true", "yes"}
        spec_url = os.getenv("OPENAPI_SPEC_URL", "").strip()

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

        return self._live_fuzz(request, endpoints, spec_url)

    def _dry_run(
        self,
        request: AgentExecutionRequest,
        endpoints: List[str],
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        findings: List[Finding] = []
        synthetic = [
            {
                "name": "SQL Injection via boundary value",
                "severity": Severity.HIGH,
                "description": "API endpoint returned database error when injected with SQL payload.",
                "remediation": "Use parameterized queries and input validation.",
                "cwe_id": "CWE-89",
            },
            {
                "name": "Type confusion: string accepted where integer expected",
                "severity": Severity.MEDIUM,
                "description": "Endpoint accepted wrong type without validation, indicating weak schema enforcement.",
                "remediation": "Enforce strict input schema validation on all API parameters.",
                "cwe_id": "CWE-843",
            },
            {
                "name": "Excessive data exposure on boundary input",
                "severity": Severity.MEDIUM,
                "description": "Error response leaked internal stack trace when empty string was sent.",
                "remediation": "Implement generic error responses; never expose stack traces.",
                "cwe_id": "CWE-209",
            },
        ]
        for item in synthetic:
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title=f"Fuzz (dry-run): {item['name']}",
                    description=item["description"],
                    severity=item["severity"],
                    confidence=0.5,
                    category="api_fuzz",
                    remediation=item["remediation"],
                    asset_token=request.metadata.artifact.name_token,
                    endpoint_token=endpoints[0] if endpoints else None,
                    cwe_ids=[item.get("cwe_id", "")],
                    evidence_refs=["fuzz_dry_run"],
                )
            )
        outputs = {
            "scan_mode": "dry_run",
            "fuzz_requests_sent": 0,
            "anomalies_detected": len(findings),
            "summary": {
                "total_findings": len(findings),
                "critical": 0,
                "high": sum(1 for f in findings if f.severity == Severity.HIGH),
                "medium": sum(1 for f in findings if f.severity == Severity.MEDIUM),
                "low": sum(1 for f in findings if f.severity == Severity.LOW),
            },
        }
        return findings, outputs

    def _live_fuzz(
        self,
        request: AgentExecutionRequest,
        endpoints: List[str],
        spec_url: str,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        findings: List[Finding] = []
        fuzz_requests_sent = 0
        anomalies = 0
        concurrency = int(os.getenv("FUZZ_CONCURRENCY", "5"))

        try:
            import httpx
        except ImportError:
            log_event(LOGGER, "api_fuzz_httpx_not_available")
            return self._dry_run(request, endpoints)

        # Load spec if available
        spec_data: Dict[str, Any] = {}
        if spec_url:
            try:
                resp = httpx.get(spec_url, timeout=15.0)
                if resp.status_code == 200:
                    spec_data = resp.json()
            except Exception as exc:
                log_event(LOGGER, "api_fuzz_spec_load_error", error=str(exc))

        # Determine target endpoints from spec or discovery
        target_paths: List[Dict[str, Any]] = []
        if spec_data and "paths" in spec_data:
            servers = spec_data.get("servers", [])
            base = servers[0]["url"] if servers else (endpoints[0] if endpoints else "")
            for path, methods in spec_data["paths"].items():
                for method in methods:
                    if method.lower() in ("get", "post", "put", "patch", "delete"):
                        target_paths.append({"base": base, "path": path, "method": method.upper()})
        else:
            for ep in endpoints[:10]:
                base_url = ep if ep.startswith("http") else f"https://{ep}"
                target_paths.append({"base": base_url, "path": "/", "method": "GET"})

        with httpx.Client(timeout=10.0) as client:
            for target in target_paths[:20]:
                url = f"{target['base'].rstrip('/')}{target['path']}"
                method = target["method"]

                # Injection payloads
                for payload in _INJECTION_PAYLOADS:
                    try:
                        if method in ("POST", "PUT", "PATCH"):
                            resp = client.request(method, url, json={"input": payload})
                        else:
                            resp = client.request(method, url, params={"q": str(payload)})
                        fuzz_requests_sent += 1

                        if resp.status_code >= 500:
                            anomalies += 1
                            findings.append(
                                self.create_finding(
                                    run_id=request.run_id,
                                    title=f"Fuzz: Server error with injection payload on {target['path']}",
                                    description=f"Server returned {resp.status_code} with injection payload.",
                                    severity=Severity.HIGH,
                                    confidence=0.7,
                                    category="api_fuzz",
                                    remediation="Validate and sanitize all input; implement proper error handling.",
                                    asset_token=request.metadata.artifact.name_token,
                                    endpoint_token=url,
                                    cwe_ids=["CWE-20"],
                                    evidence_refs=[f"payload={payload[:50]}"],
                                )
                            )
                    except Exception:
                        continue

                # Boundary values
                for bv in _BOUNDARY_VALUES[:5]:
                    try:
                        if method in ("POST", "PUT", "PATCH"):
                            resp = client.request(method, url, json={"input": bv})
                        else:
                            resp = client.request(method, url, params={"q": str(bv) if bv is not None else ""})
                        fuzz_requests_sent += 1
                        if resp.status_code >= 500:
                            anomalies += 1
                    except Exception:
                        continue

        outputs = {
            "scan_mode": "live",
            "fuzz_requests_sent": fuzz_requests_sent,
            "anomalies_detected": anomalies,
            "total_findings": len(findings),
            "targets_fuzzed": len(target_paths[:20]),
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
            "fuzz_requests_sent": 0,
            "anomalies_detected": 0,
            "summary": {"total_findings": 0, "critical": 0, "high": 0, "medium": 0, "low": 0},
        }
