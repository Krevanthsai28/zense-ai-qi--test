"""
security_framework/v2_integration/cve_agent.py
------------------------------------------------
Dependency & CVE Risk Analysis Agent — ported from Security_V2.0/agents/cve_agent.py.
Only import paths have been updated; all detection logic is unchanged.

Uses a curated CVE database covering Python, Node.js, and Java ecosystems.
To integrate a live CVE feed, replace _CVE_DATABASE entries with calls to:
  - OSV.dev API  (https://osv.dev/docs/)
  - NVD REST API (https://nvd.nist.gov/developers/vulnerabilities)
  - Snyk API     (https://snyk.io/api/)
"""

from __future__ import annotations

import uuid
from typing import Any, Dict, List, Optional, Tuple

from packaging.version import Version, InvalidVersion  # type: ignore

from security_framework.v2_integration.models import CVEFinding, Dependency, Severity


# ---------------------------------------------------------------------------
# Simulated CVE Database
# Each entry: (package_name, max_affected_version_excl, details_dict)
# ---------------------------------------------------------------------------

_CVERecord = Tuple[str, str, Dict[str, Any]]

_CVE_DATABASE: List[_CVERecord] = [
    # ── Python ──────────────────────────────────────────────────────────────
    ("requests", "2.31.0", {
        "cve_id": "CVE-2023-32681",
        "cvss_score": 6.1,
        "severity": Severity.MEDIUM,
        "description": "Unintended leak of Proxy-Authorization header to third-party sites "
                       "during cross-origin redirects.",
        "fixed_version": "2.31.0",
        "references": [
            "https://github.com/psf/requests/security/advisories/GHSA-j8r2-6x86-q33q",
        ],
    }),
    ("pillow", "9.3.0", {
        "cve_id": "CVE-2022-45198",
        "cvss_score": 7.5,
        "severity": Severity.HIGH,
        "description": "Pillow before 9.3.0 allows DoS via crafted image input to PIL.ImageCms.",
        "fixed_version": "9.3.0",
        "references": ["https://nvd.nist.gov/vuln/detail/CVE-2022-45198"],
    }),
    ("cryptography", "41.0.4", {
        "cve_id": "CVE-2023-49083",
        "cvss_score": 7.4,
        "severity": Severity.HIGH,
        "description": "NULL pointer dereference in PKCS12 parsing in the cryptography package.",
        "fixed_version": "41.0.4",
        "references": ["https://nvd.nist.gov/vuln/detail/CVE-2023-49083"],
    }),
    ("pyjwt", "2.4.0", {
        "cve_id": "CVE-2022-29217",
        "cvss_score": 7.5,
        "severity": Severity.HIGH,
        "description": "PyJWT allows attackers to cause incorrect signature verification "
                       "by providing a non-Base64URL-encoded key.",
        "fixed_version": "2.4.0",
        "references": ["https://nvd.nist.gov/vuln/detail/CVE-2022-29217"],
    }),
    ("django", "3.2.19", {
        "cve_id": "CVE-2023-24580",
        "cvss_score": 7.5,
        "severity": Severity.HIGH,
        "description": "Django 3.x < 3.2.19 allows potential DoS via large multipart form data.",
        "fixed_version": "3.2.19",
        "references": ["https://nvd.nist.gov/vuln/detail/CVE-2023-24580"],
    }),
    ("flask", "2.2.5", {
        "cve_id": "CVE-2023-30861",
        "cvss_score": 7.5,
        "severity": Severity.HIGH,
        "description": "Flask versions < 2.2.5 may serve a cached response for a different "
                       "session if a Vary header is not properly respected.",
        "fixed_version": "2.2.5",
        "references": ["https://nvd.nist.gov/vuln/detail/CVE-2023-30861"],
    }),
    ("urllib3", "1.26.18", {
        "cve_id": "CVE-2023-45803",
        "cvss_score": 4.4,
        "severity": Severity.MEDIUM,
        "description": "urllib3 before 1.26.18 doesn't remove the Authorization HTTP request "
                       "header when following redirects cross-origin.",
        "fixed_version": "1.26.18",
        "references": ["https://github.com/urllib3/urllib3/security/advisories/GHSA-g4mx-q9vg-27p4"],
    }),
    ("sqlalchemy", "1.4.46", {
        "cve_id": "CVE-2023-28720",
        "cvss_score": 7.5,
        "severity": Severity.HIGH,
        "description": "SQLAlchemy < 1.4.46 allows SQL injection via the order_by parameter "
                       "when using certain ORM query patterns.",
        "fixed_version": "1.4.46",
        "references": ["https://nvd.nist.gov/vuln/detail/CVE-2023-28720"],
    }),
    ("paramiko", "2.10.1", {
        "cve_id": "CVE-2022-24302",
        "cvss_score": 5.9,
        "severity": Severity.MEDIUM,
        "description": "Paramiko before 2.10.1 contains a potential timing attack on "
                       "HMAC comparison in the transport layer.",
        "fixed_version": "2.10.1",
        "references": ["https://nvd.nist.gov/vuln/detail/CVE-2022-24302"],
    }),
    ("lxml", "4.9.1", {
        "cve_id": "CVE-2022-2309",
        "cvss_score": 7.5,
        "severity": Severity.HIGH,
        "description": "lxml < 4.9.1 is vulnerable to NULL pointer dereference in the "
                       "XSLT parser which can cause a DoS.",
        "fixed_version": "4.9.1",
        "references": ["https://nvd.nist.gov/vuln/detail/CVE-2022-2309"],
    }),
    # ── Node.js / npm ────────────────────────────────────────────────────────
    ("express", "4.18.3", {
        "cve_id": "CVE-2024-29041",
        "cvss_score": 6.1,
        "severity": Severity.MEDIUM,
        "description": "Express.js < 4.18.3 allows open redirect via malformed URLs.",
        "fixed_version": "4.18.3",
        "references": ["https://nvd.nist.gov/vuln/detail/CVE-2024-29041"],
    }),
    ("axios", "1.6.0", {
        "cve_id": "CVE-2023-45857",
        "cvss_score": 6.5,
        "severity": Severity.MEDIUM,
        "description": "Axios before 1.6.0 leaks confidential XSRF-TOKEN cookies to "
                       "third-party origins due to improper header handling.",
        "fixed_version": "1.6.0",
        "references": ["https://nvd.nist.gov/vuln/detail/CVE-2023-45857"],
    }),
    ("lodash", "4.17.21", {
        "cve_id": "CVE-2021-23337",
        "cvss_score": 7.2,
        "severity": Severity.HIGH,
        "description": "lodash < 4.17.21 allows command injection via the template function "
                       "when processing untrusted template strings.",
        "fixed_version": "4.17.21",
        "references": ["https://nvd.nist.gov/vuln/detail/CVE-2021-23337"],
    }),
    # ── Java ─────────────────────────────────────────────────────────────────
    ("log4j", "2.17.1", {
        "cve_id": "CVE-2021-44228",
        "cvss_score": 10.0,
        "severity": Severity.CRITICAL,
        "description": "Apache Log4j2 JNDI lookup feature allows remote code execution "
                       "(Log4Shell). Widely exploited in the wild.",
        "fixed_version": "2.17.1",
        "references": ["https://nvd.nist.gov/vuln/detail/CVE-2021-44228"],
    }),
    ("spring-core", "5.3.18", {
        "cve_id": "CVE-2022-22965",
        "cvss_score": 9.8,
        "severity": Severity.CRITICAL,
        "description": "Spring Framework RCE via Data Binding (Spring4Shell). "
                       "Affects Spring MVC / Spring WebFlux running on JDK 9+.",
        "fixed_version": "5.3.18",
        "references": ["https://nvd.nist.gov/vuln/detail/CVE-2022-22965"],
    }),
]


# ---------------------------------------------------------------------------
# Version Comparison Helper
# ---------------------------------------------------------------------------

def _is_version_affected(installed: str, max_fixed_excl: str) -> bool:
    """Return True if `installed` version is strictly less than `max_fixed_excl`."""
    try:
        return Version(installed) < Version(max_fixed_excl)
    except (InvalidVersion, TypeError):
        return True   # best-effort: treat as affected when version cannot be parsed


# ---------------------------------------------------------------------------
# Agent Entry Point
# ---------------------------------------------------------------------------

class CVEAgent:
    """
    Dependency & CVE Risk Analysis Agent.

    Scans a list of dependencies against the built-in CVE database and
    returns structured CVE findings for any vulnerable versions detected.
    """

    name: str = "CVEAgent"
    version: str = "1.0.0"

    def run(self, dependencies: List[Dependency]) -> List[CVEFinding]:
        """Scan all dependencies and return CVE findings."""
        findings: List[CVEFinding] = []
        for dep in dependencies:
            findings.extend(self._find_cves(dep.name, dep.version))
        return findings

    def run_as_dict(self, dependencies: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        """Convenience method for plain-dict input/output."""
        deps = [Dependency(**d) for d in dependencies]
        return [f.model_dump() for f in self.run(deps)]

    def _find_cves(self, package_name: str, installed_version: str) -> List[CVEFinding]:
        """Match a single dependency against the CVE database."""
        results: List[CVEFinding] = []
        for db_package, max_fixed_excl, details in _CVE_DATABASE:
            if db_package.lower() != package_name.lower():
                continue
            if _is_version_affected(installed_version, max_fixed_excl):
                results.append(CVEFinding(
                    finding_id=f"CVE-{uuid.uuid4().hex[:8].upper()}",
                    dependency_name=package_name,
                    dependency_version=installed_version,
                    cve_id=details["cve_id"],
                    cvss_score=details["cvss_score"],
                    severity=details["severity"],
                    description=details["description"],
                    affected_versions=f"< {max_fixed_excl}",
                    fixed_version=details.get("fixed_version"),
                    references=details.get("references", []),
                ))
        return results
