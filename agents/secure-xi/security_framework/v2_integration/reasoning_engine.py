"""
security_framework/v2_integration/reasoning_engine.py
-------------------------------------------------------
Abstraction layer for LLM-based explainable reasoning.

Ported from Security_V2.0/llm/reasoning_engine.py.
Only the import path for models has been updated; all logic is unchanged.

Supported backends (via env var REASONING_BACKEND):
  - "simulated"  : deterministic rule-based reasoning (default)
  - "openai"     : OpenAI GPT-4o / GPT-4-turbo
  - "gemini"     : Google Gemini Pro
  - "ollama"     : Local Ollama (e.g. llama3, mistral)
"""

from __future__ import annotations

import os
from abc import ABC, abstractmethod
from typing import Dict

from security_framework.v2_integration.models import LLMReasoning, Severity


# ---------------------------------------------------------------------------
# Base Interface
# ---------------------------------------------------------------------------

class ReasoningBackend(ABC):
    """Abstract base for all LLM reasoning backends."""

    @abstractmethod
    def reason(self, finding: Dict) -> LLMReasoning:
        """
        Given a finding dict, return structured LLM reasoning.

        Args:
            finding: dict containing keys like vulnerability_type, severity,
                     endpoint, description, owasp_category, etc.

        Returns:
            LLMReasoning with why_it_matters, attacker_perspective,
            business_risk, and recommended_fix.
        """
        ...


# ---------------------------------------------------------------------------
# Simulated Reasoning Backend (default – no API keys)
# ---------------------------------------------------------------------------

class SimulatedReasoningBackend(ReasoningBackend):
    """
    Rule-based simulated LLM reasoning.
    Produces deterministic, contextual explanations from structured templates.
    Replace or extend with real LLM calls when ready.
    """

    _TEMPLATES: Dict[str, Dict[str, str]] = {
        "BOLA": {
            "why": "Object-level authorization is not enforced, allowing any authenticated user "
                   "to access objects belonging to other users by simply changing an ID in the request.",
            "attacker": "An attacker enumerates object IDs (e.g. /api/orders/1001, /api/orders/1002) "
                        "to extract records belonging to other users — no privilege escalation needed.",
            "business": "Full data breach of customer records, regulatory violations (GDPR/HIPAA), "
                        "and loss of customer trust.",
            "fix": "Enforce object-level access checks on every endpoint. Validate that the "
                   "authenticated user owns or has explicit permission to the requested object.",
        },
        "broken_auth": {
            "why": "Authentication controls are weak or missing, making it trivial to obtain "
                   "or forge valid session tokens.",
            "attacker": "Brute-force weak credentials, reuse leaked tokens, or forge JWT tokens "
                        "when weak signing algorithms (e.g. HS256 with a guessable secret) are used.",
            "business": "Full account takeover, impersonation of privileged users, and potential "
                        "lateral movement across the system.",
            "fix": "Use short-lived JWT tokens with strong signing (RS256). Enforce MFA for "
                   "sensitive operations. Implement account lockout and rate limiting on auth endpoints.",
        },
        "rate_limit_bypass": {
            "why": "The endpoint does not enforce rate limits, enabling automated abuse at scale.",
            "attacker": "Enumerate users, brute-force PINs/passwords, scrape data, or trigger "
                        "resource-intensive operations repeatedly to exhaust backend capacity.",
            "business": "Service degradation or outage, fraudulent activity, and increased "
                        "infrastructure costs.",
            "fix": "Implement per-IP and per-user rate limiting using a token bucket or sliding "
                   "window algorithm. Return HTTP 429 on excess. Use CAPTCHAs for sensitive flows.",
        },
        "injection": {
            "why": "User-supplied input is passed to backend interpreters (SQL, NoSQL, OS shell) "
                   "without sanitization.",
            "attacker": "Craft payloads like `' OR 1=1--` to dump entire databases, bypass auth, "
                        "or execute OS commands.",
            "business": "Complete database compromise, data exfiltration, ransomware deployment, "
                        "and regulatory penalties.",
            "fix": "Use parameterized queries / prepared statements. Validate and sanitize all "
                   "inputs. Apply allowlists, not denylists. Run database accounts with least privilege.",
        },
        "mass_assignment": {
            "why": "The API blindly binds request body fields to data model properties, allowing "
                   "clients to overwrite privileged attributes.",
            "attacker": "POST or PATCH a request with extra fields like `{\"role\": \"admin\", "
                        "\"is_verified\": true}` to escalate privileges.",
            "business": "Unauthorized privilege escalation, data integrity violations, and "
                        "compromised audit trails.",
            "fix": "Use explicit allowlists of permitted fields. Never auto-bind request bodies "
                   "to ORM models without filtering. Validate schema on inbound data.",
        },
        "security_misconfiguration": {
            "why": "Default or overly permissive configurations expose unnecessary attack surface.",
            "attacker": "Access Swagger UI, /debug, /metrics, or /actuator endpoints to harvest "
                        "internal details and find further weaknesses.",
            "business": "Information disclosure that significantly accelerates targeted attacks.",
            "fix": "Disable debug endpoints in production. Set secure HTTP headers (CSP, HSTS, "
                   "X-Frame-Options). Lock down CORS. Remove default credentials.",
        },
        "ssrf": {
            "why": "The server fetches URLs provided by clients, allowing attackers to reach "
                   "internal network resources.",
            "attacker": "Supply `http://169.254.169.254/latest/meta-data/` (AWS IMDSv1) to steal "
                        "cloud credentials, or probe internal services via `http://localhost:6379`.",
            "business": "Cloud credential theft, lateral movement to internal services, and "
                        "potential full cloud environment compromise.",
            "fix": "Validate and allowlist permitted URL schemes and domains. Block requests to "
                   "private IP ranges. Use metadata service IMDSv2 with token-based access.",
        },
        "cve": {
            "why": "A known vulnerability with a published CVE exists in a dependency used by "
                   "the application.",
            "attacker": "Download a public exploit for the CVE, adapt it to the target's dependency "
                        "version, and trigger the vulnerability remotely.",
            "business": "Depending on CVE severity: RCE, data breach, or application compromise. "
                        "Regulatory exposure if the CVE is known and unpatched for extended periods.",
            "fix": "Upgrade the affected dependency to the patched version immediately. Implement "
                   "automated SCA scanning in CI/CD to catch future CVEs at merge time.",
        },
        "default": {
            "why": "This vulnerability exposes the application to potential security risks that "
                   "could be exploited by malicious actors.",
            "attacker": "Systematically probe the endpoint for weaknesses using automated tooling "
                        "or manual crafted requests.",
            "business": "Potential for data exposure, unauthorized access, or service disruption.",
            "fix": "Investigate the specific vulnerability class, apply the relevant security "
                   "control, and add a regression test to prevent recurrence.",
        },
    }

    def reason(self, finding: Dict) -> LLMReasoning:
        vuln_type = finding.get("vulnerability_type", "default").lower()
        severity: str = finding.get("severity", Severity.MEDIUM)
        endpoint = finding.get("endpoint", "unknown endpoint")
        dep_name = finding.get("dependency_name", "")

        template = self._select_template(vuln_type)

        context_suffix = (
            f" (Observed on: {endpoint})" if endpoint and endpoint != "unknown endpoint"
            else f" (Affected package: {dep_name})" if dep_name else ""
        )

        severity_qualifier = {
            "CRITICAL": "This is a CRITICAL severity issue requiring immediate remediation.",
            "HIGH": "This is a HIGH severity issue that should be prioritised in the next sprint.",
            "MEDIUM": "This is a MEDIUM severity issue that should be scheduled for remediation.",
            "LOW": "This is a LOW severity issue; address in the next maintenance cycle.",
            "INFO": "This is informational — review and determine applicability.",
        }.get(str(severity).upper(), "")

        return LLMReasoning(
            why_it_matters=template["why"] + context_suffix,
            attacker_perspective=template["attacker"],
            business_risk=template["business"] + " " + severity_qualifier,
            recommended_fix=template["fix"],
            confidence="HIGH" if vuln_type in self._TEMPLATES else "MEDIUM",
        )

    def _select_template(self, vuln_type: str) -> Dict[str, str]:
        for key in self._TEMPLATES:
            if key in vuln_type or vuln_type in key:
                return self._TEMPLATES[key]
        return self._TEMPLATES["default"]


# ---------------------------------------------------------------------------
# OpenAI Backend (plug-in stub)
# ---------------------------------------------------------------------------

class OpenAIReasoningBackend(ReasoningBackend):
    """
    Plug-in stub for OpenAI GPT-4o / GPT-4-turbo.

    To activate:
        pip install openai
        export REASONING_BACKEND=openai
        export OPENAI_API_KEY=sk-...
    """

    def __init__(self):
        try:
            from openai import OpenAI  # type: ignore
            self._client = OpenAI(api_key=os.environ["OPENAI_API_KEY"])
            self._model = os.environ.get("OPENAI_MODEL", "gpt-4o")
        except ImportError:
            raise RuntimeError("openai package not installed. Run: pip install openai")

    def reason(self, finding: Dict) -> LLMReasoning:
        prompt = self._build_prompt(finding)
        response = self._client.chat.completions.create(
            model=self._model,
            messages=[
                {"role": "system", "content": "You are a senior application security architect."},
                {"role": "user", "content": prompt},
            ],
            temperature=0.2,
        )
        return self._parse_response(response.choices[0].message.content)

    def _build_prompt(self, finding: Dict) -> str:
        return (
            f"Analyse the following security finding and provide structured reasoning.\n\n"
            f"Finding: {finding}\n\n"
            f"Return a JSON object with keys: why_it_matters, attacker_perspective, "
            f"business_risk, recommended_fix."
        )

    def _parse_response(self, text: str) -> LLMReasoning:
        import json
        data = json.loads(text)
        return LLMReasoning(**data)


# ---------------------------------------------------------------------------
# Gemini Backend (plug-in stub)
# ---------------------------------------------------------------------------

class GeminiReasoningBackend(ReasoningBackend):
    """
    Plug-in stub for Google Gemini Pro.

    To activate:
        pip install google-generativeai
        export REASONING_BACKEND=gemini
        export GEMINI_API_KEY=...
    """

    def __init__(self):
        try:
            import google.generativeai as genai  # type: ignore
            genai.configure(api_key=os.environ["GEMINI_API_KEY"])
            self._model = genai.GenerativeModel("gemini-pro")
        except ImportError:
            raise RuntimeError(
                "google-generativeai package not installed. "
                "Run: pip install google-generativeai"
            )

    def reason(self, finding: Dict) -> LLMReasoning:
        prompt = (
            f"You are a senior application security architect.\n"
            f"Analyse this finding: {finding}\n"
            f"Return JSON with: why_it_matters, attacker_perspective, "
            f"business_risk, recommended_fix."
        )
        response = self._model.generate_content(prompt)
        import json
        data = json.loads(response.text)
        return LLMReasoning(**data)


# ---------------------------------------------------------------------------
# Ollama Backend (plug-in stub)
# ---------------------------------------------------------------------------

class OllamaReasoningBackend(ReasoningBackend):
    """
    Plug-in stub for local Ollama (llama3, mistral, etc.).

    To activate:
        ollama pull llama3
        export REASONING_BACKEND=ollama
        export OLLAMA_MODEL=llama3          # optional, default: llama3
        export OLLAMA_BASE_URL=http://localhost:11434  # optional
    """

    def __init__(self):
        try:
            import requests  # type: ignore  # noqa: F401
        except ImportError:
            raise RuntimeError("requests package not installed. Run: pip install requests")
        self._base_url = os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434")
        self._model = os.environ.get("OLLAMA_MODEL", "llama3")

    def reason(self, finding: Dict) -> LLMReasoning:
        import json
        import requests  # type: ignore

        prompt = (
            f"You are a senior application security architect.\n"
            f"Analyse this finding: {finding}\n"
            f"Return JSON with: why_it_matters, attacker_perspective, "
            f"business_risk, recommended_fix."
        )
        response = requests.post(
            f"{self._base_url}/api/generate",
            json={"model": self._model, "prompt": prompt, "stream": False},
            timeout=60,
        )
        response.raise_for_status()
        data = json.loads(response.json()["response"])
        return LLMReasoning(**data)


# ---------------------------------------------------------------------------
# Factory
# ---------------------------------------------------------------------------

def get_reasoning_engine() -> ReasoningBackend:
    """
    Return the appropriate reasoning backend based on the REASONING_BACKEND env var.
    Defaults to SimulatedReasoningBackend (no API keys required).
    """
    backend = os.environ.get("REASONING_BACKEND", "simulated").strip().lower()
    if backend == "openai":
        return OpenAIReasoningBackend()
    if backend == "gemini":
        return GeminiReasoningBackend()
    if backend == "ollama":
        return OllamaReasoningBackend()
    return SimulatedReasoningBackend()
