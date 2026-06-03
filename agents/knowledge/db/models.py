"""
ZenseAI.QI Knowledge Service - SQLAlchemy ORM Models

Database models for all knowledge base entities.
"""

import uuid
from datetime import datetime
from typing import Optional, List

from sqlalchemy import (
    Column, String, Text, Integer, Float, Boolean, 
    DateTime, ForeignKey, Enum, Index, text
)
from sqlalchemy.dialects.postgresql import UUID, JSONB, TSVECTOR
from sqlalchemy.orm import relationship, Mapped, mapped_column
from pgvector.sqlalchemy import Vector

from db.database import Base


# ── Enum Definitions ───────────────────────────────────────────────

import enum

class AgentSource(str, enum.Enum):
    DEEPSPECI = "deepspeci"
    CASEGENI = "casegeni"
    SECURE_XI = "secure_xi"
    GAME_XI = "game_xi"
    PERF_XI = "perf_xi"
    ACCESSIBILITY = "accessibility"
    AUTOPLAYPILOT = "autoplaypilot"
    MANUAL = "manual"


class ContentType(str, enum.Enum):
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
    OTHER = "other"


class ConnectorType(str, enum.Enum):
    JIRA = "jira"
    CONFLUENCE = "confluence"
    GITHUB = "github"
    AZURE_SEARCH = "azure_search"
    FILE_UPLOAD = "file_upload"
    URL_CRAWL = "url_crawl"
    AGENT_OUTPUT = "agent_output"


class RelationshipType(str, enum.Enum):
    DERIVES_FROM = "derives_from"
    TESTS = "tests"
    SECURES = "secures"
    CONFLICTS_WITH = "conflicts_with"
    DUPLICATES = "duplicates"
    REFERENCES = "references"
    MITIGATES = "mitigates"
    PARENT_OF = "parent_of"
    CHILD_OF = "child_of"


class SyncStatus(str, enum.Enum):
    IDLE = "idle"
    SYNCING = "syncing"
    SUCCESS = "success"
    PARTIAL = "partial"
    FAILED = "failed"


class InsightType(str, enum.Enum):
    REQUIREMENT_GAP = "requirement_gap"
    COVERAGE_GAP = "coverage_gap"
    SECURITY_VULNERABILITY = "security_vulnerability"
    PERFORMANCE_BOTTLENECK = "performance_bottleneck"
    ACCESSIBILITY_VIOLATION = "accessibility_violation"
    DUPLICATE_DETECTION = "duplicate_detection"
    COMPLIANCE_ISSUE = "compliance_issue"
    RECOMMENDATION = "recommendation"


class Severity(str, enum.Enum):
    CRITICAL = "critical"
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"
    INFO = "info"


# ── ORM Models ─────────────────────────────────────────────────────

class Project(Base):
    """Project entity - top-level container for knowledge."""
    __tablename__ = "projects"
    
    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    external_id: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(500), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text)
    domain: Mapped[Optional[str]] = mapped_column(String(255))
    metadata_: Mapped[dict] = mapped_column("metadata", JSONB, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow)
    
    # Relationships
    data_sources: Mapped[List["DataSource"]] = relationship(back_populates="project", cascade="all, delete-orphan")
    knowledge_items: Mapped[List["KnowledgeItem"]] = relationship(back_populates="project", cascade="all, delete-orphan")
    pipeline_runs: Mapped[List["PipelineRun"]] = relationship(back_populates="project", cascade="all, delete-orphan")
    insights: Mapped[List["SpecializedInsight"]] = relationship(back_populates="project", cascade="all, delete-orphan")


class DataSource(Base):
    """Data source configuration for external systems."""
    __tablename__ = "data_sources"
    
    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE")
    )
    name: Mapped[str] = mapped_column(String(500), nullable=False)
    connector_type: Mapped[ConnectorType] = mapped_column(
        Enum(ConnectorType, name="connector_type", create_type=False, values_callable=lambda x: [e.value for e in x])
    )
    connection_config: Mapped[dict] = mapped_column(JSONB, default=dict)
    sync_config: Mapped[dict] = mapped_column(JSONB, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_sync_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    sync_status: Mapped[SyncStatus] = mapped_column(
        Enum(SyncStatus, name="sync_status", create_type=False, values_callable=lambda x: [e.value for e in x]), default=SyncStatus.IDLE
    )
    sync_cursor: Mapped[dict] = mapped_column(JSONB, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow)
    
    # Relationships
    project: Mapped[Optional["Project"]] = relationship(back_populates="data_sources")
    knowledge_items: Mapped[List["KnowledgeItem"]] = relationship(back_populates="data_source")
    sync_history: Mapped[List["SyncHistory"]] = relationship(back_populates="data_source", cascade="all, delete-orphan")


class KnowledgeItem(Base):
    """Main knowledge content entity."""
    __tablename__ = "knowledge_items"
    
    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE")
    )
    data_source_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("data_sources.id", ondelete="SET NULL")
    )
    agent_source: Mapped[AgentSource] = mapped_column(
        Enum(AgentSource, name="agent_source", create_type=False, values_callable=lambda x: [e.value for e in x])
    )
    content_type: Mapped[ContentType] = mapped_column(
        Enum(ContentType, name="content_type", create_type=False, values_callable=lambda x: [e.value for e in x])
    )
    title: Mapped[str] = mapped_column(String(1000), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[Optional[str]] = mapped_column(String(64))
    embedding = mapped_column(Vector(3072))  # Google Gemini embedding-001 uses 3072 dimensions
    external_id: Mapped[Optional[str]] = mapped_column(String(500))
    external_url: Mapped[Optional[str]] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, default=1)
    metadata_: Mapped[dict] = mapped_column("metadata", JSONB, default=dict)
    tsv = mapped_column(TSVECTOR)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow)
    last_synced_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    
    # Relationships
    project: Mapped[Optional["Project"]] = relationship(back_populates="knowledge_items")
    data_source: Mapped[Optional["DataSource"]] = relationship(back_populates="knowledge_items")
    
    # Self-referential relationships for knowledge graph
    source_relationships: Mapped[List["KnowledgeRelationship"]] = relationship(
        "KnowledgeRelationship",
        foreign_keys="KnowledgeRelationship.source_item_id",
        back_populates="source_item",
        cascade="all, delete-orphan"
    )
    target_relationships: Mapped[List["KnowledgeRelationship"]] = relationship(
        "KnowledgeRelationship",
        foreign_keys="KnowledgeRelationship.target_item_id",
        back_populates="target_item",
        cascade="all, delete-orphan"
    )


class KnowledgeRelationship(Base):
    """Relationships between knowledge items."""
    __tablename__ = "knowledge_relationships"
    
    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    source_item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("knowledge_items.id", ondelete="CASCADE")
    )
    target_item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("knowledge_items.id", ondelete="CASCADE")
    )
    relationship_type: Mapped[RelationshipType] = mapped_column(
        Enum(RelationshipType, name="relationship_type", create_type=False, values_callable=lambda x: [e.value for e in x])
    )
    confidence_score: Mapped[float] = mapped_column(Float, default=1.0)
    metadata_: Mapped[dict] = mapped_column("metadata", JSONB, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    
    # Relationships
    source_item: Mapped["KnowledgeItem"] = relationship(
        "KnowledgeItem", foreign_keys=[source_item_id], back_populates="source_relationships"
    )
    target_item: Mapped["KnowledgeItem"] = relationship(
        "KnowledgeItem", foreign_keys=[target_item_id], back_populates="target_relationships"
    )


class SyncHistory(Base):
    """Sync operation history for data sources."""
    __tablename__ = "sync_history"
    
    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    data_source_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("data_sources.id", ondelete="CASCADE")
    )
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    status: Mapped[SyncStatus] = mapped_column(
        Enum(SyncStatus, name="sync_status", create_type=False, values_callable=lambda x: [e.value for e in x])
    )
    items_synced: Mapped[int] = mapped_column(Integer, default=0)
    items_added: Mapped[int] = mapped_column(Integer, default=0)
    items_updated: Mapped[int] = mapped_column(Integer, default=0)
    items_deleted: Mapped[int] = mapped_column(Integer, default=0)
    error_message: Mapped[Optional[str]] = mapped_column(Text)
    sync_cursor: Mapped[dict] = mapped_column(JSONB, default=dict)
    
    # Relationships
    data_source: Mapped["DataSource"] = relationship(back_populates="sync_history")


class PipelineRun(Base):
    """Pipeline execution history."""
    __tablename__ = "pipeline_runs"
    
    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE")
    )
    pipeline_config: Mapped[dict] = mapped_column(JSONB, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(50), default="running")
    agent_outputs: Mapped[dict] = mapped_column(JSONB, default=dict)
    metadata_: Mapped[dict] = mapped_column("metadata", JSONB, default=dict)
    
    # Relationships
    project: Mapped["Project"] = relationship(back_populates="pipeline_runs")


class LLMConfiguration(Base):
    """LLM provider configurations shared across all agents.
    
    Stores API keys, endpoints, and model settings from the
    frontend Integrations page so all services can access them.
    """
    __tablename__ = "llm_configurations"
    
    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    provider_id: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    provider_name: Mapped[str] = mapped_column(String(255), nullable=False)
    api_key: Mapped[str] = mapped_column(Text, nullable=False)
    endpoint: Mapped[Optional[str]] = mapped_column(Text)
    default_model: Mapped[Optional[str]] = mapped_column(String(255))
    available_models: Mapped[list] = mapped_column(JSONB, default=list)
    extra_config: Mapped[dict] = mapped_column(JSONB, default=dict)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow)


class SpecializedInsight(Base):
    """AI-generated insights and recommendations."""
    __tablename__ = "specialized_insights"
    
    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE")
    )
    agent_source: Mapped[Optional[AgentSource]] = mapped_column(
        Enum(AgentSource, name="agent_source", create_type=False, values_callable=lambda x: [e.value for e in x])
    )
    insight_type: Mapped[InsightType] = mapped_column(
        Enum(InsightType, name="insight_type", create_type=False, values_callable=lambda x: [e.value for e in x])
    )
    severity: Mapped[Severity] = mapped_column(
        Enum(Severity, name="severity", create_type=False, values_callable=lambda x: [e.value for e in x]), default=Severity.INFO
    )
    title: Mapped[str] = mapped_column(String(1000), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text)
    related_items: Mapped[list] = mapped_column(JSONB, default=list)
    recommendation: Mapped[Optional[str]] = mapped_column(Text)
    is_resolved: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    
    # Relationships
    project: Mapped["Project"] = relationship(back_populates="insights")


class RAGFeedback(Base):
    """User feedback on RAG-retrieved knowledge items.
    
    Tracks thumbs-up/down on search results to improve relevance.
    Aggregated scores are used to boost/penalize items in hybrid search.
    """
    __tablename__ = "rag_feedback"
    
    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("knowledge_items.id", ondelete="CASCADE"),
        nullable=False,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
    )
    query: Mapped[str] = mapped_column(Text, nullable=False)
    is_positive: Mapped[bool] = mapped_column(Boolean, nullable=False)
    agent_source: Mapped[Optional[AgentSource]] = mapped_column(
        Enum(AgentSource, name="agent_source", create_type=False, values_callable=lambda x: [e.value for e in x]),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    
    # Relationships
    item: Mapped["KnowledgeItem"] = relationship("KnowledgeItem")
    project: Mapped["Project"] = relationship("Project")


# ── PromptHub Models ───────────────────────────────────────────────

class PromptRating(Base):
    """User ratings for prompts (1-5 stars)."""
    __tablename__ = "prompt_ratings"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    prompt_id: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    user_id: Mapped[str] = mapped_column(String(255), nullable=False, default="anonymous")
    rating: Mapped[int] = mapped_column(Integer, nullable=False)  # 1-5
    comment: Mapped[Optional[str]] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)

    __table_args__ = (
        Index("ix_prompt_ratings_prompt_user", "prompt_id", "user_id", unique=True),
    )


class PromptUsageLog(Base):
    """Track prompt usage (copy/download events)."""
    __tablename__ = "prompt_usage_logs"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    prompt_id: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    action: Mapped[str] = mapped_column(String(50), nullable=False)  # copy, download_md, download_txt, download_json
    user_id: Mapped[str] = mapped_column(String(255), nullable=False, default="anonymous")
    variables: Mapped[dict] = mapped_column(JSONB, default=dict)  # variable values used
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)


class CommunityPrompt(Base):
    """User-contributed custom prompts."""
    __tablename__ = "community_prompts"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(100), nullable=False)
    tags: Mapped[list] = mapped_column(JSONB, default=list)
    variables: Mapped[list] = mapped_column(JSONB, default=list)
    template: Mapped[str] = mapped_column(Text, nullable=False)
    difficulty: Mapped[str] = mapped_column(String(50), default="intermediate")
    model_hint: Mapped[Optional[str]] = mapped_column(String(255))
    author_id: Mapped[str] = mapped_column(String(255), nullable=False, default="anonymous")
    author_name: Mapped[str] = mapped_column(String(255), nullable=False, default="Anonymous")
    status: Mapped[str] = mapped_column(String(50), nullable=False, default="pending")  # pending, approved, rejected
    avg_rating: Mapped[float] = mapped_column(Float, default=0.0)
    usage_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow)
