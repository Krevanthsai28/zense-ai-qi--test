from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.schemas import AgentExecutionRequest, Finding, Severity


class AssetDiscoveryAgent(SecurityAgent):
    agent_id = "asset_discovery"

    def output_contract(self) -> Dict[str, Any]:
        return {
            "asset_graph": {"nodes": [], "edges": []},
            "trust_boundaries": [
                {
                    "id": "",
                    "label": "",
                    "from_zone": "",
                    "to_zone": "",
                    "controls_present": [],
                    "controls_missing": [],
                    "endpoints_crossing": [],
                }
            ],
            "unknown_assets": [{"description": "", "risk": "medium", "needs_human_review": True}],
            "summary": {
                "total_findings": 0,
                "critical": 0,
                "high": 0,
                "medium": 0,
                "low": 0,
                "overall_risk": "medium",
                "needs_human_review": False,
            },
        }

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        metadata = request.metadata
        findings: List[Finding] = []

        services = metadata.artifact.service_tokens
        endpoints = metadata.artifact.endpoint_tokens
        internet_exposed = metadata.security_context.internet_exposed

        nodes = [metadata.artifact.name_token]
        edges: List[Dict[str, str]] = []
        for service in services:
            nodes.append(service)
            edges.append({"from": metadata.artifact.name_token, "to": service, "relation": "contains"})
        for endpoint in endpoints:
            nodes.append(endpoint)
            parent = services[0] if services else metadata.artifact.name_token
            edges.append({"from": parent, "to": endpoint, "relation": "exposes"})

        if internet_exposed:
            gateway = "EDGE_PUBLIC_GATEWAY"
            nodes.append(gateway)
            edges.append({"from": gateway, "to": metadata.artifact.name_token, "relation": "routes_to"})
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title="Internet-exposed attack surface detected",
                    description="The asset is internet-facing and requires strict perimeter and application controls.",
                    severity=Severity.HIGH,
                    confidence=0.88,
                    category="attack_surface",
                    remediation="Enforce WAF rules, strict ingress policies, and continuous external attack-surface monitoring.",
                    asset_token=metadata.artifact.name_token,
                    cwe_ids=["CWE-284"],
                    standards_mapping=["OWASP_ASVS_1", "NIST_SSDF_PO.3"],
                    evidence_refs=["security_context.internet_exposed=true"],
                )
            )

        if metadata.artifact.type.value in {"api", "microservice"} and not endpoints:
            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title="API inventory incomplete",
                    description="Service is marked as API/microservice but endpoint inventory is missing.",
                    severity=Severity.MEDIUM,
                    confidence=0.8,
                    category="asset_inventory",
                    remediation="Integrate API gateway/OpenAPI inventory export to keep endpoint discovery current.",
                    asset_token=metadata.artifact.name_token,
                    standards_mapping=["OWASP_API9", "NIST_SSDF_PS.2"],
                    evidence_refs=["artifact.endpoint_tokens=[]"],
                    needs_human_review=True,
                )
            )

        for endpoint in endpoints:
            endpoint_l = endpoint.lower()
            if any(marker in endpoint_l for marker in ["admin", "internal", "debug", "healthz"]):
                findings.append(
                    self.create_finding(
                        run_id=request.run_id,
                        title=f"Sensitive endpoint exposure candidate: {endpoint}",
                        description="Endpoint naming indicates privileged or operational capability that may be exposed.",
                        severity=Severity.HIGH if internet_exposed else Severity.MEDIUM,
                        confidence=0.77,
                        category="sensitive_endpoint",
                        remediation="Restrict endpoint by network policy and enforce strong authorization checks.",
                        asset_token=metadata.artifact.name_token,
                        endpoint_token=endpoint,
                        cwe_ids=["CWE-200", "CWE-285"],
                        standards_mapping=["OWASP_API1", "OWASP_API5"],
                        evidence_refs=[f"endpoint={endpoint}"],
                        )
                    )

        trust_boundaries: List[Dict[str, Any]] = []
        if internet_exposed:
            trust_boundaries.append(
                {
                    "id": "tb_internet_edge",
                    "label": "Internet to Edge Gateway",
                    "from_zone": "internet",
                    "to_zone": "edge",
                    "controls_present": ["tls"],
                    "controls_missing": ["waf_policy_validation", "bot_abuse_controls"],
                    "endpoints_crossing": list(endpoints[:5]),
                }
            )
        trust_boundaries.append(
            {
                "id": "tb_edge_service",
                "label": "Edge to Service",
                "from_zone": "edge",
                "to_zone": "application_service",
                "controls_present": ["authn", "request_routing"],
                "controls_missing": ["mTLS_between_hops"],
                "endpoints_crossing": list(endpoints[:6]),
            }
        )
        if endpoints:
            trust_boundaries.append(
                {
                    "id": "tb_service_data",
                    "label": "Service to Data Plane",
                    "from_zone": "application_service",
                    "to_zone": "data_plane",
                    "controls_present": ["application_authorization"],
                    "controls_missing": ["fine_grained_data_access_policies"],
                    "endpoints_crossing": list(endpoints[:4]),
                }
            )

        unknown_assets: List[Dict[str, Any]] = []
        if not services:
            unknown_assets.append(
                {
                    "description": "Service inventory is missing for the in-scope application boundary.",
                    "risk": "medium",
                    "needs_human_review": True,
                }
            )
        if metadata.artifact.type.value in {"api", "microservice"} and not endpoints:
            unknown_assets.append(
                {
                    "description": "Endpoint inventory is incomplete for an API-scoped service.",
                    "risk": "high",
                    "needs_human_review": True,
                }
            )

        severity_counts = {level: 0 for level in ["critical", "high", "medium", "low"]}
        for finding in findings:
            level = finding.severity.value.lower()
            if level in severity_counts:
                severity_counts[level] += 1
        overall_risk = "low"
        if severity_counts["critical"] > 0:
            overall_risk = "critical"
        elif severity_counts["high"] > 0:
            overall_risk = "high"
        elif severity_counts["medium"] > 0:
            overall_risk = "medium"

        outputs = {
            "asset_graph": {
                "nodes": sorted(set(nodes)),
                "edges": edges,
            },
            "trust_boundaries": trust_boundaries,
            "unknown_assets": unknown_assets,
            "summary": {
                "total_findings": len(findings),
                "critical": severity_counts["critical"],
                "high": severity_counts["high"],
                "medium": severity_counts["medium"],
                "low": severity_counts["low"],
                "overall_risk": overall_risk,
                "needs_human_review": any(bool(item.get("needs_human_review")) for item in unknown_assets),
            },
        }
        return findings, outputs
