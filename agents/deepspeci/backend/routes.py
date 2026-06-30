from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from typing import Optional, Dict, Any
from graph.workflow import build_workflow
import json
import time
import queue
import threading
import uuid
import traceback
import os

router = APIRouter()
workflow = build_workflow()

# ── Active task tracking for cancellation ────────────────────────
_active_tasks: dict[str, threading.Event] = {}  # task_id -> cancel_event

class ProcessRequest(BaseModel):
    text: str
    llm_model: str = "gemini-2.5-flash"
    llm_temperature: float = 1.0
    gate_compliance_threshold: int = 80
    max_refinement_attempts: int = 2  # Two attempts by default; matches quality_gates.yaml
    # Azure AI Foundry fields (sent by frontend when provider is azure-foundry)
    llm_provider: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_endpoint: Optional[str] = None
    # Evaluation LLM (LLM-as-a-Judge for scoring)
    eval_llm_model: Optional[str] = None
    eval_llm_api_key: Optional[str] = None
    eval_llm_provider: Optional[str] = None
    eval_llm_endpoint: Optional[str] = None
    # Embedding integration (injected by backend from tenant config)
    embedding_integration: Optional[Dict[str, Any]] = None
    # Sector hint for domain detection (e.g. "bfsi", "mcs", "hls", "tmt")
    sector_hint: Optional[str] = None
    # Knowledge Base integration - supports multiple KB selection
    kb_project_ids: Optional[list[str]] = ["global"]  # List of KB projects to query
    kb_enabled: bool = True  # Enable/disable KB context retrieval
    # Jira source issue tracking (for linking back when pushing to Jira)
    jira_source_issues: Optional[list[str]] = None  # List of source Jira issue keys
    jira_source_types: Optional[list[str]] = None   # Parallel list of issue types ("Epic", "Story", ...)
    jira_source_meta: Optional[Dict[str, Any]] = None  # Issue details keyed by Jira key
    # Lite mode: skip quality gates, NLP preprocess, ambiguity/conflict/testability,
    # critique+refine loop, golden checklist, and LLM judge. Used by Payments Rail
    # (and any caller that only needs user_stories[]) to cut ~45s from pipeline time.
    skip_quality_gates: bool = False

class JiraFetchRequest(BaseModel):
    issue_key: str

class JiraCreateRequest(BaseModel):
    project_key: str
    summary: str
    description: str
    issue_type: str = "Story"

class JiraPushRequest(BaseModel):
    mode: Optional[str] = None  # "UPDATE" or "CREATE"; inferred if omitted
    issue_id: Optional[str] = None
    project_key: Optional[str] = None
    summary: str
    description: str
    issue_type: str = "Story"


# ═══════════════════════════════════════════════════════════════════
# 1. Health & model endpoints
# ═══════════════════════════════════════════════════════════════════

@router.get("/health")
def health():
    """Quick health check — reports active provider and connectivity."""
    from config.model_config import LLM_PROVIDER
    import requests as _req

    result = {
        "status": "ok",
        "provider": LLM_PROVIDER,
    }

    if LLM_PROVIDER == "azure":
        import os
        azure_endpoint_set = bool(os.getenv("AZURE_OPENAI_ENDPOINT", ""))
        azure_key_set = bool(os.getenv("AZURE_OPENAI_API_KEY", ""))
        result["azure"] = "configured" if (azure_endpoint_set and azure_key_set) else "missing AZURE_OPENAI_ENDPOINT or AZURE_OPENAI_API_KEY"
        result["ollama"] = "skipped"
        result["ollama_models_loaded"] = 0
    elif LLM_PROVIDER == "google":
        import os
        google_key_set = bool(os.getenv("GOOGLE_API_KEY", ""))
        result["google"] = "configured" if google_key_set else "missing GOOGLE_API_KEY"
        # Keep ollama fields for backward compatibility
        result["ollama"] = "skipped"
        result["ollama_models_loaded"] = 0
    else:
        ollama_ok = False
        ollama_models = 0
        try:
            r = _req.get("http://localhost:11434/api/tags", timeout=3)
            if r.status_code == 200:
                ollama_ok = True
                ollama_models = len(r.json().get("models", []))
        except Exception:
            pass
        result["ollama"] = "connected" if ollama_ok else "unreachable"
        result["ollama_models_loaded"] = ollama_models

    # Check Knowledge Base connectivity
    try:
        from tools.knowledge_client import get_knowledge_client
        kb_client = get_knowledge_client()
        result["knowledge_base"] = "connected" if kb_client.health_check() else "unreachable"
    except Exception:
        result["knowledge_base"] = "unavailable"

    return result


@router.get("/kb/projects")
def list_kb_projects():
    """List available Knowledge Base projects for selection."""
    try:
        from tools.knowledge_client import get_knowledge_client
        import httpx
        
        client = get_knowledge_client()
        if not client.health_check():
            return {"error": "Knowledge Base service unavailable", "projects": []}
        
        # Fetch projects from KB API
        # verify=False for self-signed certs / corporate SSL proxies (set KB_SSL_VERIFY=true in .env for strict mode)
        verify_ssl = os.getenv("KB_SSL_VERIFY", "false").lower() in ("true", "1", "yes")
        response = httpx.get(f"{client.base_url}/api/projects/", timeout=10, verify=verify_ssl)
        response.raise_for_status()
        data = response.json()
        
        return {
            "projects": [
                {
                    "id": p.get("external_id"),
                    "name": p.get("name"),
                    "description": p.get("description", ""),
                    "domain": p.get("domain", "other"),  # Include domain for grouping
                    "document_count": p.get("items_count", 0),
                }
                for p in data.get("projects", [])
            ],
            "total": data.get("total", 0),
        }
    except Exception as e:
        return {"error": str(e), "projects": []}


# ── Knowledge Base Create/Save Endpoints ───────────────────────────


class KBProjectCreate(BaseModel):
    """Request to create a new Knowledge Base project."""
    external_id: str
    name: str
    description: Optional[str] = None
    domain: Optional[str] = "other"


class KBBulkItem(BaseModel):
    """Single item for bulk save."""
    title: str
    content: str
    content_type: str = "user_story"
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    metadata: Optional[dict] = None


class KBBulkSaveRequest(BaseModel):
    """Request to bulk save items to KB."""
    project_id: str
    agent_source: str = "deepspeci"
    items: list[KBBulkItem]
    skip_duplicates: bool = True
    integration: Optional[dict] = None


@router.post("/kb/projects")
def create_kb_project(request: KBProjectCreate):
    """Create a new Knowledge Base project."""
    try:
        from tools.knowledge_client import get_knowledge_client
        import httpx
        
        client = get_knowledge_client()
        if not client.health_check():
            raise HTTPException(status_code=503, detail="Knowledge Base service unavailable")
        
        # Create project via KB API
        # verify=False for self-signed certs / corporate SSL proxies (set KB_SSL_VERIFY=true in .env for strict mode)
        verify_ssl = os.getenv("KB_SSL_VERIFY", "false").lower() in ("true", "1", "yes")
        response = httpx.post(
            f"{client.base_url}/api/projects/",
            json={
                "external_id": request.external_id,
                "name": request.name,
                "description": request.description,
                "domain": request.domain,
            },
            timeout=10,
            verify=verify_ssl
        )
        
        if response.status_code == 409:
            raise HTTPException(status_code=409, detail=f"Project '{request.external_id}' already exists")
        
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
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/kb/items/bulk")
def bulk_save_kb_items(request: KBBulkSaveRequest):
    """Bulk save items to Knowledge Base."""
    try:
        from tools.knowledge_client import get_knowledge_client
        import httpx
        
        client = get_knowledge_client()
        if not client.health_check():
            raise HTTPException(status_code=503, detail="Knowledge Base service unavailable")
        
        # Convert items to the format expected by KB API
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
        
        # Save items via KB API
        payload = {
            "project_id": request.project_id,
            "agent_source": request.agent_source,
            "items": items_data,
            "skip_duplicates": request.skip_duplicates,
        }
        if request.integration:
            payload["integration"] = request.integration
        
        try:
            # verify=False for self-signed certs / corporate SSL proxies (set KB_SSL_VERIFY=true in .env for strict mode)
            verify_ssl = os.getenv("KB_SSL_VERIFY", "false").lower() in ("true", "1", "yes")
            response = httpx.post(
                f"{client.base_url}/api/projects/{request.project_id}/items/bulk",
                json=payload,
                timeout=300,  # Large batches embed all items; 32+ items can take minutes
                verify=verify_ssl
            )
        except httpx.RequestError as e:
            print(f"   [KB API] Request error: {e}")
            raise HTTPException(status_code=503, detail=f"Knowledge Base request failed: {str(e)}")
        
        if response.status_code == 404:
            raise HTTPException(status_code=404, detail=f"Project '{request.project_id}' not found")
        
        try:
            response.raise_for_status()
        except httpx.HTTPStatusError as e:
            print(f"   [KB API] HTTP {response.status_code}: {response.text}")
            raise HTTPException(status_code=response.status_code, detail=f"KB API error: {response.text}")
        
        return response.json()
        
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        exc_type = type(e).__name__
        print(f"   [KB save] {exc_type}: {e}")
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to save to KB: {str(e)}")


@router.get("/models")
def list_models():
    """List available models and task routing for the active provider."""
    from config.model_config import LLM_PROVIDER
    from llm.model_adapter import get_active_provider

    provider = get_active_provider()

    if provider == "azure":
        from llm.azure_client import list_available_models as azure_list_models
        from config.model_config import AZURE_OPENAI_DEPLOYMENT, AZURE_MODEL_TO_DEPLOYMENT
        return {
            "provider": "azure",
            "default_model": AZURE_OPENAI_DEPLOYMENT,
            "installed": azure_list_models(),
            "supported": list(AZURE_MODEL_TO_DEPLOYMENT.keys()),
            "task_routing": {},
        }
    elif provider == "google":
        from llm.google_client import list_available_models
        from config.model_config import (
            GOOGLE_MODEL, GOOGLE_TASK_MODEL_ROUTING, SUPPORTED_GOOGLE_MODELS,
        )
        return {
            "provider": "google",
            "default_model": GOOGLE_MODEL,
            "installed": list_available_models(),
            "supported": SUPPORTED_GOOGLE_MODELS,
            "task_routing": GOOGLE_TASK_MODEL_ROUTING,
        }
    else:
        from llm.ollama_client import list_available_models
        from config.model_config import (
            OLLAMA_MODEL, TASK_MODEL_ROUTING, SUPPORTED_MODELS,
        )
        return {
            "provider": "ollama",
            "default_model": OLLAMA_MODEL,
            "installed": list_available_models(),
            "supported": SUPPORTED_MODELS,
            "task_routing": TASK_MODEL_ROUTING,
        }


def _format_api_response(final_state: dict) -> dict:
    """Format pipeline output into the standardized API response contract.

    Returns:
    {
        overall_score, threshold, status,
        gates: [{name, pre_score, post_score, delta, status, reasoning}],
        traceability: {improvements: [], issues: []},
        ...all existing fields preserved for backward compatibility
    }
    """
    from config.gate_config import compute_status
    from graph.nodes import normalize_story

    result = dict(final_state)

    # Normalize user_stories to ensure acceptance_criteria are properly split
    raw_stories = result.get("user_stories", [])
    if isinstance(raw_stories, list):
        result["user_stories"] = [normalize_story(s) for s in raw_stories]
    threshold = final_state.get("gate_compliance_threshold", 80)
    overall_score = final_state.get("llm_post_score") or final_state.get("overall_quality_score", 0.0)
    overall_status = compute_status(overall_score, threshold)

    # Build per-gate response from gate_comparison
    gates_response = []
    for comp in final_state.get("gate_comparison", []):
        post_score = comp.get("post_score", 0)
        gates_response.append({
            "name": comp.get("gate_name", comp.get("gate_id", "?")),
            "pre_score": comp.get("pre_score", 0),
            "post_score": post_score,
            "delta": comp.get("delta", 0),
            "status": compute_status(post_score, threshold),
            "reasoning": comp.get("reason", ""),
        })

    # Build traceability output
    traceability_data = final_state.get("traceability", {})
    traceability_response = {
        "improvements": traceability_data.get("improvements", []),
        "issues": traceability_data.get("issues", []),
        "issues_detailed": traceability_data.get("issues_detailed", []),
        "issue_tracker": traceability_data.get("issue_tracker", []),
        "golden_checklist_reasoning": traceability_data.get("golden_checklist_reasoning", []),
        "golden_checklist_adjustment": traceability_data.get("golden_checklist_adjustment", 0.0),
        "golden_checklist_dimensions": traceability_data.get("golden_checklist_dimensions", []),
        "gate_traceability": traceability_data.get("gate_traceability", []),
        "domain_routing": traceability_data.get("domain_routing", {}),
        "classification": traceability_data.get("classification", {}),
    }

    # Separated scores: post_score ≠ gate_compliance_score ≠ checklist_score
    post_score = final_state.get("post_score") or overall_score
    gate_compliance_score = final_state.get("gate_compliance_score") or final_state.get("overall_quality_score", 0.0)
    checklist_score = final_state.get("checklist_score", 0.0)
    
    # Use initial_blended_pre_score for display (the blended score from first analysis)
    # This ensures pre and post use the same scoring formula (40% penalty + 20% LLM-judge + 30% gates + 10% checklist)
    llm_pre_score = final_state.get("initial_blended_pre_score") or final_state.get("llm_pre_score", 0.0)
    
    # Get the blended post score for validation
    llm_post_score = final_state.get("llm_post_score", 0.0)
    
    # Validation: pre_score should never be higher than post_score for display
    # This should not happen now since both use blended scores, but keep as safety
    if llm_pre_score > llm_post_score and llm_post_score > 0:
        print(f"[Score Validation] pre_score ({llm_pre_score}) > post_score ({llm_post_score}) — capping pre_score")
        llm_pre_score = llm_post_score

    # Add structured response fields (backward-compatible: old fields stay)
    result["overall_score"] = round(overall_score, 1)
    result["post_score"] = round(post_score, 1)
    result["gate_compliance_score"] = round(gate_compliance_score, 1)
    result["checklist_score"] = round(checklist_score, 1)
    result["threshold"] = threshold
    result["status"] = overall_status
    result["gates"] = gates_response
    result["traceability"] = traceability_response
    result["llm_pre_score"] = round(llm_pre_score, 1)  # Initial blended pre-score for frontend display

    # LLM-as-a-Judge confidence score (optional secondary signal)
    llm_judge = final_state.get("llm_judge_result")
    if llm_judge and llm_judge.get("success"):
        result["llm_judge"] = {
            "confidence_score": llm_judge.get("confidence_score"),
            "reasoning": llm_judge.get("reasoning", ""),
            "dimensions": llm_judge.get("dimensions", {}),
            "latency_ms": llm_judge.get("latency_ms", 0),
        }

    return result


def _run_pipeline_with_progress(
    text: str,
    progress_queue: queue.Queue,
    cancel_event: threading.Event,
    task_id: str,
    gate_compliance_threshold: int = 80,
    max_refinement_attempts: int = 3,
    llm_model: str = None,
    llm_temperature: float = None,
    azure_endpoint: str = None,
    azure_api_key: str = None,
    azure_provider: str = "azure_foundry",
    google_api_key: str = None,
    openai_api_key: str = None,
    kb_project_ids: list = None,
    kb_enabled: bool = True,
    embedding_integration: dict = None,
    eval_llm_model: str = None,
    eval_llm_provider: str = None,
    eval_llm_api_key: str = None,
    eval_llm_endpoint: str = None,
    eval_llm_temperature: float = 0.1,
    sector_hint: str = None,
    jira_source_issues: list = None,
    jira_source_types: list = None,
    jira_source_meta: dict = None,
    skip_quality_gates: bool = False,
):
    """Run the pipeline in a thread, pushing progress events to the queue."""
    from graph.nodes import set_progress_callback, set_cancel_event
    from llm.model_adapter import set_frontend_model, clear_frontend_model, set_azure_config, set_google_provider, set_openai_config, set_eval_model
    from llm.google_client import set_google_api_key

    # ── Set Google API key for this thread (frontend key → .env fallback) ──
    if google_api_key:
        set_google_api_key(google_api_key)
        set_google_provider()  # ← IMPORTANT: Tell backend to use Google provider
        print(f"[DeepSpeci] Pipeline using Google Gemini provider")

    # ── Set OpenAI API key for this thread ──
    if openai_api_key:
        set_openai_config(openai_api_key)
        print(f"[DeepSpeci] Pipeline using OpenAI: model={llm_model}")

    # ── Set Azure config if provided (frontend or .env fallback) ──
    if azure_endpoint:
        set_azure_config(
            endpoint=azure_endpoint,
            api_key=azure_api_key,
            provider=azure_provider,
        )
        print(f"[DeepSpeci] Pipeline using {azure_provider}: endpoint={azure_endpoint}")

    # ── Set the frontend-selected model + temperature for this pipeline thread ──
    if llm_model:
        set_frontend_model(llm_model, temperature=llm_temperature)
        print(f"[DeepSpeci] Pipeline using frontend model: {llm_model}, temperature: {llm_temperature}")
    else:
        print(f"[DeepSpeci] No frontend model specified — using config default")

    # ── Set eval model for quality-assessment agents (ambiguity, conflict, testability) ──
    if eval_llm_model:
        set_eval_model(
            eval_llm_model,
            temperature=eval_llm_temperature,
            provider=eval_llm_provider,
            api_key=eval_llm_api_key,
            endpoint=eval_llm_endpoint,
        )
        print(
            f"[DeepSpeci] Eval model for scoring: {eval_llm_model} "
            f"(provider={eval_llm_provider or 'same-as-main'}), temperature: {eval_llm_temperature}"
        )
    else:
        print(f"[DeepSpeci] No eval model — analysis agents will use the main model")

    stage_timings: dict[str, float] = {}
    _stage_start: dict[str, float] = {}

    def _on_progress(stage: str, pct: int):
        if cancel_event.is_set():
            raise InterruptedError("Pipeline cancelled by user")
        # Track stage transitions for timing
        now = time.time()
        if _stage_start:
            prev_stage = list(_stage_start.keys())[-1]
            stage_timings[prev_stage] = round(now - _stage_start[prev_stage], 2)
        _stage_start[stage] = now
        progress_queue.put({"event": "progress", "stage": stage, "percent": pct})

    set_progress_callback(_on_progress)
    set_cancel_event(cancel_event)

    print(f"[DeepSpeci] Worker initial_state kb_project_ids={(kb_project_ids or ['global'])!r} kb_enabled={kb_enabled} embedding_integration={'✓' if embedding_integration else '✗ MISSING'} (raw_arg={kb_project_ids!r})")

    initial_state = {
        "raw_input": text,
        "extracted_text": text,
        "document_type": "",
        "domain": "",
        "features": [],
        "capabilities": [],
        "user_stories": [],
        "original_stories": [],
        "validation_score": 0,
        "pre_refinement_score": 0,
        "critique_feedback": "",
        "validation_passed": False,
        "ambiguity_report": [],
        "conflict_report": [],
        "testability_report": [],
        "duplication_report": [],
        "testability_issues": [],
        "invest_compliance": [],
        "improvement_notes": [],
        "rag_context": "",
        "refinement_count": 0,
        "nlp_preprocess": {},
        "stage_timings": {},
        "pre_gate_results": {},
        "post_gate_results": {},
        "gate_comparison": [],
        "overall_quality_score": 0.0,
        "llm_pre_score": 0.0,
        "llm_post_score": 0.0,
        "improvement_score": 0.0,
        "improvement_percentage": 0.0,
        # Gate Compliance Threshold fields
        "gate_compliance_threshold": gate_compliance_threshold,
        "max_refinement_attempts": max_refinement_attempts,
        "current_refinement_attempt": 0,
        "refinement_metadata": {},
        # Golden Checklist & Traceability
        "golden_checklist_result": {},
        "traceability": {},
        # Separated scores
        "post_score": 0.0,
        "gate_compliance_score": 0.0,
        "checklist_score": 0.0,
        # Fail-fast flag
        "_pipeline_failed": False,
        # Knowledge Base settings - array of project IDs
        "kb_project_ids": kb_project_ids or ["global"],
        "kb_enabled": kb_enabled,
        # Embedding integration (from tenant config, injected by backend)
        "embedding_integration": embedding_integration,
        # Sector hint for domain detection
        "sector_hint": sector_hint or "",
        # Lite mode: skip quality gates / refinement loop
        "skip_quality_gates": skip_quality_gates,
    }

    t0 = time.time()
    try:
        if cancel_event.is_set():
            progress_queue.put({"event": "cancelled"})
            return
        final_state = workflow.invoke(initial_state)
        elapsed = time.time() - t0
        # Close out the last stage timing
        if _stage_start:
            last = list(_stage_start.keys())[-1]
            stage_timings[last] = round(time.time() - _stage_start[last], 2)

        print(f"[DeepSpeci] Total pipeline time: {elapsed:.1f}s")
        print(f"[DeepSpeci] Stage timings: {json.dumps(stage_timings)}")
        result = _format_api_response(final_state)
        result["total_time_seconds"] = round(elapsed, 1)
        result["stage_timings"] = stage_timings
        # Add Jira source issues for linking back when pushing to Jira
        if jira_source_issues:
            result["jira_source_issues"] = jira_source_issues
        if jira_source_types:
            result["jira_source_types"] = jira_source_types
        if jira_source_meta:
            result["jira_source_meta"] = jira_source_meta
        # Add LLM metadata
        from llm.model_adapter import get_active_model, get_active_provider, get_eval_model, get_actual_model_used
        _main_model = get_actual_model_used() or get_active_model() or llm_model or "unknown"
        result["ai_metadata"] = {
            "model": _main_model,
            "provider": get_active_provider() or "unknown",
            # Always report eval model: explicit override or fall back to main model
            "eval_model": eval_llm_model or _main_model,
            "eval_model_is_default": not bool(eval_llm_model),
        }
        progress_queue.put({"event": "complete", "result": result})
    except InterruptedError:
        print(f"[DeepSpeci] Pipeline cancelled (task {task_id})")
        progress_queue.put({"event": "cancelled"})
    except Exception as e:
        traceback.print_exc()
        print(f"[DeepSpeci] Workflow error: {e}")
        progress_queue.put({"event": "error", "detail": str(e)})
    finally:
        set_progress_callback(None)
        set_cancel_event(None)
        clear_frontend_model()
        _active_tasks.pop(task_id, None)


@router.post("/process/stream")
def process_document_stream(req: ProcessRequest):
    """SSE endpoint that streams pipeline progress then emits the final result."""
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Input text is empty")
    
    print(f"[DeepSpeci] Received config - gate_compliance_threshold: {req.gate_compliance_threshold}, max_refinement_attempts: {req.max_refinement_attempts}, llm_model: {req.llm_model}, llm_provider: {req.llm_provider}")
    print(f"[DeepSpeci] Received kb_project_ids={req.kb_project_ids!r} kb_enabled={req.kb_enabled} sector_hint={req.sector_hint!r}")
    print(f"[DeepSpeci] Received embedding_integration: {type(req.embedding_integration).__name__} = {'✓ present' if req.embedding_integration else '✗ MISSING'}")
    print(f"[DeepSpeci] Received embedding_integration: {type(req.embedding_integration).__name__} = {req.embedding_integration is not None}")

    # ── Resolve provider config: frontend values → .env fallback ──
    import os
    azure_kwargs = {}
    google_kwargs = {}
    openai_kwargs = {}
    _env_provider = os.getenv("LLM_PROVIDER", "").lower().replace("-", "_")
    _effective_provider = (req.llm_provider or "").lower().replace("-", "_") or (
        _env_provider if _env_provider in ("azure", "azure_foundry", "openai") else None
    )
    if _effective_provider in ("azure", "azure_foundry"):
        azure_kwargs = {
            "azure_endpoint": req.llm_endpoint or os.getenv("AZURE_OPENAI_ENDPOINT", ""),
            "azure_api_key": req.llm_api_key or os.getenv("AZURE_OPENAI_API_KEY", ""),
            "azure_provider": _effective_provider,
        }
    elif _effective_provider == "openai":
        openai_kwargs = {
            "openai_api_key": (req.llm_api_key or "").strip() or os.getenv("OPENAI_API_KEY", ""),
        }
    else:
        # Google (or default) — pass frontend key so it takes precedence over .env
        google_kwargs = {
            "google_api_key": (req.llm_api_key or "").strip() or os.getenv("GOOGLE_API_KEY", ""),
        }

    task_id = str(uuid.uuid4())
    cancel_event = threading.Event()
    _active_tasks[task_id] = cancel_event
    progress_q: queue.Queue = queue.Queue()

    def _generate():
        worker = threading.Thread(
            target=_run_pipeline_with_progress,
            args=(req.text, progress_q, cancel_event, task_id, req.gate_compliance_threshold, req.max_refinement_attempts),
            kwargs={
                "llm_model": req.llm_model,
                "llm_temperature": req.llm_temperature,
                "kb_project_ids": req.kb_project_ids,
                "kb_enabled": req.kb_enabled,
                "embedding_integration": req.embedding_integration,
                "eval_llm_model": req.eval_llm_model if req.eval_llm_model else None,
                "eval_llm_provider": req.eval_llm_provider if req.eval_llm_provider else None,
                "eval_llm_api_key": req.eval_llm_api_key if req.eval_llm_api_key else None,
                "eval_llm_endpoint": req.eval_llm_endpoint if req.eval_llm_endpoint else None,
                "sector_hint": req.sector_hint,
                "jira_source_issues": req.jira_source_issues,
                "jira_source_types": req.jira_source_types,
                "jira_source_meta": req.jira_source_meta,
                "skip_quality_gates": req.skip_quality_gates,
                **azure_kwargs,
                **google_kwargs,
                **openai_kwargs,
            },
            daemon=True,
        )
        worker.start()

        # Emit initial event with task_id so frontend can cancel
        yield f"data: {json.dumps({'event': 'started', 'task_id': task_id})}\n\n"
        yield f"data: {json.dumps({'event': 'progress', 'stage': 'Document uploaded', 'percent': 0})}\n\n"

        while True:
            try:
                msg = progress_q.get(timeout=600)
            except queue.Empty:
                yield f"data: {json.dumps({'event': 'error', 'detail': 'Pipeline timed out'})}\n\n"
                break

            evt = msg["event"]
            if evt == "progress":
                yield f"data: {json.dumps(msg)}\n\n"
            elif evt == "complete":
                yield f"data: {json.dumps({'event': 'progress', 'stage': 'Pipeline complete', 'percent': 100})}\n\n"
                yield f"data: {json.dumps({'event': 'complete', 'result': msg['result']})}\n\n"
                break
            elif evt == "cancelled":
                yield f"data: {json.dumps({'event': 'cancelled'})}\n\n"
                break
            elif evt == "error":
                yield f"data: {json.dumps(msg)}\n\n"
                break

    return StreamingResponse(_generate(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache",
                                      "X-Accel-Buffering": "no"})


@router.post("/process/cancel")
def cancel_pipeline(task_id: str):
    """Cancel a running pipeline by task ID."""
    cancel_event = _active_tasks.get(task_id)
    if cancel_event is None:
        raise HTTPException(status_code=404, detail="Task not found or already finished")
    cancel_event.set()
    return {"status": "cancelling", "task_id": task_id}

@router.post("/process")
def process_document(req: ProcessRequest):
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Input text is empty")

    from llm.model_adapter import set_frontend_model, clear_frontend_model, set_azure_config
    from llm.google_client import set_google_api_key
    import os as _os

    # ── Provider config for non-streaming endpoint ──
    _env_provider_sync = _os.getenv("LLM_PROVIDER", "").lower()
    _eff_provider_sync = req.llm_provider or (_env_provider_sync if _env_provider_sync in ("azure", "azure_foundry") else None)
    if _eff_provider_sync in ("azure", "azure_foundry"):
        set_azure_config(
            endpoint=req.llm_endpoint or _os.getenv("AZURE_OPENAI_ENDPOINT", ""),
            api_key=req.llm_api_key or _os.getenv("AZURE_OPENAI_API_KEY", ""),
            provider=_eff_provider_sync,
        )
    else:
        _gkey = (req.llm_api_key or "").strip() or _os.getenv("GOOGLE_API_KEY", "")
        if _gkey:
            set_google_api_key(_gkey)

    if req.llm_model:
        set_frontend_model(req.llm_model, temperature=req.llm_temperature)
        
    initial_state = {
        "raw_input": req.text,
        "extracted_text": req.text,
        "document_type": "",
        "domain": "",
        "features": [],
        "capabilities": [],
        "user_stories": [],
        "original_stories": [],
        "validation_score": 0,
        "pre_refinement_score": 0,
        "critique_feedback": "",
        "validation_passed": False,
        "ambiguity_report": [],
        "conflict_report": [],
        "testability_report": [],
        "duplication_report": [],
        "testability_issues": [],
        "invest_compliance": [],
        "improvement_notes": [],
        "rag_context": "",
        "refinement_count": 0,
        "nlp_preprocess": {},
        "stage_timings": {},
        "pre_gate_results": {},
        "post_gate_results": {},
        "gate_comparison": [],
        "overall_quality_score": 0.0,
        "llm_pre_score": 0.0,
        "llm_post_score": 0.0,
        "improvement_score": 0.0,
        "improvement_percentage": 0.0,
        # Gate Compliance Threshold fields
        "gate_compliance_threshold": req.gate_compliance_threshold,
        "max_refinement_attempts": req.max_refinement_attempts,
        "current_refinement_attempt": 0,
        "refinement_metadata": {},
        # Golden Checklist & Traceability
        "golden_checklist_result": {},
        "traceability": {},
        # Separated scores
        "post_score": 0.0,
        "gate_compliance_score": 0.0,
        "checklist_score": 0.0,
    }
    
    t0 = time.time()
    try:
        final_state = workflow.invoke(initial_state)
        elapsed = time.time() - t0
        print(f"[DeepSpeci] Total pipeline time: {elapsed:.1f}s")
        result = _format_api_response(final_state)
        result["total_time_seconds"] = round(elapsed, 1)
        return result
    except Exception as e:
        traceback.print_exc()
        print(f"[DeepSpeci] Workflow error: {e}")
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        clear_frontend_model()


# ═══════════════════════════════════════════════════════════════════
# 3. Jira endpoints (with logging)
# ═══════════════════════════════════════════════════════════════════

@router.get("/jira/status")
def jira_status():
    """Check if Jira is configured in .env and test the connection."""
    from config.settings import JIRA_SERVER, JIRA_EMAIL, JIRA_API_TOKEN
    configured = bool(JIRA_SERVER and JIRA_EMAIL and JIRA_API_TOKEN)
    print(f"[Jira] Status check — configured={configured}, server={JIRA_SERVER or '(not set)'}")
    if not configured:
        return {
            "configured": False,
            "server": JIRA_SERVER or "(not set)",
            "message": "Set JIRA_SERVER, JIRA_EMAIL, and JIRA_API_TOKEN in .env"
        }
    from tools.jira_mcp_tools import test_connection
    result = test_connection()
    connected = result.get("connected", False)
    print(f"[Jira] Connection test — connected={connected}, user={result.get('user', '')}, error={result.get('error', '')}")
    return {
        "configured": True,
        "connected": connected,
        "server": JIRA_SERVER,
        "user": result.get("user", ""),
        "error": result.get("error", ""),
    }

@router.post("/jira/fetch")
def fetch_jira_issue(req: JiraFetchRequest):
    print(f"[Jira] Fetching issue: {req.issue_key}")
    from tools.jira_mcp_tools import fetch_issue
    result = fetch_issue(issue_key=req.issue_key)
    if "error" in result:
        print(f"[Jira] Fetch error for {req.issue_key}: {result['error']}")
        raise HTTPException(status_code=502, detail=result["error"])
    desc = result.get('description', '')
    import re as _re
    ac_lines = _re.findall(r'(?m)^\s*-?\s*AC\d+', desc)
    print(f"[Jira] Fetched {result.get('key', '?')} — desc_len={len(desc)}, lines={len(desc.splitlines())}, ac_count={len(ac_lines)}, source={result.get('source', '?')}")
    print(f"[Jira] Description preview: {desc[:200]}")
    return result

@router.post("/jira/create")
def create_jira_issue(req: JiraCreateRequest):
    print(f"[Jira] Creating issue in {req.project_key}: {req.summary[:60]}")
    print(f"[Jira] Push payload: desc_len={len(req.description)}, lines={len(req.description.splitlines())}")
    print(f"[Jira] Push preview: {req.description[:200]}")
    from tools.jira_mcp_tools import create_issue
    result = create_issue(
        project_key=req.project_key,
        summary=req.summary,
        description=req.description,
        issue_type=req.issue_type,
    )
    if "error" in result:
        print(f"[Jira] Create error: {result['error']}")
        raise HTTPException(status_code=502, detail=result["error"])
    print(f"[Jira] Created {result.get('key', '?')} — status={result.get('status', '?')}")
    return result


@router.post("/jira/push")
def push_jira_issue(req: JiraPushRequest):
    """Push to Jira: UPDATE an existing issue or CREATE a new one.

    Accepts:
        mode: "UPDATE" | "CREATE" (optional, inferred from issue_id)
        issue_id: existing issue key for updates (e.g. "ZQ-23")
        project_key: required for CREATE
        summary, description, issue_type: issue fields
    """
    print(f"[Jira] Push request: mode={req.mode}, issue_id={req.issue_id}, summary={req.summary[:60]}")
    from tools.jira_mcp_tools import push_to_jira

    data = {
        "project_key": req.project_key or "",
        "summary": req.summary,
        "description": req.description,
        "issue_type": req.issue_type,
    }

    result = push_to_jira(data=data, issue_id=req.issue_id, mode=req.mode)
    if "error" in result:
        print(f"[Jira] Push error: {result['error']}")
        raise HTTPException(status_code=502, detail=result["error"])
    print(f"[Jira] Push success: {result.get('key', '?')} — status={result.get('status', '?')}")
    return result


# ═══════════════════════════════════════════════════════════════════
# 4. Pipeline health-check / test endpoint
# ═══════════════════════════════════════════════════════════════════

_PIPELINE_TEST_INPUT = (
    "US-001\n"
    "As a registered user, I want to reset my password via email, "
    "So that I can regain access to my account.\n"
    "Acceptance Criteria:\n"
    "- Given I click 'Forgot password', When I enter my email, Then I receive a reset link within 2 minutes.\n"
    "- Given I click the reset link, When I enter a new password, Then my password is updated.\n"
)


@router.get("/pipeline/test")
def pipeline_test():
    """Run a small example through the full pipeline and return diagnostics.

    This is a synchronous lightweight test — useful for verifying that every
    stage executes and Ollama is responding.
    """
    from graph.nodes import set_progress_callback, set_cancel_event

    stages_executed: list[dict] = []
    _stage_start: dict[str, float] = {}

    def _test_progress(stage: str, pct: int):
        now = time.time()
        if _stage_start:
            prev = list(_stage_start.keys())[-1]
            stages_executed.append({
                "stage": prev,
                "time_seconds": round(now - _stage_start[prev], 2),
            })
        _stage_start[stage] = now

    set_progress_callback(_test_progress)
    set_cancel_event(None)

    initial_state = {
        "raw_input": _PIPELINE_TEST_INPUT,
        "extracted_text": _PIPELINE_TEST_INPUT,
        "document_type": "",
        "domain": "",
        "features": [],
        "capabilities": [],
        "user_stories": [],
        "original_stories": [],
        "validation_score": 0,
        "pre_refinement_score": 0,
        "critique_feedback": "",
        "validation_passed": False,
        "ambiguity_report": [],
        "conflict_report": [],
        "testability_report": [],
        "duplication_report": [],
        "testability_issues": [],
        "invest_compliance": [],
        "improvement_notes": [],
        "rag_context": "",
        "refinement_count": 0,
        "nlp_preprocess": {},
        "stage_timings": {},
        "pre_gate_results": {},
        "post_gate_results": {},
        "gate_comparison": [],
        "overall_quality_score": 0.0,
        "llm_pre_score": 0.0,
        "llm_post_score": 0.0,
        "improvement_score": 0.0,
        "improvement_percentage": 0.0,
        # Golden Checklist & Traceability
        "golden_checklist_result": {},
        "traceability": {},
        # Separated scores
        "post_score": 0.0,
        "gate_compliance_score": 0.0,
        "checklist_score": 0.0,
        # Fail-fast flag
        "_pipeline_failed": False,
    }

    t0 = time.time()
    error_detail = None
    try:
        final_state = workflow.invoke(initial_state)
        # Close last stage
        if _stage_start:
            last = list(_stage_start.keys())[-1]
            stages_executed.append({
                "stage": last,
                "time_seconds": round(time.time() - _stage_start[last], 2),
            })
    except Exception as e:
        traceback.print_exc()
        error_detail = str(e)
        final_state = {}
    finally:
        set_progress_callback(None)

    elapsed = round(time.time() - t0, 2)

    # Detect which model was used
    from config.model_config import OLLAMA_MODEL, TASK_MODEL_ROUTING
    from llm.model_adapter import _resolve_model
    model_used = _resolve_model("story_refinement")

    return {
        "status": "error" if error_detail else "ok",
        "error": error_detail,
        "total_time_seconds": elapsed,
        "stages_executed": stages_executed,
        "model_used": model_used,
        "document_type": final_state.get("document_type", ""),
        "domain": final_state.get("domain", ""),
        "stories_count": len(final_state.get("user_stories", [])),
        "validation_score": final_state.get("validation_score", 0),
        "validation_passed": final_state.get("validation_passed", False),
        "improvement_score": final_state.get("improvement_score", 0.0),
        "improvement_percentage": final_state.get("improvement_percentage", 0.0),
    }
