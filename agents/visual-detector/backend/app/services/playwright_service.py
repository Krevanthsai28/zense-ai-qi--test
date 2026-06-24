"""
Orchestrates the Playwright project via subprocess inside a per-run workspace.

Each invocation runs against an isolated clone of the Playwright project
(built by workspace_service.build_run_workspace). No global lock — runs are
independent because their working directories are independent.
"""
import logging
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

from app.core.paths import run_logs_dir, run_reports_dir, run_baseline_dir

logger = logging.getLogger(__name__)

PLAYWRIGHT_TIMEOUT = 600  # seconds — allow for 120s/test × 2 attempts × 2 tests + reporting
PLAYWRIGHT_CLOUD_TIMEOUT = 900  # longer timeout for cloud device runs (remote device overhead)


@dataclass
class PlaywrightResult:
    exit_code: int
    log_path: Path
    report_dest: Path


def run_playwright(run_id: str, workspace_dir: Path, env: dict[str, str]) -> PlaywrightResult:
    """
    Synchronous (blocking) runner — call from a thread-pool executor.

    Runs ``npx playwright test`` inside ``workspace_dir`` (a per-run isolated
    clone). Baselines are injected into the workspace's baseline/ dir; all
    outputs (test-results, playwright-report, MK_Report, etc.) land in the
    workspace and are then copied into the run's persistent storage.
    """
    logs_dir = run_logs_dir(run_id)
    reports_dest = run_reports_dir(run_id)
    logs_dir.mkdir(parents=True, exist_ok=True)
    reports_dest.mkdir(parents=True, exist_ok=True)
    # The Playwright spec writes axe-results.json + link-health.json here.
    # Pre-create it so the spec can mkdirSync idempotently inside the subprocess.
    (reports_dest / "mk-extras").mkdir(parents=True, exist_ok=True)
    log_path = logs_dir / "playwright.log"

    _inject_baseline(run_id, workspace_dir)
    exit_code = _invoke_playwright(workspace_dir, env, log_path)
    _collect_artifacts(workspace_dir, reports_dest)

    return PlaywrightResult(exit_code=exit_code, log_path=log_path, report_dest=reports_dest)


def read_log_tail(log_path: Path, max_lines: int = 40) -> str:
    """
    Return the last ``max_lines`` of a run's playwright.log, for surfacing the
    real failure cause when a run exits non-zero. Best-effort — never raises.
    """
    try:
        text = log_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return "(playwright.log not available)"
    lines = text.splitlines()
    tail = lines[-max_lines:] if len(lines) > max_lines else lines
    return "\n".join(tail).strip() or "(playwright.log empty)"


# ── Private helpers ───────────────────────────────────────────────────────────


def _invoke_playwright(workspace_dir: Path, env: dict[str, str], log_path: Path) -> int:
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
            cmd = ["npx", "playwright", "test", spec_file, "--config", "playwright.config.ts"]
        timeout = PLAYWRIGHT_CLOUD_TIMEOUT
    else:
        from app.core.settings import settings
        cmd = ["npx", "playwright", "test", "tests/visual-validation.spec.ts", "--config", "playwright.config.ts"]
        if settings.PLAYWRIGHT_HEADED:
            cmd.append("--headed")
        timeout = PLAYWRIGHT_TIMEOUT

    logger.info("Running: %s  cwd=%s", " ".join(cmd), workspace_dir)

    # PLAYWRIGHT_HTML_OPEN=never prevents `npx playwright test` from starting a
    # local web server + blocking the subprocess when tests fail (default: 'on-failure').
    run_env = {**env, "PLAYWRIGHT_HTML_OPEN": "never"}

    with open(log_path, "w", encoding="utf-8") as log_file:
        proc = subprocess.run(
            cmd,
            cwd=str(workspace_dir),
            env=run_env,
            stdout=log_file,
            stderr=subprocess.STDOUT,
            timeout=timeout,
        )

    logger.info("Playwright exited with code %d", proc.returncode)
    return proc.returncode


def _inject_baseline(run_id: str, workspace_dir: Path) -> None:
    """
    Copy the run's Python-fetched baseline files into the workspace's
    baseline/ directory so the tests can read them. Filenames match what
    extract-figma-properties.mjs and fetch-page-image.mjs would produce.
    """
    src = run_baseline_dir(run_id)
    if not src.exists():
        return
    dst = workspace_dir / "baseline"
    dst.mkdir(parents=True, exist_ok=True)
    for fname in ("figma-element-properties.json", "figma-page-baseline.png"):
        src_file = src / fname
        if src_file.exists():
            shutil.copy2(src_file, dst / fname)
            logger.info("Injected baseline %s → %s", fname, dst)


def _collect_artifacts(workspace_dir: Path, dest: Path) -> None:
    """Copy all generated report artefacts from the workspace into the run's storage dir."""
    _copy_dir(workspace_dir / "playwright-report", dest / "playwright-report")

    custom = workspace_dir / "reports" / "custom-visual-report.html"
    if custom.exists():
        shutil.copy2(custom, dest / "custom-visual-report.html")

    # Copy the most-recently-created MK_<timestamp> folder produced by global-teardown
    mk_dir = workspace_dir / "MK_Report"
    if mk_dir.exists():
        mk_children = sorted(mk_dir.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True)
        if mk_children:
            _copy_dir(mk_children[0], dest / mk_children[0].name)

    results_json = workspace_dir / "test-results" / "test-results.json"
    if results_json.exists():
        shutil.copy2(results_json, dest / "test-results.json")

    # Copy test-results directory (contains expected/actual/diff PNGs)
    pw_test_results = workspace_dir / "test-results"
    if pw_test_results.exists():
        _copy_dir(pw_test_results, dest / "test-results")


def _copy_dir(src: Path, dst: Path) -> None:
    if src.exists():
        shutil.copytree(src, dst, dirs_exist_ok=True)
