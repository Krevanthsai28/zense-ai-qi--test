"""Game-Xi API routes — SSE-based AI-first pipeline."""
from __future__ import annotations

import json
import logging
import queue
import sys
import threading
import time
import uuid
from pathlib import Path
from typing import Optional

from fastapi import APIRouter
from fastapi.responses import StreamingResponse

# Make src importable from the game-xi root
_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_ROOT))

from backend.models import ValidateRequest
from src.engines.rule_engine import RuleEngine
from src.agents.a0_intake import A0Intake
from src.agents.a_input_validator import AInputValidator
from src.agents.a1_rule_mapper import A1RuleMapper
from src.agents.a2_static_validator import A2StaticValidator
from src.agents.a3_test_generator import A3TestGenerator
from src.agents.a4_runtime_analyzer import A4RuntimeAnalyzer
from src.agents.a5_risk_scorer import A5RiskScorer
from src.agents.a6_automation_classifier import A6AutomationClassifier
from src.agents.a7_reporter import A7Reporter
from src.llm.client import LLMClient
from config.settings import (
    RULES_DIR, AI_REQUIRED, AI_ONLY_MODE,
    PROVIDER_BASE_URLS, PROVIDER_AUTH, PROVIDER_TOKEN_KEY,
)

log = logging.getLogger("game-xi.routes")

router = APIRouter()

# Singleton rule engine (loaded once at startup)
_rule_engine: RuleEngine | None = None

# Active task cancel events
_active_tasks: dict[str, threading.Event] = {}


def _get_rule_engine() -> RuleEngine:
    global _rule_engine
    if _rule_engine is None:
        _rule_engine = RuleEngine(RULES_DIR)
    return _rule_engine


def _normalize_model_name(name: str) -> str:
    _MODEL_MAP = {
        "gemini 2.5 flash": "gemini-2.5-flash",
        "gemini 2.5 pro": "gemini-2.5-pro",
        "gemini 2.5 flash lite": "gemini-2.5-flash-lite",
        "gemini 2.0 flash": "gemini-2.0-flash",
        "gemini 2.0 flash lite": "gemini-2.0-flash-lite",
        "gpt-4o": "gpt-4o",
        "gpt-4 turbo": "gpt-4-turbo",
        "gpt-3.5 turbo": "gpt-3.5-turbo",
    }
    key = name.strip().lower()
    return _MODEL_MAP.get(key, name.strip())


def _build_llm_client(req: ValidateRequest) -> LLMClient | None:
    """Build an LLM client from frontend config only — no ENV fallback.

    If no provider/api_key is sent from the frontend, returns None
    (which triggers the AI_REQUIRED error gate).
    """
    provider = (req.llm_provider or "").strip().lower()
    api_key = (req.llm_api_key or "").strip()
    model = _normalize_model_name((req.llm_model or "").strip())
    endpoint = (req.llm_endpoint or "").strip()
    deployment = (req.llm_deployment_name or "").strip()
    api_version = (req.llm_api_version or "").strip()
    temperature = req.llm_temperature if req.llm_temperature is not None else 0.3

    # ── Azure AI Foundry path (services.ai.azure.com) ─────────────
    if provider in ("azure-foundry", "azure_foundry") and endpoint and api_key:
        # Strip query string and model-specific path suffixes to get the base endpoint
        # The LLM client will append the correct path per endpoint domain + model family:
        #   - cognitiveservices.azure.com → /openai/responses
        #   - services.ai.azure.com + claude-* → /anthropic/v1/messages
        #   - services.ai.azure.com + other → /models/chat/completions
        base_url = endpoint.split("?")[0].rstrip("/")
        for suffix in (
            "/anthropic/v1/messages",
            "/models/chat/completions",
            "/openai/responses",
            "/openai/v1/chat/completions",
            "/openai/v1",
            "/openai/deployments",
            "/chat/completions",
        ):
            if base_url.endswith(suffix):
                base_url = base_url[: -len(suffix)].rstrip("/")
        # Also strip deployment name if user included it
        import re as _re
        base_url = _re.sub(r"/openai/deployments/[^/]+$", "", base_url)

        log.info(
            "LLM routing → Azure AI Foundry | base=%s model=%s",
            base_url, model,
        )
        return LLMClient(
            model=model,
            api_key=api_key,
            base_url=base_url,
            temperature=temperature,
            provider="azure-foundry",
            auth_header="api-key",
            auth_prefix="",
            token_key="max_tokens",
            api_version=api_version or "2024-12-01-preview",
        )

    # ── Generic provider path (Gemini, OpenAI, Claude, etc.) ──────
    if not api_key:
        log.warning("No API key provided from frontend — LLM client CANNOT be built")
        return None
    if not model:
        log.warning("No model specified — LLM client CANNOT be built")
        return None
    if not provider:
        log.warning("No provider specified — LLM client CANNOT be built")
        return None

    base_url = endpoint or PROVIDER_BASE_URLS.get(provider, "")
    if not base_url:
        log.warning("No base_url for provider=%s — LLM client CANNOT be built", provider)
        return None

    auth = PROVIDER_AUTH.get(provider, {"header": "Authorization", "prefix": "Bearer "})
    log.info("LLM routing → %s | model=%s base_url=%s", provider, model, base_url)

    return LLMClient(
        model=model,
        api_key=api_key,
        base_url=base_url,
        temperature=temperature,
        provider=provider,
        auth_header=auth["header"],
        auth_prefix=auth["prefix"],
        token_key=PROVIDER_TOKEN_KEY.get(provider, "max_tokens"),
    )


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event)}\n\n"


def _run_pipeline(req: ValidateRequest, q: "queue.Queue[str | None]",
                  cancel_event: threading.Event) -> None:
    """Run the AI-first pipeline, pushing SSE events to the queue."""
    start_time = time.time()
    stage_timings: dict[str, float] = {}

    try:
        rule_engine = _get_rule_engine()
        llm_client = _build_llm_client(req)

        # Build eval LLM client for scoring (falls back to main client)
        eval_llm_client = llm_client
        if req.eval_llm_provider and req.eval_llm_api_key:
            try:
                eval_req = ValidateRequest(
                    llm_provider=req.eval_llm_provider,
                    llm_api_key=req.eval_llm_api_key,
                    llm_model=req.eval_llm_model,
                    llm_endpoint=req.eval_llm_endpoint,
                    llm_temperature=0.1,
                )
                eval_llm_client = _build_llm_client(eval_req) or llm_client
                log.info("Using separate eval LLM: provider=%s model=%s",
                         req.eval_llm_provider, req.eval_llm_model)
            except Exception as e:
                log.warning("Eval LLM config failed (%s), using main LLM", e)

        # ── AI-required gate ──────────────────────────────────────
        if AI_REQUIRED and (llm_client is None or not llm_client.is_configured()):
            log.error("AI_REQUIRED=True but no LLM configured — aborting pipeline")
            q.put(_sse({
                "event": "error",
                "detail": (
                    "AI execution is mandatory but no LLM is configured. "
                    "Please connect an LLM provider in Integrations before running validation."
                ),
            }))
            return

        log.info(
            "Pipeline START — game=%s provider=%s model=%s ai_required=%s",
            req.game_title,
            llm_client.provider if llm_client else "NONE",
            llm_client.model if llm_client else "NONE",
            AI_REQUIRED,
        )
        print(f"[Game-Xi] Received config - game: {req.game_title}, llm_provider: {llm_client.provider if llm_client else 'NONE'}, llm_model: {llm_client.model if llm_client else 'NONE'}, platforms: {req.platforms}")

        # ── KB Retrieval (RAG) ──
        kb_context = ""
        if req.kb_enabled and req.kb_project_ids:
            try:
                from src.knowledge_client import retrieve_knowledge_context
                kb_context = retrieve_knowledge_context(
                    game_type=req.game_genre or req.game_title,
                    project_ids=req.kb_project_ids,
                    query=req.game_title[:200],
                    enabled=True,
                )
                if kb_context:
                    log.info("KB context retrieved: %d chars", len(kb_context))
            except Exception as e:
                log.warning("KB retrieval failed (non-fatal): %s", e)

        def emit(stage: str, percent: int, detail: str = "") -> None:
            if not cancel_event.is_set():
                evt: dict = {"event": "progress", "stage": stage, "percent": percent}
                if detail:
                    evt["detail"] = detail
                q.put(_sse(evt))

        def check_cancel() -> bool:
            if cancel_event.is_set():
                q.put(_sse({"event": "cancelled"}))
                return True
            return False

        # Build initial state from request
        state: dict = {
            "request": req.model_dump(),
            "session_id": str(uuid.uuid4()),
        }
        if kb_context:
            state["kb_context"] = kb_context

        # A0 — Intake
        t0 = time.time()
        a0 = A0Intake(progress_cb=emit)
        state.update(a0.execute(state))
        stage_timings["a0_intake"] = round(time.time() - t0, 2)
        if check_cancel():
            return

        # A_input — Input Quality Validation (AI)
        t0 = time.time()
        a_iv = AInputValidator(llm_client=eval_llm_client, progress_cb=emit)
        iv_result = a_iv.execute(state)
        state.update(iv_result)
        stage_timings["a_input_validator"] = round(time.time() - t0, 2)
        if check_cancel():
            return

        # Check input confidence — reject garbage
        confidence = iv_result.get("input_confidence", 0.0)
        if confidence < 0.3:
            log.warning("Input rejected — confidence=%.2f", confidence)
            q.put(_sse({
                "event": "error",
                "detail": (
                    f"Input quality too low (confidence: {confidence:.0%}). "
                    f"Reason: {iv_result.get('input_quality_reason', 'unknown')}. "
                    "Please provide meaningful game accessibility information."
                ),
            }))
            return

        # A1 — Rule Mapper
        t0 = time.time()
        a1 = A1RuleMapper(rule_engine=rule_engine, progress_cb=emit)
        state.update(a1.execute(state))
        stage_timings["a1_rule_mapper"] = round(time.time() - t0, 2)
        if check_cancel():
            return

        # A2 — Static Validator (now AI-enhanced)
        t0 = time.time()
        a2 = A2StaticValidator(llm_client=eval_llm_client, progress_cb=emit)
        state.update(a2.execute(state))
        stage_timings["a2_static_validator"] = round(time.time() - t0, 2)
        if check_cancel():
            return

        # A3 — Test Generator (AI-only, no fallback)
        t0 = time.time()
        a3 = A3TestGenerator(llm_client=llm_client, progress_cb=emit)
        state.update(a3.execute(state))
        stage_timings["a3_test_generator"] = round(time.time() - t0, 2)
        if check_cancel():
            return

        # A4 — Runtime Analyzer
        t0 = time.time()
        a4 = A4RuntimeAnalyzer(progress_cb=emit)
        state.update(a4.execute(state))
        stage_timings["a4_runtime_analyzer"] = round(time.time() - t0, 2)
        if check_cancel():
            return

        # A5 — Risk Scorer (now AI-enhanced)
        t0 = time.time()
        a5 = A5RiskScorer(llm_client=eval_llm_client, progress_cb=emit)
        state.update(a5.execute(state))
        stage_timings["a5_risk_scorer"] = round(time.time() - t0, 2)
        if check_cancel():
            return

        # A6 — Automation Classifier
        t0 = time.time()
        a6 = A6AutomationClassifier(progress_cb=emit)
        state.update(a6.execute(state))
        stage_timings["a6_automation_classifier"] = round(time.time() - t0, 2)
        if check_cancel():
            return

        # A7 — Reporter
        t0 = time.time()
        a7 = A7Reporter(progress_cb=emit)
        result = a7.execute(state)
        stage_timings["a7_reporter"] = round(time.time() - t0, 2)

        # Add metadata
        result["session_id"] = state["session_id"]
        result["game_title"] = state.get("game_title", "")
        result["platforms"] = state.get("platforms", [])
        result["generation_mode"] = state.get("generation_mode", "online")
        result["risk_matrix"] = state.get("risk_matrix", {})
        result["stage_timings"] = stage_timings
        result["total_time_seconds"] = round(time.time() - start_time, 2)
        result["input_confidence"] = state.get("input_confidence", 1.0)
        result["llm_provider_used"] = llm_client.provider if llm_client else "none"
        result["llm_model_used"] = llm_client.model if llm_client else "none"
        if eval_llm_client is not llm_client and eval_llm_client is not None:
            result["eval_llm_provider"] = eval_llm_client.provider
            result["eval_llm_model"] = eval_llm_client.model
        result["ai_only_mode"] = AI_ONLY_MODE
        result["insufficient_data"] = state.get("insufficient_data", [])

        log.info(
            "Pipeline COMPLETE — score=%s status=%s time=%.1fs provider=%s model=%s",
            result.get("overall_score"),
            result.get("accessibility_status"),
            result["total_time_seconds"],
            result["llm_provider_used"],
            result["llm_model_used"],
        )

        q.put(_sse({"event": "complete", "result": result}))

    except Exception as exc:
        import traceback
        traceback.print_exc()
        log.error("Pipeline FAILED: %s", exc)
        q.put(_sse({"event": "error", "detail": str(exc)}))
    finally:
        q.put(None)


# ── Endpoints ──────────────────────────────────────────────────────

@router.get("/health")
def health():
    engine = _get_rule_engine()
    return {
        "status": "ok",
        "agent": "game-xi",
        "ai_required": AI_REQUIRED,
        "ai_only_mode": AI_ONLY_MODE,
        "rules_loaded": engine.total,
        "standards": engine.get_standards_summary(),
        "categories": engine.get_categories_summary(),
        "note": "LLM provider is determined at runtime from frontend integration config",
    }


@router.post("/validate/stream")
def validate_stream(req: ValidateRequest):
    """SSE endpoint — runs the 7-stage accessibility validation pipeline."""
    task_id = str(uuid.uuid4())
    cancel_event = threading.Event()
    _active_tasks[task_id] = cancel_event

    q: queue.Queue[str | None] = queue.Queue()

    def producer():
        _run_pipeline(req, q, cancel_event)
        _active_tasks.pop(task_id, None)

    t = threading.Thread(target=producer, daemon=True)
    t.start()

    def stream():
        yield _sse({"event": "started", "task_id": task_id})
        while True:
            try:
                msg = q.get(timeout=600)
            except queue.Empty:
                yield _sse({"event": "error", "detail": "Pipeline timed out"})
                break
            if msg is None:
                break
            yield msg

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/validate/cancel")
def cancel_validate(task_id: str):
    event = _active_tasks.get(task_id)
    if event:
        event.set()
        return {"status": "cancelling", "task_id": task_id}
    return {"status": "not_found", "task_id": task_id}


@router.get("/config")
def get_config():
    engine = _get_rule_engine()
    return {
        "standards": list(engine.get_standards_summary().keys()),
        "categories": list(engine.get_categories_summary().keys()),
        "severity_levels": ["critical", "serious", "moderate", "minor"],
        "defaults": {
            "enabled_standards": ["XAG", "GAG", "ESA"],
            "enabled_categories": ["visual", "audio", "motor", "cognitive"],
            "target_score": 70,
        },
    }


@router.get("/rules")
def list_rules(standard: Optional[str] = None, category: Optional[str] = None):
    """List all loaded rules, optionally filtered."""
    engine = _get_rule_engine()
    rules = engine.filter(
        standards=[standard] if standard else None,
        categories=[category] if category else None,
    )
    return {
        "count": len(rules),
        "rules": [r.to_dict() for r in rules],
    }


# ═══════════════════════════════════════════════════════════════════
# Knowledge Base Integration
# ═══════════════════════════════════════════════════════════════════

from pydantic import BaseModel
from typing import List, Dict, Any
import httpx


class KBProjectCreate(BaseModel):
    external_id: str
    name: str
    description: Optional[str] = None
    domain: Optional[str] = "other"


class KBBulkItem(BaseModel):
    title: str
    content: str
    content_type: str = "validation_rule"
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    metadata: Optional[Dict[str, Any]] = None


class KBBulkSaveRequest(BaseModel):
    project_id: str
    agent_source: str = "game-xi"
    items: List[KBBulkItem]
    skip_duplicates: bool = True
    integration: Optional[Dict[str, Any]] = None


@router.get("/kb/projects")
def list_kb_projects():
    """List available Knowledge Base projects for selection."""
    try:
        from src.knowledge_client import get_knowledge_client
        
        client = get_knowledge_client()
        if not client.health_check():
            return {"error": "Knowledge Base service unavailable", "projects": []}
        
        response = httpx.get(f"{client.base_url}/api/projects/", timeout=10)
        response.raise_for_status()
        data = response.json()
        
        return {
            "projects": [
                {
                    "id": p.get("external_id"),
                    "name": p.get("name"),
                    "description": p.get("description", ""),
                    "domain": p.get("domain", "other"),
                    "document_count": p.get("items_count", 0),
                }
                for p in data.get("projects", [])
            ],
            "total": data.get("total", 0),
        }
    except Exception as e:
        return {"error": str(e), "projects": []}


@router.post("/kb/projects")
def create_kb_project(request: KBProjectCreate):
    """Create a new Knowledge Base project."""
    try:
        from src.knowledge_client import get_knowledge_client
        
        client = get_knowledge_client()
        if not client.health_check():
            return {"error": "Knowledge Base service unavailable"}
        
        response = httpx.post(
            f"{client.base_url}/api/projects/",
            json={
                "external_id": request.external_id,
                "name": request.name,
                "description": request.description,
                "domain": request.domain,
            },
            timeout=10
        )
        
        if response.status_code == 409:
            return {"error": f"Project '{request.external_id}' already exists"}
        
        response.raise_for_status()
        data = response.json()
        
        return {
            "success": True,
            "project": {
                "id": data.get("external_id"),
                "name": data.get("name"),
                "description": data.get("description"),
                "domain": data.get("domain"),
            }
        }
    except Exception as e:
        return {"error": str(e)}


@router.post("/kb/items/bulk")
def bulk_save_kb_items(request: KBBulkSaveRequest):
    """Bulk save validation findings to Knowledge Base."""
    try:
        from src.knowledge_client import get_knowledge_client
        
        client = get_knowledge_client()
        if not client.health_check():
            return {"error": "Knowledge Base service unavailable"}
        
        items_data = [
            {
                "title": item.title,
                "content": item.content,
                "content_type": item.content_type,
                "external_id": item.external_id,
                "external_url": item.external_url,
                "metadata": item.metadata or {},
            }
            for item in request.items
        ]
        
        payload = {
                "project_id": request.project_id,
                "agent_source": request.agent_source,
                "items": items_data,
                "skip_duplicates": request.skip_duplicates,
            }
        if request.integration:
            payload["integration"] = request.integration
        response = httpx.post(
            f"{client.base_url}/api/projects/{request.project_id}/items/bulk",
            json=payload,
            timeout=300
        )
        
        if response.status_code == 404:
            return {"error": f"Project '{request.project_id}' not found"}
        
        response.raise_for_status()
        return response.json()
        
    except Exception as e:
        return {"error": str(e)}
