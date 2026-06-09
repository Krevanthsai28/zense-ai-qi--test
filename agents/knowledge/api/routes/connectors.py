"""
ZenseAI.QI Knowledge Service - Connector API Routes

API endpoints for managing data source connectors.
"""

from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

import hashlib

from db import (
    get_db,
    DataSource,
    ConnectorType as DBConnectorType,
    Project,
    KnowledgeItem,
    AgentSource,
    ContentType as DBContentType,
    SyncStatus as DBSyncStatus,
)
from core.embeddings import get_embedding_service, EmbeddingService, set_embedding_config, clear_embedding_config
from core.chunking import ContentChunker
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
    # Jira/Confluence
    server: Optional[str] = None
    email: Optional[str] = None
    api_token: Optional[str] = None
    # GitHub
    token: Optional[str] = None
    base_url: Optional[str] = None
    # Azure AI Search
    endpoint: Optional[str] = None
    admin_key: Optional[str] = None
    index_name: Optional[str] = None
    # Generic
    headers: Optional[Dict[str, str]] = None
    cookies: Optional[Dict[str, str]] = None


class ConnectorFilters(BaseModel):
    """Connector filters."""
    # Jira
    project_keys: Optional[List[str]] = None
    issue_types: Optional[List[str]] = None
    jql: Optional[str] = None
    include_comments: bool = True
    # Confluence
    space_keys: Optional[List[str]] = None
    content_types: Optional[List[str]] = None
    label_filter: Optional[List[str]] = None
    # GitHub
    repos: Optional[List[str]] = None
    include_issues: bool = True
    include_prs: bool = True
    include_docs: bool = True
    include_readme: bool = True
    issue_labels: Optional[List[str]] = None
    # URL Crawler
    urls: Optional[List[str]] = None
    max_depth: int = 1
    max_pages: int = 100
    follow_external: bool = False
    allowed_domains: Optional[List[str]] = None
    # File Upload
    max_file_size_mb: int = 50
    enable_ocr: bool = False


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


class TestConnectionRequest(BaseModel):
    """Request to test connector connection."""
    connector_type: str
    credentials: ConnectorCredentials


class TestConnectionResponse(BaseModel):
    """Response for connection test."""
    success: bool
    message: str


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

        # Dedup: collect items that need embedding
        items_to_embed = []
        for item in items:
            content_hash = hashlib.sha256(item.content.encode("utf-8")).hexdigest()
            existing = await db.execute(
                select(KnowledgeItem).where(
                    KnowledgeItem.project_id == data_source.project_id,
                    KnowledgeItem.content_hash == content_hash,
                )
            )
            if existing.scalar_one_or_none():
                items_skipped += 1
                continue
            items_to_embed.append((item, content_hash))

        # Batch embed
        if items_to_embed:
            texts = [item.content[:2000] for (item, _) in items_to_embed]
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
            for idx, (item, content_hash) in enumerate(items_to_embed):
                try:
                    knowledge_item = KnowledgeItem(
                        project_id=data_source.project_id,
                        data_source_id=data_source.id,
                        agent_source=AgentSource.MANUAL,
                        content_type=DBContentType.DOCUMENTATION,
                        title=item.title,
                        content=item.content[:8000],
                        content_hash=content_hash,
                        embedding=embeddings[idx],
                        external_id=item.external_id,
                        external_url=item.external_url,
                        metadata_=item.metadata or {},
                    )
                    db.add(knowledge_item)
                    items_synced += 1
                except Exception as e:
                    items_failed += 1
                    errors.append(f"Item '{item.title}': {str(e)}")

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
            errors=errors,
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
            new_creds = request.credentials.model_dump(exclude_none=True)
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
    db: AsyncSession = Depends(get_db),
    embedding_service: EmbeddingService = Depends(get_embedding_service),
):
    """Upload a file to the knowledge base."""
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
    if embedding_provider:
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

        # Chunk the document for optimal RAG retrieval
        chunker = ContentChunker()
        chunks = chunker.chunk_text(
            content_item.content,
            content_type=content_item.content_type,
            metadata={"source_file": file.filename},
        )

        if not chunks:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Document could not be split into chunks."
            )

        # Map content type
        content_type_map = {
            "requirement": DBContentType.REQUIREMENT,
            "test_case": DBContentType.TEST_CASE,
            "user_story": DBContentType.USER_STORY,
            "documentation": DBContentType.DOCUMENTATION,
        }
        db_content_type = content_type_map.get(content_item.content_type, DBContentType.DOCUMENTATION)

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
            embeddings = await embedding_service.embed_texts(texts_to_embed)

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
                        "parent_file": file.filename,
                        "chunk_index": i,
                        "total_chunks": total_chunks,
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
        }

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File processing error: {str(e)}"
        )

    finally:
        await handler.disconnect()
        clear_embedding_config()


@router.post("/crawl/{project_id}")
async def crawl_url(
    project_id: str,
    urls: List[str],
    max_depth: int = 1,
    max_pages: int = 10,
    db: AsyncSession = Depends(get_db),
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

    # Create crawler
    config = ConnectorConfig(
        connector_type=ConnectorType.URL_CRAWL,
        project_id=project_id,
        filters={
            "urls": urls,
            "max_depth": max_depth,
            "max_pages": max_pages,
        },
    )
    crawler = URLCrawler(config)

    try:
        async with crawler:
            items = await crawler.fetch()

        return {
            "success": True,
            "items_crawled": len(items),
            "urls_processed": list(crawler.crawled_urls),
        }

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Crawl error: {str(e)}"
        )


# ── Helper Functions ───────────────────────────────────────────────

def _create_connector(data_source: DataSource):
    """Create connector instance from data source."""
    config_blob = _read_connector_config(data_source)
    config = ConnectorConfig(
        connector_type=ConnectorType(data_source.connector_type.value),
        project_id=str(data_source.project_id),
        credentials=config_blob.get("credentials", {}),
        filters=config_blob.get("filters", {}),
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
