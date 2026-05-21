"""
security_framework/v2_integration/models.py
--------------------------------------------
Pydantic data models for Security_V2.0 request/response structures.

Ported verbatim from Security_V2.0/models/schemas.py — only the module
path has changed so that it lives inside the SecureXi package tree.
"""

from __future__ import annotations

from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


# ---------------------------------------------------------------------------
# Enumerations
# ---------------------------------------------------------------------------

class Severity(str, Enum):
    CRITICAL = "CRITICAL"
    HIGH = "HIGH"
    MEDIUM = "MEDIUM"
    LOW = "LOW"
    INFO = "INFO"

    def __str__(self) -> str:
        return self.value


class GateStatus(str, Enum):
    PASS = "PASS"
    FAIL = "FAIL"


# ---------------------------------------------------------------------------
# Input Models
# ---------------------------------------------------------------------------

class APIEndpoint(BaseModel):
    method: str = Field(..., description="HTTP method: GET, POST, PUT, DELETE, etc.")
    path: str = Field(..., description="API path, e.g. /api/v1/users/{id}")
    auth_required: bool = Field(default=True, description="Whether the endpoint requires authentication")
    parameters: Optional[List[str]] = Field(default_factory=list, description="List of parameter names")
    description: Optional[str] = Field(default="", description="Short description of the endpoint")


class Dependency(BaseModel):
    name: str = Field(..., description="Package/library name")
    version: str = Field(..., description="Installed version, e.g. 1.2.3")
    ecosystem: Optional[str] = Field(default="pip", description="Package ecosystem: pip, npm, maven, etc.")


class ScanRequest(BaseModel):
    application_name: str = Field(..., description="Name of the application under test")
    api_inventory: List[APIEndpoint] = Field(..., description="List of API endpoints to test")
    dependencies: List[Dependency] = Field(..., description="List of application dependencies")


# ---------------------------------------------------------------------------
# Finding Models
# ---------------------------------------------------------------------------

class FuzzingFinding(BaseModel):
    finding_id: str
    endpoint: str
    method: str
    vulnerability_type: str
    owasp_category: str
    severity: Severity
    evidence: str
    description: str
    cwe_id: Optional[str] = None


class CVEFinding(BaseModel):
    finding_id: str
    dependency_name: str
    dependency_version: str
    cve_id: str
    cvss_score: float
    severity: Severity
    description: str
    affected_versions: str
    fixed_version: Optional[str] = None
    references: Optional[List[str]] = Field(default_factory=list)


class LLMReasoning(BaseModel):
    why_it_matters: str
    attacker_perspective: str
    business_risk: str
    recommended_fix: str
    confidence: str = "HIGH"


class EnrichedFinding(BaseModel):
    finding_id: str
    source: str                         # "fuzzing" | "cve"
    severity: Severity
    title: str
    owasp_category: str
    raw_finding: Dict[str, Any]
    llm_reasoning: LLMReasoning
    remediation: str
    priority_score: float


# ---------------------------------------------------------------------------
# Dashboard / Gate Models
# ---------------------------------------------------------------------------

class SecurityGate(BaseModel):
    status: GateStatus
    exit_code: int                      # 0 = PASS, 1 = FAIL
    reason: str
    critical_count: int
    high_count: int
    medium_count: int
    low_count: int
    info_count: int


class ScanSummary(BaseModel):
    total_findings: int
    by_severity: Dict[str, int]
    by_owasp_category: Dict[str, int]
    top_risks: List[str]


class ScanResponse(BaseModel):
    application_name: str
    scan_timestamp: str
    findings: List[EnrichedFinding]
    owasp_mapping: Dict[str, List[str]]
    summary: ScanSummary
    cicd_gate: SecurityGate
    exit_code: int
