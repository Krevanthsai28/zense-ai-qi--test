from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field


class SourceType(str, Enum):
    JIRA = "jira"
    ZEPHYR = "zephyr"
    AZURE_DEVOPS = "azure_devops"
    GITHUB = "github"
    CUSTOM = "custom"


class ArtifactType(str, Enum):
    WEB_APP = "web_app"
    MOBILE_APP = "mobile_app"
    API = "api"
    MICROSERVICE = "microservice"
    DATA_PIPELINE = "data_pipeline"
    UNKNOWN = "unknown"


class Severity(str, Enum):
    CRITICAL = "critical"
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"
    INFO = "info"


class SourceInfo(BaseModel):
    model_config = ConfigDict(extra="allow")

    type: SourceType = SourceType.CUSTOM
    project: str = "PROJECT_UNKNOWN"
    issue_token: str = "ISSUE_UNKNOWN"
    external_id: Optional[str] = None


class ArtifactInfo(BaseModel):
    model_config = ConfigDict(extra="allow")

    type: ArtifactType = ArtifactType.UNKNOWN
    name_token: str = "APP_UNKNOWN"
    repo_token: Optional[str] = None
    service_tokens: List[str] = Field(default_factory=list)
    endpoint_tokens: List[str] = Field(default_factory=list)


class StoryInfo(BaseModel):
    model_config = ConfigDict(extra="allow")

    summary_masked: str = ""
    description_masked: str = ""
    acceptance_criteria_masked: List[str] = Field(default_factory=list)
    labels: List[str] = Field(default_factory=list)


class TechContext(BaseModel):
    model_config = ConfigDict(extra="allow")

    languages: List[str] = Field(default_factory=list)
    frameworks: List[str] = Field(default_factory=list)
    infra: List[str] = Field(default_factory=list)
    auth: List[str] = Field(default_factory=list)


class SecurityContext(BaseModel):
    model_config = ConfigDict(extra="allow")

    data_classification: str = "internal"
    compliance_tags: List[str] = Field(default_factory=list)
    internet_exposed: bool = False
    business_criticality: str = "medium"
    deployment_env: str = "unknown"


class SecurityMetadata(BaseModel):
    model_config = ConfigDict(extra="allow")

    schema_version: str = "security_metadata.v1"
    tenant_id: str = "TENANT_DEFAULT"
    source: SourceInfo = Field(default_factory=SourceInfo)
    artifact: ArtifactInfo = Field(default_factory=ArtifactInfo)
    story: StoryInfo = Field(default_factory=StoryInfo)
    tech_context: TechContext = Field(default_factory=TechContext)
    security_context: SecurityContext = Field(default_factory=SecurityContext)
    mask_report: Dict[str, Any] = Field(default_factory=dict)
    raw_trace: Dict[str, Any] = Field(default_factory=dict)


class Finding(BaseModel):
    model_config = ConfigDict(extra="allow")

    finding_id: str
    agent_id: str
    title: str
    description: str
    severity: Severity
    confidence: float = Field(ge=0.0, le=1.0)
    category: str
    asset_token: Optional[str] = None
    endpoint_token: Optional[str] = None
    cwe_ids: List[str] = Field(default_factory=list)
    cve_ids: List[str] = Field(default_factory=list)
    standards_mapping: List[str] = Field(default_factory=list)
    evidence_refs: List[str] = Field(default_factory=list)
    remediation: str = ""
    needs_human_review: bool = False


class AgentExecutionRequest(BaseModel):
    agent_id: str
    run_id: str
    metadata: SecurityMetadata
    policy_context: Dict[str, Any] = Field(default_factory=dict)


class AgentExecutionResult(BaseModel):
    agent_id: str
    run_id: str
    started_at: datetime
    finished_at: datetime
    status: str = "completed"
    attempts: int = 1
    error: str = ""
    findings: List[Finding] = Field(default_factory=list)
    outputs: Dict[str, Any] = Field(default_factory=dict)
    prompt_used: str = ""


class RoutePlan(BaseModel):
    run_id: str
    selected_agents: List[str] = Field(default_factory=list)
    dependencies: Dict[str, List[str]] = Field(default_factory=dict)
    sla_target_hours: int = 24
    review_gates: List[str] = Field(default_factory=list)


class CorrelatedRisk(BaseModel):
    severity: Severity
    score: float
    rationale: List[str] = Field(default_factory=list)


class PipelineReport(BaseModel):
    run_id: str
    metadata: SecurityMetadata
    route_plan: RoutePlan
    agent_results: List[AgentExecutionResult]
    total_findings: int
    findings_by_severity: Dict[str, int]
    correlated_risk: CorrelatedRisk
    remediation_backlog: List[Dict[str, Any]]
    content_source_mode: str = "deterministic"
    llm_provider: str = "none"
    llm_model: str = ""
    started_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    finished_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    duration_seconds: float = 0.0
    run_status: str = "success"
    failed_agents: List[str] = Field(default_factory=list)
    execution_events: List[Dict[str, Any]] = Field(default_factory=list)
    generated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


SEVERITY_SCORES: Dict[Severity, int] = {
    Severity.CRITICAL: 100,
    Severity.HIGH: 75,
    Severity.MEDIUM: 45,
    Severity.LOW: 20,
    Severity.INFO: 5,
}
