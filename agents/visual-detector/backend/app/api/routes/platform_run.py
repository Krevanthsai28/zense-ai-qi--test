"""
Platform-integrated endpoints: ``/run`` (sync) and ``/run/stream`` (SSE).

These accept the standard ZenseAI.QI request format with LLM injection:
    {
        "tenant_id": "uuid",
        "payload": { figmaFileKey, figmaNodeId, targetUrl, deviceProfile, ... },
        "llm": { "provider": "gemini", "model": "...", "api_key": "..." },
        "llm_provider": "...", "llm_model": "...", "llm_api_key": "...",
    }
"""
import asyncio
import json
import logging
from typing import Optional

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse, JSONResponse
from pydantic import BaseModel

from app.schemas.run_schemas import RunInputRequest, HttpAuthInput
from app.services import run_service
from app.repositories.db import get_pool

logger = logging.getLogger(__name__)
router = APIRouter()


class PlatformRunRequest(BaseModel):
    """Standard platform request format with LLM injection."""
    tenant_id: str
    payload: dict
    # LLM credentials (injected by Common Backend)
    llm: Optional[dict] = None
    llm_provider: Optional[str] = None
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_endpoint: Optional[str] = None
    # Pipeline context
    user_id: Optional[str] = None
    project_id: Optional[str] = None
    pipeline_run_id: Optional[str] = None


def _extract_llm_config(req: PlatformRunRequest) -> Optional[dict]:
    """Extract LLM config from the platform request (multiple formats supported)."""
    def _s(v: Optional[str]) -> Optional[str]:
        return v.strip() if isinstance(v, str) else v

    if req.llm and req.llm.get("api_key"):
        return {
            "provider": _s(req.llm.get("provider")),
            "model": _s(req.llm.get("model")),
            "api_key": _s(req.llm.get("api_key") or req.llm.get("apiKey")),
            "endpoint": _s(req.llm.get("endpoint")),
        }
    if req.llm_api_key:
        return {
            "provider": _s(req.llm_provider),
            "model": _s(req.llm_model),
            "api_key": _s(req.llm_api_key),
            "endpoint": _s(req.llm_endpoint),
        }
    return None


async def _resolve_tenant_id(raw: str) -> str:
    """
    Resolve a tenant identifier to the actual UUID.

    The frontend sends ``"TENANT_DEFAULT"`` as a placeholder — the Common
    Backend normally resolves the real tenant from the JWT. When the agent
    receives the raw placeholder we look up the ``default`` tenant by slug.
    If ``raw`` is already a valid UUID, return it as-is.
    """
    # Already a UUID?
    if len(raw) == 36 and "-" in raw:
        return raw
    # Map known placeholders to slug
    slug = "default" if raw == "TENANT_DEFAULT" else raw.lower().replace("tenant_", "")
    pool = await get_pool()
    row = await pool.fetchrow("SELECT id FROM tenants WHERE slug = $1", slug)
    if row:
        return row["id"]
    # Last resort: return the first tenant
    row = await pool.fetchrow("SELECT id FROM tenants ORDER BY created_at LIMIT 1")
    return row["id"] if row else raw


def _extract_figma_token(payload: dict) -> Optional[str]:
    """Extract Figma token from the payload (passed by the frontend via integrations config)."""
    return payload.get("figmaToken") or payload.get("figma_token")


def _extract_lambdatest_creds(payload: dict) -> Optional[dict]:
    """Extract LambdaTest credentials from the payload."""
    lt = payload.get("lambdatest") or payload.get("lambdatestCreds")
    if lt and lt.get("username") and lt.get("access_key"):
        return lt
    return None


def _extract_run_input(payload: dict) -> RunInputRequest:
    """Convert the platform payload into the agent's RunInputRequest schema."""
    http_auth = None
    if payload.get("httpAuth"):
        http_auth = HttpAuthInput(
            username=payload["httpAuth"]["username"],
            password=payload["httpAuth"]["password"],
        )
    return RunInputRequest(
        label=payload.get("label"),
        figmaFileKey=payload["figmaFileKey"],
        figmaNodeId=payload["figmaNodeId"],
        targetUrl=payload["targetUrl"],
        httpAuth=http_auth,
        deviceProfile=payload.get("deviceProfile", "desktop"),
        mobileMode=payload.get("mobileMode"),
        cloudPlatform=payload.get("cloudPlatform"),
        cloudDeviceId=payload.get("cloudDeviceId"),
        cloudBrowser=payload.get("cloudBrowser"),
    )


@router.post("/run")
async def run_sync(body: PlatformRunRequest):
    """
    Synchronous execution — blocks until the full pipeline completes.
    Used by the Common Backend's ``callUpstream()`` for sync agent calls.
    """
    try:
        tenant_id = await _resolve_tenant_id(body.tenant_id)
        run_input = _extract_run_input(body.payload)
        llm_config = _extract_llm_config(body)
        figma_token = _extract_figma_token(body.payload)
        lambdatest_creds = _extract_lambdatest_creds(body.payload)

        run = await run_service.create_run(
            tenant_id=tenant_id,
            req=run_input,
            user_id=body.user_id,
            project_id=body.project_id,
            pipeline_run_id=body.pipeline_run_id,
            skip_integration_checks=bool(figma_token),
        )

        result = await run_service.execute_run(
            run_id=run.id,
            tenant_id=tenant_id,
            llm_config=llm_config,
            figma_token=figma_token,
            lambdatest_creds=lambdatest_creds,
        )

        return JSONResponse(content=result)

    except ValueError as exc:
        return JSONResponse(
            status_code=400,
            content={"code": str(exc), "message": str(exc), "details": {}},
        )
    except Exception as exc:
        logger.exception("Sync run failed: %s", exc)
        return JSONResponse(
            status_code=500,
            content={"code": "INTERNAL_ERROR", "message": str(exc), "details": {}},
        )


@router.post("/run/stream")
async def run_stream(body: PlatformRunRequest):
    """
    SSE streaming execution — emits progress events during the run.
    Used by the Common Backend's ``relaySSE()`` for streaming agent calls.
    """
    tenant_id = await _resolve_tenant_id(body.tenant_id)
    run_input = _extract_run_input(body.payload)
    llm_config = _extract_llm_config(body)
    figma_token = _extract_figma_token(body.payload)
    lambdatest_creds = _extract_lambdatest_creds(body.payload)

    try:
        run = await run_service.create_run(
            tenant_id=tenant_id,
            req=run_input,
            user_id=body.user_id,
            project_id=body.project_id,
            pipeline_run_id=body.pipeline_run_id,
            skip_integration_checks=bool(figma_token),
        )
    except ValueError as exc:
        err_code = str(exc)
        err_msg = str(exc)
        async def error_gen():
            yield _sse_event("error", {"code": err_code, "message": err_msg})
        return StreamingResponse(error_gen(), media_type="text/event-stream")

    # Queue for progress events from the run_service callback
    progress_queue: asyncio.Queue = asyncio.Queue()

    async def on_progress(stage: str, message: str, percent: int):
        await progress_queue.put({"stage": stage, "message": message, "percent": percent})

    async def event_generator():
        # Start the run in a background task
        task = asyncio.create_task(
            run_service.execute_run(
                run_id=run.id,
                tenant_id=tenant_id,
                llm_config=llm_config,
                on_progress=on_progress,
                figma_token=figma_token,
                lambdatest_creds=lambdatest_creds,
            )
        )

        # Emit progress events as they arrive
        while not task.done():
            try:
                event = await asyncio.wait_for(progress_queue.get(), timeout=1.0)
                yield _sse_event("progress", event)
            except asyncio.TimeoutError:
                # Send keepalive comment
                yield ": keepalive\n\n"

        # Drain any remaining progress events
        while not progress_queue.empty():
            event = progress_queue.get_nowait()
            yield _sse_event("progress", event)

        # Emit final result
        result = await task
        yield _sse_event("result", result)

    return StreamingResponse(event_generator(), media_type="text/event-stream")


def _sse_event(event_type: str, data: dict) -> str:
    return f"event: {event_type}\ndata: {json.dumps(data)}\n\n"
