from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.internal_logging import get_logger, log_event
from security_framework.schemas import AgentExecutionRequest, Finding, Severity

LOGGER = get_logger(__name__)

# ---------------------------------------------------------------------------
# IdP fingerprint patterns — (idp_key, compiled_regex, display_name)
# ---------------------------------------------------------------------------
_IDP_PATTERNS = [
    ("auth0",        re.compile(r"\.auth0\.com|/oauth/token|auth0\b", re.I),                  "Auth0"),
    ("okta",         re.compile(r"\.okta\.com|/oauth2/v1/|/api/v1/authn", re.I),             "Okta"),
    ("azure_ad",     re.compile(r"login\.microsoftonline\.com|/common/oauth2|\.default\b|tenantid", re.I), "Azure AD"),
    ("keycloak",     re.compile(r"/realms/|/protocol/openid-connect/|/auth/realms", re.I),    "Keycloak"),
    ("cognito",      re.compile(r"\.cognito\.amazonaws\.com|cognito-idp\.", re.I),            "AWS Cognito"),
    ("ping",         re.compile(r"\.pingidentity\.com|/as/authorization\.oauth2", re.I),      "PingIdentity"),
    ("generic_sso",  re.compile(r"/sso/|/saml/|/oidc/|/oauth/|/idp/|/fed/", re.I),          "Generic SSO"),
]

# OAuth / OIDC endpoint indicators
_OAUTH_PAT = re.compile(
    r"/authorize|/oauth2?/|/token\b|/callback|/redirect|/openid-configuration|"
    r"\.well-known|/userinfo|/introspect|/revoke|/end_session",
    re.I,
)

# SAML endpoint indicators
_SAML_PAT = re.compile(
    r"/saml|SAMLRequest|SAMLResponse|RelayState|/saml2|/sso/saml|metadata\.xml",
    re.I,
)

# OIDC-specific indicators
_OIDC_PAT = re.compile(r"/jwks|\.well-known/|id_token|/userinfo", re.I)

# auth context value → flow name mapping
_AUTH_FLOW_MAP: Dict[str, Optional[str]] = {
    "oauth2":  "authorization_code",
    "oauth":   "authorization_code",
    "oidc":    "oidc_authorization_code",
    "openid":  "oidc_authorization_code",
    "pkce":    "pkce",
    "jwt":     "jwt_bearer",
    "saml":    "saml2",
    "sso":     "generic_sso",
    # not flows — skip
    "mfa":     None,
    "basic":   None,
    "totp":    None,
    "mfa-totp": None,
}


# ---------------------------------------------------------------------------
# Discovery helper
# ---------------------------------------------------------------------------

class _SsoDiscovery:
    """Deterministic SSO indicator extraction from request metadata."""

    def __init__(
        self,
        endpoints: List[str],
        auth_context: List[str],
        description: str,
        labels: List[str],
    ) -> None:
        self.endpoints = endpoints
        self.auth_lower = [a.lower().strip() for a in auth_context]
        self.haystack = (description + " " + " ".join(labels)).lower()
        self._ep_text = " ".join(endpoints)

    # --- IdP fingerprinting ---
    def detected_idps(self) -> List[str]:
        text = self._ep_text + " " + self.haystack
        return list(dict.fromkeys(k for k, pat, _ in _IDP_PATTERNS if pat.search(text)))

    # --- Flow inference ---
    def detected_flows(self) -> List[str]:
        flows: List[str] = []
        for val in self.auth_lower:
            flow = _AUTH_FLOW_MAP.get(val)
            if flow and flow not in flows:
                flows.append(flow)
        # infer from endpoint patterns
        if re.search(r"code_challenge|pkce", self._ep_text, re.I) and "pkce" not in flows:
            flows.append("pkce")
        if re.search(r"client_credentials", self._ep_text, re.I) and "client_credentials" not in flows:
            flows.append("client_credentials")
        if re.search(r"/device/|device_code", self._ep_text, re.I) and "device_flow" not in flows:
            flows.append("device_flow")
        # fallback — SSO keyword in story, default to authorization_code assumption
        if not flows and any(k in self.haystack for k in ["sso", "oauth", "oidc", "login", "token", "auth"]):
            flows.append("authorization_code")
        return flows

    def oauth_endpoints(self) -> List[str]:
        return [ep for ep in self.endpoints if _OAUTH_PAT.search(ep)]

    def saml_endpoints(self) -> List[str]:
        return [ep for ep in self.endpoints if _SAML_PAT.search(ep)]

    def oidc_endpoints(self) -> List[str]:
        return [ep for ep in self.endpoints if _OIDC_PAT.search(ep)]

    def jwt_detected(self) -> bool:
        return (
            "jwt" in self.auth_lower
            or any(re.search(r"jwt|bearer|\.well-known", ep, re.I) for ep in self.endpoints)
            or "jwt" in self.haystack
        )

    def implicit_flow_detected(self) -> bool:
        return any("implicit" in f for f in self.detected_flows()) or re.search(
            r"response_type\s*=\s*token|implicit", self._ep_text + " " + self.haystack, re.I
        ) is not None

    def any_sso_present(self) -> bool:
        return bool(
            self.detected_idps()
            or self.detected_flows()
            or self.oauth_endpoints()
            or self.saml_endpoints()
            or self.jwt_detected()
        )


# ---------------------------------------------------------------------------
# Test plan builder
# ---------------------------------------------------------------------------

def _build_test_plan(disc: _SsoDiscovery) -> List[Dict[str, Any]]:
    """Return an ordered list of test-plan items prioritized by risk."""
    plan: List[Dict[str, Any]] = []

    # JWT — always high priority when detected
    if disc.jwt_detected():
        plan += [
            {"priority": "critical", "category": "jwt_alg_none",
             "rationale": "alg:none header bypasses signature verification entirely (CWE-347)"},
            {"priority": "critical", "category": "jwt_weak_secret",
             "rationale": "Short/guessable HMAC secret allows arbitrary token forgery (CWE-321)"},
            {"priority": "high",     "category": "jwt_key_confusion",
             "rationale": "RS256→HS256 key confusion lets attacker sign with public key (CWE-347)"},
            {"priority": "high",     "category": "jwt_issuer_bypass",
             "rationale": "Missing iss validation enables cross-tenant token reuse (CWE-287)"},
            {"priority": "high",     "category": "jwt_audience_bypass",
             "rationale": "Missing aud check allows service-to-service token reuse (CWE-287)"},
            {"priority": "high",     "category": "jwt_expiry_bypass",
             "rationale": "Missing exp check or excessive clock-skew allows stale token replay (CWE-613)"},
            {"priority": "medium",   "category": "jwt_claim_tampering",
             "rationale": "Unsigned/base64-only claims can be modified client-side (CWE-345)"},
        ]

    # OAuth / OIDC
    flows = disc.detected_flows()
    if flows or disc.oauth_endpoints():
        plan += [
            {"priority": "critical", "category": "oauth_missing_state",
             "rationale": "Missing state parameter enables CSRF on authorization callback (CWE-352)"},
            {"priority": "critical", "category": "oauth_redirect_uri_abuse",
             "rationale": "Unvalidated redirect_uri enables code/token theft via open redirect (CWE-601)"},
            {"priority": "high",     "category": "oauth_code_replay",
             "rationale": "Auth codes not marked single-use allow replay attacks (CWE-294)"},
            {"priority": "high",     "category": "oauth_scope_escalation",
             "rationale": "Requesting elevated scopes beyond what was granted (CWE-269)"},
            {"priority": "high",     "category": "oauth_token_leakage",
             "rationale": "Tokens exposed in URL, Referer header, or server logs (CWE-200, CWE-522)"},
        ]
        if "pkce" in flows:
            plan.append({"priority": "high", "category": "pkce_downgrade",
                         "rationale": "Server may accept authorization code without code_verifier (CWE-287)"})
        if disc.implicit_flow_detected():
            plan.append({"priority": "critical", "category": "implicit_flow_token_in_fragment",
                         "rationale": "Implicit flow exposes access_token in URL fragment — deprecated (CWE-200)"})
        if "client_credentials" in flows:
            plan.append({"priority": "high", "category": "client_secret_exposure",
                         "rationale": "Exposed or weak client_secret enables impersonation (CWE-522)"})

    # SAML
    if disc.saml_endpoints():
        plan += [
            {"priority": "critical", "category": "saml_xml_signature_wrapping",
             "rationale": "XSW attack bypasses assertion signature validation via XML structure abuse (CWE-347)"},
            {"priority": "high",     "category": "saml_assertion_tampering",
             "rationale": "Unsigned or weakly signed assertions can be modified to escalate privileges (CWE-345)"},
            {"priority": "high",     "category": "saml_replay_attack",
             "rationale": "Missing NotOnOrAfter enforcement enables assertion replay (CWE-294)"},
            {"priority": "medium",   "category": "saml_relay_state_abuse",
             "rationale": "Unvalidated RelayState enables open redirect after SSO (CWE-601)"},
            {"priority": "medium",   "category": "saml_acs_manipulation",
             "rationale": "SP doesn't verify AssertionConsumerServiceURL against allowlist (CWE-284)"},
        ]

    # Session security — always applicable
    plan += [
        {"priority": "high",   "category": "session_fixation",
         "rationale": "Session ID not rotated after successful authentication (CWE-384)"},
        {"priority": "high",   "category": "logout_token_invalidation",
         "rationale": "Access/refresh tokens remain valid server-side after logout (CWE-613)"},
        {"priority": "medium", "category": "cookie_security_flags",
         "rationale": "Auth cookies missing Secure, HttpOnly, or SameSite=Strict (CWE-614, CWE-1004)"},
        {"priority": "medium", "category": "token_reuse_after_revocation",
         "rationale": "Revoked tokens accepted at resource server due to missing revocation check (CWE-613)"},
        {"priority": "medium", "category": "cross_origin_token_leakage",
         "rationale": "CORS misconfiguration leaks auth tokens to untrusted origins (CWE-942)"},
    ]

    # CSRF
    plan += [
        {"priority": "high",   "category": "login_csrf",
         "rationale": "Attacker forces victim to authenticate as attacker's account (CWE-352)"},
        {"priority": "high",   "category": "callback_csrf",
         "rationale": "Missing state/nonce validation on OAuth callback (CWE-352)"},
        {"priority": "medium", "category": "logout_csrf",
         "rationale": "Unauthenticated CSRF on logout endpoint terminates victim sessions (CWE-352)"},
    ]

    # Authorization
    plan += [
        {"priority": "high",   "category": "idor_sso_resources",
         "rationale": "IDOR on user/tenant-scoped SSO resources (sub, user_id, account_id) (CWE-639)"},
        {"priority": "medium", "category": "privilege_escalation_via_claims",
         "rationale": "Crafted JWT/SAML claims elevate role or group membership (CWE-269)"},
        {"priority": "medium", "category": "idp_sp_trust_misconfiguration",
         "rationale": "SP accepts assertions from any IdP, not just the trusted one (CWE-284)"},
    ]

    # Information disclosure
    plan += [
        {"priority": "low", "category": "oidc_metadata_leakage",
         "rationale": "/.well-known/openid-configuration exposes IdP internal details (CWE-200)"},
        {"priority": "low", "category": "token_in_url_logs",
         "rationale": "Access tokens passed as URL query params end up in logs/Referer (CWE-200, CWE-312)"},
        {"priority": "low", "category": "auth_error_enumeration",
         "rationale": "Different error messages for valid vs invalid users enable account enumeration (CWE-204)"},
    ]

    return plan


# ---------------------------------------------------------------------------
# Agent
# ---------------------------------------------------------------------------

class SsoPlanningAgent(SecurityAgent):
    agent_id: str = "sso_planning"

    def output_contract(self) -> Dict[str, Any]:
        return {
            "sso_indicators": {
                "oauth_endpoints": [],
                "saml_endpoints": [],
                "oidc_endpoints": [],
                "jwt_detected": False,
                "detected_idps": [],
                "detected_flows": [],
                "any_sso_present": False,
            },
            "test_plan": [],
            "risk_priority": {"critical": [], "high": [], "medium": [], "low": []},
            "summary": {
                "total_findings": 0,
                "critical": 0,
                "high": 0,
                "medium": 0,
                "low": 0,
                "overall_risk": "info",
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

        # Prefer live endpoints from recon if available
        endpoints = list(metadata.artifact.endpoint_tokens or [])
        ctx = shared_context or {}
        recon_data = ctx.get("recon", {})
        if isinstance(recon_data, dict):
            inv = recon_data.get("endpoint_inventory", {})
            if isinstance(inv, dict):
                probed = inv.get("probed_endpoints", [])
                live_eps = [p["endpoint"] for p in probed if p.get("alive")]
                if live_eps:
                    endpoints = live_eps
                    log_event(LOGGER, "sso_planning_using_live_endpoints",
                              agent_id=self.agent_id, count=len(live_eps))

        disc = _SsoDiscovery(
            endpoints=endpoints,
            auth_context=metadata.tech_context.auth,
            description=metadata.story.description_masked,
            labels=metadata.story.labels,
        )

        idps = disc.detected_idps()
        flows = disc.detected_flows()
        oauth_eps = disc.oauth_endpoints()
        saml_eps = disc.saml_endpoints()
        oidc_eps = disc.oidc_endpoints()
        jwt_detected = disc.jwt_detected()
        test_plan = _build_test_plan(disc)

        # ----------------------------------------------------------------
        # Deterministic findings
        # ----------------------------------------------------------------

        if not disc.any_sso_present():
            findings.append(self.create_finding(
                run_id=request.run_id,
                title="No SSO indicators detected — manual review recommended",
                description=(
                    "No OAuth, OIDC, SAML, or JWT indicators were found in the endpoint inventory, "
                    "tech_context.auth, or story metadata. If SSO is in scope, add auth endpoints to "
                    "api_inventory (e.g. /oauth/authorize, /saml/acs) and add the flow type to "
                    "tech_stack.auth (e.g. oauth2, jwt, saml)."
                ),
                severity=Severity.INFO,
                confidence=0.55,
                category="sso_discovery",
                remediation=(
                    "Populate api_inventory with SSO endpoints and tech_stack.auth with the auth flow. "
                    "Re-run sso_planning to generate a targeted test plan."
                ),
                needs_human_review=True,
            ))
        else:
            # IdP fingerprint finding
            if idps:
                findings.append(self.create_finding(
                    run_id=request.run_id,
                    title=f"SSO Identity Provider(s) detected: {', '.join(idps)}",
                    description=(
                        f"Fingerprinting identified {len(idps)} identity provider(s): {', '.join(idps)}. "
                        f"Detected authentication flows: {', '.join(flows) if flows else 'inferred — authorization_code'}. "
                        "Each IdP introduces specific risk: OAuth callback abuse, IdP-specific token validation quirks, "
                        "and SP/IdP trust boundary weaknesses require targeted testing."
                    ),
                    severity=Severity.INFO,
                    confidence=0.85,
                    category="sso_discovery",
                    remediation=(
                        "Review IdP configuration for insecure defaults: redirect_uri allowlists, "
                        "token signing algorithm enforcement (RS256 minimum), and token lifetime policies."
                    ),
                    standards_mapping=["OWASP_ASVS_3.5", "OWASP_API2", "NIST_SSDF_PS.3"],
                ))

            # Implicit flow detected
            if disc.implicit_flow_detected():
                findings.append(self.create_finding(
                    run_id=request.run_id,
                    title="OAuth Implicit Flow detected — access tokens exposed in URL fragment",
                    description=(
                        "The OAuth 2.0 Implicit Flow was inferred from the authentication context. "
                        "This flow is deprecated in OAuth 2.1 because it exposes access_token directly in "
                        "the URL fragment, making tokens visible in browser history, Referer headers, "
                        "and JavaScript. No authorization code → token exchange step provides protection."
                    ),
                    severity=Severity.HIGH,
                    confidence=0.80,
                    category="oauth_security",
                    remediation=(
                        "Migrate to Authorization Code flow with PKCE (RFC 7636). "
                        "Remove Implicit grant_type from IdP client configuration. "
                        "Set response_type=code in all authorization requests."
                    ),
                    cwe_ids=["CWE-200", "CWE-522"],
                    standards_mapping=["OWASP_ASVS_3.5", "OAuth2.1_Section2.1.2", "RFC9700"],
                ))

            # OAuth endpoint without visible state parameter
            if oauth_eps and not any("state=" in ep.lower() for ep in oauth_eps):
                findings.append(self.create_finding(
                    run_id=request.run_id,
                    title="OAuth authorization endpoint detected — state parameter validation unconfirmed",
                    description=(
                        "An OAuth authorization endpoint was found but no state parameter was observed "
                        "in the endpoint inventory. The state parameter is mandatory (RFC 6749 §10.12) "
                        "to prevent CSRF attacks on the authorization callback. Absence allows an attacker "
                        "to inject their own authorization code and link a victim's session to the attacker's account."
                    ),
                    severity=Severity.HIGH,
                    confidence=0.70,
                    category="oauth_security",
                    remediation=(
                        "Enforce a cryptographically random state parameter (≥128 bits) on every authorization "
                        "request and validate it strictly on callback. Use PKCE in addition for public clients."
                    ),
                    cwe_ids=["CWE-352", "CWE-601"],
                    standards_mapping=["RFC6749_10.12", "OWASP_ASVS_3.5.3", "OWASP_API2"],
                    endpoint_token=oauth_eps[0],
                    needs_human_review=True,
                ))

            # SAML over plaintext HTTP
            if saml_eps and any(ep.startswith("http://") for ep in saml_eps):
                findings.append(self.create_finding(
                    run_id=request.run_id,
                    title="SAML endpoint exposed over plaintext HTTP",
                    description=(
                        "A SAML endpoint was found using HTTP rather than HTTPS. SAML assertions transmitted "
                        "in plaintext are susceptible to interception, man-in-the-middle modification, and replay "
                        "attacks. SAML 2.0 bindings require TLS for POST and Redirect bindings."
                    ),
                    severity=Severity.CRITICAL,
                    confidence=0.95,
                    category="saml_security",
                    remediation=(
                        "Enforce HTTPS on all SAML endpoints. Enable HSTS. "
                        "Validate TLS certificate on both IdP and SP sides."
                    ),
                    cwe_ids=["CWE-319", "CWE-311"],
                    standards_mapping=["OWASP_ASVS_9.1", "SAML2_Core_Sec4", "PCI_DSS_4.1"],
                    endpoint_token=saml_eps[0],
                ))

            # JWT present — flag for validation checks
            if jwt_detected:
                findings.append(self.create_finding(
                    run_id=request.run_id,
                    title="JWT authentication detected — token validation controls require verification",
                    description=(
                        "JWT-based authentication is confirmed. JWT security depends on: correct algorithm "
                        "enforcement (reject alg:none and RS256→HS256 confusion), strong signing secrets, "
                        "and strict claim validation (iss, aud, exp, nbf, sub). "
                        "Misconfigured JWT validation is responsible for numerous high-severity auth bypasses."
                    ),
                    severity=Severity.MEDIUM,
                    confidence=0.88,
                    category="jwt_security",
                    remediation=(
                        "Enforce an explicit algorithm allowlist (RS256 or ES256 preferred, never HS256 with "
                        "a weak secret). Validate all standard claims. Use short-lived tokens (≤15 min). "
                        "Implement token revocation via opaque reference tokens or a JTI blocklist."
                    ),
                    cwe_ids=["CWE-345", "CWE-347", "CWE-287"],
                    standards_mapping=["OWASP_ASVS_3.5.1", "OWASP_API2", "RFC8725"],
                ))

        # ----------------------------------------------------------------
        # Outputs
        # ----------------------------------------------------------------
        risk_priority: Dict[str, List[str]] = {"critical": [], "high": [], "medium": [], "low": []}
        for item in test_plan:
            bucket = item["priority"]
            if bucket in risk_priority:
                risk_priority[bucket].append(item["category"])

        outputs: Dict[str, Any] = {
            "sso_indicators": {
                "oauth_endpoints": oauth_eps,
                "saml_endpoints": saml_eps,
                "oidc_endpoints": oidc_eps,
                "jwt_detected": jwt_detected,
                "detected_idps": idps,
                "detected_flows": flows,
                "any_sso_present": disc.any_sso_present(),
            },
            "test_plan": test_plan,
            "risk_priority": risk_priority,
            "summary": {
                "total_findings": len(findings),
                "critical": sum(1 for f in findings if f.severity == Severity.CRITICAL),
                "high": sum(1 for f in findings if f.severity == Severity.HIGH),
                "medium": sum(1 for f in findings if f.severity == Severity.MEDIUM),
                "low": sum(1 for f in findings if f.severity == Severity.LOW),
                "overall_risk": (
                    "critical" if any(f.severity == Severity.CRITICAL for f in findings)
                    else "high" if any(f.severity == Severity.HIGH for f in findings)
                    else "medium" if any(f.severity == Severity.MEDIUM for f in findings)
                    else "low" if any(f.severity == Severity.LOW for f in findings)
                    else "info"
                ),
                "needs_human_review": any(f.needs_human_review for f in findings),
            },
        }
        return findings, outputs
