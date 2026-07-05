"""
Dynamic RAG Pipeline for RIA
─────────────────────────────
Replaces the static "retrieve top-5 and paste" approach with an
intelligent, multi-stage retrieval pipeline:

  1. Intent Classification — skip RAG for greetings / platform help
  2. Query Rewriting     — LLM rewrites conversational queries into search-optimized form
  3. Adaptive Strategy   — adjusts sources, limits, thresholds per intent + page context
  4. Multi-Source Retrieval — parallel KB vector + keyword + project-data fetch
  5. Re-Ranking          — LLM scores relevance, deduplicates, picks top-K
  6. Citation Formatting — returns structured sources the frontend can render
"""

import json
import logging
import asyncio
import time
from dataclasses import dataclass, field
from enum import Enum
from typing import Optional

import httpx

logger = logging.getLogger("ria.rag")

# ── Intent Types ──────────────────────────────────────────────────────────────

class Intent(str, Enum):
    GREETING = "greeting"
    PLATFORM_HELP = "platform_help"
    PROJECT_QUESTION = "project_question"
    AGENT_QUESTION = "agent_question"
    DATA_ANALYSIS = "data_analysis"
    GENERAL = "general"


# ── RAG Mode ──────────────────────────────────────────────────────────────────

class RAGMode(str, Enum):
    FAST = "fast"           # Skip RAG or minimal (1 retrieval, no rerank)
    BALANCED = "balanced"   # Default: rewrite + retrieve + threshold gate
    THOROUGH = "thorough"   # Full: rewrite + multi-source + rerank + multi-hop


# ── Data Classes ──────────────────────────────────────────────────────────────

@dataclass
class RAGSource:
    """A single retrieved source/citation."""
    title: str
    content: str
    agent_source: str
    content_type: str = ""
    similarity_score: float = 0.0
    relevance_score: float = 0.0  # Post-rerank score (0-1)
    external_id: str = ""
    external_url: str = ""


@dataclass
class RAGResult:
    """Complete RAG pipeline output."""
    intent: Intent
    original_query: str
    rewritten_query: Optional[str] = None
    context_text: str = ""           # Formatted text to inject into system prompt
    sources: list[RAGSource] = field(default_factory=list)
    retrieval_count: int = 0         # How many raw items were retrieved
    final_count: int = 0             # How many survived filtering/reranking
    pipeline_ms: float = 0.0         # Total pipeline time
    stages_used: list[str] = field(default_factory=list)  # For debug
    skipped_reason: str = ""         # Why RAG was skipped, if applicable


# ── Page → Agent Source Mapping ───────────────────────────────────────────────

PAGE_AGENT_MAP: dict[str, list[str]] = {
    "deepspeci": ["deepspeci"],
    "casegeni": ["casegeni", "deepspeci"],
    "auto-playpilot": ["casegeni", "auto-playpilot"],
    "secure-xi": ["secure-xi"],
    "perf-xi": ["perf-xi"],
    "accessibility": ["accessibility"],
    "defect-intelligence": ["casegeni", "auto-playpilot"],
    "predictive-intelligence": ["casegeni", "auto-playpilot"],
    "test-optimization": ["casegeni", "auto-playpilot"],
    "knowledge-graph": ["deepspeci", "casegeni"],
}

# ── KB Project Resolution Cache ───────────────────────────────────────────────
# The frontend passes a localStorage UUID as project_id, which doesn't match
# KB project IDs.  We cache the full list of KB projects so we can search
# across ALL of them, ensuring user stories/test cases are always discoverable.

_kb_projects_cache: list[dict] = []
_kb_projects_ts: float = 0
_KB_PROJECTS_TTL = 120  # seconds


async def _get_kb_project_ids(kb_api_url: str) -> list[str]:
    """Fetch all KB project IDs (cached)."""
    global _kb_projects_cache, _kb_projects_ts
    now = time.time()
    if _kb_projects_cache and (now - _kb_projects_ts) < _KB_PROJECTS_TTL:
        return [p["id"] for p in _kb_projects_cache]

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{kb_api_url}/api/projects/")
            if resp.status_code == 200:
                data = resp.json()
                _kb_projects_cache = data.get("projects", [])
                _kb_projects_ts = now
                logger.info(f"Cached {len(_kb_projects_cache)} KB projects")
                return [p.get("external_id") or p["id"] for p in _kb_projects_cache]
    except Exception as e:
        logger.debug(f"Failed to fetch KB projects: {e}")
    return [p.get("external_id") or p["id"] for p in _kb_projects_cache] if _kb_projects_cache else []

# ── Intent Classification ─────────────────────────────────────────────────────

# Fast local classifier — no LLM call needed for obvious cases
_GREETING_KEYWORDS = {
    "hi", "hello", "hey", "greetings", "good morning", "good afternoon",
    "good evening", "howdy", "sup", "yo", "what's up", "thanks", "thank you",
    "bye", "goodbye", "see you",
}

_PLATFORM_KEYWORDS = {
    "what is zenseai", "what agents", "how does the platform",
    "what can you do", "help me", "what can ria", "what can zenria", "who are you",
    "what is ria", "what is zenria", "explain the pipeline", "how to use",
    "what is deepspeci", "what is casegeni", "what is auto-playpilot",
    "what is secure-xi", "what is perf-xi", "what is accessibility",
}


def classify_intent_local(query: str) -> Optional[Intent]:
    """Fast local intent classification — returns None if uncertain."""
    q = query.lower().strip().rstrip("?!.")

    # Greetings (exact or near-exact match)
    if q in _GREETING_KEYWORDS or len(q.split()) <= 2 and any(g in q for g in _GREETING_KEYWORDS):
        return Intent.GREETING

    # Platform help
    for kw in _PLATFORM_KEYWORDS:
        if kw in q:
            return Intent.PLATFORM_HELP

    # Data analysis signals
    data_signals = ["how many", "count", "percentage", "compare", "trend",
                    "average", "total", "summary", "statistics", "metrics",
                    "failed", "passed", "success rate", "coverage"]
    if any(s in q for s in data_signals):
        return Intent.DATA_ANALYSIS

    # KB / knowledge base queries → project question (needs retrieval)
    kb_signals = ["knowledge base", "kb", "user story", "user stories",
                  "test case", "test cases", "already added", "already saved",
                  "stored in", "saved in", "what is in the kb", "check kb",
                  "search kb", "find in kb"]
    if any(s in q for s in kb_signals):
        return Intent.PROJECT_QUESTION

    return None  # Needs LLM classification


async def classify_intent_llm(
    query: str,
    page_context: str,
    llm_call_fn,
) -> Intent:
    """Use a fast LLM call to classify intent when local rules are uncertain."""
    prompt = f"""Classify this user query into exactly one category. Reply with ONLY the category name.

Categories:
- greeting: Casual hellos, thanks, goodbyes
- platform_help: Questions about what ZenseAI.QI is, what agents do, how the platform works
- project_question: Questions about a specific project's data, test results, pipeline runs
- agent_question: Questions about a specific agent's output or configuration
- data_analysis: Requests for analysis, comparisons, metrics, or summaries of data
- general: Anything else

User is on page: {page_context or 'unknown'}
Query: {query}

Category:"""

    try:
        result = await llm_call_fn(prompt, max_tokens=20, temperature=0.0)
        category = result.strip().lower().replace('"', '').replace("'", "")
        return Intent(category)
    except (ValueError, Exception):
        return Intent.GENERAL


# ── Query Rewriting ───────────────────────────────────────────────────────────

async def rewrite_query(
    query: str,
    page_context: str,
    conversation_summary: str,
    llm_call_fn,
) -> str:
    """Rewrite a conversational query into a search-optimized query."""
    prompt = f"""Rewrite this conversational user query into a concise, keyword-rich search query optimized for vector similarity search against a QA knowledge base.

Rules:
- Output ONLY the rewritten query, nothing else
- Keep it under 30 words
- Include relevant technical terms
- Resolve pronouns using the conversation context
- If the query is already search-friendly, return it unchanged

Page context: {page_context or 'unknown'}
Recent conversation: {conversation_summary or 'none'}
User query: {query}

Rewritten search query:"""

    try:
        result = await llm_call_fn(prompt, max_tokens=60, temperature=0.0)
        rewritten = result.strip().strip('"').strip("'")
        # Sanity check — don't use rewrite if it's nonsense or too short
        if len(rewritten) < 3 or len(rewritten) > 300:
            return query
        return rewritten
    except Exception:
        return query


# ── Retrieval Strategy ────────────────────────────────────────────────────────

@dataclass
class RetrievalStrategy:
    """Dynamic retrieval configuration based on intent + context."""
    limit: int = 5
    min_score: float = 0.5
    search_mode: str = "hybrid"  # vector | keyword | hybrid
    agent_sources: list[str] = field(default_factory=list)  # Empty = all
    include_global: bool = True
    do_rewrite: bool = True
    do_rerank: bool = False
    do_multihop: bool = False


def determine_strategy(
    intent: Intent,
    mode: RAGMode,
    page_context: Optional[str] = None,
) -> RetrievalStrategy:
    """Build a retrieval strategy based on intent, mode, and page context."""

    strategy = RetrievalStrategy()

    # ── Intent-based defaults ──
    if intent == Intent.GREETING:
        # No retrieval needed
        strategy.limit = 0
        strategy.do_rewrite = False
        return strategy

    if intent == Intent.PLATFORM_HELP:
        # Light retrieval from global knowledge only
        strategy.limit = 3
        strategy.min_score = 0.4
        strategy.search_mode = "hybrid"
        strategy.do_rewrite = False
        strategy.include_global = True
        return strategy

    if intent == Intent.DATA_ANALYSIS:
        strategy.limit = 8
        strategy.min_score = 0.45
        strategy.do_rewrite = True
        strategy.do_rerank = True

    if intent in (Intent.PROJECT_QUESTION, Intent.AGENT_QUESTION):
        strategy.limit = 6
        strategy.min_score = 0.5
        strategy.do_rewrite = True
        strategy.do_rerank = True

    # ── Page context → source filtering ──
    if page_context:
        page_lower = page_context.lower()
        for page_key, sources in PAGE_AGENT_MAP.items():
            if page_key in page_lower:
                strategy.agent_sources = sources
                break

    # ── Mode overrides ──
    if mode == RAGMode.FAST:
        strategy.limit = min(strategy.limit, 3)
        strategy.do_rewrite = False
        strategy.do_rerank = False
        strategy.do_multihop = False

    elif mode == RAGMode.THOROUGH:
        strategy.limit = max(strategy.limit, 8)
        strategy.min_score = max(strategy.min_score - 0.1, 0.3)
        strategy.do_rerank = True
        strategy.do_multihop = True

    return strategy


# ── KB Retrieval ──────────────────────────────────────────────────────────────

async def retrieve_from_kb(
    query: str,
    project_id: Optional[str],
    strategy: RetrievalStrategy,
    kb_api_url: str,
) -> list[RAGSource]:
    """Execute retrieval against the Knowledge Base service.
    
    The frontend project_id is a localStorage UUID that usually does NOT match
    any KB project ID.  So we:
      1. Try project-scoped retrieval for every *real* KB project.
      2. Always do a global hybrid search as supplement/fallback.
    This ensures user stories saved under KB projects like 'SITA' are found.
    """
    if strategy.limit == 0:
        return []

    sources: list[RAGSource] = []

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            # ── Resolve real KB project IDs ──
            kb_project_ids = await _get_kb_project_ids(kb_api_url)

            # ── Project-scoped vector retrieval across all KB projects ──
            for kb_pid in kb_project_ids:
                if len(sources) >= strategy.limit:
                    break
                payload: dict = {
                    "project_id": kb_pid,
                    "query": query,
                    "limit": strategy.limit,
                    "include_global": strategy.include_global,
                }
                if strategy.agent_sources:
                    payload["filters"] = {"agent_source": strategy.agent_sources}

                resp = await client.post(f"{kb_api_url}/api/retrieve", json=payload)
                if resp.status_code == 200:
                    data = resp.json()
                    for item in data.get("items", []):
                        score = item.get("similarity_score", 0)
                        if score >= strategy.min_score:
                            sources.append(RAGSource(
                                title=item.get("title", "Untitled"),
                                content=item.get("content", ""),
                                agent_source=item.get("agent_source", "unknown"),
                                content_type=item.get("content_type", ""),
                                similarity_score=score,
                                relevance_score=score,
                                external_id=item.get("external_id", ""),
                                external_url=item.get("external_url", ""),
                            ))

            # ── Global hybrid search (always as fallback/supplement) ──
            if len(sources) < strategy.limit:
                remaining = strategy.limit - len(sources)
                hybrid_payload: dict = {
                    "query": query,
                    "limit": remaining,
                    "search_mode": strategy.search_mode,
                }
                if strategy.agent_sources:
                    hybrid_payload["filters"] = {"agent_source": strategy.agent_sources}

                resp = await client.post(f"{kb_api_url}/api/search", json=hybrid_payload)
                if resp.status_code == 200:
                    data = resp.json()
                    existing_ids = {s.external_id for s in sources if s.external_id}
                    existing_titles = {s.title for s in sources}
                    for item in data.get("items", []):
                        ext_id = item.get("external_id", "")
                        title = item.get("title", "Untitled")
                        if (ext_id and ext_id in existing_ids) or title in existing_titles:
                            continue  # Deduplicate
                        score = item.get("relevance_score", item.get("similarity_score", 0))
                        if score >= strategy.min_score:
                            sources.append(RAGSource(
                                title=title,
                                content=item.get("content", ""),
                                agent_source=item.get("agent_source", "unknown"),
                                content_type=item.get("content_type", ""),
                                similarity_score=score,
                                relevance_score=score,
                                external_id=ext_id,
                                external_url=item.get("external_url", ""),
                            ))

    except Exception as e:
        logger.debug(f"KB retrieval error: {type(e).__name__}: {e}")

    # ── Azure AI Search connector retrieval ──
    # Azure AI Search connectors are not mirrored in pgvector.  Query them live
    # via the KB connectors search API and merge results in.
    connector_sources = await _retrieve_from_connectors(
        query, project_id, kb_api_url, limit=strategy.limit
    )
    if connector_sources:
        existing_ids = {s.external_id for s in sources if s.external_id}
        existing_titles = {s.title for s in sources}
        for src in connector_sources:
            if (src.external_id and src.external_id in existing_ids) or src.title in existing_titles:
                continue  # Deduplicate
            sources.append(src)

    # Sort by similarity descending
    sources.sort(key=lambda s: s.similarity_score, reverse=True)
    return sources[:strategy.limit]


# ── Connector Retrieval (Azure AI Search) ────────────────────────────────────

async def _retrieve_from_connectors(
    query: str,
    project_id: Optional[str],
    kb_api_url: str,
    limit: int = 5,
) -> list[RAGSource]:
    """Search active Azure AI Search connectors via the KB connectors search API.

    These connectors hold content that is NOT stored in pgvector — it lives in
    a remote Azure AI Search index.  The KB exposes a dedicated
    ``POST /api/connectors/search`` endpoint that handles the live fetch.
    Returns an empty list on any error so it never blocks the main pipeline.
    """
    try:
        payload: dict = {"query": query, "limit": limit}
        if project_id:
            payload["project_id"] = project_id

        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(f"{kb_api_url}/api/connectors/search", json=payload)
            if resp.status_code != 200:
                return []
            data = resp.json()

        sources: list[RAGSource] = []
        for item in data.get("items", []):
            # Use a fixed high score so connector results compete with local
            # vector results after the final sort.
            sources.append(RAGSource(
                title=item.get("title", "Untitled"),
                content=item.get("content", ""),
                agent_source="connector",
                content_type=item.get("content_type", "documentation"),
                similarity_score=0.75,
                relevance_score=0.75,
                external_id=item.get("external_id", ""),
                external_url=item.get("external_url") or "",
            ))

        if sources:
            logger.info(
                f"Connector search: {len(sources)} result(s) from "
                f"{data.get('connectors_searched', 0)} Azure Search connector(s)"
            )
        return sources

    except Exception as exc:
        logger.debug(f"Connector search skipped: {type(exc).__name__}: {exc}")
        return []


# ── Re-Ranking ────────────────────────────────────────────────────────────────

async def rerank_sources(
    query: str,
    sources: list[RAGSource],
    llm_call_fn,
    top_k: int = 5,
) -> list[RAGSource]:
    """Use LLM to score and re-rank retrieved sources for relevance."""
    if len(sources) <= 2:
        return sources  # Not worth re-ranking

    # Build a compact list for the LLM
    items_text = ""
    for i, src in enumerate(sources):
        snippet = src.content[:200].replace("\n", " ")
        items_text += f"[{i}] ({src.agent_source}) {src.title}: {snippet}\n"

    prompt = f"""Score each retrieved item's relevance to the user's query on a scale of 0-10.
Return ONLY a JSON array of objects with "index" and "score" fields. No other text.

Query: {query}

Retrieved items:
{items_text}

JSON array:"""

    try:
        result = await llm_call_fn(prompt, max_tokens=200, temperature=0.0)
        # Parse the JSON scores
        result = result.strip()
        # Handle markdown code blocks
        if result.startswith("```"):
            result = result.split("\n", 1)[1].rsplit("```", 1)[0]
        scores = json.loads(result)

        score_map = {item["index"]: item["score"] for item in scores if "index" in item and "score" in item}

        for i, src in enumerate(sources):
            if i in score_map:
                # Normalize to 0-1 and blend with original similarity
                llm_score = min(max(score_map[i], 0), 10) / 10.0
                src.relevance_score = 0.4 * src.similarity_score + 0.6 * llm_score

        sources.sort(key=lambda s: s.relevance_score, reverse=True)
        return sources[:top_k]

    except Exception as e:
        logger.debug(f"Rerank failed, using original order: {e}")
        return sources[:top_k]


# ── Multi-Hop Retrieval ───────────────────────────────────────────────────────

async def multi_hop_refine(
    original_query: str,
    first_results: list[RAGSource],
    llm_call_fn,
) -> Optional[str]:
    """Analyze first retrieval results and generate a refined follow-up query
    if there are gaps. Returns None if no refinement needed."""
    if not first_results:
        return None

    summaries = "\n".join(
        f"- [{s.agent_source}] {s.title}" for s in first_results[:5]
    )

    prompt = f"""Given the user's query and the retrieved results, determine if a follow-up search would help fill gaps.

User query: {original_query}
Retrieved results:
{summaries}

If the results already cover the query well, respond with exactly: NO_REFINEMENT
Otherwise, provide a single follow-up search query (under 20 words) to find missing information.

Response:"""

    try:
        result = await llm_call_fn(prompt, max_tokens=40, temperature=0.0)
        result = result.strip()
        if "NO_REFINEMENT" in result.upper():
            return None
        if len(result) < 3 or len(result) > 200:
            return None
        return result
    except Exception:
        return None


# ── Context Formatting ────────────────────────────────────────────────────────

def format_rag_context(sources: list[RAGSource]) -> str:
    """Format RAG sources into a structured context block for the system prompt."""
    if not sources:
        return ""

    parts = []
    for i, src in enumerate(sources, 1):
        content = src.content[:600]
        score_pct = f"{src.relevance_score:.0%}" if src.relevance_score else f"{src.similarity_score:.0%}"
        parts.append(
            f"[Source {i}] ({src.agent_source} — {src.content_type or 'unknown'}) "
            f"{src.title} [relevance: {score_pct}]\n{content}"
        )

    header = "\n\n═══ Knowledge Base Context ═══\n"
    footer = "\n═══ End Knowledge Base Context ═══"
    instructions = (
        "\n\nUse the above knowledge base context to inform your answer. "
        "Cite sources by number [Source N] when referencing specific information. "
        "If the context doesn't help, rely on your general knowledge and say so."
    )

    return header + "\n\n".join(parts) + footer + instructions


# ── Main Pipeline Orchestrator ────────────────────────────────────────────────

async def run_rag_pipeline(
    query: str,
    page_context: Optional[str] = None,
    project_id: Optional[str] = None,
    conversation_history: Optional[list[dict]] = None,
    mode: RAGMode = RAGMode.BALANCED,
    kb_api_url: str = "http://localhost:8009",
    llm_call_fn=None,
) -> RAGResult:
    """
    Execute the full dynamic RAG pipeline.

    Args:
        query: User's message
        page_context: Current page/route
        project_id: Active project ID
        conversation_history: Recent messages for context
        mode: RAG mode (fast/balanced/thorough)
        kb_api_url: Knowledge Base service URL
        llm_call_fn: async fn(prompt, max_tokens, temperature) → str
    """
    start = time.monotonic()
    result = RAGResult(intent=Intent.GENERAL, original_query=query)

    # ── Stage 1: Intent Classification ──
    result.stages_used.append("intent_classify")
    intent = classify_intent_local(query)
    if intent is None and llm_call_fn:
        intent = await classify_intent_llm(query, page_context or "", llm_call_fn)
    elif intent is None:
        intent = Intent.GENERAL
    result.intent = intent

    # Short-circuit for greetings
    if intent == Intent.GREETING:
        result.skipped_reason = "greeting — no retrieval needed"
        result.pipeline_ms = (time.monotonic() - start) * 1000
        return result

    # ── Stage 2: Determine Strategy ──
    result.stages_used.append("strategy")
    strategy = determine_strategy(intent, mode, page_context)

    if strategy.limit == 0:
        result.skipped_reason = "strategy decided no retrieval needed"
        result.pipeline_ms = (time.monotonic() - start) * 1000
        return result

    # ── Stage 3: Query Rewriting ──
    search_query = query
    if strategy.do_rewrite and llm_call_fn:
        result.stages_used.append("query_rewrite")
        # Build a brief conversation summary for pronoun resolution
        conv_summary = ""
        if conversation_history:
            recent = conversation_history[-4:]
            conv_summary = " | ".join(
                f"{m.get('role', '?')}: {m.get('content', '')[:80]}" for m in recent
            )
        search_query = await rewrite_query(query, page_context or "", conv_summary, llm_call_fn)
        result.rewritten_query = search_query

    # ── Stage 4: Retrieve ──
    result.stages_used.append("retrieve")
    sources = await retrieve_from_kb(search_query, project_id, strategy, kb_api_url)
    result.retrieval_count = len(sources)

    # ── Stage 5: Re-Rank (if enabled and have enough sources) ──
    if strategy.do_rerank and llm_call_fn and len(sources) > 2:
        result.stages_used.append("rerank")
        sources = await rerank_sources(query, sources, llm_call_fn, top_k=strategy.limit)

    # ── Stage 6: Multi-Hop (if enabled and have results) ──
    if strategy.do_multihop and llm_call_fn and sources:
        result.stages_used.append("multi_hop")
        refinement_query = await multi_hop_refine(query, sources, llm_call_fn)
        if refinement_query:
            result.stages_used.append("multi_hop_retrieve")
            extra_sources = await retrieve_from_kb(
                refinement_query, project_id, strategy, kb_api_url
            )
            # Merge, deduplicate by title
            existing_titles = {s.title for s in sources}
            for es in extra_sources:
                if es.title not in existing_titles:
                    sources.append(es)
                    existing_titles.add(es.title)

    # ── Stage 7: Format Output ──
    result.sources = sources
    result.final_count = len(sources)
    result.context_text = format_rag_context(sources)
    result.pipeline_ms = (time.monotonic() - start) * 1000

    logger.info(
        f"RAG pipeline: intent={intent.value} mode={mode.value} "
        f"retrieved={result.retrieval_count} final={result.final_count} "
        f"stages={result.stages_used} time={result.pipeline_ms:.0f}ms"
    )

    return result
