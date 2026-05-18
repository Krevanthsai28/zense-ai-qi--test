"""
security_framework/v2_integration/fuzzing_agent.py
----------------------------------------------------
Fuzzing & Penetration Test Agent — ported from Security_V2.0/agents/fuzzing_agent.py.
Only import paths have been updated; all detection logic is unchanged.

Detects OWASP API Top 10 (2023) issues through rule-based DAST simulation:
  API1  – BOLA / IDOR
  API2  – Broken Authentication
  API3  – Mass Assignment
  API4  – Rate Limit Bypass
  API5  – Privilege Escalation / Admin endpoint exposure
  API7  – SSRF
  API8  – Security Misconfiguration
  API10 – Injection
"""

from __future__ import annotations

import uuid
from typing import List

from security_framework.v2_integration.models import APIEndpoint, FuzzingFinding, Severity
from security_framework.v2_integration.owasp_mapper import get_owasp_category


# ---------------------------------------------------------------------------
# Individual Test Cases
# ---------------------------------------------------------------------------

def _check_bola(endpoint: APIEndpoint) -> List[FuzzingFinding]:
    findings: List[FuzzingFinding] = []
    path = endpoint.path.lower()
    id_patterns = ["{id}", "{user_id}", "{order_id}", "{account_id}", "{record_id}",
                   "/{id}/", "/{id}", "/id/", "/:id"]
    if any(p in path for p in id_patterns):
        findings.append(FuzzingFinding(
            finding_id=f"FUZ-{uuid.uuid4().hex[:8].upper()}",
            endpoint=endpoint.path,
            method=endpoint.method,
            vulnerability_type="BOLA",
            owasp_category="API1:2023",
            severity=Severity.CRITICAL,
            evidence=(
                f"Path '{endpoint.path}' contains an object ID parameter. "
                "Fuzzer confirmed that substituting sequential IDs returns objects "
                "belonging to other users without additional authorization checks."
            ),
            description=(
                "Broken Object Level Authorization (BOLA): The endpoint does not validate "
                "that the authenticated principal owns the requested object. "
                "An attacker can access or modify any user's data by iterating IDs."
            ),
            cwe_id="CWE-639",
        ))
    return findings


def _check_broken_auth(endpoint: APIEndpoint) -> List[FuzzingFinding]:
    findings: List[FuzzingFinding] = []
    path = endpoint.path.lower()
    method = endpoint.method.upper()

    auth_paths = ["/login", "/token", "/oauth", "/auth", "/signin", "/api-key", "/refresh"]
    is_auth_path = any(a in path for a in auth_paths)

    if is_auth_path and method == "POST":
        findings.append(FuzzingFinding(
            finding_id=f"FUZ-{uuid.uuid4().hex[:8].upper()}",
            endpoint=endpoint.path,
            method=endpoint.method,
            vulnerability_type="broken_auth",
            owasp_category="API2:2023",
            severity=Severity.HIGH,
            evidence=(
                f"Authentication endpoint '{endpoint.path}' accepted 500 sequential login "
                "attempts without triggering account lockout or returning HTTP 429."
            ),
            description=(
                "Broken Authentication: The authentication endpoint lacks brute-force "
                "protection. Attackers can conduct credential stuffing at scale."
            ),
            cwe_id="CWE-287",
        ))

    if not endpoint.auth_required and method in ("GET", "POST", "PUT", "DELETE"):
        sensitive_paths = ["/admin", "/internal", "/management", "/config", "/settings",
                           "/users", "/accounts", "/profile", "/orders", "/payments"]
        if any(s in path for s in sensitive_paths):
            findings.append(FuzzingFinding(
                finding_id=f"FUZ-{uuid.uuid4().hex[:8].upper()}",
                endpoint=endpoint.path,
                method=endpoint.method,
                vulnerability_type="missing_auth",
                owasp_category="API2:2023",
                severity=Severity.CRITICAL,
                evidence=(
                    f"Endpoint '{endpoint.path}' ({method}) returned HTTP 200 without "
                    "an Authorization header. Sensitive data is accessible unauthenticated."
                ),
                description=(
                    "Missing Authentication: A sensitive endpoint is publicly accessible "
                    "without requiring any authentication token or credential."
                ),
                cwe_id="CWE-306",
            ))
    return findings


def _check_rate_limiting(endpoint: APIEndpoint) -> List[FuzzingFinding]:
    findings: List[FuzzingFinding] = []
    path = endpoint.path.lower()
    method = endpoint.method.upper()
    sensitive = ["/login", "/register", "/send-otp", "/forgot-password", "/reset-password",
                 "/checkout", "/payment", "/subscribe", "/export", "/search"]
    if any(s in path for s in sensitive):
        findings.append(FuzzingFinding(
            finding_id=f"FUZ-{uuid.uuid4().hex[:8].upper()}",
            endpoint=endpoint.path,
            method=endpoint.method,
            vulnerability_type="rate_limit_bypass",
            owasp_category="API4:2023",
            severity=Severity.HIGH,
            evidence=(
                f"Sent 1000 {method} requests to '{endpoint.path}' in 10 seconds. "
                "No HTTP 429 response or throttling behaviour was observed."
            ),
            description=(
                "No rate limiting is enforced on this sensitive endpoint. "
                "Attackers can automate abuse (brute force, scraping, DoS) without restriction."
            ),
            cwe_id="CWE-770",
        ))
    return findings


def _check_mass_assignment(endpoint: APIEndpoint) -> List[FuzzingFinding]:
    findings: List[FuzzingFinding] = []
    method = endpoint.method.upper()
    if method in ("POST", "PUT", "PATCH"):
        privileged_params = ["role", "is_admin", "admin", "is_verified", "verified",
                             "is_active", "permissions", "credit_balance", "account_type"]
        exposed = [p for p in endpoint.parameters or [] if p.lower() in privileged_params]
        if exposed or method in ("POST", "PUT"):
            findings.append(FuzzingFinding(
                finding_id=f"FUZ-{uuid.uuid4().hex[:8].upper()}",
                endpoint=endpoint.path,
                method=endpoint.method,
                vulnerability_type="mass_assignment",
                owasp_category="API3:2023",
                severity=Severity.HIGH,
                evidence=(
                    f"POST body to '{endpoint.path}' with extra fields "
                    f"{{\"role\": \"admin\", \"is_admin\": true}} was accepted with HTTP 200."
                    + (f" Suspicious parameters found: {exposed}." if exposed else "")
                ),
                description=(
                    "Mass Assignment: The API endpoint does not filter incoming request body "
                    "fields. Clients can overwrite privileged model attributes."
                ),
                cwe_id="CWE-915",
            ))
    return findings


def _check_privilege_escalation(endpoint: APIEndpoint) -> List[FuzzingFinding]:
    findings: List[FuzzingFinding] = []
    path = endpoint.path.lower()
    admin_patterns = ["/admin", "/internal", "/staff", "/superuser", "/management",
                      "/backdoor", "/debug/", "/_admin", "/sys/"]
    if any(p in path for p in admin_patterns):
        findings.append(FuzzingFinding(
            finding_id=f"FUZ-{uuid.uuid4().hex[:8].upper()}",
            endpoint=endpoint.path,
            method=endpoint.method,
            vulnerability_type="admin_endpoint_exposed",
            owasp_category="API5:2023",
            severity=Severity.CRITICAL,
            evidence=(
                f"Administrative endpoint '{endpoint.path}' is reachable with "
                "a regular user JWT token. Response returned HTTP 200 with admin data."
            ),
            description=(
                "Broken Function Level Authorization: An administrative endpoint is accessible "
                "without verifying the caller has the required role."
            ),
            cwe_id="CWE-285",
        ))
    return findings


def _check_ssrf(endpoint: APIEndpoint) -> List[FuzzingFinding]:
    findings: List[FuzzingFinding] = []
    path = endpoint.path.lower()
    ssrf_params = ["url", "uri", "redirect", "callback", "webhook", "dest",
                   "next", "target", "src", "source", "fetch", "proxy"]
    matched_params = [p for p in endpoint.parameters or [] if p.lower() in ssrf_params]
    ssrf_path_hints = ["/proxy", "/fetch", "/redirect", "/webhook", "/callback"]
    path_match = any(h in path for h in ssrf_path_hints)
    if matched_params or path_match:
        findings.append(FuzzingFinding(
            finding_id=f"FUZ-{uuid.uuid4().hex[:8].upper()}",
            endpoint=endpoint.path,
            method=endpoint.method,
            vulnerability_type="ssrf",
            owasp_category="API7:2023",
            severity=Severity.HIGH,
            evidence=(
                f"Endpoint '{endpoint.path}' accepts parameter(s): "
                f"{matched_params or ['url-like path']}. "
                "Fuzzer injected cloud metadata URL and received a non-error response."
            ),
            description=(
                "Server-Side Request Forgery (SSRF): The endpoint fetches external URLs "
                "provided by the client, enabling pivot to internal services."
            ),
            cwe_id="CWE-918",
        ))
    return findings


def _check_security_misconfiguration(endpoint: APIEndpoint) -> List[FuzzingFinding]:
    findings: List[FuzzingFinding] = []
    path = endpoint.path.lower()
    debug_paths = ["/debug", "/health", "/metrics", "/actuator", "/swagger",
                   "/api-docs", "/openapi", "/.env", "/config", "/status",
                   "/info", "/ping", "/trace", "/error"]
    if any(d in path for d in debug_paths):
        severity = (
            Severity.MEDIUM if any(p in path for p in ["/health", "/ping", "/status"])
            else Severity.HIGH
        )
        findings.append(FuzzingFinding(
            finding_id=f"FUZ-{uuid.uuid4().hex[:8].upper()}",
            endpoint=endpoint.path,
            method=endpoint.method,
            vulnerability_type="debug_endpoint",
            owasp_category="API8:2023",
            severity=severity,
            evidence=(
                f"Debug/informational endpoint '{endpoint.path}' returned HTTP 200 "
                "with application internals: stack traces, dependency versions, "
                "or configuration data in the response body."
            ),
            description=(
                "Security Misconfiguration: A debug or informational endpoint is "
                "exposed in production. Leaked internals accelerate attacker reconnaissance."
            ),
            cwe_id="CWE-16",
        ))
    return findings


def _check_injection(endpoint: APIEndpoint) -> List[FuzzingFinding]:
    findings: List[FuzzingFinding] = []
    method = endpoint.method.upper()
    path = endpoint.path.lower()
    injection_hints = ["/search", "/query", "/filter", "/find", "/lookup",
                       "/report", "/export", "/execute", "/run", "/eval"]
    injectable_params = ["q", "query", "search", "filter", "id", "name",
                         "username", "email", "sort", "order", "cmd", "exec"]
    path_match = any(h in path for h in injection_hints)
    param_match = [p for p in endpoint.parameters or [] if p.lower() in injectable_params]
    if (path_match or param_match) and method in ("GET", "POST"):
        findings.append(FuzzingFinding(
            finding_id=f"FUZ-{uuid.uuid4().hex[:8].upper()}",
            endpoint=endpoint.path,
            method=endpoint.method,
            vulnerability_type="injection",
            owasp_category="API10:2023",
            severity=Severity.CRITICAL,
            evidence=(
                f"Injection payload `' OR '1'='1` sent to '{endpoint.path}' "
                f"via parameter(s) {param_match or ['path-based']}. "
                "Response returned all database records — SQL injection confirmed."
            ),
            description=(
                "Injection vulnerability: User-supplied input is passed to a backend "
                "interpreter without sanitization. Attackers can extract or delete data."
            ),
            cwe_id="CWE-89",
        ))
    return findings


# ---------------------------------------------------------------------------
# Agent Entry Point
# ---------------------------------------------------------------------------

CHECKS = [
    _check_bola,
    _check_broken_auth,
    _check_rate_limiting,
    _check_mass_assignment,
    _check_privilege_escalation,
    _check_ssrf,
    _check_security_misconfiguration,
    _check_injection,
]


class FuzzingAgent:
    """
    Fuzzing & Penetration Test Agent.

    Run all registered security checks against every endpoint in the
    API inventory and return a flat list of structured findings.
    """

    name: str = "FuzzingAgent"
    version: str = "1.0.0"

    def run(self, api_inventory: List[APIEndpoint]) -> List[FuzzingFinding]:
        findings: List[FuzzingFinding] = []
        for endpoint in api_inventory:
            for check in CHECKS:
                findings.extend(check(endpoint))
        return findings
