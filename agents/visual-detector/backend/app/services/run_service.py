"""
Full run lifecycle: create -> execute -> complete/fail.
Adapted for the ZenseAI.QI platform — uses Postgres DB, receives LLM
credentials from the Common Backend's LLM injection, and reads Figma
tokens from the platform's TenantSourceConfig table.
"""
import asyncio
import logging
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

from app.models.run import Run, RunSummary, RunBaseline, RunArtifacts
from app.repositories import run_repository, source_config_repository
from app.services import baseline_service, env_service, playwright_service, report_service
from app.schemas.run_schemas import RunInputRequest
from app.core.cloud_devices import get_device

logger = logging.getLogger(__name__)

# HTTP auth credentials stored in-memory during execution only
_pending_http_auth: dict[str, tuple[str, str]] = {}

# Thread pool for the blocking Playwright subprocess
_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="playwright")


async def create_run(
    tenant_id: str,
    req: RunInputRequest,
    user_id: Optional[str] = None,
    project_id: Optional[str] = None,
    pipeline_run_id: Optional[str] = None,
    skip_integration_checks: bool = False,
) -> Run:
    """Persist a new 'queued' run record in Postgres."""

    if not skip_integration_checks:
        # Validate Figma token is configured (in tenant_source_configs)
        figma_config = await source_config_repository.get_figma_config(tenant_id)
        if not figma_config:
            raise ValueError("FIGMA_TOKEN_NOT_CONFIGURED")

        # Validate cloud device mode prerequisites
        if req.mobileMode == "cloud-device":
            lt_config = await source_config_repository.get_lambdatest_config(tenant_id)
            if not lt_config:
                raise ValueError("LAMBDATEST_NOT_CONFIGURED")

    if req.mobileMode == "cloud-device":
        if not req.cloudPlatform or req.cloudPlatform not in ("android", "ios"):
            raise ValueError("INVALID_CLOUD_PLATFORM")
        if not req.cloudDeviceId:
            raise ValueError("MISSING_CLOUD_DEVICE")
        device = get_device(req.cloudPlatform, req.cloudDeviceId)
        if not device:
            raise ValueError(f"CLOUD_DEVICE_NOT_FOUND: {req.cloudPlatform}/{req.cloudDeviceId}")

    run = await run_repository.create_run(
        tenant_id=tenant_id,
        figma_file_key=req.figmaFileKey,
        figma_node_id=req.figmaNodeId,
        target_url=req.targetUrl,
        label=req.label or None,
        device_profile=req.deviceProfile,
        mobile_mode=req.mobileMode,
        cloud_platform=req.cloudPlatform,
        cloud_device_id=req.cloudDeviceId,
        cloud_browser=req.cloudBrowser,
        user_id=user_id,
        project_id=project_id,
        pipeline_run_id=pipeline_run_id,
    )
    if req.httpAuth:
        _pending_http_auth[run.id] = (req.httpAuth.username, req.httpAuth.password)
    return run


async def execute_run(
    run_id: str,
    tenant_id: str,
    llm_config: Optional[dict] = None,
    on_progress: Optional[callable] = None,
    figma_token: Optional[str] = None,
    lambdatest_creds: Optional[dict] = None,
) -> dict:
    """
    Orchestrates the full pipeline for one run.

    Args:
        run_id: The run to execute.
        tenant_id: Tenant context for fetching configs.
        llm_config: LLM credentials injected by the Common Backend.
        on_progress: Optional async callback(stage, message, percent) for SSE streaming.
        figma_token: Explicit Figma token (skips DB lookup when provided).
        lambdatest_creds: Explicit LambdaTest creds dict {username, access_key}.
    """
    http_auth = _pending_http_auth.pop(run_id, None)

    # Resolve Figma token: explicit override → DB lookup
    token = figma_token
    if not token:
        figma_config = await source_config_repository.get_figma_config(tenant_id)
        if figma_config:
            token = figma_config.token
    if not token:
        logger.error("No Figma token — aborting run %s", run_id)
        await run_repository.set_failed(run_id, "Figma access token not configured. Add it on the Integrations page.")
        return {"error": "FIGMA_TOKEN_NOT_CONFIGURED"}
    run = await run_repository.get_run(run_id)
    if not run:
        logger.error("Run %s not found in db", run_id)
        return {"error": "RUN_NOT_FOUND"}

    # Capture metadata early for trend tracking (avoids scope issues in nested try/except)
    _run_meta = {
        "label": run.label,
        "targetUrl": run.input.targetUrl,
        "figmaFileKey": run.input.figmaFileKey,
        "figmaNodeId": run.input.figmaNodeId,
    }

    await run_repository.set_running(run_id)
    logger.info("Run %s started (profile=%s)", run_id, run.input.deviceProfile)

    async def _progress(stage: str, message: str, percent: int):
        if on_progress:
            await on_progress(stage, message, percent)

    try:
        # ── Step 1: Figma baseline ────────────────────────────────────────
        await _progress("baseline", "Fetching Figma baseline...", 10)
        from app.core.device_profiles import get_profile
        profile = get_profile(run.input.deviceProfile)

        logger.info("Run %s: fetching Figma baseline (node=%s)", run_id, run.input.figmaNodeId)
        baseline = await baseline_service.fetch_and_cache(
            file_key=run.input.figmaFileKey,
            node_id=run.input.figmaNodeId,
            token=token,
            run_id=run_id,
            figma_scale=profile["figmaScale"],
        )

        # ── Step 1b: LLM code generation ─────────────────────────────────
        await _progress("codegen", "Generating test code with AI...", 25)
        from app.services import code_generation_service
        from app.core.paths import run_baseline_dir
        json_path = run_baseline_dir(run_id) / "figma-element-properties.json"
        codegen_result = await code_generation_service.generate_code_artifacts(
            run_id=run_id,
            baseline_json_path=json_path,
            target_url=run.input.targetUrl,
            llm_config=llm_config,
        )
        logger.info(
            "Run %s: code generation — page_object=%s skipped=%s",
            run_id,
            codegen_result.get("page_object_written"),
            codegen_result.get("skipped_reason"),
        )

        # ── Step 2: Build Playwright env ─────────────────────────────────
        await _progress("env", "Preparing test environment...", 35)
        lt_username = None
        lt_access_key = None
        if run.input.mobileMode == "cloud-device":
            if lambdatest_creds:
                lt_username = lambdatest_creds.get("username")
                lt_access_key = lambdatest_creds.get("access_key")
            else:
                lt_config = await source_config_repository.get_lambdatest_config(tenant_id)
                if lt_config:
                    lt_username = lt_config.username
                    lt_access_key = lt_config.access_key
            if not lt_username or not lt_access_key:
                logger.error("Run %s: cloud-device mode but LambdaTest credentials missing", run_id)
                await run_repository.set_failed(run_id, "LambdaTest credentials not configured. Re-save LambdaTest on the Integrations page.")
                return {"run_id": run_id, "status": "failed", "error": "LAMBDATEST_CREDENTIALS_MISSING"}

        playwright_env = env_service.build_playwright_env(
            target_url=run.input.targetUrl,
            figma_token=token,
            figma_file_key=run.input.figmaFileKey,
            figma_node_id=run.input.figmaNodeId,
            device_profile=run.input.deviceProfile,
            http_auth_username=http_auth[0] if http_auth else None,
            http_auth_password=http_auth[1] if http_auth else None,
            mobile_mode=run.input.mobileMode,
            cloud_platform=run.input.cloudPlatform,
            cloud_device_id=run.input.cloudDeviceId,
            cloud_browser=run.input.cloudBrowser,
            lt_username=lt_username,
            lt_access_key=lt_access_key,
            run_id=run_id,
        )

        # ── Step 3: Run Playwright (blocking subprocess in thread pool) ──
        await _progress("playwright", "Running visual tests...", 40)
        logger.info("Run %s: launching Playwright", run_id)
        loop = asyncio.get_event_loop()
        result = await loop.run_in_executor(
            _executor,
            playwright_service.run_playwright,
            run_id,
            playwright_env,
        )

        # ── Step 4: Parse results + collect artifacts ────────────────────
        await _progress("parsing", "Parsing test results...", 70)
        summary = report_service.parse_results(run_id, result.exit_code)
        artifacts = report_service.collect_artifacts(run_id)

        # ── Step 5: AI Analysis ──────────────────────────────────────────
        await _progress("analysis", "Running AI-powered design analysis...", 80)
        await run_repository.set_analysing(run_id)
        analysis_results = None
        try:
            from app.services import ai_analysis_service, trend_service
            from app.core.paths import STORAGE_DIR
            import json as _json

            logger.info("Run %s: starting AI analysis", run_id)
            analysis_results = await ai_analysis_service.run_full_analysis(
                run_id, llm_config=llm_config,
            )

            # Cache analysis results to filesystem (for artifact serving)
            analysis_cache_dir = STORAGE_DIR / "analysis"
            analysis_cache_dir.mkdir(parents=True, exist_ok=True)
            cache_file = analysis_cache_dir / f"{run_id}.json"
            cache_file.write_text(
                _json.dumps(analysis_results, indent=2, ensure_ascii=False),
                encoding="utf-8",
            )

            # Record in trends (use _run_meta captured before the try block)
            trend_service.record_analysis_result(run_id, analysis_results, run_meta=_run_meta)
            logger.info("Run %s: AI analysis complete", run_id)
        except Exception as analysis_exc:
            logger.warning("Run %s: AI analysis failed (non-fatal): %s", run_id, analysis_exc)

        # ── Step 6: Persist final state ──────────────────────────────────
        await _progress("completed", "Analysis complete", 100)
        await run_repository.set_completed(
            run_id=run_id,
            exit_code=result.exit_code,
            summary=summary,
            baseline=baseline,
            artifacts=artifacts,
            analysis_result=analysis_results,
        )
        logger.info(
            "Run %s COMPLETED — %s (%d/%d passed)",
            run_id, summary.result, summary.passed, summary.totalTests,
        )

        # Return the full result for SSE/sync response
        updated_run = await run_repository.get_run(run_id)
        return {
            "run_id": run_id,
            "status": "completed",
            "summary": summary.model_dump(),
            "analysis": analysis_results,
            "run": updated_run.model_dump() if updated_run else None,
        }

    except Exception as exc:
        logger.exception("Run %s FAILED: %s", run_id, exc)
        await run_repository.set_failed(run_id, str(exc))
        return {"run_id": run_id, "status": "failed", "error": str(exc)}
