"""
ZenseAI.QI Knowledge Service - Pydantic Schemas

Request and response models for API validation.
"""

from datetime import datetime
from typing import Optional, List, Dict, Any
from uuid import UUID
from enum import Enum

from pydantic import BaseModel, Field, ConfigDict


# ── Enums (matching DB enums) ──────────────────────────────────────

class AgentSourceEnum(str, Enum):
    DEEPSPECI = "deepspeci"
    CASEGENI = "casegeni"
    SECURE_XI = "secure_xi"
    GAME_XI = "game_xi"
    PERF_XI = "perf_xi"
    ACCESSIBILITY = "accessibility"
    AUTOPLAYPILOT = "autoplaypilot"
    MANUAL = "manual"


class ContentTypeEnum(str, Enum):
    REQUIREMENT = "requirement"
    USER_STORY = "user_story"
    ACCEPTANCE_CRITERIA = "acceptance_criteria"
    FEATURE = "feature"
    TEST_CASE = "test_case"
    TEST_SCENARIO = "test_scenario"
    TEST_DATA = "test_data"
    SECURITY_FINDING = "security_finding"
    VULNERABILITY = "vulnerability"
    REMEDIATION = "remediation"
    PERFORMANCE_BASELINE = "performance_baseline"
    LOAD_PROFILE = "load_profile"
    ACCESSIBILITY_ISSUE = "accessibility_issue"
    GAME_SCENARIO = "game_scenario"
    EDGE_CASE = "edge_case"
    DOMAIN_KNOWLEDGE = "domain_knowledge"
    STANDARD = "standard"
    TEMPLATE = "template"
    DOCUMENTATION = "documentation"
    # ── Payments domain ──────────────────────────────────────────────
    PAYMENT_FLOW = "payment_flow"
    MANDATE_FLOW = "mandate_flow"
    CLEARING_SETTLEMENT_FLOW = "clearing_settlement_flow"
    EXCEPTION_FLOW = "exception_flow"
    OTHER = "other"


class ConnectorTypeEnum(str, Enum):
    JIRA = "jira"
    CONFLUENCE = "confluence"
    GITHUB = "github"
    AZURE_SEARCH = "azure_search"
    FILE_UPLOAD = "file_upload"
    URL_CRAWL = "url_crawl"
    AGENT_OUTPUT = "agent_output"


class RelationshipTypeEnum(str, Enum):
    DERIVES_FROM = "derives_from"
    TESTS = "tests"
    SECURES = "secures"
    CONFLICTS_WITH = "conflicts_with"
    DUPLICATES = "duplicates"
    REFERENCES = "references"
    MITIGATES = "mitigates"
    PARENT_OF = "parent_of"
    CHILD_OF = "child_of"


class SyncStatusEnum(str, Enum):
    IDLE = "idle"
    SYNCING = "syncing"
    SUCCESS = "success"
    PARTIAL = "partial"
    FAILED = "failed"


class SearchModeEnum(str, Enum):
    VECTOR = "vector"
    KEYWORD = "keyword"
    HYBRID = "hybrid"


class EmbeddingProviderEnum(str, Enum):
    """Supported embedding providers."""
    AZURE = "azure"
    GOOGLE = "google"
    OLLAMA = "ollama"


# ── Integration Configuration ──────────────────────────────────────

class IntegrationConfig(BaseModel):
    """
    Per-request integration configuration.
    
    Allows frontend to override default embedding provider settings
    via Integrations page settings.
    """
    # Provider selection
    embedding_provider: Optional[EmbeddingProviderEnum] = Field(
        None, 
        description="Override embedding provider (azure, google, ollama)"
    )
    
    # Azure settings
    azure_endpoint: Optional[str] = Field(None, description="Azure OpenAI endpoint")
    azure_api_key: Optional[str] = Field(None, description="Azure API key")
    azure_model: Optional[str] = Field(None, description="Azure embedding model deployment")
    
    # Google settings  
    google_api_key: Optional[str] = Field(None, description="Google API key")
    google_model: Optional[str] = Field(None, description="Google embedding model")
    
    # Ollama settings
    ollama_host: Optional[str] = Field(None, description="Ollama server URL")
    ollama_model: Optional[str] = Field(None, description="Ollama embedding model")


# ── Base Schemas ───────────────────────────────────────────────────

class HealthResponse(BaseModel):
    """Health check response."""
    status: str = "healthy"
    service: str = "ZenseAI Knowledge Service"
    version: str = "1.0.0"
    database: str = "connected"
    timestamp: datetime = Field(default_factory=datetime.utcnow)


class PaginationParams(BaseModel):
    """Pagination parameters."""
    skip: int = Field(default=0, ge=0)
    limit: int = Field(default=10, ge=1, le=100)


# ── Knowledge Item Schemas ─────────────────────────────────────────

class KnowledgeItemBase(BaseModel):
    """Base schema for knowledge items."""
    title: str = Field(..., min_length=1, max_length=1000)
    content: str = Field(..., min_length=1)
    content_type: ContentTypeEnum = ContentTypeEnum.OTHER
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)


class KnowledgeItemCreate(KnowledgeItemBase):
    """Schema for creating a knowledge item."""
    pass


class KnowledgeItemResponse(KnowledgeItemBase):
    """Schema for knowledge item response."""
    model_config = ConfigDict(from_attributes=True)
    
    id: UUID
    project_id: Optional[UUID] = None
    data_source_id: Optional[UUID] = None
    agent_source: AgentSourceEnum
    content_hash: Optional[str] = None
    version: int = 1
    created_at: datetime
    updated_at: datetime


class KnowledgeItemBrief(BaseModel):
    """Brief schema for knowledge item (for lists)."""
    model_config = ConfigDict(from_attributes=True)
    
    id: UUID
    title: str
    content_type: ContentTypeEnum
    agent_source: AgentSourceEnum
    external_id: Optional[str] = None
    created_at: datetime


# ── Ingest Schemas ─────────────────────────────────────────────────

class IngestItem(BaseModel):
    """Single item to ingest."""
    title: str = Field(..., min_length=1, max_length=1000)
    content: str = Field(..., min_length=1)
    content_type: ContentTypeEnum = ContentTypeEnum.OTHER
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)


class RelationshipCreate(BaseModel):
    """Relationship to create during ingestion."""
    source_id: str  # External ID or title of source item
    target_id: str  # External ID or title of target item
    relationship_type: RelationshipTypeEnum
    confidence_score: float = Field(default=1.0, ge=0.0, le=1.0)


class IngestRequest(BaseModel):
    """Request to ingest content into knowledge base."""
    project_id: str = Field(..., description="Project external ID")
    agent_source: AgentSourceEnum = Field(..., description="Source agent")
    items: List[IngestItem] = Field(..., min_length=1)
    relationships: List[RelationshipCreate] = Field(default_factory=list)
    create_project_if_missing: bool = Field(default=True)
    
    # Integration config (optional per-request override)
    integration: Optional[IntegrationConfig] = Field(
        None, 
        description="Override embedding provider settings for this request"
    )


class IngestResponse(BaseModel):
    """Response from ingest operation."""
    success: bool
    project_id: str
    items_ingested: int
    items_updated: int = 0
    items_skipped: int = 0
    relationships_created: int = 0
    errors: List[str] = Field(default_factory=list)


# ── Retrieve Schemas ───────────────────────────────────────────────

class RetrieveFilters(BaseModel):
    """Filters for retrieve operation."""
    agent_source: Optional[List[AgentSourceEnum]] = None
    content_type: Optional[List[ContentTypeEnum]] = None
    external_id: Optional[str] = None
    data_source_ids: Optional[List[str]] = None
    min_score: float = Field(default=0.1, ge=0.0, le=1.0)  # Default 0.1 for semantic similarity (cosine distance normalized: higher = more similar)


class RetrieveRequest(BaseModel):
    """Request to retrieve relevant content."""
    project_id: str = Field(..., description="Project external ID")
    query: str = Field(..., min_length=1, description="Search query")
    filters: RetrieveFilters = Field(default_factory=RetrieveFilters)
    limit: int = Field(default=10, ge=1, le=100)
    include_global: bool = Field(default=True, description="Include global knowledge")
    integration: Optional[IntegrationConfig] = Field(None, description="Embedding config override")


class RetrieveItem(BaseModel):
    """Item returned from retrieve operation."""
    model_config = ConfigDict(from_attributes=True)
    
    id: UUID
    title: str
    content: str
    content_type: ContentTypeEnum
    agent_source: AgentSourceEnum
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    similarity_score: Optional[float] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)


class RetrieveResponse(BaseModel):
    """Response from retrieve operation."""
    success: bool
    query: str
    project_id: str
    items: List[RetrieveItem]
    total_count: int


# ── Search Schemas ─────────────────────────────────────────────────

class SearchRequest(BaseModel):
    """Request for hybrid search."""
    project_id: Optional[str] = Field(None, description="Project external ID (optional)")
    query: str = Field(..., min_length=1)
    search_mode: SearchModeEnum = Field(default=SearchModeEnum.HYBRID)
    filters: RetrieveFilters = Field(default_factory=RetrieveFilters)
    limit: int = Field(default=10, ge=1, le=100)
    
    # Integration config (optional per-request override)
    integration: Optional[IntegrationConfig] = Field(
        None, 
        description="Override embedding provider settings for this request"
    )


class SearchResponse(BaseModel):
    """Response from search operation."""
    success: bool
    query: str
    search_mode: SearchModeEnum
    items: List[RetrieveItem]
    total_count: int


# ── Feedback Schemas ───────────────────────────────────────────────

class FeedbackRequest(BaseModel):
    """Submit feedback on a retrieved KB item."""
    item_id: str
    project_id: str
    query: str
    is_positive: bool
    agent_source: Optional[AgentSourceEnum] = None


class FeedbackStatsItem(BaseModel):
    """Aggregated feedback stats for a single KB item."""
    item_id: str
    thumbs_up: int = 0
    thumbs_down: int = 0
    net_score: int = 0  # thumbs_up - thumbs_down


class FeedbackStatsResponse(BaseModel):
    """Aggregated feedback stats for multiple items."""
    project_id: str
    items: List[FeedbackStatsItem]
    total_feedback: int


# ── Project Schemas ────────────────────────────────────────────────

class ProjectCreate(BaseModel):
    """Schema for creating a project."""
    external_id: str = Field(..., min_length=1, max_length=255)
    name: str = Field(..., min_length=1, max_length=500)
    description: Optional[str] = None
    domain: Optional[str] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)


class ProjectResponse(BaseModel):
    """Schema for project response."""
    model_config = ConfigDict(from_attributes=True)
    
    id: UUID
    external_id: str
    name: str
    description: Optional[str] = None
    domain: Optional[str] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)
    created_at: datetime
    updated_at: datetime


class ProjectStats(BaseModel):
    """Statistics for a project."""
    project_id: str
    total_items: int
    items_by_agent: Dict[str, int]
    items_by_type: Dict[str, int]
    data_sources: int
    last_updated: Optional[datetime] = None


# ── Data Source Schemas ────────────────────────────────────────────

class DataSourceCreate(BaseModel):
    """Schema for creating a data source."""
    project_id: str
    name: str = Field(..., min_length=1, max_length=500)
    connector_type: ConnectorTypeEnum
    connection_config: Dict[str, Any] = Field(default_factory=dict)
    sync_config: Dict[str, Any] = Field(default_factory=dict)


class DataSourceResponse(BaseModel):
    """Schema for data source response."""
    model_config = ConfigDict(from_attributes=True)
    
    id: UUID
    project_id: Optional[UUID] = None
    name: str
    connector_type: ConnectorTypeEnum
    is_active: bool
    last_sync_at: Optional[datetime] = None
    sync_status: SyncStatusEnum
    created_at: datetime


class DataSourceTestRequest(BaseModel):
    """Request to test a data source connection."""
    connector_type: ConnectorTypeEnum
    connection_config: Dict[str, Any]


class DataSourceTestResponse(BaseModel):
    """Response from connection test."""
    success: bool
    message: str
    sample_items: List[Dict[str, Any]] = Field(default_factory=list)


# ── Relationship Schemas ───────────────────────────────────────────

class RelationshipResponse(BaseModel):
    """Schema for relationship response."""
    model_config = ConfigDict(from_attributes=True)
    
    id: UUID
    source_item_id: UUID
    target_item_id: UUID
    relationship_type: RelationshipTypeEnum
    confidence_score: float
    created_at: datetime


class RelatedItemsResponse(BaseModel):
    """Response for related items query."""
    item_id: UUID
    related: List[Dict[str, Any]]  # Includes item info + relationship type
    total_count: int
