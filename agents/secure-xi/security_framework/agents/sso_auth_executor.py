"""
SSO Authentication Executor Agent

Automates OAuth 2.0 / SAML / OpenID Connect login flows to obtain
authenticated tokens/sessions for downstream security testing.

Supports:
- OAuth 2.0 password grant (direct)
- Headless Playwright OAuth implicit flow (browser automation)
- SAML assertion creation
- Session token extraction
"""

from __future__ import annotations

import asyncio
import json
import os
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from security_framework.agents.base import SecurityAgent
from security_framework.internal_logging import get_logger, log_event
from security_framework.schemas import AgentExecutionRequest, Finding, Severity

LOGGER = get_logger(__name__)


class SsoAuthExecutorAgent(SecurityAgent):
    """
    Automates SSO authentication to obtain access tokens for downstream agents.
    
    Execution Modes:
    - SCAN_DRY_RUN=true (default): Synthetic tokens, no browser
    - SCAN_DRY_RUN=false + SSO_AUTH_ENABLED=true: Real browser automation + token extraction
    
    Supported IdP Types:
    - oauth2_password_grant: Direct OAuth token endpoint POST
    - oauth2_implicit: Browser-based OAuth (Playwright)
    - saml2: SAML assertion creation
    - basic_auth: HTTP Basic authentication
    """

    agent_id: str = "sso_auth_executor"

    def _execute(
        self,
        request: AgentExecutionRequest,
        shared_context: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Finding], Dict[str, Any]]:
        findings: List[Finding] = []
        outputs: Dict[str, Any] = {
            "auth_attempted": False,
            "auth_success": False,
            "token_type": None,
            "token_obtained": False,
            "auth_session": None,
            "errors": [],
        }

        # Check if SSO auth is enabled
        env_dry_run = os.getenv("SCAN_DRY_RUN", "true").strip().lower() in {"1", "true", "yes"}
        env_auth_enabled = os.getenv("SSO_AUTH_ENABLED", "false").strip().lower() in {"1", "true", "yes"}

        # Extract test credentials and scan-mode from shared_context (set by orchestrator
        # from the raw request payload). Fall back to legacy metadata attributes.
        ctx = shared_context or {}
        test_creds: Dict[str, Any] = (
            ctx.get("sso_credentials")
            or ctx.get("test_credentials")
            or getattr(request.metadata, "test_credentials", None)
            or request.metadata.raw_trace.get("test_credentials", {})
            or {}
        )
        scan_mode_ctx = ctx.get("scan_mode") or {}

        if "dry_run" in scan_mode_ctx:
            dry_run = bool(scan_mode_ctx.get("dry_run"))
        else:
            dry_run = env_dry_run

        # Payload's sso_credentials.enabled grants live-auth permission alongside env var
        creds_enabled = bool(test_creds.get("enabled")) if isinstance(test_creds, dict) else False
        auth_enabled = creds_enabled or env_auth_enabled

        idp_type = test_creds.get("idp_type", "unknown")

        if dry_run or not auth_enabled:
            # Dry-run mode: synthetic token + findings
            outputs["auth_session"] = self._create_dry_run_session(idp_type)
            outputs["auth_success"] = True
            outputs["auth_attempted"] = True

            findings.append(
                self.create_finding(
                    run_id=request.run_id,
                    title="SSO authentication (dry-run)",
                    description=f"Simulated {idp_type} authentication. Bearer token generated for downstream API testing.",
                    severity=Severity.INFO,
                    confidence=0.85,
                    category="sso_auth",
                    remediation="In live mode, real authentication is performed. Ensure test credentials are secure.",
                    asset_token=request.metadata.artifact.name_token,
                    evidence_refs=["dry_run_mode", idp_type],
                )
            )
        else:
            # Live mode: attempt real authentication
            outputs["auth_attempted"] = True
            
            try:
                auth_session = self._execute_real_auth(test_creds, request)
                if auth_session:
                    outputs["auth_session"] = auth_session
                    outputs["auth_success"] = True
                    outputs["token_obtained"] = True
                    outputs["token_type"] = auth_session.get("token_type", "Bearer")

                    findings.append(
                        self.create_finding(
                            run_id=request.run_id,
                            title="SSO authentication successful",
                            description=f"Successfully authenticated to {idp_type} IdP. Access token obtained and ready for API testing.",
                            severity=Severity.INFO,
                            confidence=0.95,
                            category="sso_auth",
                            remediation="Token is securely stored in session context. Verify token contains correct scopes and claims.",
                            asset_token=request.metadata.artifact.name_token,
                            evidence_refs=["token_obtained", "expires_at"],
                        )
                    )
                else:
                    outputs["errors"].append("Authentication failed: invalid response")
                    findings.append(
                        self.create_finding(
                            run_id=request.run_id,
                            title="SSO authentication failed",
                            description="Authentication attempt failed. Check credentials and IdP configuration.",
                            severity=Severity.HIGH,
                            confidence=0.9,
                            category="sso_auth",
                            remediation="Verify test credentials are correct. Check IdP endpoint is accessible.",
                            asset_token=request.metadata.artifact.name_token,
                            needs_human_review=True,
                        )
                    )
            except Exception as e:
                error_msg = str(e)
                outputs["errors"].append(error_msg)
                log_event(LOGGER, "sso_auth_executor_error", agent_id=self.agent_id, error=error_msg)

                findings.append(
                    self.create_finding(
                        run_id=request.run_id,
                        title="SSO authentication error",
                        description=f"Error during authentication: {error_msg}",
                        severity=Severity.MEDIUM,
                        confidence=0.8,
                        category="sso_auth_error",
                        remediation="Check agent logs and IdP configuration. Ensure network connectivity.",
                        asset_token=request.metadata.artifact.name_token,
                        needs_human_review=True,
                    )
                )

        return findings, outputs

    def _create_dry_run_session(self, idp_type: str) -> Dict[str, Any]:
        """Generate synthetic session for dry-run mode."""
        now = datetime.now(timezone.utc)
        expiry = now + timedelta(hours=1)
        
        return {
            "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ0ZXN0X3VzZXIiLCJleHAiOjE2NjYwMDAwMDB9.test_signature_dry_run",
            "token_type": "Bearer",
            "expires_at": expiry.isoformat(),
            "obtained_at": now.isoformat(),
            "idp_type": idp_type,
            "user_id": "test_user_dry_run",
            "scope": "openid profile email api",
            "dry_run": True,
        }

    def _execute_real_auth(self, test_creds: Dict[str, Any], request: AgentExecutionRequest) -> Optional[Dict[str, Any]]:
        """
        Execute real authentication based on IdP type.
        
        Supports:
        1. OAuth 2.0 password grant (direct token endpoint)
        2. OAuth 2.0 implicit flow (Playwright browser automation)
        3. Basic auth
        """
        idp_type = test_creds.get("idp_type", "unknown")
        username = test_creds.get("username")
        password = test_creds.get("password")

        if not username or not password:
            log_event(LOGGER, "sso_auth_missing_credentials", agent_id=self.agent_id)
            return None

        # Try OAuth password grant first (fastest)
        if idp_type in {"oauth2", "oauth2_password_grant", "auth0", "okta", "keycloak"}:
            session = self._oauth_password_grant(test_creds)
            if session:
                return session

        # Fallback to headless Playwright for implicit flow
        if idp_type in {"oauth2_implicit", "oidc"}:
            try:
                session = asyncio.run(self._playwright_oauth_flow(test_creds, request))
                if session:
                    return session
            except Exception as e:
                log_event(LOGGER, "sso_auth_playwright_error", agent_id=self.agent_id, error=str(e))

        # Basic auth
        if idp_type == "basic_auth":
            session = self._basic_auth_session(test_creds)
            if session:
                return session

        return None

    def _oauth_password_grant(self, test_creds: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """
        Exchange username/password for access token via OAuth Resource Owner Password Grant.
        
        Requires IdP to have password grant enabled (many providers disable this for security).
        """
        try:
            import httpx
        except ImportError:
            return None

        token_url = test_creds.get("token_url") or test_creds.get("oauth_token_endpoint")
        if not token_url:
            return None

        payload = {
            "grant_type": "password",
            "username": test_creds.get("username"),
            "password": test_creds.get("password"),
            "client_id": test_creds.get("client_id", ""),
            "client_secret": test_creds.get("client_secret", ""),
            "scope": test_creds.get("scope", "openid profile email api"),
        }

        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.post(token_url, data=payload)
                if resp.status_code == 200:
                    data = resp.json()
                    now = datetime.now(timezone.utc)
                    expires_in = data.get("expires_in", 3600)
                    return {
                        "token": data.get("access_token"),
                        "token_type": data.get("token_type", "Bearer"),
                        "expires_at": (now + timedelta(seconds=expires_in)).isoformat(),
                        "obtained_at": now.isoformat(),
                        "idp_type": test_creds.get("idp_type"),
                        "user_id": test_creds.get("username"),
                        "scope": data.get("scope", payload["scope"]),
                        "refresh_token": data.get("refresh_token"),
                    }
        except Exception as e:
            log_event(LOGGER, "sso_auth_password_grant_error", agent_id=self.agent_id, error=str(e))

        return None

    async def _playwright_oauth_flow(
        self, test_creds: Dict[str, Any], request: AgentExecutionRequest
    ) -> Optional[Dict[str, Any]]:
        """
        Headless Playwright browser automation for OAuth implicit flow.
        
        Flow:
        1. Navigate to OAuth authorize endpoint
        2. Auto-fill username/password
        3. Submit login form
        4. Wait for redirect to callback
        5. Extract token from localStorage/URL fragment
        """
        try:
            from playwright.async_api import async_playwright
        except ImportError:
            log_event(LOGGER, "sso_auth_playwright_not_installed", agent_id=self.agent_id)
            return None

        authorize_url = (
            test_creds.get("authorize_url")
            or test_creds.get("oauth_authorize_url")
            or test_creds.get("oauth_authorize_endpoint")
        )
        if not authorize_url:
            return None

        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            page = await browser.new_page()

            try:
                # Navigate to authorization endpoint
                await page.goto(authorize_url, wait_until="networkidle")

                # Auto-fill login form (selector may vary by IdP)
                username_selectors = ["input[type='email']", "input[name='email']", "input[id*='email']", "input#username"]
                password_selectors = ["input[type='password']", "input[name='password']", "input[id*='password']"]
                submit_selectors = ["button[type='submit']", "button:has-text('Sign in')", "button:has-text('Login')"]

                # Fill username
                for selector in username_selectors:
                    try:
                        if await page.query_selector(selector):
                            await page.fill(selector, test_creds.get("username", ""))
                            break
                    except Exception:
                        continue

                # Fill password
                for selector in password_selectors:
                    try:
                        if await page.query_selector(selector):
                            await page.fill(selector, test_creds.get("password", ""))
                            break
                    except Exception:
                        continue

                # Click submit
                for selector in submit_selectors:
                    try:
                        if await page.query_selector(selector):
                            await page.click(selector)
                            break
                    except Exception:
                        continue

                # Wait for redirect (token in localStorage, URL fragment, or response)
                await page.wait_for_url("**/callback**", timeout=15000)

                # Extract token from localStorage
                token = await page.evaluate("() => localStorage.getItem('access_token')")
                if not token:
                    token = await page.evaluate("() => sessionStorage.getItem('access_token')")

                # Try to extract from URL fragment
                if not token:
                    url = page.url
                    match = re.search(r"access_token=([^&]+)", url)
                    if match:
                        token = match.group(1)

                if token:
                    now = datetime.now(timezone.utc)
                    return {
                        "token": token,
                        "token_type": "Bearer",
                        "expires_at": (now + timedelta(hours=1)).isoformat(),
                        "obtained_at": now.isoformat(),
                        "idp_type": test_creds.get("idp_type"),
                        "user_id": test_creds.get("username"),
                        "scope": "openid profile email api",
                        "method": "playwright_implicit_flow",
                    }

            except Exception as e:
                log_event(LOGGER, "sso_auth_playwright_flow_error", agent_id=self.agent_id, error=str(e))
            finally:
                await browser.close()

        return None

    def _basic_auth_session(self, test_creds: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Create session for HTTP Basic authentication."""
        import base64

        username = test_creds.get("username", "")
        password = test_creds.get("password", "")

        credentials = base64.b64encode(f"{username}:{password}".encode()).decode()
        now = datetime.now(timezone.utc)

        return {
            "token": credentials,
            "token_type": "Basic",
            "expires_at": (now + timedelta(hours=1)).isoformat(),
            "obtained_at": now.isoformat(),
            "idp_type": "basic_auth",
            "user_id": username,
        }
