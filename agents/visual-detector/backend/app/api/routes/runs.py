import logging
from fastapi import APIRouter, HTTPException, Query
from app.schemas.run_schemas import (
    RunResponse,
    RunStatusResponse,
    RunInputPublic,
    RunBaselineResponse,
    RunExecutionResponse,
    RunSummaryResponse,
    RunArtifactsResponse,
)
from app.repositories import run_repository
from app.models.run import Run

router = APIRouter(prefix="/runs", tags=["Runs"])
logger = logging.getLogger(__name__)

# Default tenant for internal routes (platform routes pass real tenant_id)
_DEFAULT_TENANT = "TENANT_DEFAULT"


def _to_response(run: Run) -> RunResponse:
    return RunResponse(
        id=run.id,
        label=run.label,
        createdAt=run.createdAt,
        updatedAt=run.updatedAt,
        status=run.status,
        input=RunInputPublic(
            figmaFileKey=run.input.figmaFileKey,
            figmaTokenMasked=run.input.figmaTokenMasked,
            figmaNodeId=run.input.figmaNodeId,
            targetUrl=run.input.targetUrl,
            deviceProfile=run.input.deviceProfile,
            mobileMode=run.input.mobileMode,
            cloudPlatform=run.input.cloudPlatform,
            cloudDeviceId=run.input.cloudDeviceId,
        ),
        providerConfigId=run.providerConfigId,
        baseline=RunBaselineResponse(**run.baseline.model_dump()) if run.baseline else None,
        execution=RunExecutionResponse(**run.execution.model_dump()) if run.execution else None,
        summary=RunSummaryResponse(**run.summary.model_dump()) if run.summary else None,
        artifacts=RunArtifactsResponse(**run.artifacts.model_dump()) if run.artifacts else None,
        error=run.error,
    )


@router.get("", response_model=list[RunResponse])
async def list_runs(
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=50, ge=1, le=200),
) -> list[RunResponse]:
    runs = await run_repository.list_runs(_DEFAULT_TENANT, limit=limit)
    return [_to_response(r) for r in runs]


@router.get("/{run_id}", response_model=RunResponse)
async def get_run(run_id: str) -> RunResponse:
    run = await run_repository.get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail=_not_found(run_id))
    return _to_response(run)


@router.get("/{run_id}/status", response_model=RunStatusResponse)
async def get_run_status(run_id: str) -> RunStatusResponse:
    run = await run_repository.get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail=_not_found(run_id))
    return RunStatusResponse(id=run.id, status=run.status)


@router.post("/{run_id}/cancel", status_code=204)
async def cancel_run(run_id: str) -> None:
    run = await run_repository.get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail=_not_found(run_id))
    if run.status in ("completed", "failed", "cancelled"):
        raise HTTPException(status_code=409, detail={"code": "RUN_TERMINAL", "message": f"Run is already in status '{run.status}'."})
    await run_repository.set_cancelled(run_id)


def _not_found(run_id: str) -> dict:
    return {"code": "RUN_NOT_FOUND", "message": f"Run '{run_id}' not found."}
