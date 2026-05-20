"""
ZenseAI.QI Knowledge Service - Projects API Routes

API endpoints for project management.
"""

from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from db import get_db, Project, KnowledgeItem, DataSource
from schemas import IntegrationConfig
from core.embeddings import set_embedding_config, clear_embedding_config


router = APIRouter(prefix="/projects", tags=["Projects"])


def _apply_integration_config(integration):
    """Apply integration config to thread-local embedding settings."""
    if not integration:
        return
    set_embedding_config(
        provider=integration.embedding_provider.value if integration.embedding_provider else None,
        azure_endpoint=integration.azure_endpoint,
        azure_api_key=integration.azure_api_key,
        azure_model=integration.azure_model,
        google_api_key=integration.google_api_key,
        google_model=integration.google_model,
        ollama_host=integration.ollama_host,
        ollama_model=integration.ollama_model,
    )


# ── Request/Response Models ────────────────────────────────────────

class ProjectCreate(BaseModel):
    """Request to create a project."""
    external_id: str = Field(..., description="Unique project identifier")
    name: str = Field(..., description="Project display name")
    description: Optional[str] = None
    domain: Optional[str] = Field(None, description="Industry domain (global, bfsi, healthcare, retail, tmt, manufacturing, energy, government, other)")
    metadata: Optional[Dict[str, Any]] = None


class ProjectResponse(BaseModel):
    """Project response."""
    id: UUID
    external_id: str
    name: str
    description: Optional[str] = None
    domain: Optional[str] = None
    items_count: int = 0
    connectors_count: int = 0
    created_at: datetime
    updated_at: datetime


class ProjectStats(BaseModel):
    """Project statistics."""
    project_id: str
    total_items: int = 0
    items_by_type: Dict[str, int] = {}
    items_by_source: Dict[str, int] = {}
    connectors_count: int = 0
    last_sync: Optional[datetime] = None


class ProjectListResponse(BaseModel):
    """Response for listing projects."""
    projects: List[ProjectResponse]
    total: int


# ── Endpoints ──────────────────────────────────────────────────────

@router.post("/", response_model=ProjectResponse)
async def create_project(
    request: ProjectCreate,
    db: AsyncSession = Depends(get_db),
):
    """Create a new project."""
    # Check if project already exists
    existing = await db.execute(
        select(Project).where(Project.external_id == request.external_id)
    )
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Project '{request.external_id}' already exists"
        )

    project = Project(
        external_id=request.external_id,
        name=request.name,
        description=request.description,
        domain=request.domain,  # Save domain field
        metadata_=request.metadata or {},
    )

    db.add(project)
    await db.commit()
    await db.refresh(project)

    return ProjectResponse(
        id=project.id,
        external_id=project.external_id,
        name=project.name,
        description=project.description,
        domain=project.domain,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


@router.get("/", response_model=ProjectListResponse)
async def list_projects(
    skip: int = 0,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
):
    """List all projects."""
    # Get total count
    count_result = await db.execute(select(func.count(Project.id)))
    total = count_result.scalar() or 0

    # Get projects with counts
    result = await db.execute(
        select(Project)
        .offset(skip)
        .limit(limit)
        .order_by(Project.created_at.desc())
    )
    projects = result.scalars().all()

    project_responses = []
    for project in projects:
        # Get item count
        items_count = await db.execute(
            select(func.count(KnowledgeItem.id))
            .where(KnowledgeItem.project_id == project.id)
        )
        items_count = items_count.scalar() or 0

        # Get connectors count
        connectors_count = await db.execute(
            select(func.count(DataSource.id))
            .where(DataSource.project_id == project.id)
        )
        connectors_count = connectors_count.scalar() or 0

        project_responses.append(ProjectResponse(
            id=project.id,
            external_id=project.external_id,
            name=project.name,
            description=project.description,
            domain=project.domain,
            items_count=items_count,
            connectors_count=connectors_count,
            created_at=project.created_at,
            updated_at=project.updated_at,
        ))

    return ProjectListResponse(
        projects=project_responses,
        total=total,
    )


@router.get("/{project_id}", response_model=ProjectResponse)
async def get_project(
    project_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Get a project by ID."""
    result = await db.execute(
        select(Project).where(Project.external_id == project_id)
    )
    project = result.scalar_one_or_none()

    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found"
        )

    # Get counts
    items_count = await db.execute(
        select(func.count(KnowledgeItem.id))
        .where(KnowledgeItem.project_id == project.id)
    )
    items_count = items_count.scalar() or 0

    connectors_count = await db.execute(
        select(func.count(DataSource.id))
        .where(DataSource.project_id == project.id)
    )
    connectors_count = connectors_count.scalar() or 0

    return ProjectResponse(
        id=project.id,
        external_id=project.external_id,
        name=project.name,
        description=project.description,
        items_count=items_count,
        connectors_count=connectors_count,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


@router.get("/{project_id}/stats", response_model=ProjectStats)
async def get_project_stats(
    project_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Get detailed statistics for a project."""
    result = await db.execute(
        select(Project).where(Project.external_id == project_id)
    )
    project = result.scalar_one_or_none()

    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found"
        )

    stats = ProjectStats(project_id=project_id)

    # Total items
    total_result = await db.execute(
        select(func.count(KnowledgeItem.id))
        .where(KnowledgeItem.project_id == project.id)
    )
    stats.total_items = total_result.scalar() or 0

    # Items by type
    type_result = await db.execute(
        select(KnowledgeItem.content_type, func.count(KnowledgeItem.id))
        .where(KnowledgeItem.project_id == project.id)
        .group_by(KnowledgeItem.content_type)
    )
    for content_type, count in type_result:
        stats.items_by_type[content_type.value] = count

    # Items by source
    source_result = await db.execute(
        select(KnowledgeItem.agent_source, func.count(KnowledgeItem.id))
        .where(KnowledgeItem.project_id == project.id)
        .group_by(KnowledgeItem.agent_source)
    )
    for agent_source, count in source_result:
        stats.items_by_source[agent_source.value] = count

    # Connectors count
    connectors_result = await db.execute(
        select(func.count(DataSource.id))
        .where(DataSource.project_id == project.id)
    )
    stats.connectors_count = connectors_result.scalar() or 0

    # Last sync
    sync_result = await db.execute(
        select(func.max(DataSource.last_sync_at))
        .where(DataSource.project_id == project.id)
    )
    stats.last_sync = sync_result.scalar()

    return stats


@router.delete("/{project_id}")
async def delete_project(
    project_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Delete a project and all its data."""
    result = await db.execute(
        select(Project).where(Project.external_id == project_id)
    )
    project = result.scalar_one_or_none()

    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found"
        )

    await db.delete(project)
    await db.commit()

    return {"status": "deleted", "project_id": project_id}


# ── Bulk Items Import ──────────────────────────────────────────────


class BulkItemCreate(BaseModel):
    """Single item for bulk import."""
    title: str = Field(..., description="Item title (e.g., user story title)")
    content: str = Field(..., description="Item content (e.g., user story with ACs)")
    content_type: str = Field(default="user_story", description="Content type: user_story, test_case, requirement, etc.")
    external_id: Optional[str] = Field(None, description="External ID for tracking")
    external_url: Optional[str] = Field(None, description="Link to source (e.g., Jira)")
    metadata: Optional[Dict[str, Any]] = Field(default_factory=dict, description="Additional metadata")


class BulkItemsRequest(BaseModel):
    """Request for bulk item import."""
    project_id: str = Field(..., description="Target project external ID")
    agent_source: str = Field(default="deepspeci", description="Source agent (deepspeci, casegeni, etc.)")
    items: List[BulkItemCreate] = Field(..., min_length=1, description="Items to import")
    skip_duplicates: bool = Field(default=True, description="Skip items with same content hash")
    integration: Optional[IntegrationConfig] = Field(None, description="Per-request embedding provider config")


class BulkItemsResponse(BaseModel):
    """Response from bulk import."""
    success: bool
    project_id: str
    items_created: int
    items_updated: int = 0
    items_skipped: int
    errors: List[str] = Field(default_factory=list)


@router.post("/{project_id}/items/bulk", response_model=BulkItemsResponse)
async def bulk_create_items(
    project_id: str,
    request: BulkItemsRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Bulk import items into a project.
    
    Use this to save approved user stories, test cases, etc. from agents
    back into the Knowledge Base for future reference.
    """
    from core.embeddings import get_embedding_service
    
    # Apply integration config if provided (so embedding uses correct provider)
    _apply_integration_config(request.integration)
    
    try:
        # Get project
        result = await db.execute(
            select(Project).where(Project.external_id == project_id)
        )
        project = result.scalar_one_or_none()
        
        if not project:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Project '{project_id}' not found"
            )
        
        # Get embedding service
        embedding_service = get_embedding_service()
        
        items_created = 0
        items_updated = 0
        items_skipped = 0
        errors = []
        
        # Map string content_type to enum
        from db import ContentType, AgentSource
        
        content_type_map = {
            "user_story": ContentType.USER_STORY,
            "requirement": ContentType.REQUIREMENT,
            "acceptance_criteria": ContentType.ACCEPTANCE_CRITERIA,
            "test_case": ContentType.TEST_CASE,
            "test_scenario": ContentType.TEST_SCENARIO,
            "feature": ContentType.FEATURE,
            "documentation": ContentType.DOCUMENTATION,
            "standard": ContentType.STANDARD,
            "other": ContentType.OTHER,
        }
        
        agent_source_map = {
            "deepspeci": AgentSource.DEEPSPECI,
            "casegeni": AgentSource.CASEGENI,
            "secure_xi": AgentSource.SECURE_XI,
            "game_xi": AgentSource.GAME_XI,
            "perf_xi": AgentSource.PERF_XI,
            "accessibility": AgentSource.ACCESSIBILITY,
            "autoplaypilot": AgentSource.AUTOPLAYPILOT,
            "manual": AgentSource.MANUAL,
        }
        
        agent_source = agent_source_map.get(request.agent_source.lower(), AgentSource.MANUAL)
        
        # ── Phase 1: Dedup check — determine which items need embedding ──
        # This avoids embedding items we'll skip, and lets us batch all
        # embeddings in a single API call (much faster than one-at-a-time).
        
        items_to_embed = []  # (index, item, content_hash, content_type, "create"|"update", existing_item?)
        
        for idx, item in enumerate(request.items):
            try:
                content_hash = embedding_service.content_hash(item.content)
                content_type = content_type_map.get(
                    item.content_type.lower(), 
                    ContentType.OTHER
                )
                
                existing_item = None
                
                if item.external_id:
                    result_existing = await db.execute(
                        select(KnowledgeItem).where(
                            KnowledgeItem.project_id == project.id,
                            KnowledgeItem.external_id == item.external_id,
                            KnowledgeItem.content_type == content_type,
                        ).order_by(KnowledgeItem.updated_at.desc())
                    )
                    existing_item = result_existing.scalars().first()
                
                if existing_item:
                    if existing_item.content_hash == content_hash:
                        items_skipped += 1
                        continue
                    # Content changed — needs new embedding
                    items_to_embed.append((idx, item, content_hash, content_type, "update", existing_item))
                    continue
                
                # No external_id match — check content hash for dedup
                if request.skip_duplicates:
                    existing_hash = await db.execute(
                        select(KnowledgeItem).where(
                            KnowledgeItem.project_id == project.id,
                            KnowledgeItem.content_hash == content_hash,
                        )
                    )
                    if existing_hash.scalars().first():
                        items_skipped += 1
                        continue
                
                items_to_embed.append((idx, item, content_hash, content_type, "create", None))
                
            except Exception as e:
                errors.append(f"Error processing '{item.title}': {str(e)}")
        
        # ── Phase 2: Batch embed all texts at once ──
        if items_to_embed:
            texts_to_embed = [item.content for (_, item, *_rest) in items_to_embed]
            
            try:
                all_embeddings = await embedding_service.embed_texts(texts_to_embed)
            except Exception as e:
                # If batch embedding fails entirely, report it
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Embedding generation failed: {str(e)}"
                )
            
            # ── Phase 3: Persist items with their embeddings ──
            for embed_idx, (_, item, content_hash, content_type, action, existing_item) in enumerate(items_to_embed):
                try:
                    embedding = all_embeddings[embed_idx]
                    
                    if action == "update":
                        existing_item.title = item.title
                        existing_item.content = item.content
                        existing_item.content_hash = content_hash
                        existing_item.embedding = embedding
                        existing_item.version = (existing_item.version or 1) + 1
                        existing_item.metadata_ = {**(existing_item.metadata_ or {}), **(item.metadata or {})}
                        existing_item.updated_at = datetime.utcnow()
                        items_updated += 1
                    else:
                        knowledge_item = KnowledgeItem(
                            project_id=project.id,
                            agent_source=agent_source,
                            content_type=content_type,
                            title=item.title,
                            content=item.content,
                            content_hash=content_hash,
                            embedding=embedding,
                            external_id=item.external_id,
                            external_url=item.external_url,
                            metadata_=item.metadata or {},
                        )
                        db.add(knowledge_item)
                        items_created += 1
                        
                except Exception as e:
                    errors.append(f"Error saving '{item.title}': {str(e)}")
        
        await db.commit()
        
        return BulkItemsResponse(
            success=len(errors) == 0,
            project_id=project_id,
            items_created=items_created,
            items_updated=items_updated,
            items_skipped=items_skipped,
            errors=errors,
        )
    finally:
        clear_embedding_config()
