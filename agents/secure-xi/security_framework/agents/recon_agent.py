from __future__ import annotations

import os
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.internal_logging import get_logger, log_event
from security_framework.schemas import AgentExecutionRequest, Finding, Severity

LOGGER = get_logger(__name__)


class ReconAgent(SecurityAgent):
    agent_id: str = "recon"

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        findings: List[Finding] = []
        endpoint_inventory: Dict[str, Any] = {}
        endpoints = list(request.metadata.artifact.endpoint_tokens or [])
        services = list(request.metadata.artifact.service_tokens or [])

        dry_run = os.getenv("SCAN_DRY_RUN", "true").strip().lower() in {"1", "true", "yes"}
        scan_enabled = os.getenv("SCAN_EXECUTION_ENABLED", "false").strip().lower() in {"1", "true", "yes"}

        # Attempt OpenAPI spec discovery
        openapi_paths = [
            "/.well-known/openapi.json",
            "/swagger.json",
            "/openapi.yaml",
            "/v1/openapi.json",
            "/v2/api-docs",
        ]

        probed_endpoints: List[Dict[str, Any]] = []

        if scan_enabled and not dry_run:
            try:
                import httpx
            except ImportError:
                log_event(LOGGER, "recon_httpx_not_available", agent_id=self.agent_id)
                httpx = None  # type: ignore[assignment]

            if httpx is not None:
                for ep in endpoints[:20]:
                    base_url = ep if ep.startswith("http") else f"https://{ep}"
                    probe_result: Dict[str, Any] = {"endpoint": ep, "alive": False, "openapi_spec": None}
                    try:
                        resp = httpx.head(base_url, timeout=10.0, follow_redirects=True)
                        probe_result["alive"] = resp.status_code < 500
                        probe_result["status_code"] = resp.status_code
                    except Exception:
                        probe_result["alive"] = False

                    if probe_result["alive"]:
                        for oa_path in openapi_paths:
                            try:
                                spec_resp = httpx.get(f"{base_url.rstrip('/')}{oa_path}", timeout=5.0)
                                if spec_resp.status_code == 200:
                                    probe_result["openapi_spec"] = oa_path
                                    break
                            except Exception:
                                continue

                    probed_endpoints.append(probe_result)

            # DNS enumeration stub
            dns_records: List[Dict[str, str]] = []
            try:
                import dns.resolver
                for svc in services[:10]:
                    host = svc if "." in svc else f"{svc}.internal"
                    try:
                        answers = dns.resolver.resolve(host, "A")
                        for rdata in answers:
                            dns_records.append({"host": host, "type": "A", "value": str(rdata)})
                    except Exception:
                        pass
            except ImportError:
                log_event(LOGGER, "recon_dnspython_not_available", agent_id=self.agent_id)

            endpoint_inventory["dns_records"] = dns_records
        else:
            # Dry-run mode: generate synthetic recon data
            for ep in endpoints[:20]:
                probed_endpoints.append({
                    "endpoint": ep,
                    "alive": True,
                    "status_code": 200,
                    "openapi_spec": "/openapi.json",
                    "dry_run": True,
                })

            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title="Recon dry-run: endpoints discovered",
                    description=f"Dry-run endpoint probe found {len(probed_endpoints)} endpoints.",
                    severity=Severity.INFO,
                    confidence=0.5,
                    category="reconnaissance",
                    remediation="Enable live scanning with SCAN_EXECUTION_ENABLED=true for real probes.",
                    asset_token=request.metadata.artifact.name_token,
                    evidence_refs=["dry_run_recon"],
                )
            )

        endpoint_inventory["probed_endpoints"] = probed_endpoints
        endpoint_inventory["total_endpoints"] = len(probed_endpoints)
        alive_count = sum(1 for p in probed_endpoints if p.get("alive"))
        endpoint_inventory["alive_endpoints"] = alive_count
        endpoint_inventory["openapi_discovered"] = sum(
            1 for p in probed_endpoints if p.get("openapi_spec")
        )

        if alive_count > 0 and not dry_run:
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title=f"Recon: {alive_count} live endpoints confirmed",
                    description=f"HTTP probe confirmed {alive_count}/{len(probed_endpoints)} endpoints are alive.",
                    severity=Severity.INFO,
                    confidence=0.9,
                    category="reconnaissance",
                    remediation="Review exposed endpoints and ensure they are authorized for external access.",
                    asset_token=request.metadata.artifact.name_token,
                    evidence_refs=[f"alive_count={alive_count}"],
                )
            )

        outputs: Dict[str, Any] = {
            "endpoint_inventory": endpoint_inventory,
            "summary": {
                "total_findings": len(findings),
                "total_endpoints": len(probed_endpoints),
                "alive": alive_count,
            },
        }
        return findings, outputs

    def output_contract(self) -> Dict[str, Any]:
        return {
            "endpoint_inventory": {},
            "summary": {"total_findings": 0, "total_endpoints": 0, "alive": 0},
        }
