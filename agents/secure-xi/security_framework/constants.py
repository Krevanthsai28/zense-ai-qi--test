from __future__ import annotations

from typing import Dict, List

DEFAULT_COMPLIANCE_BY_CLASSIFICATION: Dict[str, List[str]] = {
    "public": ["owasp_asvs"],
    "internal": ["owasp_asvs", "nist_ssdf"],
    "confidential": ["owasp_asvs", "nist_ssdf", "iso27001"],
    "restricted": ["owasp_asvs", "nist_ssdf", "iso27001", "pci_dss"],
}

CRITICALITY_WEIGHTS: Dict[str, int] = {
    "low": 1,
    "medium": 2,
    "high": 3,
    "critical": 4,
}

AGENT_ORDER = [
    "asset_discovery",
    "threat_modeling",
    "sast_dast_orchestration",
    "api_vulnerability_testing",
    "fuzzing_pentest_automation",
    "dependency_cve_analysis",
    "recon",
    "sso_auth_executor",
    "authenticated_api_testing",
    "zap_scan",
    "nuclei_scan",
    "burp_scan",
    "api_fuzz",
    "sso_planning",
    "sso_vuln_scan",
    "findings_analysis",
    "security_strategy",
    "remediation_dashboarding",
]
