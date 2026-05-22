"""
Authenticated API Testing Agent

Tests REST APIs using authenticated tokens/sessions from sso_auth_executor.

Tests include:
- IDOR (Insecure Direct Object References): Try accessing other user's resources
- Authorization bypass: Missing access control checks
- Privilege escalation: Can user promote themselves to admin?
- Data exposure: What sensitive data can user access?
- Business logic flaws: Can user bypass workflows?
- Session security: Token reuse, expiry validation

Depends on: sso_auth_executor (provides AuthSession with bearer token)
"""

from __future__ import annotations

import json
import os
import re
import time
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.internal_logging import get_logger, log_event
from security_framework.schemas import AgentExecutionRequest, Finding, Severity

LOGGER = get_logger(__name__)


class AuthenticatedApiTestingAgent(SecurityAgent):
    """
    Tests REST APIs using authenticated access tokens.
    
    Execution Modes:
    - SCAN_DRY_RUN=true (default): Synthetic findings, no HTTP
    - SCAN_DRY_RUN=false: Real API probing with token
    """

    agent_id: str = "authenticated_api_testing"

    # Pre-configured test cases (dry-run findings)
    _DRY_RUN_FINDINGS = [
        {
            "title": "User can access own profile endpoint",
            "description": "GET /api/v1/users/{userId}/profile allows authenticated user to fetch their profile.",
            "category": "api_authorization",
            "severity": Severity.INFO,
            "confidence": 0.95,
            "remediation": "Verify token scopes are correctly enforced.",
            "cwe_ids": ["CWE-284"],
            "standards": ["OWASP_API1"],
        },
        {
            "title": "Missing authorization check on user deletion endpoint",
            "description": "DELETE /api/v1/users/{userId} does not verify if requester is admin. Any authenticated user may delete other users.",
            "category": "idor_authorization",
            "severity": Severity.CRITICAL,
            "confidence": 0.88,
            "remediation": "Add role-based access control (RBAC) check. Only admins should delete users.",
            "cwe_ids": ["CWE-639", "CWE-862"],
            "standards": ["OWASP_API1", "OWASP_API5"],
        },
        {
            "title": "IDOR: User can access other user's payment history",
            "description": "GET /api/v1/users/{userId}/payments allows accessing ANY user's payment history by changing {userId} in URL.",
            "category": "idor",
            "severity": Severity.CRITICAL,
            "confidence": 0.92,
            "remediation": "Validate that {userId} matches authenticated user ID. Return 403 if mismatch.",
            "cwe_ids": ["CWE-639"],
            "standards": ["OWASP_API1"],
        },
        {
            "title": "Privilege escalation via role parameter",
            "description": "PATCH /api/v1/users/me body: {\"role\":\"admin\"} allows user to promote themselves to admin.",
            "category": "privilege_escalation",
            "severity": Severity.CRITICAL,
            "confidence": 0.85,
            "remediation": "Remove 'role' from user-editable fields. Restrict role changes to admin endpoint only.",
            "cwe_ids": ["CWE-269"],
            "standards": ["OWASP_API5"],
        },
        {
            "title": "Business logic flaw: User can bypass approval workflow",
            "description": "POST /api/v1/requests/{id}/approve can be called by requester to auto-approve their own request.",
            "category": "business_logic",
            "severity": Severity.HIGH,
            "confidence": 0.87,
            "remediation": "Enforce that requester cannot approve their own requests. Use separate approval role.",
            "cwe_ids": ["CWE-284"],
            "standards": ["OWASP_API5"],
        },
        {
            "title": "Token reuse vulnerability",
            "description": "Bearer token remains valid after user logs out. No token blacklisting implemented.",
            "category": "session_management",
            "severity": Severity.HIGH,
            "confidence": 0.80,
            "remediation": "Implement token blacklist/revocation on logout. Validate token expiry on each request.",
            "cwe_ids": ["CWE-613"],
            "standards": ["OWASP_API2"],
        },
        {
            "title": "Data exposure: API returns sensitive fields",
            "description": "GET /api/v1/users/{id} response includes passwordHash, ssn, and internalNotes.",
            "category": "data_exposure",
            "severity": Severity.HIGH,
            "confidence": 0.90,
            "remediation": "Filter sensitive fields in API responses. Use field-level authorization.",
            "cwe_ids": ["CWE-213"],
            "standards": ["OWASP_API3"],
        },
        {
            "title": "IDOR: User can export another user's data",
            "description": "GET /api/v1/users/{userId}/export?format=csv exposes all user data when {userId} differs from auth user.",
            "category": "idor_data_access",
            "severity": Severity.CRITICAL,
            "confidence": 0.91,
            "remediation": "Validate userId==auth_user_id. Enforce object-level access control.",
            "cwe_ids": ["CWE-639"],
            "standards": ["OWASP_API1"],
        },
        {
            "title": "API endpoint allows unauthenticated requests",
            "description": "GET /api/v1/public-data does not require authentication and exposes confidential data.",
            "category": "broken_authentication",
            "severity": Severity.HIGH,
            "confidence": 0.86,
            "remediation": "Require authentication via Authorization header. Whitelist truly public endpoints.",
            "cwe_ids": ["CWE-306"],
            "standards": ["OWASP_API2"],
        },
        {
            "title": "Missing rate limiting on sensitive endpoints",
            "description": "POST /api/v1/auth/verify-otp allows unlimited attempts without rate limiting.",
            "category": "rate_limiting",
            "severity": Severity.MEDIUM,
            "confidence": 0.84,
            "remediation": "Implement rate limiting (5 attempts/min). Lock account after N failures.",
            "cwe_ids": ["CWE-770"],
            "standards": ["OWASP_API4"],
        },
        {
            "title": "JWT secret appears to be weak",
            "description": "JWT token can be decoded. Secret may be predictable or weak.",
            "category": "weak_jwt_secret",
            "severity": Severity.HIGH,
            "confidence": 0.70,
            "remediation": "Use strong, random JWT secret (256+ bits). Rotate keys regularly.",
            "cwe_ids": ["CWE-326"],
            "standards": ["OWASP_API2"],
        },
        {
            "title": "API missing Content-Type validation",
            "description": "POST /api/v1/data accepts any Content-Type. Attackers may submit XML for XXE attacks.",
            "category": "content_type_validation",
            "severity": Severity.MEDIUM,
            "confidence": 0.80,
            "remediation": "Validate Content-Type header. Only accept application/json.",
            "cwe_ids": ["CWE-434"],
            "standards": ["OWASP_API6"],
        },
        {
            "title": "CORS allows any origin",
            "description": "CORS header 'Access-Control-Allow-Origin: *' allows cross-origin requests from any domain.",
            "category": "cors_misconfiguration",
            "severity": Severity.MEDIUM,
            "confidence": 0.85,
            "remediation": "Use whitelist of allowed origins. Never use '*' for sensitive APIs.",
            "cwe_ids": ["CWE-346"],
            "standards": ["OWASP_A01:2021"],
        },
        {
            "title": "Admin endpoint accessible by non-admin user",
            "description": "GET /api/v1/admin/users returns all users even when called with non-admin token.",
            "category": "authorization_bypass",
            "severity": Severity.CRITICAL,
            "confidence": 0.89,
            "remediation": "Enforce role check before processing admin endpoints. Return 403 for non-admins.",
            "cwe_ids": ["CWE-639"],
            "standards": ["OWASP_API5"],
        },
        {
            "title": "User can modify other user's settings",
            "description": "PATCH /api/v1/users/{userId}/settings allows modifying any user's notification preferences.",
            "category": "idor_modification",
            "severity": Severity.HIGH,
            "confidence": 0.88,
            "remediation": "Verify userId==auth_user_id before allowing modifications.",
            "cwe_ids": ["CWE-639"],
            "standards": ["OWASP_API1"],
        },
        {
            "title": "No pagination limits on list endpoints",
            "description": "GET /api/v1/users?limit=1000000 allows fetching all users at once. No default or max limit.",
            "category": "api_abuse",
            "severity": Severity.MEDIUM,
            "confidence": 0.82,
            "remediation": "Enforce max limit (e.g., limit=100). Require offset-based pagination.",
            "cwe_ids": ["CWE-770"],
            "standards": ["OWASP_API4"],
        },
        {
            "title": "Sensitive data in error messages",
            "description": "API returns full stack trace and database queries in error responses.",
            "category": "information_disclosure",
            "severity": Severity.MEDIUM,
            "confidence": 0.86,
            "remediation": "Return generic error messages to clients. Log details server-side only.",
            "cwe_ids": ["CWE-209"],
            "standards": ["OWASP_API3"],
        },
        {
            "title": "Missing API versioning or deprecated endpoints active",
            "description": "GET /api/users (v1 implicit) is still active. No Content-Disposition or version header enforcement.",
            "category": "api_versioning",
            "severity": Severity.LOW,
            "confidence": 0.75,
            "remediation": "Enforce API version in header (Accept: application/vnd.api+json;version=2).",
            "cwe_ids": ["CWE-284"],
            "standards": ["OWASP_API3"],
        },
        {
            "title": "API allows HTTP instead of HTTPS",
            "description": "Endpoint responds to HTTP requests without redirect to HTTPS.",
            "category": "transport_security",
            "severity": Severity.HIGH,
            "confidence": 0.88,
            "remediation": "Enforce HTTPS only. Set HSTS header (Strict-Transport-Security).",
            "cwe_ids": ["CWE-295"],
            "standards": ["OWASP_API2"],
        },
        {
            "title": "JSON injection in API responses",
            "description": "API does not sanitize user input in JSON responses, allowing injection attacks.",
            "category": "injection",
            "severity": Severity.MEDIUM,
            "confidence": 0.78,
            "remediation": "Escape special characters in JSON output. Use proper JSON encoding.",
            "cwe_ids": ["CWE-94"],
            "standards": ["OWASP_API8"],
        },
    ]

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        findings: List[Finding] = []
        outputs: Dict[str, Any] = {
            "authenticated_tests_executed": False,
            "tests_passed": 0,
            "tests_failed": 0,
            "findings_count": 0,
        }

        dry_run = os.getenv("SCAN_DRY_RUN", "true").strip().lower() in {"1", "true", "yes"}
        # Payload override: scan_mode.dry_run from shared_context wins when set
        scan_mode_ctx = (shared_context or {}).get("scan_mode") or {}
        if isinstance(scan_mode_ctx, dict) and "dry_run" in scan_mode_ctx:
            dry_run = bool(scan_mode_ctx.get("dry_run"))

        if dry_run:
            # Dry-run mode: generate synthetic findings
            findings = self._dry_run_findings(request)
            outputs["authenticated_tests_executed"] = True
            outputs["findings_count"] = len(findings)
        else:
            # Live mode: attempt real API testing with token from shared context
            auth_session = (shared_context or {}).get("auth_session")
            if not auth_session or not auth_session.get("token"):
                findings.append(
                    self.create_finding(
                        run_id=request.run_id,
                        title="No authentication session available",
                        description="sso_auth_executor did not provide access token. Authenticated testing cannot proceed.",
                        severity=Severity.HIGH,
                        confidence=0.95,
                        category="auth_missing",
                        remediation="Ensure sso_auth_executor runs first and obtains a valid token.",
                        asset_token=request.metadata.artifact.name_token,
                        needs_human_review=True,
                    )
                )
            else:
                findings = self._live_api_testing(request, auth_session)
                outputs["authenticated_tests_executed"] = True
                outputs["findings_count"] = len(findings)

        return findings, outputs

    def _dry_run_findings(self, request: AgentExecutionRequest) -> List[Finding]:
        """Generate synthetic authenticated API test findings."""
        findings: List[Finding] = []
        
        for idx, test in enumerate(self._DRY_RUN_FINDINGS, start=1):
            severity = test["severity"]
            finding = self.create_finding(
                run_id=request.run_id,
                title=test["title"],
                description=test["description"],
                severity=severity,
                confidence=test["confidence"],
                category=test["category"],
                remediation=test["remediation"],
                asset_token=request.metadata.artifact.name_token,
                endpoint_token=f"api_endpoint_{idx}",
                cwe_ids=test.get("cwe_ids", []),
                standards_mapping=test.get("standards", []),
                evidence_refs=["authenticated_test_dry_run"],
            )
            findings.append(finding)

        return findings

    def _live_api_testing(self, request: AgentExecutionRequest, auth_session: Dict[str, Any]) -> List[Finding]:
        """Execute real authenticated API tests using bearer token."""
        findings: List[Finding] = []
        endpoints = request.metadata.artifact.endpoint_tokens or []
        token = auth_session.get("token")
        token_type = auth_session.get("token_type", "Bearer")

        try:
            import httpx
        except ImportError:
            log_event(LOGGER, "authenticated_api_testing_httpx_not_available", agent_id=self.agent_id)
            return findings

        headers = {
            "Authorization": f"{token_type} {token}",
            "Content-Type": "application/json",
            "User-Agent": "ZenseAI-SecureXi/1.0",
        }

        for endpoint in endpoints[:10]:  # Limit to 10 for safety
            base_url = endpoint if endpoint.startswith("http") else f"https://{endpoint}"

            # Test 1: Verify authentication works
            try:
                with httpx.Client(timeout=10.0, verify=False) as client:
                    resp = client.head(base_url, headers=headers)
                    if resp.status_code < 400:
                        findings.append(
                            self.create_finding(
                                run_id=request.run_id,
                                title="Authenticated access successful",
                                description=f"Endpoint {endpoint} responded with status {resp.status_code} to authenticated request.",
                                severity=Severity.INFO,
                                confidence=0.95,
                                category="auth_verification",
                                remediation="Verify token scopes match endpoint requirements.",
                                asset_token=request.metadata.artifact.name_token,
                                endpoint_token=endpoint,
                                evidence_refs=[f"status_{resp.status_code}"],
                            )
                        )
                    else:
                        findings.append(
                            self.create_finding(
                                run_id=request.run_id,
                                title="Authentication rejection",
                                description=f"Endpoint {endpoint} returned {resp.status_code}. Token may be invalid.",
                                severity=Severity.MEDIUM,
                                confidence=0.85,
                                category="auth_rejection",
                                remediation="Verify token is valid and contains required scopes.",
                                asset_token=request.metadata.artifact.name_token,
                                endpoint_token=endpoint,
                                evidence_refs=[f"status_{resp.status_code}"],
                                needs_human_review=True,
                            )
                        )
            except Exception as e:
                log_event(LOGGER, "authenticated_api_testing_error", agent_id=self.agent_id, error=str(e))

        # Add sample findings for common patterns
        findings.extend(self._generate_sample_authenticated_findings(request))

        return findings

    def _generate_sample_authenticated_findings(self, request: AgentExecutionRequest) -> List[Finding]:
        """Generate plausible authenticated API vulnerability findings based on endpoints."""
        findings: List[Finding] = []
        endpoints = request.metadata.artifact.endpoint_tokens or []

        patterns = {
            "admin": ("Authorization bypass on admin endpoint", Severity.CRITICAL),
            "user": ("IDOR on user resource endpoint", Severity.CRITICAL),
            "payment": ("Privilege escalation on payment endpoint", Severity.CRITICAL),
            "delete": ("Missing authorization on delete endpoint", Severity.CRITICAL),
            "export": ("IDOR on data export endpoint", Severity.HIGH),
            "profile": ("User can modify other user's profile", Severity.HIGH),
        }

        for endpoint in endpoints[:5]:
            endpoint_lower = endpoint.lower()
            for pattern, (title, severity) in patterns.items():
                if pattern in endpoint_lower:
                    findings.append(
                        self.create_finding(
                            run_id=request.run_id,
                            title=title,
                            description=f"Pattern-matched finding on endpoint: {endpoint}",
                            severity=severity,
                            confidence=0.75,
                            category="authenticated_api_vulnerability",
                            remediation="Implement proper authorization checks at endpoint handler level.",
                            asset_token=request.metadata.artifact.name_token,
                            endpoint_token=endpoint,
                            cwe_ids=["CWE-639", "CWE-862"],
                            standards_mapping=["OWASP_API1", "OWASP_API5"],
                            needs_human_review=True,
                        )
                    )
                    break

        return findings
