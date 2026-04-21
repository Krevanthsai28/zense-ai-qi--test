"""
ZenseAI.QI Knowledge Service - Core API Routes

Implements /health, /ingest, /retrieve, /search endpoints.
"""

from datetime import datetime
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, func, text
from sqlalchemy.ext.asyncio import AsyncSession

from db import get_db, Project, KnowledgeItem, KnowledgeRelationship, AgentSource, ContentType
from schemas import (
    HealthResponse, IngestRequest, IngestResponse,
    RetrieveRequest, RetrieveResponse, RetrieveItem,
    SearchRequest, SearchResponse, SearchModeEnum,
    AgentSourceEnum, ContentTypeEnum, IntegrationConfig,
)
from core.config import settings
from core.embeddings import (
    get_embedding_service, EmbeddingService,
    set_embedding_config, clear_embedding_config,
)
from core.chunking import get_content_chunker, ContentChunker


router = APIRouter()


def _apply_integration_config(integration: Optional[IntegrationConfig]):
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


# ── Health Check ───────────────────────────────────────────────────

@router.get("/health", response_model=HealthResponse, tags=["Health"])
async def health_check(db: AsyncSession = Depends(get_db)):
    """Check service health and database connectivity."""
    try:
        # Check database connection
        await db.execute(text("SELECT 1"))
        db_status = "connected"
    except Exception as e:
        db_status = f"error: {str(e)}"
    
    return HealthResponse(
        status="healthy" if db_status == "connected" else "degraded",
        database=db_status,
        timestamp=datetime.utcnow(),
    )


# ── Ingest ─────────────────────────────────────────────────────────

@router.post("/ingest", response_model=IngestResponse, tags=["Core"])
async def ingest_content(
    request: IngestRequest,
    db: AsyncSession = Depends(get_db),
    embedding_service: EmbeddingService = Depends(get_embedding_service),
    chunker: ContentChunker = Depends(get_content_chunker),
):
    """
    Ingest content into the knowledge base.
    
    - Creates project if it doesn't exist
    - Generates embeddings for content
    - Deduplicates based on content hash
    - Creates relationships between items
    - Supports per-request embedding provider override via integration config
    """
    # Apply integration config if provided
    _apply_integration_config(request.integration)
    
    try:
        errors = []
        items_ingested = 0
        items_updated = 0
        items_skipped = 0
        
        # Get or create project
        project = await _get_or_create_project(
            db, request.project_id, request.create_project_if_missing
        )
        if not project:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Project '{request.project_id}' not found and create_project_if_missing=False"
            )
        
        # Process each item
        created_items = {}  # Map external_id/title to created item
        
        for item in request.items:
            try:
                # Generate content hash for deduplication
                content_hash = embedding_service.content_hash(item.content)
                
                # Check if item already exists
                existing = await db.execute(
                    select(KnowledgeItem).where(
                        KnowledgeItem.project_id == project.id,
                        KnowledgeItem.content_hash == content_hash,
                    )
                )
                existing_item = existing.scalar_one_or_none()
                
                if existing_item:
                    # Update if content changed
                    if existing_item.title != item.title:
                        existing_item.title = item.title
                        existing_item.version += 1
                        items_updated += 1
                    else:
                        items_skipped += 1
                    created_items[item.external_id or item.title] = existing_item
                    continue
                
                # Generate embedding
                embeddings = await embedding_service.embed_texts([item.content])
                
                # Create knowledge item
                knowledge_item = KnowledgeItem(
                    project_id=project.id,
                    agent_source=AgentSource(request.agent_source.value),
                    content_type=ContentType(item.content_type.value),
                    title=item.title,
                    content=item.content,
                    content_hash=content_hash,
                    embedding=embeddings[0],
                    external_id=item.external_id,
                    external_url=item.external_url,
                    metadata_=item.metadata,
                )
                
                db.add(knowledge_item)
                await db.flush()  # Get ID
                
                created_items[item.external_id or item.title] = knowledge_item
                items_ingested += 1
                
            except Exception as e:
                errors.append(f"Error processing '{item.title}': {str(e)}")
        
        # Create relationships
        relationships_created = 0
        for rel in request.relationships:
            try:
                source = created_items.get(rel.source_id)
                target = created_items.get(rel.target_id)
                
                if source and target:
                    relationship = KnowledgeRelationship(
                        source_item_id=source.id,
                        target_item_id=target.id,
                        relationship_type=rel.relationship_type.value,
                        confidence_score=rel.confidence_score,
                    )
                    db.add(relationship)
                    relationships_created += 1
            except Exception as e:
                errors.append(f"Error creating relationship: {str(e)}")
        
        await db.commit()
        
        return IngestResponse(
            success=len(errors) == 0,
            project_id=request.project_id,
            items_ingested=items_ingested,
            items_updated=items_updated,
            items_skipped=items_skipped,
            relationships_created=relationships_created,
            errors=errors,
        )
    finally:
        # Clear per-request config
        clear_embedding_config()


# ── Retrieve ───────────────────────────────────────────────────────

@router.post("/retrieve", response_model=RetrieveResponse, tags=["Core"])
async def retrieve_content(
    request: RetrieveRequest,
    db: AsyncSession = Depends(get_db),
    embedding_service: EmbeddingService = Depends(get_embedding_service),
):
    """
    Retrieve relevant content using vector similarity search.
    
    - Generates embedding for query
    - Finds similar items using cosine similarity
    - Applies filters and returns ranked results
    """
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
    
    # Generate query embedding
    query_embedding = await embedding_service.embed_query(request.query)
    
    # Build query with vector similarity
    # Using pgvector's <=> operator for cosine distance
    similarity_expr = (1 - KnowledgeItem.embedding.cosine_distance(query_embedding)).label("similarity")
    
    query = (
        select(KnowledgeItem, similarity_expr)
        .where(KnowledgeItem.embedding.isnot(None))
    )
    
    # Project filter
    if request.include_global:
        global_project = await db.execute(
            select(Project).where(Project.external_id == "global")
        )
        global_project = global_project.scalar_one_or_none()
        project_ids = [project.id]
        if global_project:
            project_ids.append(global_project.id)
        query = query.where(KnowledgeItem.project_id.in_(project_ids))
    else:
        query = query.where(KnowledgeItem.project_id == project.id)
    
    # Apply filters
    if request.filters.agent_source:
        sources = [AgentSource(s.value) for s in request.filters.agent_source]
        query = query.where(KnowledgeItem.agent_source.in_(sources))
    
    if request.filters.content_type:
        types = [ContentType(t.value) for t in request.filters.content_type]
        query = query.where(KnowledgeItem.content_type.in_(types))
    
    if request.filters.external_id:
        query = query.where(KnowledgeItem.external_id == request.filters.external_id)
    
    # Order by similarity and limit
    query = query.order_by(similarity_expr.desc()).limit(request.limit)
    
    result = await db.execute(query)
    rows = result.all()
    
    # Filter by minimum score and build response
    items = []
    for item, similarity in rows:
        if similarity >= request.filters.min_score:
            items.append(RetrieveItem(
                id=item.id,
                title=item.title,
                content=item.content,
                content_type=ContentTypeEnum(item.content_type.value),
                agent_source=AgentSourceEnum(item.agent_source.value),
                external_id=item.external_id,
                external_url=item.external_url,
                similarity_score=float(similarity),
                metadata=item.metadata_ or {},
            ))
    
    return RetrieveResponse(
        success=True,
        query=request.query,
        project_id=request.project_id,
        items=items,
        total_count=len(items),
    )


# ── Search ─────────────────────────────────────────────────────────

@router.post("/search", response_model=SearchResponse, tags=["Core"])
async def search_content(
    request: SearchRequest,
    db: AsyncSession = Depends(get_db),
    embedding_service: EmbeddingService = Depends(get_embedding_service),
):
    """
    Hybrid search combining vector similarity and keyword matching.
    
    - VECTOR: Pure embedding similarity
    - KEYWORD: PostgreSQL full-text search
    - HYBRID: Combines both with weighted scoring
    - Supports per-request embedding provider override via integration config
    """
    # Apply integration config if provided
    _apply_integration_config(request.integration)
    
    try:
        items = []
        min_score = request.filters.min_score if request.filters else 0.3
        
        if request.search_mode == SearchModeEnum.KEYWORD:
            # Full-text search using tsvector
            items = await _keyword_search(db, request)
            items = _filter_by_relevance(items, min_score)
        
        elif request.search_mode == SearchModeEnum.VECTOR:
            # Pure vector search
            items = await _vector_search(db, request, embedding_service)
            items = _filter_by_relevance(items, min_score)
        
        else:  # HYBRID
            # Combine both approaches
            vector_items = await _vector_search(db, request, embedding_service)
            keyword_items = await _keyword_search(db, request)
            
            # Merge results with weighted scoring and filter by min_score
            items = _merge_search_results(
                vector_items, keyword_items,
                min_combined_score=min_score
            )
        
        return SearchResponse(
            success=True,
            query=request.query,
            search_mode=request.search_mode,
            items=items[:request.limit],
            total_count=len(items),
        )
    finally:
        # Clear per-request config
        clear_embedding_config()


# ── List Items ─────────────────────────────────────────────────────

@router.get("/items/{project_id}", response_model=SearchResponse, tags=["Core"])
async def list_items(
    project_id: str,
    limit: int = 20,
    offset: int = 0,
    content_type: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """
    List knowledge items for a project (no search query required).
    
    Returns the most recently updated items for browsing.
    Useful for showing initial content before user searches.
    """
    # Get project
    result = await db.execute(
        select(Project).where(Project.external_id == project_id)
    )
    project = result.scalar_one_or_none()
    
    if not project:
        return SearchResponse(
            success=True,
            query="",
            search_mode=SearchModeEnum.KEYWORD,
            items=[],
            total_count=0,
        )
    
    # Build query
    query = select(KnowledgeItem).where(KnowledgeItem.project_id == project.id)
    
    # Filter by content type if specified
    if content_type and content_type != 'all':
        try:
            ct_enum = ContentType(content_type)
            query = query.where(KnowledgeItem.content_type == ct_enum)
        except ValueError:
            pass  # Invalid content type, ignore filter
    
    # Order by updated_at desc (most recent first)
    query = query.order_by(KnowledgeItem.updated_at.desc())
    
    # Get total count
    count_query = select(func.count(KnowledgeItem.id)).where(
        KnowledgeItem.project_id == project.id
    )
    if content_type and content_type != 'all':
        try:
            ct_enum = ContentType(content_type)
            count_query = count_query.where(KnowledgeItem.content_type == ct_enum)
        except ValueError:
            pass
    
    total_result = await db.execute(count_query)
    total_count = total_result.scalar() or 0
    
    # Apply pagination
    query = query.offset(offset).limit(limit)
    
    result = await db.execute(query)
    items = result.scalars().all()
    
    # Build response items
    response_items = []
    for item in items:
        response_items.append(RetrieveItem(
            id=item.id,
            title=item.title,
            content=item.content[:500] + "..." if len(item.content) > 500 else item.content,
            content_type=ContentTypeEnum(item.content_type.value),
            agent_source=AgentSourceEnum(item.agent_source.value),
            external_id=item.external_id,
            external_url=item.external_url,
            similarity_score=None,
            metadata=item.metadata_ or {},
        ))
    
    return SearchResponse(
        success=True,
        query="",
        search_mode=SearchModeEnum.KEYWORD,
        items=response_items,
        total_count=total_count,
    )


# ── Helper Functions ───────────────────────────────────────────────

async def _get_or_create_project(
    db: AsyncSession,
    external_id: str,
    create_if_missing: bool = True,
) -> Optional[Project]:
    """Get or create a project by external ID."""
    result = await db.execute(
        select(Project).where(Project.external_id == external_id)
    )
    project = result.scalar_one_or_none()
    
    if not project and create_if_missing:
        project = Project(
            external_id=external_id,
            name=external_id,  # Default name is the ID
        )
        db.add(project)
        await db.flush()
    
    return project


async def _vector_search(
    db: AsyncSession,
    request: SearchRequest,
    embedding_service: EmbeddingService,
) -> List[RetrieveItem]:
    """Perform vector similarity search."""
    query_embedding = await embedding_service.embed_query(request.query)
    
    similarity_expr = (1 - KnowledgeItem.embedding.cosine_distance(query_embedding)).label("similarity")
    
    query = (
        select(KnowledgeItem, similarity_expr)
        .where(KnowledgeItem.embedding.isnot(None))
    )
    
    # Apply project filter if specified
    if request.project_id:
        project = await db.execute(
            select(Project).where(Project.external_id == request.project_id)
        )
        project = project.scalar_one_or_none()
        if project:
            query = query.where(KnowledgeItem.project_id == project.id)
    
    # Apply filters
    if request.filters.agent_source:
        sources = [AgentSource(s.value) for s in request.filters.agent_source]
        query = query.where(KnowledgeItem.agent_source.in_(sources))
    
    if request.filters.content_type:
        types = [ContentType(t.value) for t in request.filters.content_type]
        query = query.where(KnowledgeItem.content_type.in_(types))
    
    query = query.order_by(similarity_expr.desc()).limit(request.limit * 2)
    
    result = await db.execute(query)
    rows = result.all()
    
    items = []
    for item, similarity in rows:
        if similarity >= request.filters.min_score:
            items.append(RetrieveItem(
                id=item.id,
                title=item.title,
                content=item.content,
                content_type=ContentTypeEnum(item.content_type.value),
                agent_source=AgentSourceEnum(item.agent_source.value),
                external_id=item.external_id,
                external_url=item.external_url,
                similarity_score=float(similarity),
                metadata=item.metadata_ or {},
            ))
    
    return items


async def _keyword_search(
    db: AsyncSession,
    request: SearchRequest,
) -> List[RetrieveItem]:
    """Perform full-text keyword search."""
    # Use PostgreSQL full-text search
    search_query = func.plainto_tsquery('english', request.query)
    rank_expr = func.ts_rank(KnowledgeItem.tsv, search_query).label("rank")
    
    query = (
        select(KnowledgeItem, rank_expr)
        .where(KnowledgeItem.tsv.op('@@')(search_query))
    )
    
    # Apply project filter if specified
    if request.project_id:
        project = await db.execute(
            select(Project).where(Project.external_id == request.project_id)
        )
        project = project.scalar_one_or_none()
        if project:
            query = query.where(KnowledgeItem.project_id == project.id)
    
    # Apply filters
    if request.filters.agent_source:
        sources = [AgentSource(s.value) for s in request.filters.agent_source]
        query = query.where(KnowledgeItem.agent_source.in_(sources))
    
    if request.filters.content_type:
        types = [ContentType(t.value) for t in request.filters.content_type]
        query = query.where(KnowledgeItem.content_type.in_(types))
    
    query = query.order_by(rank_expr.desc()).limit(request.limit * 2)
    
    result = await db.execute(query)
    rows = result.all()
    
    items = []
    for item, rank in rows:
        items.append(RetrieveItem(
            id=item.id,
            title=item.title,
            content=item.content,
            content_type=ContentTypeEnum(item.content_type.value),
            agent_source=AgentSourceEnum(item.agent_source.value),
            external_id=item.external_id,
            external_url=item.external_url,
            similarity_score=float(rank),  # Use rank as score
            metadata=item.metadata_ or {},
        ))
    
    return items


def _filter_by_relevance(
    items: List[RetrieveItem],
    min_score: float = 0.3,
    relative_threshold: float = 0.90,
) -> List[RetrieveItem]:
    """Filter search results by absolute and relative score thresholds.
    
    Args:
        items: List of search results with similarity_score
        min_score: Minimum absolute score threshold
        relative_threshold: Items must be within this % of top score
    
    Returns:
        Filtered list of items meeting both thresholds
    """
    if not items:
        return items
    
    # Get top score for relative filtering
    top_score = items[0].similarity_score or 0
    relative_min = top_score * relative_threshold
    
    return [
        item for item in items
        if (item.similarity_score or 0) >= min_score 
        and (item.similarity_score or 0) >= relative_min
    ]


def _merge_search_results(
    vector_items: List[RetrieveItem],
    keyword_items: List[RetrieveItem],
    vector_weight: float = 0.7,
    keyword_weight: float = 0.3,
    min_combined_score: float = 0.3,
    relative_threshold: float = 0.90,  # Items must be within 90% of top score
) -> List[RetrieveItem]:
    """Merge vector and keyword search results with weighted scoring.
    
    Items that appear in both searches get a boost.
    Items are filtered by:
    1. Minimum combined score (absolute threshold)
    2. Relative threshold - must be within X% of the best score
    """
    # Create lookup by ID
    scores = {}
    items_by_id = {}
    found_in_both = set()
    
    # Track items found in vector search
    vector_ids = set()
    for item in vector_items:
        item_id = str(item.id)
        vector_ids.add(item_id)
        scores[item_id] = (item.similarity_score or 0) * vector_weight
        items_by_id[item_id] = item
    
    # Add keyword search results with boost for items in both
    for item in keyword_items:
        item_id = str(item.id)
        keyword_score = (item.similarity_score or 0) * keyword_weight
        if item_id in scores:
            # Found in both - add keyword score and apply boost
            scores[item_id] += keyword_score
            scores[item_id] *= 1.2  # 20% boost for appearing in both searches
            found_in_both.add(item_id)
        else:
            scores[item_id] = keyword_score
            items_by_id[item_id] = item
    
    # Sort by combined score
    sorted_ids = sorted(scores.keys(), key=lambda x: scores[x], reverse=True)
    
    # Get top score for relative filtering
    top_score = scores[sorted_ids[0]] if sorted_ids else 0
    relative_min = top_score * relative_threshold
    
    # Build result with updated scores, filtering by minimum score and relative threshold
    result = []
    for item_id in sorted_ids:
        combined_score = scores[item_id]
        # Apply both absolute and relative thresholds
        if combined_score >= min_combined_score and combined_score >= relative_min:
            item = items_by_id[item_id]
            item.similarity_score = combined_score
            result.append(item)
    
    return result
