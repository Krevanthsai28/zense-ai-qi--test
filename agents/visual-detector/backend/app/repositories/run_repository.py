"""
Run repository — CRUD on the ``visual_detector_runs`` Postgres table.

Replaces the old json_db-based run_repository.

Also hosts an in-memory store for *ephemeral* runs (individual-agent mode).
When a run has no ``pipeline_run_id`` it is never persisted to Postgres;
its lifecycle state lives in ``_ephemeral_store`` until the agent process
exits or the sweeper evicts it. Every public function below checks the
ephemeral store first and falls through to SQL only for persisted runs,
so callers (routes, services) don't need to know which mode a run is in.
"""
import json
import logging
import uuid
from datetime import datetime, timezone
from typing import Optional

from app.models.run import Run, RunInput, RunBaseline, RunExecution, RunSummary, RunArtifacts
from app.repositories.db import get_pool

logger = logging.getLogger(__name__)


def _utcnow() -> datetime:
    """Naive UTC datetime — Prisma uses TIMESTAMP(3) without timezone."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _utcnow_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ── Ephemeral run store (in-memory) ─────────────────────────────────────────
# Keyed by run_id. Mutated by the _ephemeral_* helpers below.
_ephemeral_store: dict[str, Run] = {}


def register_ephemeral(run: Run) -> None:
    """Register a run that should NOT be persisted to Postgres."""
    _ephemeral_store[run.id] = run


def evict_ephemeral(run_id: str) -> None:
    """Remove an ephemeral run from the in-memory store. No-op if absent."""
    _ephemeral_store.pop(run_id, None)


def is_ephemeral(run_id: str) -> bool:
    return run_id in _ephemeral_store


def list_ephemeral_ids() -> list[str]:
    """Snapshot of currently-tracked ephemeral run ids (used by the sweeper)."""
    return list(_ephemeral_store.keys())


def _row_to_run(row: dict) -> Run:
    """Map a Postgres row (snake_case) to the Run Pydantic model (camelCase)."""
    return Run(
        id=row["id"],
        label=row.get("label"),
        createdAt=row["created_at"].isoformat() if row.get("created_at") else _utcnow().isoformat(),
        updatedAt=row["updated_at"].isoformat() if row.get("updated_at") else _utcnow().isoformat(),
        status=row["status"].lower(),
        input=RunInput(
            figmaFileKey=row["figma_file_key"],
            figmaTokenMasked="",  # Not stored in platform DB
            figmaNodeId=row["figma_node_id"],
            targetUrl=row["target_url"],
            deviceProfile=row.get("device_profile", "desktop"),
            mobileMode=row.get("mobile_mode"),
            cloudPlatform=row.get("cloud_platform"),
            cloudDeviceId=row.get("cloud_device_id"),
            cloudBrowser=row.get("cloud_browser"),
        ),
        providerConfigId=None,
        baseline=RunBaseline(
            jsonPath=row.get("baseline_json_path"),
            imagePath=row.get("baseline_image_path"),
            cacheHit=row.get("baseline_cache_hit", False),
        ) if row.get("baseline_json_path") else None,
        execution=RunExecution(
            startedAt=row["started_at"].isoformat() if row.get("started_at") else None,
            endedAt=row["ended_at"].isoformat() if row.get("ended_at") else None,
            exitCode=row.get("exit_code"),
        ) if row.get("started_at") else None,
        summary=RunSummary(
            result=row.get("result"),
            totalTests=row.get("total_tests", 0),
            passed=row.get("passed_tests", 0),
            failed=row.get("failed_tests", 0),
            durationMs=row.get("duration_ms", 0),
        ) if row.get("result") else None,
        artifacts=RunArtifacts(
            playwrightReportDir=row.get("report_dir"),
            htmlReportIndexPath=row.get("html_report_path"),
        ) if row.get("report_dir") else None,
        error=row.get("error"),
    )


async def list_runs(tenant_id: str, limit: int = 50) -> list[Run]:
    pool = await get_pool()
    rows = await pool.fetch(
        """
        SELECT * FROM visual_detector_runs
        WHERE tenant_id = $1
        ORDER BY created_at DESC
        LIMIT $2
        """,
        tenant_id, limit,
    )
    return [_row_to_run(dict(r)) for r in rows]


async def get_run(run_id: str) -> Optional[Run]:
    ephemeral = _ephemeral_store.get(run_id)
    if ephemeral is not None:
        return ephemeral
    pool = await get_pool()
    row = await pool.fetchrow(
        "SELECT * FROM visual_detector_runs WHERE id = $1", run_id
    )
    return _row_to_run(dict(row)) if row else None


async def create_run(
    tenant_id: str,
    figma_file_key: str,
    figma_node_id: str,
    target_url: str,
    label: Optional[str] = None,
    device_profile: str = "desktop",
    mobile_mode: Optional[str] = None,
    cloud_platform: Optional[str] = None,
    cloud_device_id: Optional[str] = None,
    cloud_browser: Optional[str] = None,
    user_id: Optional[str] = None,
    project_id: Optional[str] = None,
    pipeline_run_id: Optional[str] = None,
    application_id: Optional[str] = None,
    run_code: Optional[str] = None,
) -> Run:
    pool = await get_pool()
    now = _utcnow()
    run_id = str(uuid.uuid4())
    row = await pool.fetchrow(
        """
        INSERT INTO visual_detector_runs (
            id, tenant_id, project_id, application_id, pipeline_run_id, user_id, label, run_code, status,
            figma_file_key, figma_node_id, target_url,
            device_profile, mobile_mode, cloud_platform, cloud_device_id, cloud_browser,
            created_at, updated_at
        ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, 'QUEUED',
            $9, $10, $11,
            $12, $13, $14, $15, $16,
            $17, $17
        )
        RETURNING *
        """,
        run_id, tenant_id, project_id, application_id, pipeline_run_id, user_id, label, run_code,
        figma_file_key, figma_node_id, target_url,
        device_profile, mobile_mode, cloud_platform, cloud_device_id, cloud_browser,
        now,
    )
    return _row_to_run(dict(row))


async def set_running(run_id: str) -> None:
    run = _ephemeral_store.get(run_id)
    if run is not None:
        from app.models.run import RunExecution
        now_iso = _utcnow_iso()
        run.status = "running"
        run.updatedAt = now_iso
        run.execution = RunExecution(startedAt=now_iso)
        return
    pool = await get_pool()
    now = _utcnow()
    await pool.execute(
        """
        UPDATE visual_detector_runs
        SET status = 'RUNNING', started_at = $2, updated_at = $2
        WHERE id = $1
        """,
        run_id, now,
    )


async def set_analysing(run_id: str) -> None:
    run = _ephemeral_store.get(run_id)
    if run is not None:
        run.status = "analysing"
        run.updatedAt = _utcnow_iso()
        return
    pool = await get_pool()
    await pool.execute(
        """
        UPDATE visual_detector_runs
        SET status = 'ANALYSING', updated_at = $2
        WHERE id = $1
        """,
        run_id, _utcnow(),
    )


async def set_completed(
    run_id: str,
    exit_code: int,
    summary: RunSummary,
    baseline: RunBaseline,
    artifacts: RunArtifacts,
    analysis_result: Optional[dict] = None,
    tokens_input: Optional[int] = None,
    tokens_output: Optional[int] = None,
    tokens_total: Optional[int] = None,
    llm_model: Optional[str] = None,
) -> None:
    run = _ephemeral_store.get(run_id)
    if run is not None:
        from app.models.run import RunExecution
        now_iso = _utcnow_iso()
        run.status = "completed"
        run.updatedAt = now_iso
        started = run.execution.startedAt if run.execution else now_iso
        run.execution = RunExecution(startedAt=started, endedAt=now_iso, exitCode=exit_code)
        run.summary = summary
        run.baseline = baseline
        run.artifacts = artifacts
        run.error = None
        return
    pool = await get_pool()
    now = _utcnow()
    analysis_json = json.dumps(analysis_result) if analysis_result else None
    await pool.execute(
        """
        UPDATE visual_detector_runs SET
            status = 'COMPLETED',
            exit_code = $2,
            ended_at = $3,
            updated_at = $3,
            result = $4,
            total_tests = $5,
            passed_tests = $6,
            failed_tests = $7,
            duration_ms = $8,
            baseline_json_path = $9,
            baseline_image_path = $10,
            baseline_cache_hit = $11,
            report_dir = $12,
            html_report_path = $13,
            analysis_result = $14,
            tokens_input = $15,
            tokens_output = $16,
            tokens_total = $17,
            llm_model = $18,
            error = NULL
        WHERE id = $1
        """,
        run_id, exit_code, now,
        summary.result, summary.totalTests, summary.passed, summary.failed, summary.durationMs,
        baseline.jsonPath, baseline.imagePath, baseline.cacheHit,
        artifacts.playwrightReportDir, artifacts.htmlReportIndexPath,
        analysis_json,
        tokens_input, tokens_output, tokens_total, llm_model,
    )


async def set_failed(run_id: str, error: str, exit_code: Optional[int] = None) -> None:
    run = _ephemeral_store.get(run_id)
    if run is not None:
        from app.models.run import RunExecution
        now_iso = _utcnow_iso()
        run.status = "failed"
        run.updatedAt = now_iso
        started = run.execution.startedAt if run.execution else now_iso
        run.execution = RunExecution(startedAt=started, endedAt=now_iso, exitCode=exit_code)
        run.error = error
        return
    pool = await get_pool()
    now = _utcnow()
    await pool.execute(
        """
        UPDATE visual_detector_runs SET
            status = 'FAILED', exit_code = $2, ended_at = $3, updated_at = $3, error = $4
        WHERE id = $1
        """,
        run_id, exit_code, now, error,
    )


async def set_cancelled(run_id: str) -> None:
    run = _ephemeral_store.get(run_id)
    if run is not None:
        run.status = "cancelled"
        run.updatedAt = _utcnow_iso()
        return
    pool = await get_pool()
    await pool.execute(
        """
        UPDATE visual_detector_runs SET status = 'CANCELLED', updated_at = $2
        WHERE id = $1
        """,
        run_id, _utcnow(),
    )


async def update_analysis(run_id: str, analysis_result: dict) -> None:
    if run_id in _ephemeral_store:
        # Ephemeral runs carry analysis in the SSE result payload, not in the
        # Run object itself (which doesn't model it). Caller is the AI flow,
        # which already passes analysis_result back through execute_run's return.
        return
    pool = await get_pool()
    await pool.execute(
        """
        UPDATE visual_detector_runs SET analysis_result = $2, updated_at = $3
        WHERE id = $1
        """,
        run_id, json.dumps(analysis_result), _utcnow(),
    )
