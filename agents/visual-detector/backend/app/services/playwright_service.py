"""
Orchestrates the existing Playwright project via subprocess.
MVP serializes runs with a threading.Lock so report dirs don't collide.
"""
import logging
import shutil
import subprocess
import sys
import threading
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

# On Windows, npm's CLI wrappers are .cmd scripts and cannot be resolved by
# subprocess without shell=True unless the full name including extension is used.
_NPX = "npx.cmd" if sys.platform == "win32" else "npx"

from app.core.paths import (
    PLAYWRIGHT_PROJECT_DIR,
    run_logs_dir,
    run_reports_dir,
    run_baseline_dir,
    playwright_report_dir,
    playwright_test_results_json,
    playwright_custom_report,
    playwright_mk_report_dir,
)

logger = logging.getLogger(__name__)

# One run at a time — avoids shared output-dir collisions (Phase 1 limitation)
_run_lock = threading.Lock()

PLAYWRIGHT_TIMEOUT = 600  # seconds — allow for 120s/test × 2 attempts × 2 tests + reporting
PLAYWRIGHT_CLOUD_TIMEOUT = 900  # longer timeout for cloud device runs (remote device overhead)


@dataclass
class PlaywrightResult:
    exit_code: int
    log_path: Path
    report_dest: Path


def run_playwright(run_id: str, env: dict[str, str]) -> PlaywrightResult:
    """
    Synchronous (blocking) runner — call from a thread-pool executor.
    1. Acquires run_lock (serialises concurrent requests in MVP).
    2. Clears stale output dirs in the Playwright project.
    3. Runs `npx playwright test`.
    4. Copies output dirs into storage/runs/{run_id}/reports/.
    """
    logs_dir = run_logs_dir(run_id)
    reports_dest = run_reports_dir(run_id)
    logs_dir.mkdir(parents=True, exist_ok=True)
    reports_dest.mkdir(parents=True, exist_ok=True)
    log_path = logs_dir / "playwright.log"

    with _run_lock:
        _clean_playwright_outputs()
        _inject_baseline(run_id)
        exit_code = _invoke_playwright(env, log_path)
        _collect_artifacts(reports_dest)

    return PlaywrightResult(exit_code=exit_code, log_path=log_path, report_dest=reports_dest)


# ── Private helpers ───────────────────────────────────────────────────────────


def _invoke_playwright(env: dict[str, str], log_path: Path) -> int:
    is_cloud = env.get("CLOUD_DEVICE_MODE") == "true"

    if is_cloud:
        platform = env.get("LT_PLATFORM_NAME", "android")
        # Android → Playwright test runner with Android spec
        # iOS → Standalone Node script (Playwright test runner's config injection
        #        breaks WebKit on LambdaTest real iOS devices)
        if platform == "ios":
            cmd = ["node", "tests/run-ios-safari.js"]
        else:
            spec_file = "tests/visual-validation-lt-android.spec.ts"
            cmd = [_NPX, "playwright", "test", spec_file, "--config", "playwright.config.ts"]
        timeout = PLAYWRIGHT_CLOUD_TIMEOUT
    else:
        from app.core.settings import settings
        cmd = [_NPX, "playwright", "test", "tests/visual-validation.spec.ts", "--config", "playwright.config.ts"]
        if settings.PLAYWRIGHT_HEADED:
            cmd.append("--headed")
        timeout = PLAYWRIGHT_TIMEOUT

    logger.info("Running: %s  cwd=%s", " ".join(cmd), PLAYWRIGHT_PROJECT_DIR)

    if not PLAYWRIGHT_PROJECT_DIR.exists():
        raise FileNotFoundError(
            f"Playwright project dir not found: {PLAYWRIGHT_PROJECT_DIR}\n"
            "Set PLAYWRIGHT_PROJECT_DIR in backend/.env"
        )

    # PLAYWRIGHT_HTML_OPEN=never prevents `npx playwright test` from starting a
    # local web server + blocking the subprocess when tests fail (default: 'on-failure').
    run_env = {**env, "PLAYWRIGHT_HTML_OPEN": "never"}

    with open(log_path, "w", encoding="utf-8") as log_file:
        proc = subprocess.run(
            cmd,
            cwd=str(PLAYWRIGHT_PROJECT_DIR),
            env=run_env,
            stdout=log_file,
            stderr=subprocess.STDOUT,
            timeout=timeout,
        )

    logger.info("Playwright exited with code %d", proc.returncode)
    return proc.returncode


def _inject_baseline(run_id: str) -> None:
    """
    Copy the run's Python-fetched baseline files into the Playwright project's
    baseline/ directory so the tests can read them.
    Filenames match exactly: figma-element-properties.json + figma-page-baseline.png
    (see extract-figma-properties.mjs:9 and fetch-page-image.mjs:14).
    """
    src = run_baseline_dir(run_id)
    if not src.exists():
        return
    dst = PLAYWRIGHT_PROJECT_DIR / "baseline"
    dst.mkdir(parents=True, exist_ok=True)
    for fname in ("figma-element-properties.json", "figma-page-baseline.png"):
        src_file = src / fname
        if src_file.exists():
            shutil.copy2(src_file, dst / fname)
            logger.info("Injected baseline %s → %s", fname, dst)


def _clean_playwright_outputs() -> None:
    for path in [
        playwright_report_dir(),
        playwright_mk_report_dir(),
        PLAYWRIGHT_PROJECT_DIR / "test-results",
        PLAYWRIGHT_PROJECT_DIR / "reports",
    ]:
        if path.exists():
            shutil.rmtree(path, ignore_errors=True)


def _collect_artifacts(dest: Path) -> None:
    """Copy all generated report artefacts into the run's storage directory."""
    _copy_dir(playwright_report_dir(), dest / "playwright-report")

    custom = playwright_custom_report()
    if custom.exists():
        shutil.copy2(custom, dest / "custom-visual-report.html")

    # Copy the most-recently-created MK_<timestamp> folder
    mk_dir = playwright_mk_report_dir()
    if mk_dir.exists():
        mk_children = sorted(mk_dir.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True)
        if mk_children:
            _copy_dir(mk_children[0], dest / mk_children[0].name)

    results_json = playwright_test_results_json()
    if results_json.exists():
        shutil.copy2(results_json, dest / "test-results.json")

    # Copy test-results directory (contains expected/actual/diff PNGs)
    pw_test_results = PLAYWRIGHT_PROJECT_DIR / "test-results"
    if pw_test_results.exists():
        _copy_dir(pw_test_results, dest / "test-results")


def _copy_dir(src: Path, dst: Path) -> None:
    if src.exists():
        if sys.platform == "win32":
            # Playwright report trees easily exceed Windows' 260-char MAX_PATH.
            # The \\?\ prefix tells Win32 to bypass that limit (up to 32767 chars).
            shutil.copytree(
                "\\\\?\\" + str(src.resolve()),
                "\\\\?\\" + str(dst.resolve()),
                dirs_exist_ok=True,
            )
        else:
            shutil.copytree(src, dst, dirs_exist_ok=True)
