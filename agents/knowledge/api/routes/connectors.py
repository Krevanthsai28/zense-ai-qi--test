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

from db import get_db, DataSource, ConnectorType as DBConnectorType, Project, KnowledgeItem, AgentSource, ContentType as DBContentType
from core.embeddings import get_embedding_service, EmbeddingService, set_embedding_config, clear_embedding_config
from connectors import (
    JiraConnector,
    ConfluenceConnector,
    GitHubConnector,
    FileUploadHandler,
    URLCrawler,
    ConnectorConfig,
    ConnectorType,
)


router = APIRouter(prefix="/connectors", tags=["Connectors"])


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
    connector_type: str  # "jira", "confluence", "github", "url_crawl"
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
        config={
            "credentials": request.credentials.model_dump(exclude_none=True),
            "filters": request.filters.model_dump(exclude_none=True) if request.filters else {},
        },
        sync_schedule=request.sync_schedule,
        enabled=request.enabled,
    )

    db.add(data_source)
    await db.commit()
    await db.refresh(data_source)

    return ConnectorResponse(
        id=data_source.id,
        project_id=request.project_id,
        connector_type=request.connector_type,
        name=request.name,
        enabled=request.enabled,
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

    return [
        ConnectorResponse(
            id=ds.id,
            project_id=project_id,
            connector_type=ds.connector_type.value,
            name=ds.name,
            enabled=ds.enabled,
            last_sync=ds.last_sync_at,
            sync_status=ds.sync_status.value if ds.sync_status else None,
        )
        for ds in data_sources
    ]


@router.post("/{connector_id}/sync", response_model=SyncResponse)
async def sync_connector(
    connector_id: UUID,
    db: AsyncSession = Depends(get_db),
    embedding_service: EmbeddingService = Depends(get_embedding_service),
):
    """Trigger a sync for a connector."""
    data_source = await db.get(DataSource, connector_id)
    
    if not data_source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Connector not found"
        )

    started_at = datetime.utcnow()
    
    try:
        # Create connector instance
        connector = _create_connector(data_source)
        
        async with connector:
            result = await connector.sync()

        return SyncResponse(
            connector_id=connector_id,
            status=result.status.value,
            items_synced=result.items_synced,
            items_updated=result.items_updated,
            items_failed=result.items_failed,
            errors=result.errors,
            started_at=started_at,
            completed_at=result.completed_at,
        )

    except Exception as e:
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

        # Process file — extract text content
        content_item = await handler.process_file_stream(
            file.file,
            file.filename or "uploaded_file",
            file.content_type,
        )

        # Persist to the knowledge DB so Explorer and keyword search can see it
        content_hash = hashlib.sha256(content_item.content.encode("utf-8")).hexdigest()

        # Skip if already ingested (same content hash in same project)
        existing = await db.execute(
            select(KnowledgeItem).where(
                KnowledgeItem.project_id == project.id,
                KnowledgeItem.content_hash == content_hash,
            )
        )
        existing_item = existing.scalar_one_or_none()

        if not existing_item:
            content_type_map = {
                "requirement": DBContentType.REQUIREMENT,
                "test_case": DBContentType.TEST_CASE,
                "user_story": DBContentType.USER_STORY,
                "documentation": DBContentType.DOCUMENTATION,
            }
            db_content_type = content_type_map.get(content_item.content_type, DBContentType.DOCUMENTATION)

            # Attempt to generate an embedding; save without one if it fails
            embedding = None
            try:
                embeddings = await embedding_service.embed_texts([content_item.content])
                embedding = embeddings[0]
            except Exception as embed_err:
                print(f"[Upload] Embedding failed (saving without): {embed_err}")

            knowledge_item = KnowledgeItem(
                project_id=project.id,
                agent_source=AgentSource.MANUAL,
                content_type=db_content_type,
                title=content_item.title,
                content=content_item.content,
                content_hash=content_hash,
                embedding=embedding,
                external_id=content_item.external_id,
                metadata_=content_item.metadata,
            )
            db.add(knowledge_item)
            await db.commit()

        return {
            "success": True,
            "external_id": content_item.external_id,
            "title": content_item.title,
            "content_type": content_item.content_type,
            "content_length": len(content_item.content),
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
    config = ConnectorConfig(
        connector_type=ConnectorType(data_source.connector_type.value),
        project_id=str(data_source.project_id),
        credentials=data_source.config.get("credentials", {}),
        filters=data_source.config.get("filters", {}),
        sync_schedule=data_source.sync_schedule,
    )
    return _create_connector_from_config(config)


def _create_connector_from_config(config: ConnectorConfig):
    """Create connector instance from config."""
    connector_map = {
        ConnectorType.JIRA: JiraConnector,
        ConnectorType.CONFLUENCE: ConfluenceConnector,
        ConnectorType.GITHUB: GitHubConnector,
        ConnectorType.FILE_UPLOAD: FileUploadHandler,
        ConnectorType.URL_CRAWL: URLCrawler,
    }

    connector_class = connector_map.get(config.connector_type)
    if not connector_class:
        raise ValueError(f"Unknown connector type: {config.connector_type}")

    return connector_class(config)
