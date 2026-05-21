"""
security_framework/v2_integration/owasp_mapper.py
---------------------------------------------------
Maps vulnerability types to OWASP API Security Top 10 (2023) categories.

Ported verbatim from Security_V2.0/utils/owasp_mapper.py.
Reference: https://owasp.org/API-Security/editions/2023/en/0x11-t10/
"""

from __future__ import annotations

from typing import Dict, List, Optional

# ---------------------------------------------------------------------------
# OWASP API Security Top 10 – 2023 Registry
# ---------------------------------------------------------------------------

OWASP_API_TOP10_2023: Dict[str, Dict] = {
    "API1:2023": {
        "name": "Broken Object Level Authorization (BOLA)",
        "description": "APIs expose endpoints that handle object identifiers. "
                       "Attackers can manipulate IDs to gain unauthorized access to objects.",
        "cwe_ids": ["CWE-639", "CWE-284"],
    },
    "API2:2023": {
        "name": "Broken Authentication",
        "description": "Authentication mechanisms are poorly implemented, allowing attackers "
                       "to compromise tokens or exploit weak credentials.",
        "cwe_ids": ["CWE-287", "CWE-798"],
    },
    "API3:2023": {
        "name": "Broken Object Property Level Authorization",
        "description": "APIs expose object properties that should not be accessible, "
                       "enabling mass assignment or excessive data exposure.",
        "cwe_ids": ["CWE-213", "CWE-915"],
    },
    "API4:2023": {
        "name": "Unrestricted Resource Consumption",
        "description": "APIs do not restrict the size or number of resources, enabling DoS "
                       "or excessive cost through rate limit abuse.",
        "cwe_ids": ["CWE-770", "CWE-400"],
    },
    "API5:2023": {
        "name": "Broken Function Level Authorization",
        "description": "Access control policies are not enforced at the function level, "
                       "allowing privilege escalation.",
        "cwe_ids": ["CWE-285"],
    },
    "API6:2023": {
        "name": "Unrestricted Access to Sensitive Business Flows",
        "description": "Business-critical flows (checkout, login, OTP) are exposed without "
                       "bot/abuse protection.",
        "cwe_ids": ["CWE-841"],
    },
    "API7:2023": {
        "name": "Server-Side Request Forgery (SSRF)",
        "description": "APIs accept user-supplied URLs, enabling attackers to reach internal "
                       "network resources.",
        "cwe_ids": ["CWE-918"],
    },
    "API8:2023": {
        "name": "Security Misconfiguration",
        "description": "Missing security hardening, unnecessary features enabled, or "
                       "misconfigured HTTP headers.",
        "cwe_ids": ["CWE-16", "CWE-732"],
    },
    "API9:2023": {
        "name": "Improper Inventory Management",
        "description": "Outdated or undocumented API versions are exposed, creating an "
                       "uncontrolled attack surface.",
        "cwe_ids": ["CWE-1059"],
    },
    "API10:2023": {
        "name": "Unsafe Consumption of APIs",
        "description": "APIs trust data received from third-party integrations without "
                       "proper validation.",
        "cwe_ids": ["CWE-346", "CWE-20"],
    },
}

# ---------------------------------------------------------------------------
# Vulnerability type → OWASP category mapping
# ---------------------------------------------------------------------------

VULN_TO_OWASP: Dict[str, str] = {
    # BOLA / IDOR
    "BOLA": "API1:2023",
    "IDOR": "API1:2023",
    "object_level_auth": "API1:2023",
    # Authentication
    "broken_auth": "API2:2023",
    "weak_token": "API2:2023",
    "missing_auth": "API2:2023",
    "jwt_weakness": "API2:2023",
    # Mass assignment / excessive data
    "mass_assignment": "API3:2023",
    "excessive_data_exposure": "API3:2023",
    # Rate limiting / DoS
    "rate_limit_bypass": "API4:2023",
    "no_rate_limiting": "API4:2023",
    "resource_exhaustion": "API4:2023",
    # Privilege escalation
    "privilege_escalation": "API5:2023",
    "function_level_auth": "API5:2023",
    "admin_endpoint_exposed": "API5:2023",
    # Business logic
    "business_logic_abuse": "API6:2023",
    "bot_protection_missing": "API6:2023",
    # SSRF
    "ssrf": "API7:2023",
    "server_side_request_forgery": "API7:2023",
    # Misconfiguration
    "security_misconfiguration": "API8:2023",
    "debug_endpoint": "API8:2023",
    "cors_misconfiguration": "API8:2023",
    "verbose_errors": "API8:2023",
    # Inventory / shadow APIs
    "shadow_api": "API9:2023",
    "deprecated_api": "API9:2023",
    "undocumented_endpoint": "API9:2023",
    # Injection (maps to unsafe consumption)
    "sql_injection": "API10:2023",
    "nosql_injection": "API10:2023",
    "command_injection": "API10:2023",
    "injection": "API10:2023",
}


def get_owasp_category(vulnerability_type: str) -> str:
    """Return the OWASP API Top 10 (2023) category key for a given vuln type."""
    normalized = vulnerability_type.lower().replace(" ", "_").replace("-", "_")
    return VULN_TO_OWASP.get(normalized, "API8:2023")   # default: misconfiguration


def get_owasp_details(category_key: str) -> Optional[Dict]:
    """Return full OWASP category details by key, e.g. 'API1:2023'."""
    return OWASP_API_TOP10_2023.get(category_key)


def get_owasp_display_name(category_key: str) -> str:
    """Return a human-readable display string like 'API1:2023 – Broken Object Level Authorization'."""
    details = OWASP_API_TOP10_2023.get(category_key)
    if details:
        return f"{category_key} – {details['name']}"
    return category_key


def build_owasp_mapping(findings_list: List[Dict]) -> Dict[str, List[str]]:
    """
    Given a list of finding dicts (each containing 'owasp_category' and 'finding_id'),
    return a dict mapping each OWASP category to the list of finding IDs.
    """
    mapping: Dict[str, List[str]] = {}
    for finding in findings_list:
        cat = finding.get("owasp_category", "API8:2023")
        display = get_owasp_display_name(cat)
        mapping.setdefault(display, []).append(finding.get("finding_id", "unknown"))
    return mapping
