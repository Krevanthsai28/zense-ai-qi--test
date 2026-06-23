"""
Full run lifecycle: create -> execute -> complete/fail.
Adapted for the ZenseAI.QI platform — uses Postgres DB, receives LLM
credentials from the Common Backend's LLM injection, and reads Figma
tokens from the platform's TenantSourceConfig table.
"""
import asyncio
import logging
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Optional

from app.models.run import Run, RunInput, RunSummary, RunBaseline, RunArtifacts
from app.repositories import run_repository, source_config_repository
from app.services import baseline_service, env_service, playwright_service, report_service, workspace_service
from app.schemas.run_schemas import RunInputRequest
from app.core.cloud_devices import get_device

logger = logging.getLogger(__name__)

# HTTP auth credentials stored in-memory during execution only
_pending_http_auth: dict[str, tuple[str, str]] = {}

# Thread pool for the blocking Playwright subprocess. Sized to allow parallel
# runs now that each run has its own isolated workspace.
_executor = ThreadPoolExecutor(max_workers=8, thread_name_prefix="playwright")

# Known LambdaTest / cloud-device failure signatures → an actionable hint.
# Scanned against the playwright.log tail; first match wins. Kept deliberately
# small — the full tail is always logged regardless of whether a hint matches.
_CLOUD_FAILURE_SIGNATURES: list[tuple[tuple[str, ...], str]] = [
    (("unable to get local issuer certificate", "self-signed certificate", "self signed certificate",
      "unable to verify the first certificate", "depth_zero_self_signed_cert", "err_tls_cert_altname"),
     "TLS certificate verification failed connecting to LambdaTest — usually a corporate TLS-inspecting proxy. "
     "Point NODE_EXTRA_CA_CERTS at your corporate root CA, or set SSL_VERIFY=false on the visual-detector backend for a dev bypass."),
    (("invalid username or access key", "authentication failed", "unauthorized", " 401 "),
     "LambdaTest rejected the credentials. Re-check the TestMu AI username + access key on the Integrations page."),
    (("concurrency", "parallel limit", "queue is full", "no minutes", "not entitled", "quota exceeded"),
     "LambdaTest account limit reached (real-device minutes / concurrency). Verify the plan for that account."),
    (("enotfound", "etimedout", "econnrefused", "getaddrinfo", "socket hang up", "proxy", "tunnel"),
     "Could not reach cdp.lambdatest.com. Check network / proxy / firewall on this machine."),
    (("cannot find module", "module not found", "is not a function", "_android"),
     "The Playwright driver is missing in the runner. Run `npm install` in agents/visual-detector/playwright-runner."),
]


def _cloud_failure_hint(log_tail: str) -> str:
    """Best-effort human-readable cause for a failed cloud-device run."""
    low = log_tail.lower()
    for needles, hint in _CLOUD_FAILURE_SIGNATURES:
        if any(n in low for n in needles):
            return hint
    return (
        "The cloud device session never started and no screenshot was captured. "
        "See the playwright.log tail in the backend log for the exact error."
    )


def _ephemeral_marker(run_id: str):
    """Path to the sentinel file that marks a run's on-disk artifacts as ephemeral."""
    from app.core.paths import run_dir
    return run_dir(run_id) / ".ephemeral"


def _mark_run_ephemeral(run_id: str) -> None:
    """Drop a `.ephemeral` sentinel in storage/runs/{run_id}/ so the sweeper cleans it."""
    marker = _ephemeral_marker(run_id)
    marker.parent.mkdir(parents=True, exist_ok=True)
    marker.write_text("")


async def create_run(
    tenant_id: str,
    req: RunInputRequest,
    user_id: Optional[str] = None,
    project_id: Optional[str] = None,
    pipeline_run_id: Optional[str] = None,
    application_id: Optional[str] = None,
    run_code: Optional[str] = None,
    skip_integration_checks: bool = False,
) -> Run:
    """
    Create a new 'queued' run. Two modes:

    * **Persistent mode** (``pipeline_run_id`` OR ``application_id`` set) —
      INSERT into Postgres, full audit trail, results visible in the runs list.
    * **Individual mode** (both None) — held in memory only; mirrors DeepSpec's
      contract. The run never lands in the runs list and its on-disk artifacts
      get a ``.ephemeral`` sentinel so the sweeper reclaims them on a short TTL.
    """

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

    if pipeline_run_id is None and application_id is None:
        # Individual mode — no DB row, state lives in the ephemeral store
        now_iso = datetime.now(timezone.utc).isoformat()
        run = Run(
            id=str(uuid.uuid4()),
            label=req.label or None,
            createdAt=now_iso,
            updatedAt=now_iso,
            status="queued",
            input=RunInput(
                figmaFileKey=req.figmaFileKey,
                figmaTokenMasked="",
                figmaNodeId=req.figmaNodeId,
                targetUrl=req.targetUrl,
                deviceProfile=req.deviceProfile,
                mobileMode=req.mobileMode,
                cloudPlatform=req.cloudPlatform,
                cloudDeviceId=req.cloudDeviceId,
                cloudBrowser=req.cloudBrowser,
            ),
        )
        run_repository.register_ephemeral(run)
        _mark_run_ephemeral(run.id)
        logger.info("Created ephemeral run %s (no DB row)", run.id)
    else:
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
            application_id=application_id,
            run_code=run_code,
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

    # Reset the per-task LLM token accumulator. Every LLM call made during
    # this run (code-gen + AI analysis) is auto-recorded into it; we read the
    # aggregate at the end and persist on the run row.
    from app.services import llm_service
    llm_service.start_usage_capture()

    async def _progress(stage: str, message: str, percent: int):
        if on_progress:
            await on_progress(stage, message, percent)

    workspace_dir = None
    try:
        # ── Step 0: Build per-run isolated workspace ─────────────────────
        # All file generation (codegen) + subprocess output lands inside this
        # dir so parallel runs cannot clobber each other.
        workspace_dir = workspace_service.build_run_workspace(run_id)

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
            workspace_dir=workspace_dir,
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
                logger.error("Run %s: cloud-device mode but TestMu AI credentials missing", run_id)
                await run_repository.set_failed(run_id, "TestMu AI credentials not configured. Re-save TestMu AI on the Integrations page.")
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
            workspace_dir,
            playwright_env,
        )

        # ── Step 3b: Cloud-device infra-failure guard ────────────────────
        # In cloud-device mode a non-zero exit with NO captured device
        # screenshot means the LambdaTest session never ran (bad credentials,
        # network/firewall, or no available device) — not a legitimate visual
        # mismatch. Fail loudly here instead of letting Step 5 run AI analysis
        # on the Figma baseline alone, which would emit a misleading "result".
        # (Local mode is intentionally excluded: there a non-zero exit means a
        #  real visual diff was found and an actual screenshot does exist.)
        if run.input.mobileMode == "cloud-device" and result.exit_code != 0:
            from app.services import comparison_service
            actual_shot = comparison_service.find_screenshots(run_id).get("actual")
            if not actual_shot:
                log_tail = playwright_service.read_log_tail(result.log_path)
                logger.error(
                    "Run %s: CLOUD DEVICE RUN FAILED — Playwright exited %d with no "
                    "device screenshot; LambdaTest session never started.\n"
                    "─────── playwright.log (tail) ───────\n%s\n"
                    "─────────────────────────────────────",
                    run_id, result.exit_code, log_tail,
                )
                hint = _cloud_failure_hint(log_tail)
                await _progress("failed", hint, 100)
                await run_repository.set_failed(
                    run_id, f"Cloud device run failed (LambdaTest). {hint}"
                )
                return {
                    "run_id": run_id,
                    "status": "failed",
                    "error": "CLOUD_DEVICE_RUN_FAILED",
                    "message": hint,
                    "exitCode": result.exit_code,
                    "logTail": log_tail,
                }

        # ── Step 4: Parse results + collect artifacts ────────────────────
        await _progress("parsing", "Parsing test results...", 70)
        summary = report_service.parse_results(run_id, result.exit_code)
        artifacts = report_service.collect_artifacts(run_id)
        # Demo-day add-ons (MK BAU): DOM-based accessibility audit + broken-link
        # health check. Both are produced by the Playwright spec and read here
        # so they flow through the standard SSE/sync response.
        axe_results = report_service.read_axe_results(run_id)
        link_health = report_service.read_link_health(run_id)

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
        # Bundle axe + link-health into the persisted analysis blob so the
        # application run-detail page can render them after the SSE stream has
        # closed. The live SSE result event still carries them as separate
        # top-level fields (for individual-mode compatibility).
        persisted_analysis = dict(analysis_results or {})
        if axe_results is not None:
            persisted_analysis["axe"] = axe_results
        if link_health is not None:
            persisted_analysis["linkHealth"] = link_health
        # Pull aggregate LLM token usage + model captured across all calls.
        token_usage, used_model = llm_service.get_captured_usage()
        if token_usage.total_tokens > 0:
            persisted_analysis["tokens"] = {
                "input": token_usage.input_tokens,
                "output": token_usage.output_tokens,
                "total": token_usage.total_tokens,
            }
            if used_model:
                persisted_analysis["llmModel"] = used_model
        await run_repository.set_completed(
            run_id=run_id,
            exit_code=result.exit_code,
            summary=summary,
            baseline=baseline,
            artifacts=artifacts,
            analysis_result=persisted_analysis if persisted_analysis else None,
            tokens_input=token_usage.input_tokens if token_usage.total_tokens > 0 else None,
            tokens_output=token_usage.output_tokens if token_usage.total_tokens > 0 else None,
            tokens_total=token_usage.total_tokens if token_usage.total_tokens > 0 else None,
            llm_model=used_model if token_usage.total_tokens > 0 else None,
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
            "axe": axe_results,
            "linkHealth": link_health,
            "tokens": (
                {
                    "input": token_usage.input_tokens,
                    "output": token_usage.output_tokens,
                    "total": token_usage.total_tokens,
                }
                if token_usage.total_tokens > 0 else None
            ),
            "llmModel": used_model if token_usage.total_tokens > 0 else None,
            "run": updated_run.model_dump() if updated_run else None,
        }

    except Exception as exc:
        logger.exception("Run %s FAILED: %s", run_id, exc)
        await run_repository.set_failed(run_id, str(exc))
        return {"run_id": run_id, "status": "failed", "error": str(exc)}
    finally:
        if workspace_dir is not None:
            workspace_service.destroy_run_workspace(run_id)


async def execute_batch(
    run_ids: list[str],
    tenant_id: str,
    llm_config: Optional[dict] = None,
    on_run_progress: Optional[callable] = None,
    on_run_complete: Optional[callable] = None,
    figma_token: Optional[str] = None,
    lambdatest_creds: Optional[dict] = None,
    max_parallel: Optional[int] = None,
) -> list[dict]:
    """
    Execute multiple runs in parallel with bounded concurrency.

    Each run executes independently in its own isolated Playwright workspace
    (built/destroyed inside ``execute_run``). A semaphore caps the number of
    concurrent executions so a 10-run batch on a small VM doesn't OOM.

    Callbacks (when provided) emit per-run events tagged with ``run_id``:
    ``on_run_progress(run_id, stage, message, percent)`` fires during execution
    and ``on_run_complete(run_id, result)`` fires once a run terminates. The
    batch as a whole resolves when *every* run terminates — failures in one
    run never abort the others.
    """
    from app.core.settings import settings
    cap = max_parallel or settings.MAX_PARALLEL_RUNS
    sem = asyncio.Semaphore(cap)
    logger.info("Batch starting: %d run(s), max_parallel=%d", len(run_ids), cap)

    async def _bounded(run_id: str) -> dict:
        async with sem:
            async def _progress(stage: str, message: str, percent: int) -> None:
                if on_run_progress is not None:
                    await on_run_progress(run_id, stage, message, percent)
            try:
                result = await execute_run(
                    run_id=run_id,
                    tenant_id=tenant_id,
                    llm_config=llm_config,
                    on_progress=_progress,
                    figma_token=figma_token,
                    lambdatest_creds=lambdatest_creds,
                )
            except Exception as exc:
                # execute_run already catches its own exceptions and converts
                # them to {status: "failed"} dicts, so this branch should only
                # fire for truly unexpected errors (e.g. cancelled).
                logger.exception("Batch member %s raised unexpectedly", run_id)
                result = {"run_id": run_id, "status": "failed", "error": str(exc)}
            if on_run_complete is not None:
                await on_run_complete(run_id, result)
            return result

    results = await asyncio.gather(*[_bounded(rid) for rid in run_ids])
    logger.info(
        "Batch complete: %d succeeded, %d failed",
        sum(1 for r in results if r.get("status") == "completed"),
        sum(1 for r in results if r.get("status") == "failed"),
    )
    return results
