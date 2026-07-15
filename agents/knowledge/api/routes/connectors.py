"""
ZenseAI.QI Knowledge Service - Connector API Routes

API endpoints for managing data source connectors.
"""

import hashlib
import logging
from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel, Field
from pydantic import ConfigDict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from db import (
    get_db,
    DataSource,
    ConnectorType as DBConnectorType,
    Project,
    KnowledgeItem,
    KnowledgeRelationship,
    AgentSource,
    ContentType as DBContentType,
    RelationshipType,
    SyncStatus as DBSyncStatus,
)
from core.embeddings import get_embedding_service, EmbeddingService, set_embedding_config, clear_embedding_config
from core.chunking import ContentChunker
from core.document_llm import normalize_document, describe_visual_content
from core.payments_detector import detect_payments_domain
from core.payments_auditor import get_payments_auditor
from connectors import (
    JiraConnector,
    ConfluenceConnector,
    GitHubConnector,
    AzureSearchConnector,
    FileUploadHandler,
    URLCrawler,
    ConnectorConfig,
    ConnectorType,
)


router = APIRouter(prefix="/connectors", tags=["Connectors"])
logger = logging.getLogger("knowledge.connectors")


def _to_ui_sync_status(raw: Optional[str]) -> Optional[str]:
    """Map DB sync status values to UI-compatible values."""
    if not raw:
        return None
    mapping = {
        "idle": "pending",
        "syncing": "in_progress",
        "success": "completed",
        "failed": "failed",
        "partial": "partial",
    }
    return mapping.get(raw, raw)


def _to_db_sync_status(raw: Optional[str]) -> DBSyncStatus:
    """Map connector runtime statuses to DB sync_status enum."""
    mapping = {
        "pending": DBSyncStatus.IDLE,
        "in_progress": DBSyncStatus.SYNCING,
        "completed": DBSyncStatus.SUCCESS,
        "partial": DBSyncStatus.PARTIAL,
        "failed": DBSyncStatus.FAILED,
    }
    return mapping.get(raw or "", DBSyncStatus.FAILED)


def _read_connector_config(data_source: DataSource) -> Dict[str, Any]:
    """Read connector config from either legacy or current DB field names."""
    legacy = getattr(data_source, "config", None)
    if isinstance(legacy, dict) and legacy:
        return legacy
    modern = getattr(data_source, "connection_config", None)
    if isinstance(modern, dict):
        return modern
    return {}


def _normalize_credentials(creds: Dict[str, Any]) -> Dict[str, Any]:
    normalized = dict(creds or {})

    alias_map = {
        "apiToken": "api_token",
        "baseUrl": "base_url",
        "adminKey": "admin_key",
        "indexName": "index_name",
    }

    for alias, canonical in alias_map.items():
        if canonical not in normalized and alias in normalized:
            normalized[canonical] = normalized[alias]

    return normalized


def _normalize_filters(filters: Dict[str, Any]) -> Dict[str, Any]:
    normalized = dict(filters or {})

    alias_map = {
        "projectKeys": "project_keys",
        "issueTypes": "issue_types",
        "sprintIds": "sprint_ids",
        "includeComments": "include_comments",
        "spaceKeys": "space_keys",
        "pageIds": "page_ids",
        "contentTypes": "content_types",
        "labelFilter": "label_filter",
        "includeIssues": "include_issues",
        "includePrs": "include_prs",
        "includeDocs": "include_docs",
        "includeReadme": "include_readme",
        "issueLabels": "issue_labels",
        "maxDepth": "max_depth",
        "maxPages": "max_pages",
        "followExternal": "follow_external",
        "allowedDomains": "allowed_domains",
        "maxFileSizeMb": "max_file_size_mb",
        "enableOcr": "enable_ocr",
    }

    for alias, canonical in alias_map.items():
        if canonical not in normalized and alias in normalized:
            normalized[canonical] = normalized[alias]

    return normalized


async def _azure_live_document_count(creds: Dict[str, Any]) -> Optional[int]:
    """Query an Azure AI Search index for its live document count.

    Returns None on any error (network, auth, etc.) so the caller can
    fall back to the local items_count.
    """
    endpoint = creds.get("endpoint")
    admin_key = creds.get("admin_key") or creds.get("adminKey")
    index_name = creds.get("index_name") or creds.get("indexName")
    if not endpoint or not admin_key or not index_name:
        return None
    try:
        from azure.core.credentials import AzureKeyCredential
        from azure.search.documents.aio import SearchClient

        client = SearchClient(
            endpoint=endpoint,
            index_name=index_name,
            credential=AzureKeyCredential(admin_key),
        )
        try:
            return int(await client.get_document_count())
        finally:
            await client.close()
    except Exception:
        return None


# ── Request/Response Models ────────────────────────────────────────

class ConnectorCredentials(BaseModel):
    """Connector credentials."""
    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    # Jira/Confluence
    server: Optional[str] = None
    email: Optional[str] = None
    api_token: Optional[str] = Field(default=None, alias="apiToken")
    # GitHub
    token: Optional[str] = None
    base_url: Optional[str] = Field(default=None, alias="baseUrl")
    # Azure AI Search
    endpoint: Optional[str] = None
    admin_key: Optional[str] = Field(default=None, alias="adminKey")
    index_name: Optional[str] = Field(default=None, alias="indexName")
    # Generic
    headers: Optional[Dict[str, str]] = None
    cookies: Optional[Dict[str, str]] = None


class ConnectorFilters(BaseModel):
    """Connector filters."""
    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    # Jira
    project_keys: Optional[List[str]] = Field(default=None, alias="projectKeys")
    issue_types: Optional[List[str]] = Field(default=None, alias="issueTypes")
    sprint_ids: Optional[List[str]] = Field(default=None, alias="sprintIds")
    jql: Optional[str] = None
    include_comments: bool = Field(default=False, alias="includeComments")
    # Confluence
    space_keys: Optional[List[str]] = Field(default=None, alias="spaceKeys")
    page_ids: Optional[List[str]] = Field(default=None, alias="pageIds")
    content_types: Optional[List[str]] = Field(default=None, alias="contentTypes")
    label_filter: Optional[List[str]] = Field(default=None, alias="labelFilter")
    # GitHub
    repos: Optional[List[str]] = None
    include_issues: bool = Field(default=True, alias="includeIssues")
    include_prs: bool = Field(default=True, alias="includePrs")
    include_docs: bool = Field(default=True, alias="includeDocs")
    include_readme: bool = Field(default=True, alias="includeReadme")
    issue_labels: Optional[List[str]] = Field(default=None, alias="issueLabels")
    # URL Crawler
    urls: Optional[List[str]] = None
    max_depth: int = Field(default=1, alias="maxDepth")
    max_pages: int = Field(default=100, alias="maxPages")
    follow_external: bool = Field(default=False, alias="followExternal")
    allowed_domains: Optional[List[str]] = Field(default=None, alias="allowedDomains")
    # File Upload
    max_file_size_mb: int = Field(default=50, alias="maxFileSizeMb")
    enable_ocr: bool = Field(default=False, alias="enableOcr")


def _map_connector_content_type(raw_type: str) -> DBContentType:
    normalized = (raw_type or "").strip().lower()
    mapping = {
        "requirement": DBContentType.REQUIREMENT,
        "epic": DBContentType.REQUIREMENT,
        "feature": DBContentType.REQUIREMENT,
        "user_story": DBContentType.USER_STORY,
        "story": DBContentType.USER_STORY,
        "task": DBContentType.USER_STORY,
        "sub-task": DBContentType.USER_STORY,
        "sub_task": DBContentType.USER_STORY,
        "test_case": DBContentType.TEST_CASE,
        "test": DBContentType.TEST_CASE,
        "test_scenario": DBContentType.TEST_SCENARIO,
        "documentation": DBContentType.DOCUMENTATION,
        "doc": DBContentType.DOCUMENTATION,
        "comment": DBContentType.DOCUMENTATION,
        "bug": DBContentType.OTHER,
        "defect": DBContentType.OTHER,
    }
    return mapping.get(normalized, DBContentType.OTHER)


def _build_relationship_candidates(item: Any, source_item_type: DBContentType) -> List[tuple[str, RelationshipType]]:
    edges: List[tuple[str, RelationshipType]] = []

    parent_id = getattr(item, "parent_id", None)
    if parent_id:
        if source_item_type == DBContentType.TEST_CASE:
            edges.append((str(parent_id), RelationshipType.TESTS))
        else:
            edges.append((str(parent_id), RelationshipType.DERIVES_FROM))

    for child_id in getattr(item, "children_ids", []) or []:
        if child_id:
            edges.append((str(child_id), RelationshipType.PARENT_OF))

    for related_id in getattr(item, "related_ids", []) or []:
        if related_id:
            edges.append((str(related_id), RelationshipType.REFERENCES))

    return edges


class CreateConnectorRequest(BaseModel):
    """Request to create a connector."""
    project_id: str
    connector_type: str  # "jira", "confluence", "github", "azure_search", "url_crawl"
    name: str
    credentials: ConnectorCredentials
    filters: Optional[ConnectorFilters] = None
    sync_schedule: Optional[str] = None  # Cron expression
    enabled: bool = True


class ConnectorResponse(BaseModel):
    """Response for connector operations."""
    id: UUID
    project_id: str
    connector_type: str
    name: str
    enabled: bool
    last_sync: Optional[datetime] = None
    sync_status: Optional[str] = None
    items_count: int = 0
    # Stored configuration. Secret fields are masked (last 4 chars only) so the
    # UI can pre-populate the edit form without leaking raw keys.
    credentials: Dict[str, Any] = Field(default_factory=dict)
    filters: Dict[str, Any] = Field(default_factory=dict)


_SECRET_KEYS = {"api_token", "apitoken", "token", "admin_key", "adminkey", "password", "secret"}


def _mask_credentials(creds: Dict[str, Any]) -> Dict[str, Any]:
    """Mask sensitive credential values; leave non-secret fields intact."""
    out: Dict[str, Any] = {}
    for k, v in (creds or {}).items():
        if k.lower() in _SECRET_KEYS and isinstance(v, str) and v:
            tail = v[-4:] if len(v) > 4 else ""
            out[k] = f"\u2022\u2022\u2022\u2022{tail}"
        else:
            out[k] = v
    return out


def _is_masked_secret_placeholder(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    trimmed = value.strip()
    if not trimmed:
        return False
    return trimmed.startswith("\u2022\u2022\u2022\u2022") or trimmed.startswith("****")


def _sanitize_incoming_credentials(creds: Dict[str, Any]) -> Dict[str, Any]:
    sanitized: Dict[str, Any] = {}
    for key, value in (creds or {}).items():
        key_l = key.lower()
        if key_l in _SECRET_KEYS and _is_masked_secret_placeholder(value):
            continue
        sanitized[key] = value
    return sanitized


def _connector_config_for_response(data_source: "DataSource") -> tuple[Dict[str, Any], Dict[str, Any]]:
    cfg = _read_connector_config(data_source) or {}
    creds = _mask_credentials(cfg.get("credentials") or {})
    filters = cfg.get("filters") or {}
    return creds, filters


class SyncResponse(BaseModel):
    """Response for sync operations."""
    connector_id: UUID
    status: str
    items_synced: int = 0
    items_updated: int = 0
    items_failed: int = 0
    errors: List[str] = []
    started_at: datetime
    completed_at: Optional[datetime] = None


class SyncConnectorRequest(BaseModel):
    """Optional overrides for sync execution."""
    credentials: Optional[ConnectorCredentials] = None


class TestConnectionRequest(BaseModel):
    """Request to test connector connection."""
    connector_type: str
    credentials: ConnectorCredentials


class TestConnectionResponse(BaseModel):
    """Response for connection test."""
    success: bool
    message: str


class CrawlRequest(BaseModel):
    """Request body for ad hoc URL crawling from the connector UI."""
    urls: List[str] = Field(min_length=1)
    max_depth: int = Field(default=1, ge=0, le=5)
    max_pages: int = Field(default=10, ge=1, le=100)
    integration: Optional[Dict[str, Any]] = Field(default=None, description="Embedding integration config (injected by backend)")


class CrawlResponse(BaseModel):
    """Response for URL crawl operations."""
    success: bool
    items_crawled: int = 0
    items_stored: int = 0
    items_skipped: int = 0
    total_chunks: int = 0
    urls_processed: List[str] = Field(default_factory=list)


# ── Endpoints ──────────────────────────────────────────────────────

@router.post("/", response_model=ConnectorResponse)
async def create_connector(
    request: CreateConnectorRequest,
    db: AsyncSession = Depends(get_db),
):
    """Create a new data source connector."""
    # Get project
    project = await db.execute(
        select(Project).where(Project.external_id == request.project_id)
    )
    project = project.scalar_one_or_none()
    
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{request.project_id}' not found"
        )

    # Validate connector type
    try:
        db_connector_type = DBConnectorType(request.connector_type)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid connector type: {request.connector_type}"
        )

    # Create data source
    data_source = DataSource(
        project_id=project.id,
        name=request.name,
        connector_type=db_connector_type,
        connection_config={
            "credentials": request.credentials.model_dump(exclude_none=True),
            "filters": request.filters.model_dump(exclude_none=True) if request.filters else {},
        },
        sync_config={"schedule": request.sync_schedule} if request.sync_schedule else {},
        is_active=request.enabled,
    )

    db.add(data_source)
    await db.commit()
    await db.refresh(data_source)

    creds, filters = _connector_config_for_response(data_source)
    return ConnectorResponse(
        id=data_source.id,
        project_id=request.project_id,
        connector_type=request.connector_type,
        name=request.name,
        enabled=request.enabled,
        credentials=creds,
        filters=filters,
    )


@router.get("/{project_id}", response_model=List[ConnectorResponse])
async def list_connectors(
    project_id: str,
    db: AsyncSession = Depends(get_db),
):
    """List all connectors for a project."""
    project = await db.execute(
        select(Project).where(Project.external_id == project_id)
    )
    project = project.scalar_one_or_none()
    
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found"
        )

    result = await db.execute(
        select(DataSource).where(DataSource.project_id == project.id)
    )
    data_sources = result.scalars().all()

    responses: List[ConnectorResponse] = []
    for ds in data_sources:
        creds, filters = _connector_config_for_response(ds)
        items_count_q = await db.execute(
            select(KnowledgeItem).where(KnowledgeItem.data_source_id == ds.id)
        )
        items_count = len(items_count_q.scalars().all())
        sync_status_ui = _to_ui_sync_status(
            ds.sync_status.value if ds.sync_status else None
        )
        last_sync = ds.last_sync_at
        # For Azure AI Search, documents live in the remote index — show the
        # live indexed-doc count rather than the (likely-zero) local mirror,
        # and reflect the reachability of the index in sync_status so the UI
        # doesn't show a misleading "Pending" badge for a connector that has
        # nothing to ingest locally.
        if ds.connector_type == DBConnectorType.AZURE_SEARCH:
            raw_creds = (_read_connector_config(ds) or {}).get("credentials") or {}
            live = await _azure_live_document_count(raw_creds)
            if live is not None:
                items_count = live
                sync_status_ui = "completed"
                last_sync = last_sync or datetime.utcnow()
            else:
                sync_status_ui = sync_status_ui or "failed"
        responses.append(
            ConnectorResponse(
                id=ds.id,
                project_id=project_id,
                connector_type=ds.connector_type.value,
                name=ds.name,
                enabled=getattr(ds, "enabled", getattr(ds, "is_active", True)),
                last_sync=last_sync,
                sync_status=sync_status_ui,
                items_count=items_count,
                credentials=creds,
                filters=filters,
            )
        )
    return responses


@router.post("/{connector_id}/sync", response_model=SyncResponse)
async def sync_connector(
    connector_id: UUID,
    request: Optional[SyncConnectorRequest] = Body(default=None),
    db: AsyncSession = Depends(get_db),
    embedding_service: EmbeddingService = Depends(get_embedding_service),
):
    """Trigger a sync for a connector — fetches items, embeds, and persists to knowledge_items."""
    data_source = await db.get(DataSource, connector_id)
    
    if not data_source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Connector not found"
        )

    if request and request.credentials is not None:
        cfg = dict(_read_connector_config(data_source) or {})
        existing_creds = dict(cfg.get("credentials") or {})
        incoming_creds = _sanitize_incoming_credentials(
            _normalize_credentials(request.credentials.model_dump(exclude_none=True))
        )
        existing_creds.update(incoming_creds)
        cfg["credentials"] = existing_creds
        data_source.connection_config = cfg

    started_at = datetime.utcnow()
    data_source.sync_status = DBSyncStatus.SYNCING
    await db.commit()
    await db.refresh(data_source)
    
    try:
        # Create connector instance
        connector = _create_connector(data_source)
        
        async with connector:
            # Fetch items from the external source
            items = await connector.fetch()

        if not items:
            data_source.sync_status = DBSyncStatus.SUCCESS
            data_source.last_sync_at = datetime.utcnow()
            await db.commit()
            await db.refresh(data_source)
            return SyncResponse(
                connector_id=connector_id,
                status="completed",
                items_synced=0,
                started_at=started_at,
                completed_at=datetime.utcnow(),
            )

        # Persist items into knowledge_items with embeddings
        items_synced = 0
        items_skipped = 0
        items_failed = 0
        errors = []

        now = datetime.utcnow()
        external_ids = [str(item.external_id) for item in items if getattr(item, "external_id", None)]
        existing_by_external_id: Dict[str, KnowledgeItem] = {}
        if external_ids:
            existing_result = await db.execute(
                select(KnowledgeItem).where(
                    KnowledgeItem.data_source_id == data_source.id,
                    KnowledgeItem.external_id.in_(external_ids),
                )
            )
            for existing_item in existing_result.scalars().all():
                if existing_item.external_id:
                    existing_by_external_id[existing_item.external_id] = existing_item

        external_to_knowledge: Dict[str, KnowledgeItem] = {}

        # Dedup: collect items that need embedding
        items_to_embed = []
        for item in items:
            mapped_content_type = _map_connector_content_type(getattr(item, "content_type", ""))
            content_hash = hashlib.sha256(item.content.encode("utf-8")).hexdigest()

            existing_item = None
            if item.external_id:
                existing_item = existing_by_external_id.get(str(item.external_id))

            if existing_item:
                if (
                    existing_item.content_hash == content_hash
                    and existing_item.title == item.title
                    and existing_item.content_type == mapped_content_type
                ):
                    existing_item.last_synced_at = now
                    external_to_knowledge[str(item.external_id)] = existing_item
                    items_skipped += 1
                    continue

                items_to_embed.append((item, content_hash, mapped_content_type, existing_item))
                continue

            existing = await db.execute(
                select(KnowledgeItem).where(
                    KnowledgeItem.project_id == data_source.project_id,
                    KnowledgeItem.content_hash == content_hash,
                )
            )
            if existing.scalar_one_or_none():
                items_skipped += 1
                continue
            items_to_embed.append((item, content_hash, mapped_content_type, None))

        # Batch embed
        if items_to_embed:
            texts = []
            for (item, _, _, _) in items_to_embed:
                text = (item.content or "").strip()
                if not text:
                    text = (item.title or "").strip()
                if not text:
                    text = "(empty content)"
                texts.append(text[:2000])
            try:
                embeddings = await embedding_service.embed_texts(texts)
            except Exception as e:
                errors.append(f"Embedding failed: {str(e)}")
                data_source.sync_status = DBSyncStatus.FAILED
                data_source.last_sync_at = datetime.utcnow()
                await db.commit()
                await db.refresh(data_source)
                return SyncResponse(
                    connector_id=connector_id,
                    status="failed",
                    items_failed=len(items_to_embed),
                    errors=errors,
                    started_at=started_at,
                    completed_at=datetime.utcnow(),
                )

            # Store each item
            for idx, (item, content_hash, mapped_content_type, existing_item) in enumerate(items_to_embed):
                try:
                    if existing_item:
                        existing_item.title = item.title
                        existing_item.content = item.content[:8000]
                        existing_item.content_type = mapped_content_type
                        existing_item.content_hash = content_hash
                        existing_item.embedding = embeddings[idx]
                        existing_item.external_url = item.external_url
                        existing_item.metadata_ = item.metadata or {}
                        existing_item.version = (existing_item.version or 1) + 1
                        existing_item.last_synced_at = now
                        knowledge_item = existing_item
                    else:
                        knowledge_item = KnowledgeItem(
                            project_id=data_source.project_id,
                            data_source_id=data_source.id,
                            agent_source=AgentSource.MANUAL,
                            content_type=mapped_content_type,
                            title=item.title,
                            content=item.content[:8000],
                            content_hash=content_hash,
                            embedding=embeddings[idx],
                            external_id=item.external_id,
                            external_url=item.external_url,
                            metadata_=item.metadata or {},
                            last_synced_at=now,
                        )
                        db.add(knowledge_item)

                    if item.external_id:
                        external_to_knowledge[str(item.external_id)] = knowledge_item
                    items_synced += 1
                except Exception as e:
                    items_failed += 1
                    errors.append(f"Item '{item.title}': {str(e)}")

        await db.flush()

        # Resolve additional relationship targets in project (including prior sync data)
        relationship_targets: set[str] = set()
        for item in items:
            for rel_target, _ in _build_relationship_candidates(
                item,
                _map_connector_content_type(getattr(item, "content_type", "")),
            ):
                relationship_targets.add(rel_target)

        if relationship_targets:
            rel_target_result = await db.execute(
                select(KnowledgeItem).where(
                    KnowledgeItem.project_id == data_source.project_id,
                    KnowledgeItem.external_id.in_(list(relationship_targets)),
                )
            )
            for target_item in rel_target_result.scalars().all():
                if target_item.external_id:
                    external_to_knowledge[target_item.external_id] = target_item

        relationships_created = 0
        for item in items:
            source_external_id = getattr(item, "external_id", None)
            if not source_external_id:
                continue
            source_knowledge = external_to_knowledge.get(str(source_external_id))
            if not source_knowledge:
                continue

            source_type = _map_connector_content_type(getattr(item, "content_type", ""))
            for target_external_id, relationship_type in _build_relationship_candidates(item, source_type):
                target_knowledge = external_to_knowledge.get(target_external_id)
                if not target_knowledge:
                    continue

                existing_rel = await db.execute(
                    select(KnowledgeRelationship).where(
                        KnowledgeRelationship.source_item_id == source_knowledge.id,
                        KnowledgeRelationship.target_item_id == target_knowledge.id,
                        KnowledgeRelationship.relationship_type == relationship_type,
                    )
                )
                if existing_rel.scalar_one_or_none():
                    continue

                db.add(
                    KnowledgeRelationship(
                        source_item_id=source_knowledge.id,
                        target_item_id=target_knowledge.id,
                        relationship_type=relationship_type,
                        confidence_score=1.0,
                        metadata_={"source": "connector_sync", "connector": data_source.connector_type.value},
                    )
                )
                relationships_created += 1

        await db.commit()

        data_source.sync_status = DBSyncStatus.SUCCESS
        data_source.last_sync_at = datetime.utcnow()
        await db.commit()
        await db.refresh(data_source)

        return SyncResponse(
            connector_id=connector_id,
            status="completed",
            items_synced=items_synced,
            items_updated=items_skipped,
            items_failed=items_failed,
            errors=errors + ([f"relationships_created={relationships_created}"] if relationships_created > 0 else []),
            started_at=started_at,
            completed_at=datetime.utcnow(),
        )

    except Exception as e:
        data_source.sync_status = DBSyncStatus.FAILED
        data_source.last_sync_at = datetime.utcnow()
        await db.commit()
        await db.refresh(data_source)
        return SyncResponse(
            connector_id=connector_id,
            status="failed",
            errors=[str(e)],
            started_at=started_at,
            completed_at=datetime.utcnow(),
        )


class ConnectorSearchRequest(BaseModel):
    """Request to search active Azure AI Search connectors for relevant content."""
    query: str = Field(..., min_length=1, description="Search query")
    project_id: Optional[str] = Field(None, description="Project external ID (searches project + global connectors)")
    limit: int = Field(default=5, ge=1, le=20, description="Max results per connector")


class ConnectorSearchResultItem(BaseModel):
    """A single result from a connector search."""
    title: str
    content: str
    content_type: str = "documentation"
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    connector_name: str
    connector_id: str


class ConnectorSearchResponse(BaseModel):
    """Response from connector search."""
    items: List[ConnectorSearchResultItem]
    total: int
    connectors_searched: int


@router.post("/search", response_model=ConnectorSearchResponse)
async def search_connectors(
    request: ConnectorSearchRequest,
    db: AsyncSession = Depends(get_db),
):
    """Search active Azure AI Search connectors for relevant content.

    Queries all active ``azure_search`` connectors attached to the given
    project and the global project. Designed for live-retrieval by ZenRia
    and other agents — Azure AI Search connectors are not mirrored in
    pgvector so this is the only way to query their content at inference time.
    """
    project_pks: List = []

    if request.project_id:
        proj_res = await db.execute(
            select(Project).where(Project.external_id == request.project_id)
        )
        proj = proj_res.scalar_one_or_none()
        if proj:
            project_pks.append(proj.id)

    # Always include global project connectors
    global_res = await db.execute(
        select(Project).where(Project.external_id == "global")
    )
    global_proj = global_res.scalar_one_or_none()
    if global_proj and global_proj.id not in project_pks:
        project_pks.append(global_proj.id)

    if not project_pks:
        return ConnectorSearchResponse(items=[], total=0, connectors_searched=0)

    ds_result = await db.execute(
        select(DataSource).where(
            DataSource.connector_type == DBConnectorType.AZURE_SEARCH,
            DataSource.is_active.is_(True),
            DataSource.project_id.in_(project_pks),
        )
    )
    connector_rows = ds_result.scalars().all()

    if not connector_rows:
        return ConnectorSearchResponse(items=[], total=0, connectors_searched=0)

    items: List[ConnectorSearchResultItem] = []
    connectors_searched = 0

    for ds in connector_rows:
        config_dict = ds.connection_config or {}
        credentials = config_dict.get("credentials") or config_dict
        try:
            conn_cfg = ConnectorConfig(
                connector_type=ConnectorType.AZURE_SEARCH,
                project_id=str(ds.project_id or ""),
                credentials=credentials,
                filters=config_dict.get("filters") or {},
            )
            connector = AzureSearchConnector(conn_cfg)
            await connector.connect()
            if not connector.is_connected:
                logger.warning(
                    f"[connector-search] Azure Search connector '{ds.name}' ({ds.id}) "
                    "failed to connect — skipping"
                )
                continue

            connectors_searched += 1
            results = await connector.search_by_query(request.query, limit=request.limit)
            await connector.disconnect()

            for item in results:
                items.append(ConnectorSearchResultItem(
                    title=item.title,
                    content=item.content,
                    content_type=item.content_type or "documentation",
                    external_id=item.external_id,
                    external_url=item.external_url,
                    connector_name=ds.name,
                    connector_id=str(ds.id),
                ))

        except Exception as exc:
            logger.warning(f"[connector-search] Connector '{ds.name}' ({ds.id}) search failed: {exc}")

    logger.info(
        f"[connector-search] query={request.query!r} project={request.project_id!r} "
        f"connectors_searched={connectors_searched} results={len(items)}"
    )
    return ConnectorSearchResponse(
        items=items,
        total=len(items),
        connectors_searched=connectors_searched,
    )


@router.post("/test", response_model=TestConnectionResponse)
async def test_connection(request: TestConnectionRequest):
    """Test connector credentials without creating it."""
    try:
        config = ConnectorConfig(
            connector_type=ConnectorType(request.connector_type),
            project_id="test",
            credentials=request.credentials.model_dump(exclude_none=True),
        )

        connector = _create_connector_from_config(config)
        
        async with connector:
            success = await connector.test_connection()

        if success:
            return TestConnectionResponse(
                success=True,
                message="Connection successful"
            )
        else:
            return TestConnectionResponse(
                success=False,
                message="Connection failed - check credentials"
            )

    except Exception as e:
        return TestConnectionResponse(
            success=False,
            message=f"Connection error: {str(e)}"
        )


class UpdateConnectorRequest(BaseModel):
    """Request to update an existing connector. All fields optional."""
    name: Optional[str] = None
    credentials: Optional[ConnectorCredentials] = None
    filters: Optional[ConnectorFilters] = None
    sync_schedule: Optional[str] = None
    enabled: Optional[bool] = None


@router.put("/{connector_id}", response_model=ConnectorResponse)
async def update_connector(
    connector_id: UUID,
    request: UpdateConnectorRequest,
    db: AsyncSession = Depends(get_db),
):
    """Update a connector's name, credentials, filters, schedule, or enabled flag."""
    data_source = await db.get(DataSource, connector_id)

    if not data_source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Connector not found",
        )

    if request.name is not None:
        data_source.name = request.name

    # Merge credentials/filters into connection_config so unspecified fields
    # are preserved (e.g. updating only the API token).
    if request.credentials is not None or request.filters is not None:
        cfg = dict(_read_connector_config(data_source) or {})
        if request.credentials is not None:
            existing_creds = dict(cfg.get("credentials") or {})
            new_creds = _sanitize_incoming_credentials(
                _normalize_credentials(request.credentials.model_dump(exclude_none=True))
            )
            existing_creds.update(new_creds)
            cfg["credentials"] = existing_creds
        if request.filters is not None:
            cfg["filters"] = request.filters.model_dump(exclude_none=True)
        data_source.connection_config = cfg

    if request.sync_schedule is not None:
        sync_cfg = dict(data_source.sync_config or {})
        sync_cfg["schedule"] = request.sync_schedule
        data_source.sync_config = sync_cfg

    if request.enabled is not None:
        data_source.is_active = request.enabled

    await db.commit()
    await db.refresh(data_source)

    # Re-compute items_count for the response
    items_count_q = await db.execute(
        select(KnowledgeItem).where(KnowledgeItem.data_source_id == data_source.id)
    )
    items_count = len(items_count_q.scalars().all())

    # Find project external id
    project = await db.get(Project, data_source.project_id) if data_source.project_id else None

    creds, filters = _connector_config_for_response(data_source)
    return ConnectorResponse(
        id=data_source.id,
        project_id=project.external_id if project else "",
        connector_type=data_source.connector_type.value,
        name=data_source.name,
        enabled=getattr(data_source, "is_active", True),
        last_sync=data_source.last_sync_at,
        sync_status=_to_ui_sync_status(
            data_source.sync_status.value if data_source.sync_status else None
        ),
        items_count=items_count,
        credentials=creds,
        filters=filters,
    )


@router.delete("/{connector_id}")
async def delete_connector(
    connector_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Delete a connector."""
    data_source = await db.get(DataSource, connector_id)
    
    if not data_source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Connector not found"
        )

    await db.delete(data_source)
    await db.commit()

    return {"status": "deleted", "connector_id": str(connector_id)}


# ── Vision helpers ────────────────────────────────────────────────────────────

def _extract_pptx_slide_images(file_bytes: bytes) -> list:
    """Extract embedded media images from a PPTX file (skips tiny icons < 2 KB).
    Returns list of (index, image_bytes)."""
    import io
    import zipfile

    results = []
    try:
        with zipfile.ZipFile(io.BytesIO(file_bytes)) as zf:
            media = sorted([
                n for n in zf.namelist()
                if n.startswith("ppt/media/")
                and n.lower().rsplit(".", 1)[-1] in ("png", "jpg", "jpeg", "gif", "bmp", "tiff")
            ])
            for idx, name in enumerate(media, 1):
                img_bytes = zf.read(name)
                if len(img_bytes) >= 2048:
                    results.append((idx, img_bytes))
    except Exception as exc:
        import logging; logging.getLogger(__name__).warning("[vision] PPTX image extract failed: %s", exc)
    return results


def _render_pdf_visual_pages(file_bytes: bytes, text_threshold: int = 100) -> list:
    """Render PDF pages that are mostly visual (low text, has images) as PNG bytes.
    Returns list of (page_number, page_text, png_bytes)."""
    import io

    try:
        import fitz  # PyMuPDF
    except ImportError:
        return []

    results = []
    try:
        with fitz.open(stream=io.BytesIO(file_bytes), filetype="pdf") as doc:
            for page_num, page in enumerate(doc, 1):
                page_text = page.get_text().strip()
                if len(page_text) < text_threshold and page.get_images(full=True):
                    pixmap = page.get_pixmap(dpi=150)
                    results.append((page_num, page_text, pixmap.tobytes("png")))
    except Exception as exc:
        import logging; logging.getLogger(__name__).warning("[vision] PDF render failed: %s", exc)
    return results


@router.post("/upload/{project_id}")
async def upload_file(
    project_id: str,
    file: UploadFile = File(...),
    # Embedding provider config forwarded from the frontend's Integrations page
    embedding_provider: Optional[str] = Form(None),
    google_api_key: Optional[str] = Form(None),
    google_model: Optional[str] = Form(None),
    azure_endpoint: Optional[str] = Form(None),
    azure_api_key: Optional[str] = Form(None),
    azure_model: Optional[str] = Form(None),
    ollama_host: Optional[str] = Form(None),
    ollama_model: Optional[str] = Form(None),
    # Document-understanding LLM — resolved server-side, sent by backend proxy
    document_llm_provider: Optional[str] = Form(None),
    document_llm_model: Optional[str] = Form(None),
    document_llm_api_key: Optional[str] = Form(None),
    document_llm_endpoint: Optional[str] = Form(None),
    extraction_mode: Optional[str] = Form(None),  # "native" | "llm-assisted"
    document_domain: Optional[str] = Form(None),  # "payments" | None → generic chunker
    db: AsyncSession = Depends(get_db),
    embedding_service: EmbeddingService = Depends(get_embedding_service),
):
    """Upload a file to the knowledge base."""
    print(f"[KB Upload] ===== FILE UPLOAD STARTED =====", flush=True)
    print(f"[KB Upload] Project: {project_id}, File: {file.filename}", flush=True)
    
    # Get project
    project = await db.execute(
        select(Project).where(Project.external_id == project_id)
    )
    project = project.scalar_one_or_none()
    
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found"
        )

    # Create file handler
    config = ConnectorConfig(
        connector_type=ConnectorType.FILE_UPLOAD,
        project_id=project_id,
        filters={"max_file_size_mb": 50},
    )
    handler = FileUploadHandler(config)

    # Apply per-request embedding config from the frontend's Integrations page
    print(f"[KB Upload] Received embedding_provider: {embedding_provider}", flush=True)
    print(f"[KB Upload] Azure endpoint: {azure_endpoint}, model: {azure_model}", flush=True)
    print(f"[KB Upload] Google model: {google_model}", flush=True)
    
    if embedding_provider:
        print(f"[KB Upload] Setting embedding config: provider={embedding_provider}", flush=True)
        set_embedding_config(
            provider=embedding_provider,
            google_api_key=google_api_key,
            google_model=google_model,
            azure_endpoint=azure_endpoint,
            azure_api_key=azure_api_key,
            azure_model=azure_model,
            ollama_host=ollama_host,
            ollama_model=ollama_model,
        )
    else:
        print("[KB Upload] WARNING: No embedding_provider received - will use default from .env", flush=True)

    try:
        await handler.connect()

        # Process file — extract text content (including OCR for images in PDFs)
        content_item = await handler.process_file_stream(
            file.file,
            file.filename or "uploaded_file",
            file.content_type,
        )

        if not content_item.content or not content_item.content.strip():
            # Check if file has embedded images (e.g., EMF diagrams in docx)
            filename = file.filename or "uploaded_file"
            suffix = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
            has_images = False
            if suffix == "docx":
                import zipfile as zf_mod
                try:
                    file.file.seek(0)
                    with zf_mod.ZipFile(file.file, 'r') as zf_check:
                        has_images = any(
                            n.startswith("word/media/") for n in zf_check.namelist()
                        )
                except Exception:
                    pass

            if has_images:
                # Store with filename-based description so it's at least discoverable
                content_item.content = (
                    f"[Diagram/Image document: {filename}]\n"
                    f"This document contains embedded images/diagrams that could not be "
                    f"converted to text. The file likely contains architectural diagrams, "
                    f"flowcharts, or visual documentation.\n"
                    f"Original filename: {filename}"
                )
                content_item.title = filename.rsplit(".", 1)[0] if "." in filename else filename
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="No text content could be extracted from this file. If it's a scanned PDF, ensure Tesseract OCR is installed."
                )

        # ── Phase 2: LLM-assisted normalization ──────────────────────────────
        # When the user selected an LLM model for document understanding,
        # the backend resolves the credentials and forwards them here.
        # We normalize the extracted text BEFORE chunking so every chunk
        # benefits from cleaned, well-structured content.
        effective_mode = extraction_mode or "native"
        if (
            effective_mode == "llm-assisted"
            and document_llm_provider
            and document_llm_api_key
        ):
            doc_llm_cfg = {
                "provider": document_llm_provider,
                "model": document_llm_model or "",
                "api_key": document_llm_api_key,
                "endpoint": document_llm_endpoint or "",
            }
            content_item.content = await normalize_document(
                raw_text=content_item.content,
                filename=file.filename or "uploaded_file",
                content_type=content_item.content_type,
                llm_config=doc_llm_cfg,
            )

        # ── Domain routing: payments chunker only when user explicitly requests it ──
        # Auto-detection is intentionally disabled — generic BRDs (policy, insurance,
        # HR, etc.) contain words like "payment", "transaction", "beneficiary" that
        # triggered false positives. PaymentsFlowExtractor now requires explicit opt-in.
        is_payments_doc = (document_domain == "payments")
        detection = detect_payments_domain(content_item.content) if is_payments_doc else None
        if is_payments_doc:
            content_item.content_type = "payment_flow"

        # Chunk the document for optimal RAG retrieval
        chunker = ContentChunker()
        chunks = chunker.chunk_text(
            content_item.content,
            content_type=content_item.content_type,
            metadata={
                "source_file": file.filename,
                "parent_file": file.filename,
                "file_name": file.filename or "",
            },
        )

        if not chunks:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Document could not be split into chunks."
            )

        # Map content type to DB enum
        content_type_map = {
            "requirement": DBContentType.REQUIREMENT,
            "test_case": DBContentType.TEST_CASE,
            "user_story": DBContentType.USER_STORY,
            "documentation": DBContentType.DOCUMENTATION,
            # CSV/tabular uploads — chunked per-row by ContentChunker; stored as DOCUMENTATION
            "structured_data": DBContentType.DOCUMENTATION,
            # Payments types — stored as DOMAIN_KNOWLEDGE; real category in metadata_
            "payment_flow": DBContentType.DOMAIN_KNOWLEDGE,
            "mandate_flow": DBContentType.DOMAIN_KNOWLEDGE,
            "clearing_settlement_flow": DBContentType.DOMAIN_KNOWLEDGE,
            "exception_flow": DBContentType.DOMAIN_KNOWLEDGE,
        }
        db_content_type = content_type_map.get(content_item.content_type, DBContentType.DOCUMENTATION)

        # ── Payments completeness audit ──────────────────────────────────
        payments_audit = None
        if is_payments_doc:
            from core.payments_extractor import get_payments_flow_extractor
            extractor = get_payments_flow_extractor()
            doc_id = content_item.external_id or ""
            doc_title = content_item.title or file.filename or ""
            flow_chunks = extractor.extract(content_item.content, doc_title=doc_title, doc_id=doc_id)
            auditor = get_payments_auditor()
            audit_report = auditor.audit(flow_chunks)
            payments_audit = audit_report.to_dict()

        # Process each chunk: dedup → batch embed → store
        chunks_stored = 0
        chunks_skipped = 0
        total_chunks = len(chunks)

        # Phase 1: Dedup check — collect chunks that need embedding
        chunks_to_embed = []  # (index, chunk_content, chunk_hash)

        for i, chunk_data in enumerate(chunks):
            chunk_content = chunk_data["content"]
            chunk_hash = hashlib.sha256(chunk_content.encode("utf-8")).hexdigest()

            # Skip if already ingested (same content hash in same project)
            existing = await db.execute(
                select(KnowledgeItem).where(
                    KnowledgeItem.project_id == project.id,
                    KnowledgeItem.content_hash == chunk_hash,
                )
            )
            if existing.scalar_one_or_none():
                chunks_skipped += 1
                continue

            chunks_to_embed.append((i, chunk_content, chunk_hash))

        # Phase 2: Batch embed all chunks at once
        if chunks_to_embed:
            texts_to_embed = [chunk_content for (_, chunk_content, _) in chunks_to_embed]
            print(f"[KB Upload] About to embed {len(texts_to_embed)} chunks using embedding service", flush=True)
            print(f"[KB Upload] Embedding service provider: {embedding_service.provider_name}", flush=True)
            embeddings = await embedding_service.embed_texts(texts_to_embed)
            print(f"[KB Upload] Successfully generated {len(embeddings)} embeddings", flush=True)

            # Phase 3: Store items with their embeddings
            for embed_idx, (i, chunk_content, chunk_hash) in enumerate(chunks_to_embed):
                chunk_title = content_item.title
                if total_chunks > 1:
                    chunk_title = f"{content_item.title} [{i + 1}/{total_chunks}]"

                knowledge_item = KnowledgeItem(
                    project_id=project.id,
                    agent_source=AgentSource.MANUAL,
                    content_type=db_content_type,
                    title=chunk_title,
                    content=chunk_content,
                    content_hash=chunk_hash,
                    embedding=embeddings[embed_idx],
                    external_id=f"{content_item.external_id}:chunk:{i}",
                    metadata_={
                        **(content_item.metadata or {}),
                        # Chunk-level metadata (for payments chunks this contains
                        # the full PaymentFlowChunk metadata; for generic chunks
                        # it just has the standard fields below)
                        **chunks[i].get("metadata", {}),
                        "parent_file": file.filename,
                        "chunk_index": i,
                        "total_chunks": total_chunks,
                        "extraction_mode": extraction_mode or "native",
                        **({
                            "document_llm_provider": document_llm_provider,
                            "document_llm_model": document_llm_model,
                        } if document_llm_provider else {}),
                    },
                )
                db.add(knowledge_item)
                chunks_stored += 1

        await db.commit()

        return {
            "success": True,
            "external_id": content_item.external_id,
            "title": content_item.title,
            "content_type": content_item.content_type,
            "content_length": len(content_item.content),
            "chunks_stored": chunks_stored,
            "chunks_skipped": chunks_skipped,
            "total_chunks": total_chunks,
            "extraction_mode": extraction_mode or "native",
            **({
                "document_llm_model": document_llm_model,
                "document_llm_provider": document_llm_provider,
            } if document_llm_provider else {}),
            **({"is_payments_document": True, "payments_detection": {
                "confidence": detection.confidence if detection else 1.0,
                "domains_detected": detection.domains_detected if detection else ["payments"],
            }, "payments_audit": payments_audit} if is_payments_doc else {}),
        }

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File processing error: {str(e)}"
        )

    finally:
        await handler.disconnect()
        clear_embedding_config()


@router.post("/crawl/{project_id}", response_model=CrawlResponse)
async def crawl_url(
    project_id: str,
    request: CrawlRequest,
    db: AsyncSession = Depends(get_db),
    embedding_service: EmbeddingService = Depends(get_embedding_service),
):
    """Crawl URLs and add to knowledge base."""
    # Get project
    project = await db.execute(
        select(Project).where(Project.external_id == project_id)
    )
    project = project.scalar_one_or_none()
    
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found"
        )

    # Apply embedding override if provided by backend
    if hasattr(request, 'integration') and request.integration:
        set_embedding_config(
            provider=request.integration.get('embedding_provider') if isinstance(request.integration, dict) else getattr(request.integration, 'embedding_provider', None),
            azure_endpoint=request.integration.get('azure_endpoint') if isinstance(request.integration, dict) else getattr(request.integration, 'azure_endpoint', None),
            azure_api_key=request.integration.get('azure_api_key') if isinstance(request.integration, dict) else getattr(request.integration, 'azure_api_key', None),
            azure_model=request.integration.get('azure_model') if isinstance(request.integration, dict) else getattr(request.integration, 'azure_model', None),
            google_api_key=request.integration.get('google_api_key') if isinstance(request.integration, dict) else getattr(request.integration, 'google_api_key', None),
            google_model=request.integration.get('google_model') if isinstance(request.integration, dict) else getattr(request.integration, 'google_model', None),
        )

    # Create crawler
    config = ConnectorConfig(
        connector_type=ConnectorType.URL_CRAWL,
        project_id=project_id,
        filters={
            "urls": request.urls,
            "max_depth": request.max_depth,
            "max_pages": request.max_pages,
        },
    )
    crawler = URLCrawler(config)

    try:
        async with crawler:
            items = await crawler.fetch()

        if not items:
            return CrawlResponse(
                success=True,
                items_crawled=0,
                urls_processed=list(crawler.crawled_urls),
            )

        content_type_map = {
            "requirement": DBContentType.REQUIREMENT,
            "test_case": DBContentType.TEST_CASE,
            "user_story": DBContentType.USER_STORY,
            "documentation": DBContentType.DOCUMENTATION,
        }

        logger.info(f"[crawl_url] Processing {len(items)} crawled items for project {project_id}")

        chunker = ContentChunker()
        chunks_to_embed: List[tuple[Any, str, str, str, int, int]] = []
        items_skipped = 0
        total_chunks = 0

        for item in items:
            chunks = chunker.chunk_text(
                item.content,
                content_type=item.content_type,
                metadata={"source_url": item.external_url or item.external_id},
            )

            if not chunks:
                logger.warning(f"[crawl_url] No chunks generated for item: {item.title}")
                continue

            total_item_chunks = len(chunks)
            total_chunks += total_item_chunks
            logger.info(f"[crawl_url] Item '{item.title}' created {total_item_chunks} chunks")

            for chunk_index, chunk_data in enumerate(chunks):
                chunk_content = chunk_data["content"]
                chunk_hash = hashlib.sha256(chunk_content.encode("utf-8")).hexdigest()

                existing = await db.execute(
                    select(KnowledgeItem).where(
                        KnowledgeItem.project_id == project.id,
                        KnowledgeItem.content_hash == chunk_hash,
                    )
                )
                # Use .scalars().first() instead of .scalar_one_or_none() to handle duplicate rows gracefully
                if existing.scalars().first():
                    logger.debug(f"[crawl_url] Chunk {chunk_index} of '{item.title}' already exists (hash: {chunk_hash[:8]}...)")
                    items_skipped += 1
                    continue

                chunks_to_embed.append(
                    (
                        item,
                        chunk_content,
                        chunk_hash,
                        f"{item.external_id}:chunk:{chunk_index}",
                        chunk_index,
                        total_item_chunks,
                    )
                )

        embeddings: List[List[float]] = []
        if chunks_to_embed:
            logger.info(f"[crawl_url] Generating embeddings for {len(chunks_to_embed)} chunks...")
            embeddings = await embedding_service.embed_texts(
                [chunk_content for (_, chunk_content, _, _, _, _) in chunks_to_embed]
            )
            logger.info(f"[crawl_url] Generated {len(embeddings)} embeddings (first embedding size: {len(embeddings[0]) if embeddings else 0})")
        else:
            logger.warning(f"[crawl_url] No chunks to embed (all {total_chunks} chunks were deduplicated or failed)")

        items_stored = 0
        for embed_index, (item, chunk_content, chunk_hash, external_id, chunk_index, total_item_chunks) in enumerate(chunks_to_embed):
            chunk_title = item.title
            if total_item_chunks > 1:
                chunk_title = f"{item.title} [{chunk_index + 1}/{total_item_chunks}]"

            knowledge_item = KnowledgeItem(
                project_id=project.id,
                agent_source=AgentSource.MANUAL,
                content_type=content_type_map.get(item.content_type, DBContentType.DOCUMENTATION),
                title=chunk_title,
                content=chunk_content,
                content_hash=chunk_hash,
                embedding=embeddings[embed_index],
                external_id=external_id,
                external_url=item.external_url,
                metadata_={
                    **(item.metadata or {}),
                    "source_url": item.external_url,
                    "parent_file": item.title,
                    "chunk_index": chunk_index,
                    "total_chunks": total_item_chunks,
                },
            )
            db.add(knowledge_item)
            items_stored += 1

        await db.commit()
        logger.info(f"[crawl_url] Crawl complete: items_crawled={len(items)} items_stored={items_stored} items_skipped={items_skipped} total_chunks={total_chunks}")

        return CrawlResponse(
            success=True,
            items_crawled=len(items),
            items_stored=items_stored,
            items_skipped=items_skipped,
            total_chunks=total_chunks,
            urls_processed=list(crawler.crawled_urls),
        )

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Crawl error: {str(e)}"
        )
    
    finally:
        clear_embedding_config()


# ── Helper Functions ───────────────────────────────────────────────

def _create_connector(data_source: DataSource):
    """Create connector instance from data source."""
    config_blob = _read_connector_config(data_source)
    config = ConnectorConfig(
        connector_type=ConnectorType(data_source.connector_type.value),
        project_id=str(data_source.project_id),
        credentials=_normalize_credentials(config_blob.get("credentials", {})),
        filters=_normalize_filters(config_blob.get("filters", {})),
        sync_schedule=(getattr(data_source, "sync_config", {}) or {}).get("schedule"),
    )
    return _create_connector_from_config(config)


def _create_connector_from_config(config: ConnectorConfig):
    """Create connector instance from config."""
    connector_map = {
        ConnectorType.JIRA: JiraConnector,
        ConnectorType.CONFLUENCE: ConfluenceConnector,
        ConnectorType.GITHUB: GitHubConnector,
        ConnectorType.AZURE_SEARCH: AzureSearchConnector,
        ConnectorType.FILE_UPLOAD: FileUploadHandler,
        ConnectorType.URL_CRAWL: URLCrawler,
    }

    connector_class = connector_map.get(config.connector_type)
    if not connector_class:
        raise ValueError(f"Unknown connector type: {config.connector_type}")

    return connector_class(config)
