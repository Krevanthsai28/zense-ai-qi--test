"""
ZenseAI.QI Knowledge Service - Core API Routes

Implements /health, /ingest, /retrieve, /search endpoints.
"""

import logging
from datetime import datetime
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, func, text, delete as sa_delete
from sqlalchemy.ext.asyncio import AsyncSession

from db import get_db, Project, KnowledgeItem, KnowledgeRelationship, RAGFeedback, AgentSource, ContentType, DataSource
from db import ConnectorType as DBConnectorType
from connectors import AzureSearchConnector, ConnectorConfig, ConnectorType
from schemas import (
    HealthResponse, IngestRequest, IngestResponse,
    RetrieveRequest, RetrieveResponse, RetrieveItem,
    SearchRequest, SearchResponse, SearchModeEnum,
    AgentSourceEnum, ContentTypeEnum, IntegrationConfig,
    FeedbackRequest, FeedbackStatsItem, FeedbackStatsResponse,
)
from core.config import settings
from core.embeddings import (
    get_embedding_service, EmbeddingService,
    set_embedding_config, clear_embedding_config,
)
from core.chunking import get_content_chunker, ContentChunker


logger = logging.getLogger("knowledge.core")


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
        logger.warning(f"[retrieve] Project '{request.project_id}' not found")
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{request.project_id}' not found"
        )
    
    # Debug: Check how many knowledge items exist for this project
    all_items_count = await db.execute(
        select(func.count(KnowledgeItem.id)).where(KnowledgeItem.project_id == project.id)
    )
    total_items = all_items_count.scalar()
    
    items_with_embedding = await db.execute(
        select(func.count(KnowledgeItem.id)).where(
            (KnowledgeItem.project_id == project.id) & 
            (KnowledgeItem.embedding.isnot(None))
        )
    )
    items_with_embedding_count = items_with_embedding.scalar()
    
    logger.info(f"[retrieve] Project '{request.project_id}': total_items={total_items}, items_with_embedding={items_with_embedding_count}")

    
    # Generate query embedding (use integration override if provided)
    if request.integration:
        set_embedding_config(
            provider=request.integration.embedding_provider.value if request.integration.embedding_provider else None,
            azure_endpoint=request.integration.azure_endpoint,
            azure_api_key=request.integration.azure_api_key,
            azure_model=request.integration.azure_model,
            google_api_key=request.integration.google_api_key,
            google_model=request.integration.google_model,
            ollama_host=request.integration.ollama_host,
            ollama_model=request.integration.ollama_model,
        )
    try:
        query_embedding = await embedding_service.embed_query(request.query)
        logger.info(f"[retrieve] Query '{request.query[:50]}...' embedded (size: {len(query_embedding) if query_embedding else 0})")
    finally:
        if request.integration:
            clear_embedding_config()
    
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
    
    logger.info(f"[retrieve] Found {len(rows)} similar items for project '{request.project_id}', query limit: {request.limit}")
    
    # Filter by minimum score and build response
    items = []
    filtered_count = 0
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
        else:
            filtered_count += 1
            if filtered_count <= 3:  # Log first 3 filtered items to debug threshold
                logger.debug(f"[retrieve] Filtered out '{item.title[:40]}...' (score: {similarity:.4f} < {request.filters.min_score})")
    
    logger.info(f"[retrieve] After min_score filter ({request.filters.min_score}): {len(items)} items returned (filtered_out: {filtered_count})")

    # Also query any azure_search connectors on this project
    project_ids_to_check = [request.project_id]
    if request.project_id != "global" and request.include_global:
        project_ids_to_check.append("global")
    connector_items = await _fetch_azure_search_connectors(
        db, request.query,
        project_external_ids=project_ids_to_check,
        limit=request.limit,
    )
    if connector_items:
        seen_ids = {str(i.external_id) for i in items if i.external_id}
        for ci in connector_items:
            if ci.external_id and ci.external_id not in seen_ids:
                items.append(ci)
                seen_ids.add(ci.external_id)
        logger.info(f"[retrieve] Azure Search connectors added {len(connector_items)} items")

    return RetrieveResponse(
        success=True,
        query=request.query,
        project_id=request.project_id,
        items=items,
        total_count=len(items),
    )


# ── Azure AI Search Live Fetch Helper ──────────────────────────────────────
# Used by /retrieve and /search to augment pgvector results with live results
# from any Azure AI Search connectors attached to the requested KB project.
# These connectors are NOT synced to pgvector — their content lives exclusively
# in Azure AI Search, so they must be queried directly.

async def _fetch_azure_search_connectors(
    db: AsyncSession,
    query: str,
    project_external_ids: Optional[List[str]] = None,
    data_source_ids: Optional[List[str]] = None,
    limit: int = 8,
) -> List[RetrieveItem]:
    """Perform a live search against every active azure_search DataSource
    attached to the given projects (or explicitly listed by UUID).

    ``project_external_ids`` — KB project external IDs (e.g. "global", "theaa")
    ``data_source_ids``      — explicit DataSource UUIDs (legacy connector:: path)

    Both lists can be supplied simultaneously; results are merged.
    """
    from uuid import UUID as _UUID

    conditions = [
        DataSource.connector_type == DBConnectorType.AZURE_SEARCH,
        DataSource.is_active.is_(True),
    ]

    if data_source_ids and project_external_ids:
        try:
            uuids = [_UUID(ds_id) for ds_id in data_source_ids]
        except (ValueError, TypeError):
            uuids = []
        # Lookup connectors by UUID OR by project membership
        proj_res = await db.execute(
            select(Project).where(Project.external_id.in_(project_external_ids))
        )
        proj_pks = [p.id for p in proj_res.scalars().all()]
        from sqlalchemy import or_
        conditions.append(
            or_(DataSource.id.in_(uuids), DataSource.project_id.in_(proj_pks))
        )
    elif data_source_ids:
        try:
            uuids = [_UUID(ds_id) for ds_id in data_source_ids]
        except (ValueError, TypeError):
            return []
        conditions.append(DataSource.id.in_(uuids))
    elif project_external_ids:
        proj_res = await db.execute(
            select(Project).where(Project.external_id.in_(project_external_ids))
        )
        proj_pks = [p.id for p in proj_res.scalars().all()]
        if not proj_pks:
            return []
        conditions.append(DataSource.project_id.in_(proj_pks))
    else:
        return []

    ds_result = await db.execute(select(DataSource).where(*conditions))
    gw_connectors = ds_result.scalars().all()
    if not gw_connectors:
        return []

    items: List[RetrieveItem] = []
    for ds in gw_connectors:
        try:
            config_dict = ds.connection_config or {}
            # Credentials are stored nested under the 'credentials' key
            credentials = config_dict.get("credentials") or config_dict
            conn_cfg = ConnectorConfig(
                connector_type=ConnectorType.AZURE_SEARCH,
                project_id=str(ds.project_id or ""),
                credentials=credentials,
                filters=config_dict.get("filters") or {},
            )
            connector = AzureSearchConnector(conn_cfg)
            await connector.connect()
            if not connector.is_connected:
                logger.warning(f"[kb] Azure Search connector '{ds.name}' failed to connect — skipping")
                continue

            raw_items = await connector.search_by_query(query, limit=limit)
            await connector.disconnect()

            for ri in raw_items:
                items.append(RetrieveItem(
                    id=ds.id,
                    title=ri.title,
                    content=ri.content,
                    content_type=ContentTypeEnum("documentation"),
                    agent_source=AgentSourceEnum("manual"),
                    external_id=ri.external_id,
                    external_url=ri.external_url,
                    similarity_score=0.75,
                    metadata={
                        **ri.metadata,
                        "connector_source": "azure_search",
                        "connector_name": ds.name,
                        "connector_id": str(ds.id),
                    },
                ))
        except Exception as exc:
            logger.warning(f"[kb] Azure Search connector '{ds.name}' live fetch failed: {exc}")

    return items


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

        # ── Azure AI Search connector fetch ───────────────────────────────────
        # Azure AI Search connectors are NOT synced to pgvector — their content
        # must be fetched live.  Two call paths:
        #   a) Explicit connector UUIDs via data_source_ids  → search those
        #      connectors; if results found, return immediately (no pgvector).
        #   b) Project-scoped search (project_id)            → also pull from
        #      any azure_search connectors on that EXACT project (never
        #      auto-included "global" connectors — those only fire when the
        #      caller explicitly searches project_id="global", i.e. the user
        #      selected Global in the agent's KB option).
        azure_connector_items: List[RetrieveItem] = []

        if request.filters and request.filters.data_source_ids:
            azure_connector_items = await _fetch_azure_search_connectors(
                db, request.query,
                data_source_ids=request.filters.data_source_ids,
                limit=request.limit,
            )
            if azure_connector_items:
                # Connector-only search: return live results, skip pgvector
                return SearchResponse(
                    success=True,
                    query=request.query,
                    search_mode=request.search_mode,
                    items=azure_connector_items[:request.limit],
                    total_count=len(azure_connector_items),
                )
        elif request.project_id:
            azure_connector_items = await _fetch_azure_search_connectors(
                db, request.query,
                project_external_ids=[request.project_id],
                limit=request.limit,
            )

        # ── pgvector search ────────────────────────────────────────────────
        # Get feedback scores for this project to boost/penalize results
        feedback_scores = {}
        if request.project_id:
            project_result = await db.execute(
                select(Project).where(Project.external_id == request.project_id)
            )
            proj = project_result.scalar_one_or_none()
            if proj:
                feedback_scores = await _get_feedback_scores(db, proj.id)
        
        if request.search_mode == SearchModeEnum.KEYWORD:
            items = await _keyword_search(db, request)
            items = _filter_by_relevance(items, min_score)

        elif request.search_mode == SearchModeEnum.VECTOR:
            try:
                items = await _vector_search(db, request, embedding_service)
                items = _filter_by_relevance(items, min_score)
            except Exception as e:
                print(f"[Search] Vector search failed, falling back to keyword: {e}")
                items = await _keyword_search(db, request)
                items = _filter_by_relevance(items, min_score)

        else:  # HYBRID
            try:
                vector_items = await _vector_search(db, request, embedding_service)
            except Exception as e:
                print(f"[Search] Vector search failed in hybrid mode, using keyword only: {e}")
                vector_items = []
            keyword_items = await _keyword_search(db, request)
            items = _merge_search_results(
                vector_items, keyword_items,
                min_combined_score=min_score
            )
        
        # Apply feedback boost/penalty
        if feedback_scores:
            items = _apply_feedback_boost(items, feedback_scores)

        # Merge azure_search connector results with pgvector results
        if azure_connector_items:
            seen_ids = {str(i.external_id) for i in items if i.external_id}
            for ci in azure_connector_items:
                if ci.external_id and ci.external_id not in seen_ids:
                    items.append(ci)
                    seen_ids.add(ci.external_id)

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


# ── Analytics ──────────────────────────────────────────────────────

@router.get("/analytics/kb-growth/{project_id}", tags=["Analytics"])
async def kb_growth(
    project_id: str,
    days: int = 30,
    db: AsyncSession = Depends(get_db),
):
    """Get KB item creation counts grouped by day for time-series charts."""
    from datetime import timedelta

    result = await db.execute(
        select(Project).where(Project.external_id == project_id)
    )
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")

    cutoff = datetime.utcnow() - timedelta(days=days)

    rows = (await db.execute(
        select(
            func.date_trunc('day', KnowledgeItem.created_at).label("day"),
            func.count().label("cnt"),
        )
        .where(
            KnowledgeItem.project_id == project.id,
            KnowledgeItem.created_at >= cutoff,
        )
        .group_by("day")
        .order_by("day")
    )).all()

    points = []
    cumulative = 0
    for day, cnt in rows:
        cumulative += cnt
        points.append({
            "date": day.strftime("%Y-%m-%d") if hasattr(day, "strftime") else str(day)[:10],
            "count": cnt,
            "cumulative": cumulative,
        })

    return {"project_id": project_id, "days": days, "points": points}


# ── RAG Feedback ───────────────────────────────────────────────────

@router.post("/feedback", tags=["Feedback"])
async def submit_feedback(
    request: FeedbackRequest,
    db: AsyncSession = Depends(get_db),
):
    """Submit thumbs-up/down feedback on a retrieved KB item."""
    import uuid as _uuid

    # Resolve project
    result = await db.execute(
        select(Project).where(Project.external_id == request.project_id)
    )
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail=f"Project '{request.project_id}' not found")

    try:
        item_uuid = _uuid.UUID(request.item_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid item ID")

    # Verify item exists
    result = await db.execute(
        select(KnowledgeItem).where(
            KnowledgeItem.id == item_uuid,
            KnowledgeItem.project_id == project.id,
        )
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Item not found")

    feedback = RAGFeedback(
        item_id=item_uuid,
        project_id=project.id,
        query=request.query,
        is_positive=request.is_positive,
        agent_source=AgentSource(request.agent_source.value) if request.agent_source else None,
    )
    db.add(feedback)
    await db.commit()

    return {"status": "ok", "feedback_id": str(feedback.id)}


@router.get("/feedback/stats/{project_id}", response_model=FeedbackStatsResponse, tags=["Feedback"])
async def get_feedback_stats(
    project_id: str,
    item_ids: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """Get aggregated feedback stats for items.
    
    Optionally filter by comma-separated item_ids.
    """
    result = await db.execute(
        select(Project).where(Project.external_id == project_id)
    )
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")

    query = (
        select(
            RAGFeedback.item_id,
            func.count().filter(RAGFeedback.is_positive == True).label("thumbs_up"),
            func.count().filter(RAGFeedback.is_positive == False).label("thumbs_down"),
        )
        .where(RAGFeedback.project_id == project.id)
        .group_by(RAGFeedback.item_id)
    )

    if item_ids:
        import uuid as _uuid
        ids = [_uuid.UUID(i.strip()) for i in item_ids.split(",") if i.strip()]
        query = query.where(RAGFeedback.item_id.in_(ids))

    result = await db.execute(query)
    rows = result.all()

    stats = []
    total = 0
    for item_id, up, down in rows:
        stats.append(FeedbackStatsItem(
            item_id=str(item_id),
            thumbs_up=up,
            thumbs_down=down,
            net_score=up - down,
        ))
        total += up + down

    return FeedbackStatsResponse(
        project_id=project_id,
        items=stats,
        total_feedback=total,
    )


async def _get_feedback_scores(db: AsyncSession, project_id) -> dict:
    """Get net feedback scores (up - down) for all items in a project.
    
    Returns dict mapping item_id (str) → net_score (int).
    """
    query = (
        select(
            RAGFeedback.item_id,
            func.count().filter(RAGFeedback.is_positive == True).label("thumbs_up"),
            func.count().filter(RAGFeedback.is_positive == False).label("thumbs_down"),
        )
        .where(RAGFeedback.project_id == project_id)
        .group_by(RAGFeedback.item_id)
    )
    result = await db.execute(query)
    return {str(row[0]): row[1] - row[2] for row in result.all()}


# ── Delete Item ────────────────────────────────────────────────────

@router.delete("/items/{project_id}/{item_id}", tags=["Core"])
async def delete_item(
    project_id: str,
    item_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Delete a single knowledge item by ID."""
    import uuid as _uuid

    # Get project
    result = await db.execute(
        select(Project).where(Project.external_id == project_id)
    )
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")

    # Get item
    try:
        item_uuid = _uuid.UUID(item_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid item ID format")

    result = await db.execute(
        select(KnowledgeItem).where(
            KnowledgeItem.id == item_uuid,
            KnowledgeItem.project_id == project.id,
        )
    )
    item = result.scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=404, detail=f"Item '{item_id}' not found")

    await db.delete(item)
    await db.commit()

    return {"status": "deleted", "item_id": item_id, "project_id": project_id}


# ── Delete All Chunks For A File ───────────────────────────────────

@router.delete("/items/{project_id}", tags=["Core"])
async def delete_items_by_file(
    project_id: str,
    parent_file: str,
    db: AsyncSession = Depends(get_db),
):
    """Delete all knowledge items whose metadata.parent_file matches the given filename.

    Used to remove all chunks of an uploaded document in a single request.
    """
    result = await db.execute(
        select(Project).where(Project.external_id == project_id)
    )
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")

    stmt = (
        sa_delete(KnowledgeItem)
        .where(KnowledgeItem.project_id == project.id)
        .where(KnowledgeItem.metadata_["parent_file"].astext == parent_file)
    )
    del_result = await db.execute(stmt)
    await db.commit()

    return {
        "status": "deleted",
        "parent_file": parent_file,
        "project_id": project_id,
        "deleted_count": del_result.rowcount,
    }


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
            content=item.content,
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

    if request.filters.data_source_ids:
        from uuid import UUID as _UUID
        ds_uuids = [_UUID(ds_id) for ds_id in request.filters.data_source_ids]
        query = query.where(KnowledgeItem.data_source_id.in_(ds_uuids))
    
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

    if request.filters.data_source_ids:
        from uuid import UUID as _UUID
        ds_uuids = [_UUID(ds_id) for ds_id in request.filters.data_source_ids]
        query = query.where(KnowledgeItem.data_source_id.in_(ds_uuids))
    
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


def _apply_feedback_boost(
    items: List[RetrieveItem],
    feedback_scores: dict,
    boost_per_point: float = 0.02,
    max_boost: float = 0.15,
) -> List[RetrieveItem]:
    """Apply feedback-based score boost/penalty to search results.
    
    Each net positive feedback point adds boost_per_point to the score (capped at max_boost).
    Negative net scores penalize similarly. Re-sorts by adjusted score.
    """
    for item in items:
        net = feedback_scores.get(str(item.id), 0)
        if net != 0:
            adjustment = max(-max_boost, min(max_boost, net * boost_per_point))
            item.similarity_score = max(0.0, (item.similarity_score or 0) + adjustment)
    
    items.sort(key=lambda x: x.similarity_score or 0, reverse=True)
    return items
