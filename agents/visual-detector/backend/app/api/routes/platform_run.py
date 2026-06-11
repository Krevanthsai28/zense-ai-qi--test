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
import uuid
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
    # Pipeline context (legacy)
    user_id: Optional[str] = None
    project_id: Optional[str] = None
    pipeline_run_id: Optional[str] = None
    # Application context (visual-comparison projects)
    application_id: Optional[str] = None
    run_code: Optional[str] = None


class PlatformBatchRunRequest(BaseModel):
    """Batch variant: same shape as PlatformRunRequest but with N payloads.

    For application-scoped batches each payload may carry its own
    ``application_id`` / ``run_code`` (pulled from the payload dict in
    ``_extract_app_context_from_payload``).
    """
    tenant_id: str
    payloads: list[dict]
    llm: Optional[dict] = None
    llm_provider: Optional[str] = None
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_endpoint: Optional[str] = None
    user_id: Optional[str] = None
    project_id: Optional[str] = None
    pipeline_run_id: Optional[str] = None
    max_parallel: Optional[int] = None  # overrides settings.MAX_PARALLEL_RUNS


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
            application_id=body.application_id,
            run_code=body.run_code,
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
            application_id=body.application_id,
            run_code=body.run_code,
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


# ── Batch endpoints ──────────────────────────────────────────────────────────


async def _create_batch_runs(body: PlatformBatchRunRequest, tenant_id: str, figma_token: Optional[str]) -> list:
    """
    Pre-create all runs in the batch up-front so we have ids to stream against.
    Validation failures abort the whole batch before any execution starts.

    Per-payload ``applicationId`` / ``runCode`` are honoured so the common
    backend can fan out an application-scoped batch where each member gets its
    own VXI code allocated server-side.
    """
    runs = []
    for idx, payload in enumerate(body.payloads):
        try:
            run_input = _extract_run_input(payload)
        except KeyError as exc:
            raise ValueError(f"PAYLOAD_{idx}_MISSING_FIELD:{exc.args[0]}")
        application_id = payload.get("applicationId") or payload.get("application_id")
        run_code = payload.get("runCode") or payload.get("run_code")
        run = await run_service.create_run(
            tenant_id=tenant_id,
            req=run_input,
            user_id=body.user_id,
            project_id=body.project_id,
            pipeline_run_id=body.pipeline_run_id,
            application_id=application_id,
            run_code=run_code,
            skip_integration_checks=bool(figma_token),
        )
        runs.append(run)
    return runs


@router.post("/run/batch")
async def run_batch_sync(body: PlatformBatchRunRequest):
    """
    Synchronous batch execution — fan out N runs, wait for all, return results.

    Each run is independent: one failure doesn't abort the batch. Concurrency
    capped by ``body.max_parallel`` (or settings.MAX_PARALLEL_RUNS).
    """
    if not body.payloads:
        return JSONResponse(status_code=400, content={"code": "EMPTY_BATCH", "message": "payloads must not be empty"})

    try:
        tenant_id = await _resolve_tenant_id(body.tenant_id)
        llm_config = _extract_llm_config(body)
        # Integration creds are taken from the first payload (assumed identical for the session)
        first = body.payloads[0]
        figma_token = _extract_figma_token(first)
        lambdatest_creds = _extract_lambdatest_creds(first)

        runs = await _create_batch_runs(body, tenant_id, figma_token)

        results = await run_service.execute_batch(
            run_ids=[r.id for r in runs],
            tenant_id=tenant_id,
            llm_config=llm_config,
            figma_token=figma_token,
            lambdatest_creds=lambdatest_creds,
            max_parallel=body.max_parallel,
        )
        return JSONResponse(content={"batch_id": str(uuid.uuid4()), "runs": results})

    except ValueError as exc:
        return JSONResponse(status_code=400, content={"code": str(exc), "message": str(exc), "details": {}})
    except Exception as exc:
        logger.exception("Batch sync run failed: %s", exc)
        return JSONResponse(status_code=500, content={"code": "INTERNAL_ERROR", "message": str(exc), "details": {}})


@router.post("/run/stream/batch")
async def run_batch_stream(body: PlatformBatchRunRequest):
    """
    SSE batch execution. Emits:

    * ``started`` — once, with the batch_id and the list of run_ids
    * ``progress`` — many times, each tagged with ``run_id``, ``stage``, ``message``, ``percent``
    * ``run_result`` — once per run as it terminates, with the full result payload
    * ``done`` — once, when every run has terminated

    The frontend uses ``run_id`` on each event to route updates to the right
    per-run progress bar / result card.
    """
    if not body.payloads:
        async def empty_gen():
            yield _sse_event("error", {"code": "EMPTY_BATCH", "message": "payloads must not be empty"})
        return StreamingResponse(empty_gen(), media_type="text/event-stream")

    tenant_id = await _resolve_tenant_id(body.tenant_id)
    llm_config = _extract_llm_config(body)
    first = body.payloads[0]
    figma_token = _extract_figma_token(first)
    lambdatest_creds = _extract_lambdatest_creds(first)

    try:
        runs = await _create_batch_runs(body, tenant_id, figma_token)
    except ValueError as exc:
        err_code = str(exc)
        async def err_gen():
            yield _sse_event("error", {"code": err_code, "message": err_code})
        return StreamingResponse(err_gen(), media_type="text/event-stream")

    batch_id = str(uuid.uuid4())
    event_queue: asyncio.Queue = asyncio.Queue()

    async def on_run_progress(run_id: str, stage: str, message: str, percent: int):
        await event_queue.put(("progress", {"run_id": run_id, "stage": stage, "message": message, "percent": percent}))

    async def on_run_complete(run_id: str, result: dict):
        await event_queue.put(("run_result", {"run_id": run_id, **result}))

    async def event_generator():
        yield _sse_event("started", {"batch_id": batch_id, "run_ids": [r.id for r in runs]})

        batch_task = asyncio.create_task(
            run_service.execute_batch(
                run_ids=[r.id for r in runs],
                tenant_id=tenant_id,
                llm_config=llm_config,
                on_run_progress=on_run_progress,
                on_run_complete=on_run_complete,
                figma_token=figma_token,
                lambdatest_creds=lambdatest_creds,
                max_parallel=body.max_parallel,
            )
        )

        try:
            while not batch_task.done():
                try:
                    evt_type, data = await asyncio.wait_for(event_queue.get(), timeout=1.0)
                    yield _sse_event(evt_type, data)
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"

            # Drain any events emitted between the last get() and task completion
            while not event_queue.empty():
                evt_type, data = event_queue.get_nowait()
                yield _sse_event(evt_type, data)

            # Surface any batch-level exception (gather() with no return_exceptions)
            try:
                await batch_task
            except Exception as exc:
                logger.exception("Batch stream failed: %s", exc)
                yield _sse_event("error", {"code": "BATCH_FAILED", "message": str(exc)})
                return

            yield _sse_event("done", {"batch_id": batch_id})
        finally:
            # Client disconnect (or any other exit path) — make sure the batch
            # doesn't keep running orphaned. The subprocess started by each
            # execute_run can't be killed cleanly from asyncio, but cancelling
            # the asyncio task aborts everything else (workspace destruction
            # still runs via execute_run's finally block).
            if not batch_task.done():
                batch_task.cancel()
                try:
                    await batch_task
                except (asyncio.CancelledError, Exception):
                    pass

    return StreamingResponse(event_generator(), media_type="text/event-stream")
