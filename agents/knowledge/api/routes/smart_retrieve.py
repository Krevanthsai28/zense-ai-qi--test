"""
ZenseAI.QI Knowledge Service — Dynamic RAG (Smart Retrieve)

Provides a `/api/smart-retrieve` endpoint that wraps the existing
vector/keyword/hybrid search with an intelligent multi-stage pipeline:

  1. Intent Classification  — categorise the query to decide retrieval depth
  2. Query Rewriting        — LLM rewrites conversational queries into search-optimised form
  3. Adaptive Strategy      — adjusts limit, min_score, search_mode, source filters
  4. Multi-Source Retrieval  — vector + keyword + hybrid, deduplicated
  5. Re-Ranking             — LLM scores relevance of each result
  6. Multi-Hop (optional)   — analyse first results, refine & retrieve again

Any agent can call POST /api/smart-retrieve instead of /api/retrieve or
/api/search and automatically get dynamic RAG.  No code changes needed in
the calling agent — just change the URL.
"""

import json
import logging
import re
import time
from enum import Enum
from typing import List, Optional, Dict, Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from db import get_db, Project, KnowledgeItem, AgentSource, ContentType, DataSource
from db import ConnectorType as DBConnectorType
from connectors import AzureSearchConnector, ConnectorConfig, ConnectorType
from schemas import (
    RetrieveItem, RetrieveFilters,
    AgentSourceEnum, ContentTypeEnum, SearchModeEnum,
    IntegrationConfig,
)
from core.embeddings import get_embedding_service, EmbeddingService, set_embedding_config, clear_embedding_config

logger = logging.getLogger("knowledge.smart_retrieve")

router = APIRouter()

# ═══════════════════════════════════════════════════════════════════════════
# Schemas
# ═══════════════════════════════════════════════════════════════════════════

class RAGModeEnum(str, Enum):
    FAST = "fast"
    BALANCED = "balanced"
    THOROUGH = "thorough"


class IntentEnum(str, Enum):
    GREETING = "greeting"
    PLATFORM_HELP = "platform_help"
    PROJECT_QUESTION = "project_question"
    AGENT_QUESTION = "agent_question"
    DATA_ANALYSIS = "data_analysis"
    GENERAL = "general"


class SmartRetrieveRequest(BaseModel):
    """Request for the dynamic RAG smart-retrieve endpoint."""
    query: str = Field(..., min_length=1, description="User's query / search text")
    project_id: Optional[str] = Field(None, description="Project external ID")
    page_context: Optional[str] = Field(None, description="Current UI page for contextual filtering")
    conversation_history: Optional[List[Dict[str, str]]] = Field(
        None, description="Recent conversation [{role, content}] for pronoun resolution",
    )
    rag_mode: RAGModeEnum = Field(RAGModeEnum.BALANCED, description="fast / balanced / thorough")
    filters: RetrieveFilters = Field(default_factory=RetrieveFilters)
    limit: int = Field(default=10, ge=1, le=50)
    include_global: bool = Field(default=True)
    # Optional: caller can provide its own LLM endpoint for rewrite/rerank
    llm_endpoint: Optional[str] = Field(None, description="Override LLM endpoint for pipeline-internal calls")
    llm_api_key: Optional[str] = Field(None, description="API key for override LLM endpoint")
    llm_model: Optional[str] = Field(None, description="Model name for pipeline-internal calls")
    integration: Optional[IntegrationConfig] = Field(None, description="Override embedding provider")


class SmartRetrieveSource(BaseModel):
    """A single source returned by smart-retrieve."""
    id: str
    title: str
    content: str
    content_type: str = ""
    agent_source: str = ""
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    similarity_score: float = 0.0
    relevance_score: float = 0.0  # Post-rerank
    metadata: Dict[str, Any] = Field(default_factory=dict)


class SmartRetrieveResponse(BaseModel):
    """Response from the dynamic RAG pipeline."""
    success: bool
    query: str
    intent: IntentEnum
    rewritten_query: Optional[str] = None
    sources: List[SmartRetrieveSource]
    total_retrieved: int  # Raw count before filtering
    total_final: int  # After rerank/filter
    pipeline_ms: float
    stages_used: List[str]
    skipped_reason: str = ""


# ═══════════════════════════════════════════════════════════════════════════
# Page → Agent Source mapping (for contextual filtering)
# ═══════════════════════════════════════════════════════════════════════════

# IMPORTANT: every entry MUST include "manual" — user-ingested KB documents
# (via the Knowledge Base UI / ingest scripts) are tagged agent_source="manual"
# and would otherwise be excluded by these page-context filters. Without
# "manual" in the list, smart-retrieve returns 0 results for any project that
# only has manually-ingested content (which is the common case for demos).
PAGE_AGENT_MAP: Dict[str, List[str]] = {
    "deepspeci": ["deepspeci", "manual"],
    "casegeni": ["casegeni", "deepspeci", "manual"],
    "auto-playpilot": ["casegeni", "auto-playpilot", "manual"],
    "secure-xi": ["secure-xi", "manual"],
    "perf-xi": ["perf-xi", "manual"],
    "accessibility": ["accessibility", "manual"],
    "defect-intelligence": ["casegeni", "auto-playpilot", "manual"],
    "predictive-intelligence": ["casegeni", "auto-playpilot", "manual"],
    "test-optimization": ["casegeni", "auto-playpilot", "manual"],
    "knowledge-graph": ["deepspeci", "casegeni", "manual"],
}

# ═══════════════════════════════════════════════════════════════════════════
# Intent Classification (local — no LLM call)
# ═══════════════════════════════════════════════════════════════════════════

_GREETING_KEYWORDS = {
    "hi", "hello", "hey", "greetings", "good morning", "good afternoon",
    "good evening", "howdy", "sup", "yo", "what's up", "thanks", "thank you",
    "bye", "goodbye", "see you",
}

_PLATFORM_KEYWORDS = [
    "what is zenseai", "what agents", "how does the platform",
    "what can you do", "help me", "what can ria", "who are you",
    "what is ria", "explain the pipeline", "how to use",
    "what is deepspeci", "what is casegeni", "what is auto-playpilot",
    "what is secure-xi", "what is perf-xi", "what is accessibility",
]

_DATA_SIGNALS = [
    "how many", "count", "percentage", "compare", "trend",
    "average", "total", "summary", "statistics", "metrics",
    "failed", "passed", "success rate", "coverage",
]


def _classify_intent_local(query: str) -> IntentEnum:
    """Fast keyword-based intent classification."""
    q = query.lower().strip().rstrip("?!.")

    if q in _GREETING_KEYWORDS or (len(q.split()) <= 2 and any(g in q for g in _GREETING_KEYWORDS)):
        return IntentEnum.GREETING

    for kw in _PLATFORM_KEYWORDS:
        if kw in q:
            return IntentEnum.PLATFORM_HELP

    if any(s in q for s in _DATA_SIGNALS):
        return IntentEnum.DATA_ANALYSIS

    # Default: treat as general project question
    return IntentEnum.GENERAL


async def _classify_intent_llm(query: str, page_context: str, llm_fn) -> IntentEnum:
    """LLM-based intent classification for ambiguous queries."""
    prompt = (
        "Classify this query into one category. Reply ONLY the category name.\n"
        "Categories: greeting, platform_help, project_question, agent_question, data_analysis, general\n"
        f"Page: {page_context or 'unknown'}\nQuery: {query}\nCategory:"
    )
    try:
        result = await llm_fn(prompt, max_tokens=20, temperature=0.0)
        return IntentEnum(result.strip().lower().replace('"', '').replace("'", ""))
    except (ValueError, Exception):
        return IntentEnum.GENERAL


# ═══════════════════════════════════════════════════════════════════════════
# Query Rewriting
# ═══════════════════════════════════════════════════════════════════════════

async def _rewrite_query(query: str, page_context: str, conv_summary: str, llm_fn) -> str:
    prompt = (
        "Rewrite this conversational query into a concise keyword-rich search query "
        "optimised for vector similarity search. Output ONLY the rewritten query (under 30 words).\n"
        f"Page: {page_context or 'unknown'}\nConversation: {conv_summary or 'none'}\n"
        f"Query: {query}\nRewritten:"
    )
    try:
        result = await llm_fn(prompt, max_tokens=60, temperature=0.0)
        rewritten = result.strip().strip('"').strip("'")
        return rewritten if 3 <= len(rewritten) <= 300 else query
    except Exception:
        return query


# ═══════════════════════════════════════════════════════════════════════════
# Re-Ranking
# ═══════════════════════════════════════════════════════════════════════════

async def _rerank(query: str, items: List[SmartRetrieveSource], llm_fn, top_k: int = 5) -> List[SmartRetrieveSource]:
    if len(items) <= 2:
        return items

    items_text = ""
    for i, src in enumerate(items):
        snippet = src.content[:200].replace("\n", " ")
        items_text += f"[{i}] ({src.agent_source}) {src.title}: {snippet}\n"

    prompt = (
        "Score each item's relevance to the query 0-10. "
        "Return ONLY a JSON array of {\"index\": N, \"score\": N}.\n"
        f"Query: {query}\n\nItems:\n{items_text}\n\nJSON:"
    )
    try:
        result = await llm_fn(prompt, max_tokens=300, temperature=0.0)
        result = result.strip()
        if result.startswith("```"):
            result = result.split("\n", 1)[1].rsplit("```", 1)[0]
        scores = json.loads(result)
        score_map = {s["index"]: s["score"] for s in scores if "index" in s and "score" in s}
        for i, src in enumerate(items):
            if i in score_map:
                llm_score = min(max(score_map[i], 0), 10) / 10.0
                src.relevance_score = 0.4 * src.similarity_score + 0.6 * llm_score
        items.sort(key=lambda s: s.relevance_score, reverse=True)
        return items[:top_k]
    except Exception as e:
        logger.debug(f"Rerank failed: {e}")
        return items[:top_k]


# ═══════════════════════════════════════════════════════════════════════════
# Multi-Hop
# ═══════════════════════════════════════════════════════════════════════════

async def _multi_hop_refine(query: str, sources: List[SmartRetrieveSource], llm_fn) -> Optional[str]:
    if not sources:
        return None
    summaries = "\n".join(f"- [{s.agent_source}] {s.title}" for s in sources[:5])
    prompt = (
        f"Given query and results, decide if a follow-up search would help.\n"
        f"Query: {query}\nResults:\n{summaries}\n\n"
        "If results are sufficient, respond: NO_REFINEMENT\n"
        "Otherwise provide a follow-up search query (under 20 words):\n"
    )
    try:
        result = await llm_fn(prompt, max_tokens=40, temperature=0.0)
        if "NO_REFINEMENT" in result.upper() or len(result.strip()) < 3:
            return None
        return result.strip()
    except Exception:
        return None


# ═══════════════════════════════════════════════════════════════════════════
# LLM Helper (reads LLM config from same DB as integrations route)
# ═══════════════════════════════════════════════════════════════════════════

_llm_cache: dict = {}
_llm_cache_ts: float = 0
_LLM_CACHE_TTL = 60


async def _get_llm_config_from_db(db: AsyncSession) -> dict:
    """Read LLM provider config from integrations table."""
    global _llm_cache, _llm_cache_ts
    now = time.time()
    if _llm_cache and (now - _llm_cache_ts) < _LLM_CACHE_TTL:
        return _llm_cache
    try:
        from db import LLMConfiguration
        result = await db.execute(
            select(LLMConfiguration).where(LLMConfiguration.provider_id == "azure-foundry")
        )
        provider = result.scalar_one_or_none()
        if provider:
            _llm_cache = {
                "endpoint": provider.endpoint or "",
                "api_key": provider.api_key or "",
                "default_model": provider.default_model or "",
                "available_models": provider.available_models or [],
            }
            _llm_cache_ts = now
    except Exception as e:
        logger.debug(f"Could not read LLM config from DB: {e}")
    return _llm_cache


def _build_llm_caller(endpoint: str, api_key: str, model: str):
    """Build a lightweight async LLM call function."""
    is_claude = "claude" in model.lower()
    base = endpoint.rstrip("/")

    if is_claude:
        url = f"{base}/anthropic/v1/messages"
        headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    else:
        url = f"{base}/openai/v1/chat/completions"
        headers = {"api-key": api_key, "Content-Type": "application/json"}

    async def call(prompt: str, max_tokens: int = 100, temperature: float = 0.0) -> str:
        async with httpx.AsyncClient(timeout=15.0) as client:
            if is_claude:
                body = {"model": model, "max_tokens": max_tokens, "messages": [{"role": "user", "content": prompt}]}
                resp = await client.post(url, headers=headers, json=body)
                resp.raise_for_status()
                return resp.json().get("content", [{}])[0].get("text", "")
            else:
                body = {"model": model, "messages": [{"role": "user", "content": prompt}], "max_completion_tokens": max_tokens, "temperature": temperature}
                resp = await client.post(url, headers=headers, json=body)
                resp.raise_for_status()
                return resp.json().get("choices", [{}])[0].get("message", {}).get("content", "")
    return call


async def _resolve_llm_fn(req: SmartRetrieveRequest, db: AsyncSession):
    """Resolve an LLM caller — prefer request overrides, fall back to DB config."""
    # Caller-supplied LLM
    if req.llm_endpoint and req.llm_api_key and req.llm_model:
        return _build_llm_caller(req.llm_endpoint, req.llm_api_key, req.llm_model)

    # Read from DB
    cfg = await _get_llm_config_from_db(db)
    if not cfg.get("api_key"):
        return None

    # Prefer a cheap/fast model for pipeline internals
    available = cfg.get("available_models", [])
    fast_model = ""
    for candidate in ["gpt-5.4-nano", "gpt-4o-mini", "gpt-5.4-mini"]:
        if candidate in available:
            fast_model = candidate
            break
    if not fast_model:
        fast_model = cfg.get("default_model", "")
    if not fast_model:
        return None

    return _build_llm_caller(cfg["endpoint"], cfg["api_key"], fast_model)


# ═══════════════════════════════════════════════════════════════════════════
# Core retrieval (reuses existing DB queries directly)
# ═══════════════════════════════════════════════════════════════════════════

async def _do_vector_search(
    db: AsyncSession,
    embedding_service: EmbeddingService,
    query: str,
    project_id: Optional[str],
    include_global: bool,
    agent_sources: Optional[List[str]],
    content_types: Optional[List[str]],
    min_score: float,
    limit: int,
) -> List[SmartRetrieveSource]:
    """Execute vector similarity search against pgvector."""
    query_embedding = await embedding_service.embed_query(query)
    similarity_expr = (1 - KnowledgeItem.embedding.cosine_distance(query_embedding)).label("similarity")

    q = select(KnowledgeItem, similarity_expr).where(KnowledgeItem.embedding.isnot(None))

    # Project filter
    if project_id:
        proj_result = await db.execute(select(Project).where(Project.external_id == project_id))
        project = proj_result.scalar_one_or_none()
        if project:
            if include_global:
                global_result = await db.execute(select(Project).where(Project.external_id == "global"))
                global_proj = global_result.scalar_one_or_none()
                pids = [project.id]
                if global_proj:
                    pids.append(global_proj.id)
                q = q.where(KnowledgeItem.project_id.in_(pids))
            else:
                q = q.where(KnowledgeItem.project_id == project.id)

    if agent_sources:
        q = q.where(KnowledgeItem.agent_source.in_([AgentSource(s) for s in agent_sources]))
    if content_types:
        q = q.where(KnowledgeItem.content_type.in_([ContentType(t) for t in content_types]))

    q = q.order_by(similarity_expr.desc()).limit(limit * 2)
    result = await db.execute(q)

    rows = result.all()
    sources = []
    rejected_top = []
    for item, sim in rows:
        if sim >= min_score:
            sources.append(SmartRetrieveSource(
                id=str(item.id),
                title=item.title,
                content=item.content,
                content_type=item.content_type.value,
                agent_source=item.agent_source.value,
                external_id=item.external_id,
                external_url=item.external_url,
                similarity_score=float(sim),
                relevance_score=float(sim),
                metadata=item.metadata_ or {},
            ))
        elif len(rejected_top) < 3:
            rejected_top.append((float(sim), item.title[:60] if item.title else ""))
    if not sources and rejected_top:
        logger.info(
            f"smart-retrieve vector: 0 above min_score={min_score} "
            f"(top rejected: {rejected_top}) project={project_id!r}"
        )
    return sources[:limit]


async def _do_keyword_search(
    db: AsyncSession,
    query: str,
    project_id: Optional[str],
    agent_sources: Optional[List[str]],
    content_types: Optional[List[str]],
    limit: int,
) -> List[SmartRetrieveSource]:
    """Execute PostgreSQL full-text search."""
    search_query = func.plainto_tsquery('english', query)
    rank_expr = func.ts_rank(KnowledgeItem.tsv, search_query).label("rank")

    q = select(KnowledgeItem, rank_expr).where(KnowledgeItem.tsv.op('@@')(search_query))

    if project_id:
        proj_result = await db.execute(select(Project).where(Project.external_id == project_id))
        project = proj_result.scalar_one_or_none()
        if project:
            q = q.where(KnowledgeItem.project_id == project.id)

    if agent_sources:
        q = q.where(KnowledgeItem.agent_source.in_([AgentSource(s) for s in agent_sources]))
    if content_types:
        q = q.where(KnowledgeItem.content_type.in_([ContentType(t) for t in content_types]))

    q = q.order_by(rank_expr.desc()).limit(limit)
    result = await db.execute(q)

    return [
        SmartRetrieveSource(
            id=str(item.id),
            title=item.title,
            content=item.content,
            content_type=item.content_type.value,
            agent_source=item.agent_source.value,
            external_id=item.external_id,
            external_url=item.external_url,
            similarity_score=float(rank),
            relevance_score=float(rank),
            metadata=item.metadata_ or {},
        )
        for item, rank in result.all()
    ]


def _dedup_sources(a: List[SmartRetrieveSource], b: List[SmartRetrieveSource]) -> List[SmartRetrieveSource]:
    """Merge two source lists, deduplicating by ID, keeping higher score."""
    seen: Dict[str, SmartRetrieveSource] = {}
    for src in a + b:
        if src.id not in seen or src.similarity_score > seen[src.id].similarity_score:
            seen[src.id] = src
    merged = list(seen.values())
    merged.sort(key=lambda s: s.similarity_score, reverse=True)
    return merged


# Pattern to detect item IDs in queries (e.g., TC00041, US-001, ST1, REQ-123)
_ID_PATTERN = re.compile(
    r'\b(TC\d{3,}|US[-_]?\d{1,}|ST\d{1,}|REQ[-_]?\d{1,}|BUG[-_]?\d{1,}|DEF[-_]?\d{1,})\b',
    re.IGNORECASE,
)


async def _do_id_lookup(
    db: AsyncSession,
    query: str,
    project_id: Optional[str],
) -> List[SmartRetrieveSource]:
    """Extract IDs from the query and do exact external_id lookup."""
    ids = _ID_PATTERN.findall(query)
    if not ids:
        return []

    # Normalise IDs (uppercase)
    ids = [i.upper() for i in ids]

    q = select(KnowledgeItem).where(
        func.upper(KnowledgeItem.external_id).in_(ids)
    )

    # Scope to project if given
    if project_id:
        proj_result = await db.execute(select(Project).where(Project.external_id == project_id))
        project = proj_result.scalar_one_or_none()
        if project:
            q = q.where(KnowledgeItem.project_id == project.id)

    result = await db.execute(q)
    items = result.scalars().all()

    return [
        SmartRetrieveSource(
            id=str(item.id),
            title=item.title,
            content=item.content,
            content_type=item.content_type.value,
            agent_source=item.agent_source.value,
            external_id=item.external_id,
            external_url=item.external_url,
            similarity_score=1.0,  # Exact match → max score
            relevance_score=1.0,
            metadata=item.metadata_ or {},
        )
        for item in items
    ]


# ═══════════════════════════════════════════════════════════════════════════
# Azure AI Search Connector Fetch
# ═══════════════════════════════════════════════════════════════════════════

async def _do_azure_search_connector_fetch(
    db: AsyncSession,
    query: str,
    project_id: Optional[str],
    limit: int = 5,
) -> List[SmartRetrieveSource]:
    """Search ALL active azure_search connectors attached to the project
    (and the global project). Azure AI Search connectors are not synced to
    pgvector — their content must be fetched live."""
    project_pks: List = []

    if project_id:
        proj_res = await db.execute(select(Project).where(Project.external_id == project_id))
        proj = proj_res.scalar_one_or_none()
        if proj:
            project_pks.append(proj.id)

    # Always include global project connectors
    global_res = await db.execute(select(Project).where(Project.external_id == "global"))
    global_proj = global_res.scalar_one_or_none()
    if global_proj:
        project_pks.append(global_proj.id)

    if not project_pks:
        return []

    ds_result = await db.execute(
        select(DataSource).where(
            DataSource.connector_type == DBConnectorType.AZURE_SEARCH,
            DataSource.is_active.is_(True),
            DataSource.project_id.in_(project_pks),
        )
    )
    connectors_rows = ds_result.scalars().all()

    if not connectors_rows:
        return []

    sources: List[SmartRetrieveSource] = []
    for ds in connectors_rows:
        config_dict = ds.connection_config or {}
        # Credentials are stored nested under the 'credentials' key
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
                logger.warning(f"Azure Search connector '{ds.name}' ({ds.id}) failed to connect — skipping")
                continue

            items = await connector.search_by_query(query, limit=limit)
            await connector.disconnect()

            for item in items:
                sources.append(SmartRetrieveSource(
                    id=f"gw:{item.external_id}",
                    title=item.title,
                    content=item.content,
                    content_type=item.content_type,
                    agent_source="manual",
                    external_id=item.external_id,
                    external_url=item.external_url,
                    # Azure Search returns BM25/semantic scores, not 0-1 cosine.
                    # Use a fixed high score so Guidewire results rank alongside
                    # local vector results after de-duplication.
                    similarity_score=0.75,
                    relevance_score=0.75,
                    metadata={
                        **item.metadata,
                        "connector_source": "azure_search",
                        "connector_name": ds.name,
                        "connector_id": str(ds.id),
                    },
                ))

        except Exception as exc:
            logger.warning(f"Azure Search connector fetch failed for '{ds.name}': {exc}")

    return sources


# ═══════════════════════════════════════════════════════════════════════════
# Strategy
# ═══════════════════════════════════════════════════════════════════════════

def _determine_strategy(intent: IntentEnum, mode: RAGModeEnum, page_context: Optional[str], req_limit: int):
    """Return dynamic config for retrieval."""
    # NOTE: thresholds previously sat at 0.4 / 0.45 / 0.35 — which in practice
    # returned 0 results for project-scoped queries even when /api/search
    # (hybrid) consistently retrieved 4+ chunks for the same query. Lowered
    # to match the hybrid endpoint's effective floor (~0.25–0.3).
    cfg = {
        "limit": req_limit,
        "min_score": 0.25,
        "do_rewrite": True,
        "do_rerank": False,
        "do_multihop": False,
        "agent_sources": None,
        "search_mode": "hybrid",
    }

    if intent == IntentEnum.GREETING:
        cfg["limit"] = 0
        cfg["do_rewrite"] = False
        return cfg

    if intent == IntentEnum.PLATFORM_HELP:
        cfg["limit"] = min(req_limit, 3)
        cfg["min_score"] = 0.3
        cfg["do_rewrite"] = False
        return cfg

    if intent == IntentEnum.DATA_ANALYSIS:
        cfg["limit"] = min(req_limit, 8)
        cfg["min_score"] = 0.3
        cfg["do_rerank"] = True

    if intent in (IntentEnum.PROJECT_QUESTION, IntentEnum.AGENT_QUESTION):
        cfg["limit"] = min(req_limit, 6)
        cfg["min_score"] = 0.25
        cfg["do_rerank"] = True

    # Page → agent source filtering
    if page_context:
        pl = page_context.lower()
        for key, sources in PAGE_AGENT_MAP.items():
            if key in pl:
                cfg["agent_sources"] = sources
                break

    # Mode overrides
    if mode == RAGModeEnum.FAST:
        cfg["limit"] = min(cfg["limit"], 3)
        cfg["do_rewrite"] = False
        cfg["do_rerank"] = False
    elif mode == RAGModeEnum.THOROUGH:
        cfg["limit"] = max(cfg["limit"], 8)
        cfg["min_score"] = max(cfg["min_score"] - 0.1, 0.3)
        cfg["do_rerank"] = True
        cfg["do_multihop"] = True

    return cfg


# ═══════════════════════════════════════════════════════════════════════════
# Main Endpoint
# ═══════════════════════════════════════════════════════════════════════════

@router.post("/smart-retrieve", response_model=SmartRetrieveResponse, tags=["Smart Retrieve"])
async def smart_retrieve(
    request: SmartRetrieveRequest,
    db: AsyncSession = Depends(get_db),
    embedding_service: EmbeddingService = Depends(get_embedding_service),
):
    """
    Dynamic RAG endpoint — any agent can call this instead of /retrieve or /search.

    Stages: intent classification → query rewriting → adaptive retrieval →
    re-ranking → multi-hop → structured response with citations.
    """
    # Apply embedding override if provided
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
        return await _run_pipeline(request, db, embedding_service)
    finally:
        clear_embedding_config()


async def _run_pipeline(
    req: SmartRetrieveRequest,
    db: AsyncSession,
    embedding_service: EmbeddingService,
) -> SmartRetrieveResponse:
    start = time.monotonic()
    stages: List[str] = []

    # ── 1. Intent ──
    stages.append("intent_classify")
    intent = _classify_intent_local(req.query)

    # If we have an LLM and the intent is generic, try LLM classification
    llm_fn = await _resolve_llm_fn(req, db)
    if intent == IntentEnum.GENERAL and llm_fn:
        try:
            intent = await _classify_intent_llm(req.query, req.page_context or "", llm_fn)
        except Exception:
            pass

    # ── Short-circuit greetings ──
    if intent == IntentEnum.GREETING:
        return SmartRetrieveResponse(
            success=True, query=req.query, intent=intent,
            sources=[], total_retrieved=0, total_final=0,
            pipeline_ms=_elapsed(start), stages_used=stages,
            skipped_reason="greeting — no retrieval needed",
        )

    # ── 2. Strategy ──
    stages.append("strategy")
    strat = _determine_strategy(intent, req.rag_mode, req.page_context, req.limit)

    if strat["limit"] == 0:
        return SmartRetrieveResponse(
            success=True, query=req.query, intent=intent,
            sources=[], total_retrieved=0, total_final=0,
            pipeline_ms=_elapsed(start), stages_used=stages,
            skipped_reason="strategy decided no retrieval",
        )

    # Merge request filters with strategy agent_sources
    agent_sources = strat["agent_sources"]
    if req.filters.agent_source:
        agent_sources = [s.value for s in req.filters.agent_source]
    content_types = [t.value for t in req.filters.content_type] if req.filters.content_type else None

    # ── 2b. Exact ID Lookup ──
    # If the query contains identifiers (TC00041, US-001, etc.), look them up directly.
    id_sources = await _do_id_lookup(db, req.query, req.project_id)
    if id_sources:
        stages.append("id_lookup")

    # ── 3. Query Rewriting ──
    search_query = req.query
    rewritten_query = None
    if strat["do_rewrite"] and llm_fn:
        stages.append("query_rewrite")
        conv_summary = ""
        if req.conversation_history:
            recent = req.conversation_history[-4:]
            conv_summary = " | ".join(f"{m.get('role','?')}: {m.get('content','')[:80]}" for m in recent)
        search_query = await _rewrite_query(req.query, req.page_context or "", conv_summary, llm_fn)
        rewritten_query = search_query if search_query != req.query else None

    # ── 4. Retrieve ──
    stages.append("retrieve")
    vector_sources = await _do_vector_search(
        db, embedding_service, search_query,
        req.project_id, req.include_global,
        agent_sources, content_types,
        strat["min_score"], strat["limit"],
    )
    keyword_sources = await _do_keyword_search(
        db, search_query, req.project_id,
        agent_sources, content_types, strat["limit"],
    )
    sources = _dedup_sources(vector_sources, keyword_sources)
    # Merge ID-based exact matches (highest priority)
    if id_sources:
        sources = _dedup_sources(id_sources, sources)

    # ── 4b. Azure AI Search Connector Fetch ──
    # Azure AI Search connectors are not in pgvector. Fetch live from any
    # connectors attached to this project (or global) and merge.
    az_sources = await _do_azure_search_connector_fetch(
        db, search_query, req.project_id, limit=strat["limit"]
    )
    if az_sources:
        stages.append("azure_search_connector")
        sources = _dedup_sources(sources, az_sources)

    total_retrieved = len(sources)

    # ── 5. Re-Rank ──
    if strat["do_rerank"] and llm_fn and len(sources) > 2:
        stages.append("rerank")
        sources = await _rerank(req.query, sources, llm_fn, top_k=strat["limit"])

    # ── 6. Multi-Hop ──
    if strat["do_multihop"] and llm_fn and sources:
        stages.append("multi_hop")
        refinement = await _multi_hop_refine(req.query, sources, llm_fn)
        if refinement:
            stages.append("multi_hop_retrieve")
            extra_vector = await _do_vector_search(
                db, embedding_service, refinement,
                req.project_id, req.include_global,
                agent_sources, content_types,
                strat["min_score"], strat["limit"],
            )
            sources = _dedup_sources(sources, extra_vector)

    sources = sources[:strat["limit"]]

    logger.info(
        f"smart-retrieve: intent={intent.value} mode={req.rag_mode.value} "
        f"retrieved={total_retrieved} final={len(sources)} "
        f"stages={stages} time={_elapsed(start):.0f}ms"
    )

    return SmartRetrieveResponse(
        success=True,
        query=req.query,
        intent=intent,
        rewritten_query=rewritten_query,
        sources=sources,
        total_retrieved=total_retrieved,
        total_final=len(sources),
        pipeline_ms=round(_elapsed(start), 1),
        stages_used=stages,
    )


# ── Debug endpoint ─────────────────────────────────────────────────────────

@router.post("/smart-retrieve/debug", tags=["Smart Retrieve"])
async def smart_retrieve_debug(
    request: SmartRetrieveRequest,
    db: AsyncSession = Depends(get_db),
    embedding_service: EmbeddingService = Depends(get_embedding_service),
):
    """Debug endpoint — returns pipeline diagnostics with full source details."""
    if request.integration:
        set_embedding_config(
            provider=request.integration.embedding_provider.value if request.integration.embedding_provider else None,
            azure_endpoint=request.integration.azure_endpoint,
            azure_api_key=request.integration.azure_api_key,
            azure_model=request.integration.azure_model,
        )
    try:
        result = await _run_pipeline(request, db, embedding_service)
        return {
            "intent": result.intent.value,
            "rewritten_query": result.rewritten_query,
            "skipped_reason": result.skipped_reason,
            "total_retrieved": result.total_retrieved,
            "total_final": result.total_final,
            "pipeline_ms": result.pipeline_ms,
            "stages_used": result.stages_used,
            "sources": [s.model_dump() for s in result.sources],
        }
    finally:
        clear_embedding_config()


def _elapsed(start: float) -> float:
    return (time.monotonic() - start) * 1000
