"""
security_framework/agents/v2_dast_fuzzing_agent.py
----------------------------------------------------
SecureXi adapter that wraps the V2.0 FuzzingAgent as a standard SecurityAgent.

Input resolution (in priority order):
  1. ``metadata.v2_api_inventory`` (list of dicts) — injected by V2SecurityOrchestrator
     when the payload contains a structured ``api_inventory`` field.
  2. ``metadata.artifact.endpoint_tokens`` (list of strings) — standard SecureXi field.
     Strings are parsed: "GET /path" or just "/path" (defaults to GET).

Outputs stored in shared_context["v2_dast_fuzzing"]:
  - ``v2_fuzzing_raw_findings``: serialised list for downstream V2CicdGateAgent.
  - ``owasp_distribution``: count per OWASP category.
  - ``summary``: standard SecureXi summary dict.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.schemas import AgentExecutionRequest, Finding, Severity as SecureXiSeverity
from security_framework.v2_integration.fuzzing_agent import FuzzingAgent
from security_framework.v2_integration.models import APIEndpoint, FuzzingFinding


# ---------------------------------------------------------------------------
# Severity bridge
# ---------------------------------------------------------------------------

_V2_TO_SECUREXI_SEVERITY: Dict[str, SecureXiSeverity] = {
    "CRITICAL": SecureXiSeverity.CRITICAL,
    "HIGH":     SecureXiSeverity.HIGH,
    "MEDIUM":   SecureXiSeverity.MEDIUM,
    "LOW":      SecureXiSeverity.LOW,
    "INFO":     SecureXiSeverity.INFO,
}


def _map_severity(v2_severity: Any) -> SecureXiSeverity:
    return _V2_TO_SECUREXI_SEVERITY.get(str(v2_severity).upper(), SecureXiSeverity.MEDIUM)


# ---------------------------------------------------------------------------
# Endpoint parsing helpers
# ---------------------------------------------------------------------------

_HTTP_METHODS = {"GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"}


def _parse_endpoint_token(token: str, auth_required: bool = True) -> APIEndpoint:
    """
    Convert a string endpoint token to an APIEndpoint.

    Handles:
      - "GET /api/v1/orders/{id}"   → method=GET, path=/api/v1/orders/{id}
      - "/api/v1/orders/{id}"       → method=GET (default), path=/api/v1/orders/{id}
      - "POST /api/v1/users role,is_admin,email"  → with parameters (space-separated after path)
    """
    token = token.strip()
    parts = token.split()
    if len(parts) >= 2 and parts[0].upper() in _HTTP_METHODS:
        method = parts[0].upper()
        path = parts[1]
        params = parts[2].split(",") if len(parts) >= 3 else []
    else:
        method = "GET"
        path = parts[0] if parts else "/"
        params = []
    return APIEndpoint(
        method=method,
        path=path,
        auth_required=auth_required,
        parameters=params,
    )


def _build_api_inventory(metadata: Any) -> List[APIEndpoint]:
    """
    Build a list of APIEndpoint objects from SecurityMetadata.

    Prefers structured ``v2_api_inventory`` extra field if available;
    falls back to parsing ``endpoint_tokens`` strings.
    """
    # Priority 1: structured input from V2SecurityOrchestrator
    v2_inventory = getattr(metadata, "v2_api_inventory", None)
    if v2_inventory and isinstance(v2_inventory, list):
        endpoints = []
        for item in v2_inventory:
            if isinstance(item, dict):
                endpoints.append(APIEndpoint(
                    method=item.get("method", "GET"),
                    path=item.get("path", "/"),
                    auth_required=item.get("auth_required", True),
                    parameters=item.get("parameters") or [],
                    description=item.get("description", ""),
                ))
            elif isinstance(item, str):
                endpoints.append(_parse_endpoint_token(item))
        if endpoints:
            return endpoints

    # Priority 2: endpoint_tokens strings
    tokens = getattr(metadata.artifact, "endpoint_tokens", []) or []
    if not tokens:
        return []

    # Determine default auth_required from security classification
    classification = getattr(metadata.security_context, "data_classification", "internal")
    auth_required = classification not in {"public"}

    return [_parse_endpoint_token(str(t), auth_required=auth_required) for t in tokens if t]


# ---------------------------------------------------------------------------
# SecureXi Adapter
# ---------------------------------------------------------------------------

class V2DastFuzzingAgent(SecurityAgent):
    """
    SecureXi adapter for the V2.0 DAST FuzzingAgent.

    Converts SecureXi SecurityMetadata to V2 APIEndpoint objects,
    runs all OWASP API Top 10 (2023) checks, and converts results back
    to SecureXi Finding objects.

    The raw V2 findings are stored in shared_context["v2_dast_fuzzing"]
    under the key "v2_fuzzing_raw_findings" for use by V2CicdGateAgent.
    """

    agent_id = "v2_dast_fuzzing"

    def output_contract(self) -> Dict[str, Any]:
        return {
            "v2_fuzzing_raw_findings": [],
            "owasp_distribution": {},
            "summary": {
                "total_findings": 0,
                "critical": 0,
                "high": 0,
                "medium": 0,
                "low": 0,
                "overall_risk": "low",
                "needs_human_review": False,
            },
        }

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        metadata = request.metadata
        api_inventory = _build_api_inventory(metadata)

        if not api_inventory:
            return [], {
                "v2_fuzzing_raw_findings": [],
                "owasp_distribution": {},
                "summary": {
                    "total_findings": 0,
                    "critical": 0, "high": 0, "medium": 0, "low": 0,
                    "overall_risk": "low",
                    "needs_human_review": False,
                    "note": "No API endpoints found in metadata — DAST scan skipped.",
                },
            }

        v2_findings: List[FuzzingFinding] = FuzzingAgent().run(api_inventory)

        # Convert V2 findings → SecureXi findings
        securexi_findings: List[Finding] = []
        for v2f in v2_findings:
            securexi_findings.append(self.create_finding(
                run_id=request.run_id,
                title=f"{v2f.vulnerability_type.replace('_', ' ').title()} on {v2f.endpoint}",
                description=v2f.description,
                severity=_map_severity(v2f.severity),
                confidence=0.85,
                category="dast_fuzzing",
                endpoint_token=v2f.endpoint,
                cwe_ids=[v2f.cwe_id] if v2f.cwe_id else [],
                standards_mapping=[v2f.owasp_category],
                evidence_refs=[v2f.evidence[:300]],
                remediation=(
                    f"Refer to OWASP {v2f.owasp_category} guidance. "
                    f"Vulnerability type: {v2f.vulnerability_type}."
                ),
                asset_token=metadata.artifact.name_token,
                needs_human_review=(str(v2f.severity).upper() in {"CRITICAL", "HIGH"}),
            ))

        # Compute severity counts for summary
        counts: Dict[str, int] = {"critical": 0, "high": 0, "medium": 0, "low": 0, "info": 0}
        owasp_dist: Dict[str, int] = {}
        for v2f in v2_findings:
            sev_key = str(v2f.severity).lower()
            counts[sev_key] = counts.get(sev_key, 0) + 1
            owasp_dist[v2f.owasp_category] = owasp_dist.get(v2f.owasp_category, 0) + 1

        overall_risk = (
            "critical" if counts["critical"] > 0
            else "high" if counts["high"] > 0
            else "medium" if counts["medium"] > 0
            else "low"
        )

        outputs: Dict[str, Any] = {
            "v2_fuzzing_raw_findings": [f.model_dump() for f in v2_findings],
            "owasp_distribution": owasp_dist,
            "summary": {
                "total_findings": len(v2_findings),
                **counts,
                "overall_risk": overall_risk,
                "needs_human_review": counts["critical"] > 0 or counts["high"] > 2,
            },
        }
        return securexi_findings, outputs

    def _execute_llm_only(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any], Dict[str, Any]]:
        # V2 DAST is deterministic — delegate to _execute regardless of LLM mode
        findings, outputs = self._execute(request, shared_context)
        return findings, outputs, {"note": "V2 DAST fuzzing is deterministic; LLM-only mode ignored."}
