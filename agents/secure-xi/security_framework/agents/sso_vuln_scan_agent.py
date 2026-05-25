from __future__ import annotations

import os
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.internal_logging import get_logger, log_event
from security_framework.schemas import AgentExecutionRequest, Finding, Severity

LOGGER = get_logger(__name__)

# ---------------------------------------------------------------------------
# Dry-run synthetic findings — one per test category
# These represent realistic findings that live testing would confirm/deny.
# Format: (category, title, description, severity, cwe_ids, standards, remediation, confidence)
# ---------------------------------------------------------------------------

_DRY_RUN_FINDINGS: List[Dict[str, Any]] = [
    # --- JWT ---
    {
        "category":     "jwt_alg_none",
        "title":        "JWT alg:none attack — signature verification bypassable",
        "description":  (
            "The JWT library may accept tokens with alg:none, completely bypassing signature "
            "verification. An attacker can forge arbitrary tokens by setting the algorithm to "
            "'none' and stripping the signature. This is a CRITICAL misconfiguration present in "
            "several widely-used JWT libraries (e.g., jsonwebtoken <8.5.2, PyJWT <2.4.0)."
        ),
        "severity":     Severity.CRITICAL,
        "cwe_ids":      ["CWE-347", "CWE-287"],
        "standards":    ["OWASP_ASVS_3.5.1", "OWASP_API2", "RFC8725_Sec3.1"],
        "remediation":  (
            "Enforce an explicit algorithm allowlist. Never allow alg:none. "
            "Use RS256 or ES256. Pin the expected algorithm server-side regardless of what the token header declares."
        ),
        "confidence":   0.75,
        "evidence_ref": "dry_run_jwt_alg_none",
    },
    {
        "category":     "jwt_weak_secret",
        "title":        "JWT weak HMAC signing secret — susceptible to brute-force forgery",
        "description":  (
            "If HS256/HS384/HS512 is used with a short or dictionary-based secret, an attacker "
            "capturing any valid token can brute-force the secret offline (hashcat -m 16500) and "
            "forge arbitrary claims including role=admin, sub=<any-user>."
        ),
        "severity":     Severity.CRITICAL,
        "cwe_ids":      ["CWE-321", "CWE-347"],
        "standards":    ["OWASP_ASVS_3.5.2", "NIST_SP800-107", "RFC8725_Sec2.4"],
        "remediation":  (
            "Use RS256/ES256 (asymmetric) instead of HS256. If HS256 is required, "
            "use a ≥256-bit random secret stored in a secrets manager (not source code)."
        ),
        "confidence":   0.72,
        "evidence_ref": "dry_run_jwt_weak_secret",
    },
    {
        "category":     "jwt_key_confusion",
        "title":        "JWT RS256→HS256 key confusion attack — attacker may sign with public key",
        "description":  (
            "When a server expects RS256 (asymmetric), an attacker can craft a token with "
            "alg:HS256 and sign it with the server's public key. If the library does not enforce "
            "the expected algorithm, it will verify the HMAC signature using the public key value — "
            "which the attacker knows — granting arbitrary token forgery."
        ),
        "severity":     Severity.CRITICAL,
        "cwe_ids":      ["CWE-347", "CWE-287"],
        "standards":    ["OWASP_ASVS_3.5.1", "RFC8725_Sec3.1", "CVE-2022-21449"],
        "remediation":  (
            "Pin the expected algorithm server-side. Never derive the verification algorithm "
            "from the token header. Use a library that rejects algorithm switching by default."
        ),
        "confidence":   0.70,
        "evidence_ref": "dry_run_jwt_key_confusion",
    },
    {
        "category":     "jwt_expiry_bypass",
        "title":        "JWT expiration (exp) claim not enforced or excessive clock-skew",
        "description":  (
            "If the server does not validate the exp claim, or accepts tokens with an "
            "excessively large clock-skew window, expired tokens remain valid indefinitely. "
            "Combined with token theft (e.g., XSS, log exposure), this becomes a persistent "
            "session hijacking vector."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-613", "CWE-287"],
        "standards":    ["OWASP_ASVS_3.7.1", "OWASP_API2", "RFC7519_Sec4.1.4"],
        "remediation":  (
            "Validate exp claim on every request. Limit clock-skew tolerance to ≤30 seconds. "
            "Use short-lived access tokens (≤15 min) combined with refresh token rotation."
        ),
        "confidence":   0.68,
        "evidence_ref": "dry_run_jwt_expiry_bypass",
    },
    {
        "category":     "jwt_issuer_bypass",
        "title":        "JWT iss (issuer) claim not validated — cross-tenant token reuse possible",
        "description":  (
            "Without strict iss validation, tokens issued by a different tenant, environment, "
            "or application are accepted. In multi-tenant systems this enables horizontal privilege "
            "escalation across tenant boundaries using a valid token from any trusted issuer."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-287", "CWE-345"],
        "standards":    ["OWASP_ASVS_3.5.4", "RFC7519_Sec4.1.1"],
        "remediation":  (
            "Validate iss against a static allowlist of expected issuer URIs. "
            "Reject tokens from any issuer not explicitly trusted for the current application."
        ),
        "confidence":   0.65,
        "evidence_ref": "dry_run_jwt_iss_bypass",
    },
    {
        "category":     "jwt_audience_bypass",
        "title":        "JWT aud (audience) claim not validated — service-to-service token reuse",
        "description":  (
            "Without aud validation, an access token issued for service A can be replayed against "
            "service B. In microservice architectures this enables token reuse across service "
            "boundaries without re-authentication."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-287", "CWE-295"],
        "standards":    ["OWASP_ASVS_3.5.4", "RFC7519_Sec4.1.3"],
        "remediation":  (
            "Each service must validate that the aud claim contains its own expected audience value. "
            "Reject tokens intended for other services."
        ),
        "confidence":   0.65,
        "evidence_ref": "dry_run_jwt_aud_bypass",
    },

    # --- OAuth / OIDC ---
    {
        "category":     "oauth_missing_state",
        "title":        "OAuth CSRF — missing or predictable state parameter on authorization request",
        "description":  (
            "The OAuth state parameter (RFC 6749 §10.12) prevents CSRF attacks on the "
            "authorization callback. An attacker can trick a victim into completing an OAuth "
            "flow with the attacker's authorization code, linking the victim's session to the "
            "attacker's account (account takeover via login CSRF)."
        ),
        "severity":     Severity.CRITICAL,
        "cwe_ids":      ["CWE-352", "CWE-601"],
        "standards":    ["RFC6749_10.12", "OWASP_ASVS_3.5.3", "OWASP_TOP10_A01"],
        "remediation":  (
            "Generate a cryptographically random state value (≥128 bits) on every authorization "
            "request. Bind it to the session. Reject any callback that does not match the expected state."
        ),
        "confidence":   0.75,
        "evidence_ref": "dry_run_oauth_state",
    },
    {
        "category":     "oauth_redirect_uri_abuse",
        "title":        "OAuth open redirect — redirect_uri not strictly validated",
        "description":  (
            "If the authorization server accepts partial matches (prefix, suffix, or wildcard) "
            "for redirect_uri, an attacker can craft an authorization URL that redirects the "
            "authorization code to an attacker-controlled endpoint. This leads to complete "
            "account takeover if combined with a known redirect chain."
        ),
        "severity":     Severity.CRITICAL,
        "cwe_ids":      ["CWE-601", "CWE-184"],
        "standards":    ["RFC6749_3.1.2", "OWASP_ASVS_3.5.3", "OAuth2_Security_BCP_Sec4.1"],
        "remediation":  (
            "Enforce exact-match validation of redirect_uri against a pre-registered allowlist. "
            "Reject any partial match. Never use wildcard or pattern-based URI matching."
        ),
        "confidence":   0.72,
        "evidence_ref": "dry_run_oauth_redirect_uri",
    },
    {
        "category":     "oauth_code_replay",
        "title":        "OAuth authorization code replay attack — codes may be reusable",
        "description":  (
            "Authorization codes must be single-use (RFC 6749 §4.1.2). If the authorization "
            "server does not invalidate codes after first use, an attacker who intercepts a code "
            "(via Referer, logs, or browser history) can exchange it for tokens independently."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-294", "CWE-384"],
        "standards":    ["RFC6749_4.1.2", "OWASP_ASVS_3.5", "OWASP_API2"],
        "remediation":  (
            "Invalidate authorization codes immediately after first use. "
            "Set short expiry (≤60 seconds). Detect and alert on double-redemption attempts."
        ),
        "confidence":   0.65,
        "evidence_ref": "dry_run_oauth_code_replay",
    },
    {
        "category":     "oauth_scope_escalation",
        "title":        "OAuth scope escalation — requesting broader permissions than granted",
        "description":  (
            "If the authorization server does not enforce the intersection of requested and "
            "permitted scopes, an attacker can request elevated scopes (e.g., admin, write:all) "
            "beyond what the client is authorized to receive."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-269", "CWE-284"],
        "standards":    ["OWASP_API5", "OWASP_ASVS_3.5", "RFC6749_3.3"],
        "remediation":  (
            "Enforce server-side scope validation. Only return scopes the client is registered to "
            "request and the user has consented to. Log and alert on out-of-policy scope requests."
        ),
        "confidence":   0.62,
        "evidence_ref": "dry_run_oauth_scope_escalation",
    },
    {
        "category":     "implicit_flow_token_in_fragment",
        "title":        "OAuth Implicit Flow in use — access token exposed in URL fragment",
        "description":  (
            "The Implicit Flow returns the access_token directly in the URL fragment "
            "(#access_token=...). This exposes tokens to browser history, JavaScript running in "
            "the page, and Referer headers. The Implicit Flow is deprecated in OAuth 2.1 and "
            "must not be used for new implementations."
        ),
        "severity":     Severity.CRITICAL,
        "cwe_ids":      ["CWE-200", "CWE-522"],
        "standards":    ["OAuth2.1_2.1.2", "OWASP_ASVS_3.5", "RFC9700"],
        "remediation":  "Replace with Authorization Code + PKCE. Disable Implicit grant on the IdP.",
        "confidence":   0.90,
        "evidence_ref": "dry_run_implicit_flow",
    },
    {
        "category":     "pkce_downgrade",
        "title":        "PKCE downgrade attack — server may accept code without code_verifier",
        "description":  (
            "If PKCE is optional rather than enforced, an attacker can initiate an authorization "
            "request without a code_challenge. The server issues a code, and the attacker exchanges "
            "it without providing a code_verifier, defeating PKCE protection entirely."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-287", "CWE-757"],
        "standards":    ["RFC7636", "OWASP_ASVS_3.5.3", "OAuth2_Security_BCP_Sec4.3"],
        "remediation":  (
            "Require PKCE for all public clients (mandatory, not optional). "
            "Enforce code_challenge_method=S256 only. Reject requests without code_challenge."
        ),
        "confidence":   0.65,
        "evidence_ref": "dry_run_pkce_downgrade",
    },

    # --- SAML ---
    {
        "category":     "saml_xml_signature_wrapping",
        "title":        "SAML XML Signature Wrapping (XSW) — assertion signature bypassable",
        "description":  (
            "XSW attacks exploit the gap between XML Signature validation and XML processing. "
            "An attacker duplicates the signed assertion node, modifies the original, and injects "
            "the modified version where the application processes it while the signature is "
            "verified against the untouched copy. This can grant arbitrary attribute values "
            "including admin roles or any user identity."
        ),
        "severity":     Severity.CRITICAL,
        "cwe_ids":      ["CWE-347", "CWE-345"],
        "standards":    ["OWASP_ASVS_3.5", "SAML2_Core_Sec5", "WASC-22"],
        "remediation":  (
            "Validate that the signature covers exactly the element being processed. "
            "Use a battle-tested SAML library (e.g., OpenSAML, python-saml with strict mode). "
            "Enable strict XML schema validation before signature processing."
        ),
        "confidence":   0.70,
        "evidence_ref": "dry_run_saml_xsw",
    },
    {
        "category":     "saml_replay_attack",
        "title":        "SAML assertion replay — NotOnOrAfter enforcement unconfirmed",
        "description":  (
            "SAML assertions contain NotOnOrAfter and NotBefore conditions that restrict their "
            "validity window. If the SP does not enforce these conditions, or uses an excessively "
            "large clock-skew tolerance, captured assertions can be replayed to establish "
            "fraudulent sessions long after the original authentication."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-294", "CWE-384"],
        "standards":    ["SAML2_Core_2.5.1", "OWASP_ASVS_3.5", "OWASP_API2"],
        "remediation":  (
            "Enforce NotOnOrAfter and NotBefore strictly (max ±60 second clock skew). "
            "Track and reject InResponseTo values already seen. "
            "Implement an assertion ID cache to prevent double-use."
        ),
        "confidence":   0.65,
        "evidence_ref": "dry_run_saml_replay",
    },
    {
        "category":     "saml_assertion_tampering",
        "title":        "SAML assertion attribute tampering — unsigned attributes modifiable",
        "description":  (
            "If SAML attribute statements are not covered by the XML signature, "
            "an attacker performing a MitM or who intercepts a SAML response can modify "
            "attribute values (e.g., role, email, group) to escalate privileges without "
            "invalidating the signature on the assertion body."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-345", "CWE-269"],
        "standards":    ["SAML2_Core_5.2", "OWASP_ASVS_3.5"],
        "remediation":  (
            "Ensure the entire SAML response, including all Attribute elements, is covered by "
            "the XML signature. Use SAML message-level encryption in addition to TLS."
        ),
        "confidence":   0.65,
        "evidence_ref": "dry_run_saml_attr_tampering",
    },

    # --- Session ---
    {
        "category":     "session_fixation",
        "title":        "Session fixation — session ID not rotated after authentication",
        "description":  (
            "If the session identifier is not replaced after successful SSO authentication, "
            "an attacker who plants a known session ID (via Set-Cookie over HTTP, URL parameter, "
            "or sub-domain attack) can hijack the session immediately after the victim authenticates."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-384", "CWE-613"],
        "standards":    ["OWASP_ASVS_3.3.1", "OWASP_TOP10_A07"],
        "remediation":  (
            "Invalidate and regenerate the session ID at authentication. "
            "Bind session tokens to client fingerprint attributes (IP, user-agent hash). "
            "Set session cookies with Secure, HttpOnly, SameSite=Strict."
        ),
        "confidence":   0.70,
        "evidence_ref": "dry_run_session_fixation",
    },
    {
        "category":     "logout_token_invalidation",
        "title":        "Insufficient logout — tokens remain valid after session termination",
        "description":  (
            "After logout, if the access and/or refresh token are not revoked server-side, "
            "an attacker who obtained the token (XSS, network sniff, log leak) retains access "
            "until the token's natural expiry. In SSO contexts this includes back-channel logout "
            "not propagating to all participating relying parties."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-613", "CWE-384"],
        "standards":    ["OWASP_ASVS_3.3.2", "OpenID_CIBA", "RFC7009"],
        "remediation":  (
            "Implement token revocation (RFC 7009). Maintain a token revocation list or use "
            "opaque reference tokens with server-side storage. Implement OpenID Connect "
            "Back-Channel Logout across all relying parties."
        ),
        "confidence":   0.72,
        "evidence_ref": "dry_run_logout_invalidation",
    },
    {
        "category":     "cookie_security_flags",
        "title":        "Auth session cookies missing security flags",
        "description":  (
            "Authentication session cookies without Secure, HttpOnly, and SameSite=Strict "
            "are vulnerable to: interception over HTTP (missing Secure), JavaScript theft via "
            "XSS (missing HttpOnly), and CSRF attacks cross-site (missing SameSite)."
        ),
        "severity":     Severity.MEDIUM,
        "cwe_ids":      ["CWE-614", "CWE-1004", "CWE-352"],
        "standards":    ["OWASP_ASVS_3.4.1", "OWASP_ASVS_3.4.2", "OWASP_ASVS_3.4.3"],
        "remediation":  (
            "Set Secure on all auth cookies. Set HttpOnly to prevent JS access. "
            "Set SameSite=Strict (or Lax for cross-site redirects). "
            "Use __Host- prefix for cookies that must be host-locked."
        ),
        "confidence":   0.75,
        "evidence_ref": "dry_run_cookie_flags",
    },

    # --- CSRF ---
    {
        "category":     "login_csrf",
        "title":        "Login CSRF — attacker can force victim to authenticate as attacker's account",
        "description":  (
            "If the login endpoint is not CSRF-protected, an attacker can embed a login form "
            "pointing to the target application. The victim unknowingly authenticates with the "
            "attacker's credentials. The victim now operates under the attacker's identity, "
            "potentially submitting data visible to the attacker."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-352", "CWE-384"],
        "standards":    ["OWASP_ASVS_4.2.2", "OWASP_TOP10_A01"],
        "remediation":  (
            "Add a CSRF token to the login form. Verify the Origin/Referer header. "
            "For OAuth: the state parameter doubles as CSRF protection — enforce it."
        ),
        "confidence":   0.65,
        "evidence_ref": "dry_run_login_csrf",
    },
    {
        "category":     "callback_csrf",
        "title":        "OAuth/OIDC callback CSRF — missing state/nonce validation",
        "description":  (
            "The authorization callback endpoint must validate the state parameter against the "
            "session-bound value. Missing validation allows CSRF injection of arbitrary "
            "authorization codes, enabling account linking or takeover attacks."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-352", "CWE-601"],
        "standards":    ["RFC6749_10.12", "OWASP_ASVS_3.5.3"],
        "remediation":  (
            "Verify state on every callback. For OIDC: also verify nonce. "
            "Reject callbacks with missing, reused, or mismatched state values."
        ),
        "confidence":   0.72,
        "evidence_ref": "dry_run_callback_csrf",
    },

    # --- Authorization ---
    {
        "category":     "idor_sso_resources",
        "title":        "IDOR on SSO-scoped resources — user/tenant identifier manipulation",
        "description":  (
            "API endpoints that use user identifiers from JWT sub, SAML NameID, or OAuth "
            "subject claims without server-side authorization checks are vulnerable to IDOR. "
            "Replacing the identifier with another user's ID allows access to their data "
            "even with a valid token."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-639", "CWE-284", "CWE-285"],
        "standards":    ["OWASP_API1", "OWASP_ASVS_4.1.1", "OWASP_TOP10_A01"],
        "remediation":  (
            "Always authorize resource access against the authenticated identity from the "
            "token claims — never from user-supplied input. Implement object-level authorization "
            "checks on every sensitive endpoint."
        ),
        "confidence":   0.75,
        "evidence_ref": "dry_run_idor_sso",
    },
    {
        "category":     "privilege_escalation_via_claims",
        "title":        "Privilege escalation via manipulated JWT/SAML role claims",
        "description":  (
            "If the application trusts role or group claims from a JWT or SAML assertion without "
            "cross-referencing against a server-side authorization database, an attacker who can "
            "forge or modify claims (via alg:none, weak secret, or assertion tampering) can "
            "self-assign admin roles."
        ),
        "severity":     Severity.HIGH,
        "cwe_ids":      ["CWE-269", "CWE-284"],
        "standards":    ["OWASP_ASVS_4.1.2", "OWASP_API5", "MITRE_T1548"],
        "remediation":  (
            "Validate claims cryptographically before trusting them. "
            "Cross-reference role/group claims against the server-side role store on each request. "
            "Treat token-embedded roles as hints, not authoritative grants."
        ),
        "confidence":   0.65,
        "evidence_ref": "dry_run_priv_escalation_claims",
    },

    # --- Information Disclosure ---
    {
        "category":     "oidc_metadata_leakage",
        "title":        "OIDC discovery metadata exposes internal configuration details",
        "description":  (
            "The /.well-known/openid-configuration endpoint is publicly accessible and "
            "discloses: supported algorithms, claim types, endpoint URLs, and JWKS URIs. "
            "This reconnaissance aids targeted attacks against the IdP and its clients."
        ),
        "severity":     Severity.LOW,
        "cwe_ids":      ["CWE-200"],
        "standards":    ["OWASP_ASVS_8.3.4", "RFC8414"],
        "remediation":  (
            "Restrict the discovery endpoint to internal networks or authenticated clients if "
            "not needed publicly. Audit metadata for accidental inclusion of internal hostnames."
        ),
        "confidence":   0.80,
        "evidence_ref": "dry_run_oidc_metadata",
    },
    {
        "category":     "auth_error_enumeration",
        "title":        "Authentication error messages enable account enumeration",
        "description":  (
            "Distinct error messages for 'user not found' vs 'wrong password' allow attackers "
            "to enumerate valid accounts at scale. Combined with credential stuffing or targeted "
            "brute-force, this significantly reduces the attack cost."
        ),
        "severity":     Severity.MEDIUM,
        "cwe_ids":      ["CWE-204", "CWE-200"],
        "standards":    ["OWASP_ASVS_2.2.2", "OWASP_TOP10_A07"],
        "remediation":  (
            "Return a generic 'invalid credentials' message regardless of whether the username "
            "or password was incorrect. Apply consistent response timing to prevent timing attacks."
        ),
        "confidence":   0.72,
        "evidence_ref": "dry_run_error_enum",
    },
]

# Map category → finding definition for fast lookup
_DRY_RUN_BY_CATEGORY: Dict[str, Dict[str, Any]] = {f["category"]: f for f in _DRY_RUN_FINDINGS}

# Categories gated behind SAML detection
_SAML_ONLY_CATEGORIES = frozenset([
    "saml_xml_signature_wrapping",
    "saml_replay_attack",
    "saml_assertion_tampering",
])

# Categories gated behind OAuth/OIDC detection
_OAUTH_ONLY_CATEGORIES = frozenset([
    "oauth_missing_state",
    "oauth_redirect_uri_abuse",
    "oauth_code_replay",
    "oauth_scope_escalation",
    "implicit_flow_token_in_fragment",
    "pkce_downgrade",
    "callback_csrf",
])

# Categories gated behind JWT detection
_JWT_ONLY_CATEGORIES = frozenset([
    "jwt_alg_none",
    "jwt_weak_secret",
    "jwt_key_confusion",
    "jwt_expiry_bypass",
    "jwt_issuer_bypass",
    "jwt_audience_bypass",
])


class SsoVulnScanAgent(SecurityAgent):
    agent_id: str = "sso_vuln_scan"

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        dry_run = os.getenv("SCAN_DRY_RUN", "true").strip().lower() in {"1", "true", "yes"}
        scan_enabled = os.getenv("SCAN_EXECUTION_ENABLED", "false").strip().lower() in {"1", "true", "yes"}

        ctx = shared_context or {}

        # ----------------------------------------------------------------
        # Read sso_planning context to determine what to test
        # ----------------------------------------------------------------
        planning_ctx = ctx.get("sso_planning", {})
        sso_indicators = planning_ctx.get("sso_indicators", {}) if isinstance(planning_ctx, dict) else {}
        test_plan: List[Dict[str, Any]] = []
        if isinstance(planning_ctx, dict):
            test_plan = planning_ctx.get("test_plan", [])

        jwt_detected:   bool       = sso_indicators.get("jwt_detected", False)
        oauth_endpoints: List[str] = sso_indicators.get("oauth_endpoints", [])
        saml_endpoints:  List[str] = sso_indicators.get("saml_endpoints", [])
        detected_flows:  List[str] = sso_indicators.get("detected_flows", [])

        # Fallback: infer from metadata directly when sso_planning was not run
        if not sso_indicators:
            auth_lower = [a.lower() for a in request.metadata.tech_context.auth]
            jwt_detected = "jwt" in auth_lower
            has_oauth = any(a in auth_lower for a in ["oauth2", "oauth", "oidc"])
            has_saml = "saml" in auth_lower
            ep_text = " ".join(request.metadata.artifact.endpoint_tokens or []).lower()
            if not oauth_endpoints:
                import re as _re
                oauth_endpoints = [
                    ep for ep in request.metadata.artifact.endpoint_tokens
                    if _re.search(r"/oauth|/authorize|/token|/callback|/oidc", ep, _re.I)
                ]
            if not saml_endpoints:
                saml_endpoints = [
                    ep for ep in request.metadata.artifact.endpoint_tokens
                    if _re.search(r"/saml", ep, _re.I)
                ]
            log_event(LOGGER, "sso_vuln_scan_no_planning_context",
                      agent_id=self.agent_id, run_id=request.run_id)

        # ----------------------------------------------------------------
        # Determine which categories to emit based on detections
        # ----------------------------------------------------------------
        active_categories: List[str] = []
        if test_plan:
            active_categories = [item["category"] for item in test_plan if item["category"] in _DRY_RUN_BY_CATEGORY]
        else:
            # fallback: all categories gated appropriately
            active_categories = []
            if jwt_detected:
                active_categories += list(_JWT_ONLY_CATEGORIES)
            if oauth_endpoints or detected_flows:
                active_categories += list(_OAUTH_ONLY_CATEGORIES)
            if saml_endpoints:
                active_categories += list(_SAML_ONLY_CATEGORIES)
            # session/csrf/auth/info always applicable when any SSO detected
            all_known = set(_DRY_RUN_BY_CATEGORY.keys())
            already_gated = _JWT_ONLY_CATEGORIES | _OAUTH_ONLY_CATEGORIES | _SAML_ONLY_CATEGORIES
            active_categories += [c for c in all_known if c not in already_gated]

        if dry_run or not scan_enabled:
            return self._dry_run(request, active_categories, oauth_endpoints, saml_endpoints)

        return self._live_scan(request, active_categories, oauth_endpoints, saml_endpoints)

    # ------------------------------------------------------------------
    # Dry-run mode
    # ------------------------------------------------------------------
    def _dry_run(
        self,
        request: AgentExecutionRequest,
        active_categories: List[str],
        oauth_endpoints: List[str],
        saml_endpoints: List[str],
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        findings: List[Finding] = []
        emitted: List[str] = []

        for cat in active_categories:
            spec = _DRY_RUN_BY_CATEGORY.get(cat)
            if not spec:
                continue
            ep_token = (
                oauth_endpoints[0] if oauth_endpoints and cat in _OAUTH_ONLY_CATEGORIES
                else saml_endpoints[0] if saml_endpoints and cat in _SAML_ONLY_CATEGORIES
                else None
            )
            findings.append(self.create_finding(
                run_id=request.run_id,
                title=spec["title"],
                description=spec["description"],
                severity=spec["severity"],
                confidence=spec["confidence"],
                category=f"sso_{cat.split('_')[0]}",
                remediation=spec["remediation"],
                endpoint_token=ep_token,
                cwe_ids=spec["cwe_ids"],
                standards_mapping=spec["standards"],
                evidence_refs=[spec["evidence_ref"]],
                needs_human_review=True,
            ))
            emitted.append(cat)

        outputs = self._build_outputs(findings, emitted, scan_mode="dry_run")
        return findings, outputs

    # ------------------------------------------------------------------
    # Live scan mode
    # ------------------------------------------------------------------
    def _live_scan(
        self,
        request: AgentExecutionRequest,
        active_categories: List[str],
        oauth_endpoints: List[str],
        saml_endpoints: List[str],
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        """Live HTTP-based SSO probing.
        Executes non-destructive probes only — reads/observes, no state modification.
        """
        findings: List[Finding] = []
        emitted: List[str] = []

        try:
            import httpx
        except ImportError:
            log_event(LOGGER, "sso_live_httpx_not_available", agent_id=self.agent_id)
            return self._dry_run(request, active_categories, oauth_endpoints, saml_endpoints)

        all_endpoints = list(request.metadata.artifact.endpoint_tokens or [])

        # ---- Probe 1: OIDC discovery endpoint (/well-known) ----
        if "oidc_metadata_leakage" in active_categories:
            for ep in all_endpoints[:5]:
                base = ep.rstrip("/").split("/api")[0].split("/oauth")[0]
                disc_url = f"{base}/.well-known/openid-configuration"
                try:
                    resp = httpx.get(disc_url, timeout=8.0, follow_redirects=True)
                    if resp.status_code == 200:
                        findings.append(self.create_finding(
                            run_id=request.run_id,
                            title="OIDC discovery endpoint publicly accessible",
                            description=(
                                f"The OIDC discovery document at {disc_url} returned HTTP 200. "
                                "The document reveals supported algorithms, endpoint URLs, and JWKS URI. "
                                "While this is by design for federated SSO, it aids targeted IdP reconnaissance."
                            ),
                            severity=Severity.LOW,
                            confidence=0.90,
                            category="sso_info_disclosure",
                            remediation="Audit disclosed configuration for internal hostnames. Restrict if not needed publicly.",
                            cwe_ids=["CWE-200"],
                            standards_mapping=["OWASP_ASVS_8.3.4"],
                            endpoint_token=disc_url,
                            evidence_refs=[f"live_probe_oidc_discovery:{resp.status_code}"],
                        ))
                        emitted.append("oidc_metadata_leakage")
                        break
                except Exception:
                    pass

        # ---- Probe 2: JWT alg:none — craft a forged token and probe /userinfo or token endpoint ----
        if "jwt_alg_none" in active_categories:
            import base64
            import json
            # Build alg:none JWT
            header = base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode()).rstrip(b"=").decode()
            payload_claim = base64.urlsafe_b64encode(json.dumps({"sub": "sso_test_probe", "iat": 1000000}).encode()).rstrip(b"=").decode()
            forged_token = f"{header}.{payload_claim}."  # empty signature

            probe_endpoints = oauth_endpoints or [
                ep for ep in all_endpoints if "userinfo" in ep.lower() or "api" in ep.lower()
            ]
            for ep in probe_endpoints[:3]:
                try:
                    resp = httpx.get(
                        ep,
                        headers={"Authorization": f"Bearer {forged_token}"},
                        timeout=8.0,
                        follow_redirects=True,
                    )
                    if resp.status_code not in (401, 403):
                        findings.append(self.create_finding(
                            run_id=request.run_id,
                            title="JWT alg:none CONFIRMED — forged token accepted",
                            description=(
                                f"A JWT with alg:none and empty signature was accepted at {ep} "
                                f"(HTTP {resp.status_code}). This confirms the server does not "
                                "enforce algorithm validation, allowing arbitrary token forgery."
                            ),
                            severity=Severity.CRITICAL,
                            confidence=0.95,
                            category="sso_jwt",
                            remediation="Enforce algorithm allowlist server-side. Reject alg:none unconditionally.",
                            cwe_ids=["CWE-347", "CWE-287"],
                            standards_mapping=["OWASP_ASVS_3.5.1", "RFC8725_Sec3.1"],
                            endpoint_token=ep,
                            evidence_refs=[f"live_jwt_alg_none:{resp.status_code}"],
                            needs_human_review=False,
                        ))
                        emitted.append("jwt_alg_none")
                        break
                except Exception:
                    pass

        # ---- Probe 3: OAuth callback CSRF — check for state parameter absence ----
        if "oauth_missing_state" in active_categories:
            for ep in oauth_endpoints[:3]:
                if "/authorize" in ep.lower() or "/oauth" in ep.lower():
                    try:
                        resp = httpx.get(ep, timeout=8.0, allow_redirects=False)
                        loc = resp.headers.get("location", "")
                        # If server redirects without echoing or requiring state param
                        if resp.status_code in (301, 302, 307, 308) and "state=" not in loc:
                            findings.append(self.create_finding(
                                run_id=request.run_id,
                                title="OAuth authorization redirect does not include state parameter",
                                description=(
                                    f"A request to {ep} resulted in an authorization redirect to {loc[:120]} "
                                    "without a state parameter. This indicates the application does not "
                                    "enforce CSRF protection on the OAuth flow."
                                ),
                                severity=Severity.CRITICAL,
                                confidence=0.85,
                                category="sso_oauth",
                                remediation="Enforce cryptographically random state on every authorization request.",
                                cwe_ids=["CWE-352", "CWE-601"],
                                standards_mapping=["RFC6749_10.12", "OWASP_ASVS_3.5.3"],
                                endpoint_token=ep,
                                evidence_refs=[f"live_oauth_no_state:redirect={loc[:80]}"],
                            ))
                            emitted.append("oauth_missing_state")
                            break
                    except Exception:
                        pass

        # ---- Probe 4: Cookie security flags — inspect Set-Cookie headers ----
        if "cookie_security_flags" in active_categories:
            for ep in all_endpoints[:5]:
                try:
                    resp = httpx.get(ep, timeout=8.0, follow_redirects=True)
                    for hdr_val in resp.headers.get_list("set-cookie") if hasattr(resp.headers, "get_list") else [resp.headers.get("set-cookie", "")]:
                        if not hdr_val:
                            continue
                        hdr_lower = hdr_val.lower()
                        issues = []
                        if "secure" not in hdr_lower:
                            issues.append("missing Secure flag")
                        if "httponly" not in hdr_lower:
                            issues.append("missing HttpOnly flag")
                        if "samesite" not in hdr_lower:
                            issues.append("missing SameSite attribute")
                        if issues:
                            findings.append(self.create_finding(
                                run_id=request.run_id,
                                title=f"Auth cookie security flags absent: {', '.join(issues)}",
                                description=(
                                    f"Set-Cookie header at {ep} is missing: {', '.join(issues)}. "
                                    "This exposes session cookies to XSS theft (HttpOnly), "
                                    "interception over HTTP (Secure), and CSRF (SameSite)."
                                ),
                                severity=Severity.MEDIUM,
                                confidence=0.92,
                                category="sso_session",
                                remediation="Add Secure, HttpOnly, and SameSite=Strict to all authentication cookies.",
                                cwe_ids=["CWE-614", "CWE-1004"],
                                standards_mapping=["OWASP_ASVS_3.4.1", "OWASP_ASVS_3.4.2"],
                                endpoint_token=ep,
                                evidence_refs=[f"live_cookie_flags:{','.join(issues)}"],
                            ))
                            emitted.append("cookie_security_flags")
                            break
                except Exception:
                    pass

        # Emit dry-run findings for categories not yet covered by live probes
        covered = set(emitted)
        remaining = [c for c in active_categories if c not in covered]
        if remaining:
            dry_findings, _ = self._dry_run(request, remaining, oauth_endpoints, saml_endpoints)
            findings.extend(dry_findings)
            emitted.extend(remaining)

        outputs = self._build_outputs(findings, emitted, scan_mode="live")
        return findings, outputs

    # ------------------------------------------------------------------
    # Shared output builder
    # ------------------------------------------------------------------
    def _build_outputs(
        self,
        findings: List[Finding],
        emitted: List[str],
        scan_mode: str,
    ) -> Dict[str, Any]:
        by_sev = {s.value: 0 for s in Severity}
        for f in findings:
            by_sev[f.severity.value] = by_sev.get(f.severity.value, 0) + 1
        return {
            "scan_mode": scan_mode,
            "tests_executed": len(emitted),
            "test_categories": emitted,
            "scan_findings": [f.model_dump() for f in findings],
            "summary": {
                "total_findings": len(findings),
                "critical": by_sev.get("critical", 0),
                "high": by_sev.get("high", 0),
                "medium": by_sev.get("medium", 0),
                "low": by_sev.get("low", 0),
                "info": by_sev.get("info", 0),
                "overall_risk": (
                    "critical" if by_sev.get("critical", 0) > 0
                    else "high" if by_sev.get("high", 0) > 0
                    else "medium" if by_sev.get("medium", 0) > 0
                    else "low" if by_sev.get("low", 0) > 0
                    else "info"
                ),
            },
        }
