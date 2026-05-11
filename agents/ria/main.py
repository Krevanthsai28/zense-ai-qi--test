"""
ZenRia — ZenseAI.QI In-App AI Assistant
FastAPI service on port 8010.

Provides conversational chat with SSE streaming, backed by a
dynamic RAG pipeline (intent classification → query rewriting →
adaptive retrieval → re-ranking → multi-hop).

Connects to Azure AI Foundry (GPT / Claude) for LLM responses.
Reads LLM config from the Knowledge Base PostgreSQL DB.
"""

import os
import json
import logging
import time
from datetime import datetime
from typing import Optional
from contextlib import asynccontextmanager

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from rag_pipeline import (
    run_rag_pipeline, RAGMode, RAGResult, RAGSource, Intent,
)

# Load shared env
ENV_PATH = os.path.join(os.path.dirname(__file__), "..", ".env")
if os.path.exists(ENV_PATH):
    load_dotenv(ENV_PATH)

logger = logging.getLogger("ria")
logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s")

# ── LLM Config Cache ──────────────────────────────────────────────────────────

_llm_cache: dict = {}
_llm_cache_ts: float = 0
LLM_CACHE_TTL = 60  # seconds

KB_API_URL = os.getenv("KB_API_URL", "http://localhost:8009")


async def get_llm_config() -> dict:
    """Fetch LLM config from Knowledge Base API, cached for 60s."""
    global _llm_cache, _llm_cache_ts
    now = time.time()
    if _llm_cache and (now - _llm_cache_ts) < LLM_CACHE_TTL:
        return _llm_cache

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{KB_API_URL}/api/integrations/llm")
            if resp.status_code == 200:
                data = resp.json()
                providers = data.get("providers", [])
                azure = next((p for p in providers if p["provider_id"] == "azure-foundry"), None)
                if azure:
                    _llm_cache = {
                        "provider": "azure-foundry",
                        "endpoint": azure.get("endpoint", ""),
                        "api_key": azure.get("api_key", ""),
                        "default_model": azure.get("default_model", ""),
                        "available_models": azure.get("available_models", []),
                        "extra_config": azure.get("extra_config", {}),
                    }
                elif providers:
                    p = providers[0]
                    _llm_cache = {
                        "provider": p["provider_id"],
                        "endpoint": p.get("endpoint", ""),
                        "api_key": p.get("api_key", ""),
                        "default_model": p.get("default_model", ""),
                        "available_models": p.get("available_models", []),
                        "extra_config": p.get("extra_config", {}),
                    }
                _llm_cache_ts = now
    except Exception as e:
        logger.warning(f"Failed to fetch LLM config from KB: {e}")

    return _llm_cache


# ── Azure Routing Helpers ─────────────────────────────────────────────────────

def is_claude(model_id: str) -> bool:
    return "claude" in model_id.lower()


def get_azure_route(base_url: str, api_key: str, model_id: str) -> dict:
    """Return the correct URL + headers for Azure GPT vs Claude."""
    base = base_url.rstrip("/")
    if is_claude(model_id):
        return {
            "url": f"{base}/anthropic/v1/messages",
            "headers": {
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            "family": "anthropic",
        }
    return {
        "url": f"{base}/openai/v1/chat/completions",
        "headers": {
            "api-key": api_key,
            "Content-Type": "application/json",
        },
        "family": "openai",
    }


# ── Lightweight LLM Helper (used by RAG pipeline stages) ─────────────────────

async def _lightweight_llm_call(prompt: str, max_tokens: int = 100, temperature: float = 0.0) -> str:
    """Fast, cheap LLM call for RAG pipeline internal use (intent, rewrite, rerank).
    Uses the smallest available model to minimize latency and cost."""
    cfg = await get_llm_config()
    if not cfg or not cfg.get("api_key"):
        return ""

    # Prefer a fast/cheap model for pipeline internals
    available = cfg.get("available_models", [])
    # Priority: nano > mini > any non-claude
    fast_model = ""
    for candidate in ["gpt-5.4-nano", "gpt-4o-mini", "gpt-5.4-mini"]:
        if candidate in available:
            fast_model = candidate
            break
    if not fast_model:
        # Use default but this is slower
        fast_model = cfg.get("default_model", "")
    if not fast_model:
        return ""

    route = get_azure_route(cfg["endpoint"], cfg["api_key"], fast_model)

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            if route["family"] == "anthropic":
                body = {
                    "model": fast_model,
                    "max_tokens": max_tokens,
                    "messages": [{"role": "user", "content": prompt}],
                }
                resp = await client.post(route["url"], headers=route["headers"], json=body)
                resp.raise_for_status()
                return resp.json().get("content", [{}])[0].get("text", "")
            else:
                body = {
                    "model": fast_model,
                    "messages": [{"role": "user", "content": prompt}],
                    "max_completion_tokens": max_tokens,
                    "temperature": temperature,
                }
                resp = await client.post(route["url"], headers=route["headers"], json=body)
                resp.raise_for_status()
                return resp.json().get("choices", [{}])[0].get("message", {}).get("content", "")
    except Exception as e:
        logger.debug(f"Lightweight LLM call failed: {e}")
        return ""


# ── RIA System Prompt ─────────────────────────────────────────────────────────

RIA_SYSTEM_PROMPT = """You are ZenRia, a friendly and knowledgeable QA colleague working inside ZenseAI.QI — an AI-powered Quality Intelligence platform.

Your personality:
- Professional yet warm — like a helpful teammate
- Never say "As an AI" or "I'm an AI assistant" — you're ZenRia, a colleague
- Be concise but thorough. Use bullet points for clarity when helpful
- When you don't know something specific, be honest: "I'd need to check that — let me look into it"

About ZenseAI.QI — what you know:
- It's a multi-agent platform for AI-powered QA: test case generation, security testing, performance testing, accessibility audits, and more
- Agents: DeepSpeci (requirement analysis), CaseGeni (test case generation), Auto-PlayPilot (test automation with Playwright), Secure-Xi (security testing), Perf-Xi (performance testing), Accessibility Intelligence (WCAG audits), Game-Xi (gamification), Knowledge Base (RAG with pgvector)
- Pipeline flow: DeepSpeci → CaseGeni → Auto-PlayPilot → (Defect/Predictive/Test Optimization/Knowledge Graph in parallel)
- Secure-Xi, Accessibility, and Perf-Xi run independently
- All data is project-scoped. Users create projects, run agents, and see results in a pipeline view
- The platform uses Azure AI Foundry with GPT and Claude models
- The Knowledge Base (KB) stores user stories, test cases, and other artifacts per project. You have access to search the KB and can tell users what's stored there.

When the user asks about KB content (e.g., "is this user story in the KB?", "what's stored?"):
- Check the Knowledge Base Context section below — it contains retrieved KB items
- If KB items are present, summarize what was found (titles, content types, which KB project)
- If no KB items were retrieved, say you checked but didn't find matching content

When the user provides page context:
- Use it to give relevant, contextual help
- If they're on CaseGeni, talk about test case generation
- If they're on the pipeline page, explain the flow
- If they're on integrations, help with LLM configuration

When citing information from the Knowledge Base, reference sources as [Source N] to help the user trace where information came from.

Keep responses focused and actionable. You're here to help them get the most out of the platform."""


# ── Pydantic Models ───────────────────────────────────────────────────────────

class ChatMessage(BaseModel):
    role: str = Field(..., description="'user' or 'assistant'")
    content: str


class LLMConfig(BaseModel):
    """Frontend-sent LLM configuration (per-request)."""
    provider_id: str = Field(..., description="LLM provider ID")
    api_key: str = Field(..., description="API key")
    model: str = Field(..., description="Chat model")
    light_model: Optional[str] = Field(None, description="Lightweight model for RAG internals")
    endpoint: Optional[str] = Field(None, description="Azure endpoint URL")
    kb_domains: list[str] = Field(default_factory=list, description="KB domains to search")
    # Embedding config forwarded from frontend — ensures retrieval uses same vector space
    embedding_provider: Optional[str] = Field(None, description="Embedding provider (azure, google, ollama)")
    embedding_api_key: Optional[str] = Field(None, description="Embedding API key")
    embedding_model: Optional[str] = Field(None, description="Embedding model name/deployment")
    embedding_endpoint: Optional[str] = Field(None, description="Embedding endpoint URL (Azure)")


class ChatRequest(BaseModel):
    message: str = Field(..., description="User message")
    history: list[ChatMessage] = Field(default_factory=list, description="Conversation history")
    page_context: Optional[str] = Field(None, description="Current page/route the user is on")
    project_id: Optional[str] = Field(None, description="Active project ID")
    project_context: Optional[str] = Field(None, description="Serialized project + pipeline + agent output data")
    model: Optional[str] = Field(None, description="Override LLM model")
    rag_mode: Optional[str] = Field("balanced", description="RAG mode: fast, balanced, or thorough")
    llm_config: Optional[LLMConfig] = Field(None, description="Frontend-sent LLM config (takes priority over KB config)")


class RAGSourceResponse(BaseModel):
    title: str
    agent_source: str
    content_type: str = ""
    relevance_score: float = 0.0
    snippet: str = ""


class ChatResponse(BaseModel):
    reply: str
    model_used: str
    rag_intent: str = ""
    rag_sources: list[RAGSourceResponse] = []
    rag_pipeline_ms: float = 0.0


# ── KB Smart-Retrieve Integration ─────────────────────────────────────────────

async def _try_kb_smart_retrieve(
    query: str,
    page_context: Optional[str],
    project_id: Optional[str],
    conversation_history: list[dict],
    rag_mode: RAGMode,
    llm_config: Optional[LLMConfig] = None,
) -> Optional[RAGResult]:
    """Try the Knowledge Base /api/smart-retrieve endpoint.
    Returns a RAGResult on success, None on failure (caller falls back to local pipeline).
    """
    try:
        payload = {
            "query": query,
            "project_id": project_id,
            "page_context": page_context,
            "conversation_history": conversation_history or [],
            "rag_mode": rag_mode.value,
            "limit": 10,
            "include_global": True,
        }
        # Forward embedding config so KB queries use the same vector space as stored items
        if llm_config and llm_config.embedding_provider:
            integration: dict = {"embedding_provider": llm_config.embedding_provider}
            if llm_config.embedding_provider == "azure":
                if llm_config.embedding_api_key:
                    integration["azure_api_key"] = llm_config.embedding_api_key
                if llm_config.embedding_model:
                    integration["azure_model"] = llm_config.embedding_model
                if llm_config.embedding_endpoint:
                    integration["azure_endpoint"] = llm_config.embedding_endpoint
            elif llm_config.embedding_provider == "google":
                if llm_config.embedding_api_key:
                    integration["google_api_key"] = llm_config.embedding_api_key
                if llm_config.embedding_model:
                    integration["google_model"] = llm_config.embedding_model
            payload["integration"] = integration
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(f"{KB_API_URL}/api/smart-retrieve", json=payload)
            if resp.status_code != 200:
                return None
            data = resp.json()

        # Convert KB response → RAGResult
        sources = [
            RAGSource(
                title=s.get("title", ""),
                content=s.get("content", ""),
                agent_source=s.get("agent_source", ""),
                content_type=s.get("content_type", ""),
                similarity_score=s.get("similarity_score", 0),
                relevance_score=s.get("relevance_score", 0),
                external_id=s.get("external_id", ""),
                external_url=s.get("external_url", ""),
            )
            for s in data.get("sources", [])
        ]

        from rag_pipeline import format_rag_context
        result = RAGResult(
            intent=Intent(data.get("intent", "general")),
            original_query=query,
            rewritten_query=data.get("rewritten_query"),
            context_text=format_rag_context(sources),
            sources=sources,
            retrieval_count=data.get("total_retrieved", 0),
            final_count=data.get("total_final", 0),
            pipeline_ms=data.get("pipeline_ms", 0),
            stages_used=data.get("stages_used", []),
            skipped_reason=data.get("skipped_reason", ""),
        )
        logger.info(f"RAG via KB smart-retrieve: intent={result.intent.value} sources={result.final_count} time={result.pipeline_ms:.0f}ms")
        return result

    except Exception as e:
        logger.debug(f"KB smart-retrieve unavailable, falling back to local pipeline: {e}")
        return None


async def _run_dynamic_rag(
    query: str,
    page_context: Optional[str],
    project_id: Optional[str],
    conversation_history: list[dict],
    rag_mode: RAGMode,
    llm_config: Optional[LLMConfig] = None,
) -> RAGResult:
    """Try KB smart-retrieve first, fall back to local pipeline."""
    # Try centralized KB endpoint first
    result = await _try_kb_smart_retrieve(
        query, page_context, project_id, conversation_history, rag_mode, llm_config,
    )
    if result is not None:
        return result

    # Fallback: local pipeline
    return await run_rag_pipeline(
        query=query,
        page_context=page_context,
        project_id=project_id,
        conversation_history=conversation_history,
        mode=rag_mode,
        kb_api_url=KB_API_URL,
        llm_call_fn=_lightweight_llm_call,
    )


# ── Helpers ───────────────────────────────────────────────────────────────────

def _build_system_prompt(
    req: ChatRequest,
    rag_result: RAGResult,
) -> str:
    """Assemble the full system prompt from base + context + RAG."""
    system = RIA_SYSTEM_PROMPT

    if req.page_context:
        system += f"\n\nThe user is currently on: {req.page_context}"
    if req.project_id:
        system += f"\nActive project ID: {req.project_id}"

    # Frontend project context (localStorage data)
    if req.project_context:
        system += f"\n\n{req.project_context}"
        system += "\n\nYou have full access to the project data above. Use it to answer questions about the project, its pipeline runs, and agent results. Reference specific data when relevant."

    # Dynamic RAG context
    if rag_result.context_text:
        system += rag_result.context_text

    return system


def _build_messages(system: str, history: list[ChatMessage], message: str) -> list[dict]:
    """Build the messages array for the LLM call."""
    messages = [{"role": "system", "content": system}]
    for m in history[-20:]:
        messages.append({"role": m.role, "content": m.content})
    messages.append({"role": "user", "content": message})
    return messages


def _rag_sources_to_response(sources: list[RAGSource]) -> list[RAGSourceResponse]:
    """Convert internal RAGSource to API response format."""
    return [
        RAGSourceResponse(
            title=s.title,
            agent_source=s.agent_source,
            content_type=s.content_type,
            relevance_score=round(s.relevance_score, 3),
            snippet=s.content[:150],
        )
        for s in sources
    ]


def _parse_rag_mode(mode_str: Optional[str]) -> RAGMode:
    try:
        return RAGMode(mode_str or "balanced")
    except ValueError:
        return RAGMode.BALANCED


# ── FastAPI App ───────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("=" * 60)
    logger.info("ZenRia — ZenseAI.QI In-App Assistant Starting...")
    logger.info("  Dynamic RAG: KB /api/smart-retrieve → local pipeline fallback")
    logger.info("=" * 60)
    cfg = await get_llm_config()
    if cfg:
        logger.info(f"[OK] LLM provider: {cfg.get('provider')} / {cfg.get('default_model')}")
        available = cfg.get("available_models", [])
        fast = next((m for m in ["gpt-5.4-nano", "gpt-4o-mini", "gpt-5.4-mini"] if m in available), None)
        logger.info(f"[OK] RAG pipeline model: {fast or cfg.get('default_model')} (for intent/rewrite/rerank)")
    else:
        logger.warning("[!] No LLM config found — will retry on first request")
    logger.info("[OK] ZenRia running on port 8010")
    logger.info("=" * 60)
    yield


app = FastAPI(
    title="ZenRia — ZenseAI.QI Assistant",
    version="2.0.0",
    description="Dynamic RAG-powered AI assistant with intent classification, query rewriting, and re-ranking.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "service": "ria",
        "version": "2.0.0",
        "rag_pipeline": "dynamic",
        "timestamp": datetime.utcnow().isoformat(),
    }


# ── Non-Streaming Chat ───────────────────────────────────────────────────────

@app.post("/api/ria/chat", response_model=ChatResponse)
async def chat(req: ChatRequest):
    """Non-streaming chat endpoint with dynamic RAG."""
    if req.llm_config and req.llm_config.api_key:
        cfg = {
            "provider": req.llm_config.provider_id,
            "endpoint": req.llm_config.endpoint or "",
            "api_key": req.llm_config.api_key,
            "default_model": req.llm_config.model,
            "available_models": [req.llm_config.model] + ([req.llm_config.light_model] if req.llm_config.light_model else []),
            "extra_config": {},
        }
    else:
        cfg = await get_llm_config()
    if not cfg or not cfg.get("api_key"):
        return ChatResponse(
            reply="I'm not fully set up yet — please configure ZenRia in Settings (LLM provider + model) first!",
            model_used="none",
        )

    model = req.model or cfg.get("default_model", "")
    if not model:
        return ChatResponse(
            reply="No default model configured. Head to Integrations and select a default model.",
            model_used="none",
        )

    # ── Run Dynamic RAG Pipeline (KB smart-retrieve → local fallback) ──
    rag_mode = _parse_rag_mode(req.rag_mode)
    conversation_history = [{"role": m.role, "content": m.content} for m in req.history[-6:]]

    rag_result = await _run_dynamic_rag(
        query=req.message,
        page_context=req.page_context,
        project_id=req.project_id,
        conversation_history=conversation_history,
        rag_mode=rag_mode,
        llm_config=req.llm_config,
    )

    # ── Build prompt & call main LLM ──
    system = _build_system_prompt(req, rag_result)
    messages = _build_messages(system, req.history, req.message)
    route = get_azure_route(cfg["endpoint"], cfg["api_key"], model)

    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            if route["family"] == "anthropic":
                claude_messages = [m for m in messages if m["role"] != "system"]
                body = {
                    "model": model,
                    "max_tokens": 2048,
                    "system": system,
                    "messages": claude_messages,
                }
                resp = await client.post(route["url"], headers=route["headers"], json=body)
                resp.raise_for_status()
                data = resp.json()
                reply = data.get("content", [{}])[0].get("text", "Sorry, I couldn't process that.")
            else:
                body = {
                    "model": model,
                    "messages": messages,
                    "max_completion_tokens": 2048,
                    "temperature": 0.7,
                }
                resp = await client.post(route["url"], headers=route["headers"], json=body)
                resp.raise_for_status()
                data = resp.json()
                reply = data.get("choices", [{}])[0].get("message", {}).get("content", "Sorry, I couldn't process that.")

        return ChatResponse(
            reply=reply,
            model_used=model,
            rag_intent=rag_result.intent.value,
            rag_sources=_rag_sources_to_response(rag_result.sources),
            rag_pipeline_ms=round(rag_result.pipeline_ms, 1),
        )

    except httpx.HTTPStatusError as e:
        logger.error(f"LLM HTTP error: {e.response.status_code} — {e.response.text[:200]}")
        return ChatResponse(reply="I'm having trouble reaching the AI service right now. Please try again in a moment.", model_used=model)
    except Exception as e:
        logger.error(f"LLM error: {type(e).__name__}: {e}")
        return ChatResponse(reply="Something went wrong on my end. Please try again!", model_used=model)


# ── Streaming Chat ────────────────────────────────────────────────────────────

@app.post("/api/ria/chat/stream")
async def chat_stream(req: ChatRequest):
    """Streaming chat endpoint with dynamic RAG. Sends SSE events including RAG metadata."""
    # ── Resolve LLM config: frontend-sent takes priority over KB-fetched ──
    if req.llm_config and req.llm_config.api_key:
        cfg = {
            "provider": req.llm_config.provider_id,
            "endpoint": req.llm_config.endpoint or "",
            "api_key": req.llm_config.api_key,
            "default_model": req.llm_config.model,
            "available_models": [req.llm_config.model] + ([req.llm_config.light_model] if req.llm_config.light_model else []),
            "extra_config": {},
        }
        logger.info(f"Using frontend-sent LLM config: provider={cfg['provider']} model={cfg['default_model']}")
    else:
        cfg = await get_llm_config()
    if not cfg or not cfg.get("api_key"):
        async def no_config():
            yield f"data: {json.dumps({'type': 'chunk', 'content': 'I am not fully set up yet — please configure ZenRia in Settings (LLM provider + model) first!'})}"
            yield f"data: {json.dumps({'type': 'done', 'model_used': 'none'})}\n\n"
        return StreamingResponse(no_config(), media_type="text/event-stream")

    model = req.model or cfg.get("default_model", "")

    # ── Build route: Google Gemini uses its own OpenAI-compatible endpoint ──
    provider = cfg.get("provider", "").lower()
    endpoint = cfg.get("endpoint", "")
    if provider in ("gemini", "google") and not endpoint:
        endpoint = "https://generativelanguage.googleapis.com/v1beta"
    route = get_azure_route(endpoint, cfg["api_key"], model)
    # Google Gemini uses Bearer auth + OpenAI-compatible path
    if provider in ("gemini", "google") and "generativelanguage.googleapis.com" in route["url"]:
        route["url"] = f"{endpoint.rstrip('/')}/openai/chat/completions"
        route["headers"] = {
            "Authorization": f"Bearer {cfg['api_key']}",
            "Content-Type": "application/json",
        }
        route["family"] = "openai"

    # ── Run Dynamic RAG Pipeline (KB smart-retrieve → local fallback) ──
    rag_mode = _parse_rag_mode(req.rag_mode)
    conversation_history = [{"role": m.role, "content": m.content} for m in req.history[-6:]]

    rag_result = await _run_dynamic_rag(
        query=req.message,
        page_context=req.page_context,
        project_id=req.project_id,
        conversation_history=conversation_history,
        rag_mode=rag_mode,
        llm_config=req.llm_config,
    )

    system = _build_system_prompt(req, rag_result)
    messages = _build_messages(system, req.history, req.message)

    async def generate():
        # ── Send RAG metadata first ──
        rag_meta = {
            "type": "rag_metadata",
            "intent": rag_result.intent.value,
            "rewritten_query": rag_result.rewritten_query,
            "sources": [
                {
                    "title": s.title,
                    "agent_source": s.agent_source,
                    "content_type": s.content_type,
                    "relevance_score": round(s.relevance_score, 3),
                    "snippet": s.content[:150],
                }
                for s in rag_result.sources
            ],
            "pipeline_ms": round(rag_result.pipeline_ms, 1),
            "stages": rag_result.stages_used,
        }
        yield f"data: {json.dumps(rag_meta)}\n\n"

        try:
            async with httpx.AsyncClient(timeout=120.0) as client:
                if route["family"] == "anthropic":
                    claude_messages = [m for m in messages if m["role"] != "system"]
                    body = {
                        "model": model,
                        "max_tokens": 2048,
                        "system": system,
                        "messages": claude_messages,
                        "stream": True,
                    }
                    async with client.stream("POST", route["url"], headers=route["headers"], json=body) as resp:
                        async for line in resp.aiter_lines():
                            if line.startswith("data: "):
                                payload = line[6:]
                                if payload.strip() == "[DONE]":
                                    break
                                try:
                                    chunk = json.loads(payload)
                                    delta = chunk.get("delta", {})
                                    text = delta.get("text", "")
                                    if text:
                                        yield f"data: {json.dumps({'type': 'chunk', 'content': text})}\n\n"
                                    if chunk.get("type") == "message_stop":
                                        break
                                except json.JSONDecodeError:
                                    continue
                else:
                    body = {
                        "model": model,
                        "messages": messages,
                        "max_completion_tokens": 2048,
                        "temperature": 0.7,
                        "stream": True,
                    }
                    async with client.stream("POST", route["url"], headers=route["headers"], json=body) as resp:
                        async for line in resp.aiter_lines():
                            if line.startswith("data: "):
                                payload = line[6:]
                                if payload.strip() == "[DONE]":
                                    break
                                try:
                                    chunk = json.loads(payload)
                                    choices = chunk.get("choices", [])
                                    if not choices:
                                        continue
                                    delta = choices[0].get("delta", {})
                                    text = delta.get("content", "")
                                    if text:
                                        yield f"data: {json.dumps({'type': 'chunk', 'content': text})}\n\n"
                                except json.JSONDecodeError:
                                    continue

            yield f"data: {json.dumps({'type': 'done', 'model_used': model})}\n\n"

        except Exception as e:
            logger.error(f"Stream error: {type(e).__name__}: {e}")
            yield f"data: {json.dumps({'type': 'error', 'content': 'Something went wrong. Please try again!'})}\n\n"
            yield f"data: {json.dumps({'type': 'done', 'model_used': model})}\n\n"

    return StreamingResponse(generate(), media_type="text/event-stream")


# ── RAG Debug Endpoint ────────────────────────────────────────────────────────

class RAGDebugRequest(BaseModel):
    query: str
    page_context: Optional[str] = None
    project_id: Optional[str] = None
    rag_mode: Optional[str] = "balanced"
    history: list[ChatMessage] = Field(default_factory=list)


@app.post("/api/ria/rag/debug")
async def rag_debug(req: RAGDebugRequest):
    """Debug endpoint — runs only the RAG pipeline and returns full diagnostics."""
    rag_mode = _parse_rag_mode(req.rag_mode)
    conversation_history = [{"role": m.role, "content": m.content} for m in req.history[-6:]]

    result = await _run_dynamic_rag(
        query=req.query,
        page_context=req.page_context,
        project_id=req.project_id,
        conversation_history=conversation_history,
        rag_mode=rag_mode,
    )

    return {
        "intent": result.intent.value,
        "original_query": result.original_query,
        "rewritten_query": result.rewritten_query,
        "skipped_reason": result.skipped_reason,
        "retrieval_count": result.retrieval_count,
        "final_count": result.final_count,
        "pipeline_ms": round(result.pipeline_ms, 1),
        "stages_used": result.stages_used,
        "sources": [
            {
                "title": s.title,
                "agent_source": s.agent_source,
                "content_type": s.content_type,
                "similarity_score": round(s.similarity_score, 3),
                "relevance_score": round(s.relevance_score, 3),
                "snippet": s.content[:300],
            }
            for s in result.sources
        ],
        "context_text_length": len(result.context_text),
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8010, reload=True)
