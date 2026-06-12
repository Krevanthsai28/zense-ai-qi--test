"""
Per-run isolated Playwright workspaces.

Each run gets its own clone of the playwright-runner template under
storage/active_runs/{run_id}/. The clone contains writable copies of all
source files (tests, configs, page objects) but symlinks node_modules to
the template's shared install — this keeps clone time <100ms and disk
usage at ~16 MB per concurrent run instead of 250 MB.

Why isolation matters: codegen writes src/pages/FigmaGeneratedPage.ts and
playwright writes test-results/, playwright-report/, MK_Report/. Two parallel
runs sharing the template would race on these paths and silently corrupt
each other's output.
"""
import logging
import os
import shutil
import tempfile
from pathlib import Path

from app.core.paths import ACTIVE_RUNS_DIR, PLAYWRIGHT_PROJECT_DIR, RUNS_DIR, run_workspace_dir

logger = logging.getLogger(__name__)

# Files/dirs we copy from the template into each workspace. Anything not listed
# here is either symlinked (node_modules) or created fresh by the run.
_COPY_ENTRIES = (
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "playwright.config.ts",
    "global-setup.ts",
    "global-teardown.ts",
    ".env",
    ".env.example",
    "src",
    "tests",
)

# Heavy, immutable dependency tree — symlinked, never copied.
_SYMLINK_ENTRIES = ("node_modules",)

# Fresh empty dirs created in the workspace before the run starts.
_FRESH_DIRS = ("baseline", "playwright-report", "test-results", "reports", "MK_Report", "allure-results")


def build_run_workspace(run_id: str) -> Path:
    """
    Clone the Playwright template into a per-run workspace and return its path.

    The clone is atomic: builds into a temp dir, then renames into place. If
    the workspace already exists (re-execution of the same run_id), it is
    destroyed first.
    """
    if not PLAYWRIGHT_PROJECT_DIR.exists():
        raise FileNotFoundError(
            f"Playwright template not found at {PLAYWRIGHT_PROJECT_DIR}. "
            "Set PLAYWRIGHT_PROJECT_DIR in backend/.env."
        )

    ACTIVE_RUNS_DIR.mkdir(parents=True, exist_ok=True)
    final_dir = run_workspace_dir(run_id)
    if final_dir.exists():
        logger.warning("Run %s: workspace already exists, replacing", run_id)
        shutil.rmtree(final_dir, ignore_errors=True)

    # Build into a tmp sibling so a partial clone is never visible
    staging = Path(tempfile.mkdtemp(prefix=f"{run_id}.staging.", dir=ACTIVE_RUNS_DIR))
    try:
        for name in _COPY_ENTRIES:
            src = PLAYWRIGHT_PROJECT_DIR / name
            if not src.exists():
                continue
            dst = staging / name
            if src.is_dir():
                shutil.copytree(src, dst, symlinks=False)
            else:
                shutil.copy2(src, dst)

        for name in _SYMLINK_ENTRIES:
            src = PLAYWRIGHT_PROJECT_DIR / name
            if not src.exists():
                continue
            os.symlink(src.resolve(), staging / name, target_is_directory=src.is_dir())

        for name in _FRESH_DIRS:
            (staging / name).mkdir(parents=True, exist_ok=True)

        os.rename(staging, final_dir)
    except Exception:
        shutil.rmtree(staging, ignore_errors=True)
        raise

    logger.info("Run %s: workspace built at %s", run_id, final_dir)
    return final_dir


def destroy_run_workspace(run_id: str) -> None:
    """Best-effort removal of a run's workspace. Never raises."""
    workspace = run_workspace_dir(run_id)
    if not workspace.exists():
        return
    try:
        shutil.rmtree(workspace, ignore_errors=False)
        logger.info("Run %s: workspace destroyed", run_id)
    except Exception as exc:
        logger.warning("Run %s: workspace cleanup failed: %s", run_id, exc)


def sweep_orphan_workspaces(max_age_seconds: int = 1800) -> int:
    """Delete workspaces older than max_age_seconds. Returns count removed.

    Catches workspaces left behind by crashes, OOMs, or processes killed mid-run.
    Default 30 minutes is comfortably longer than the 15-minute cloud-device
    Playwright timeout, so a legitimate in-flight run is never deleted.
    """
    import time

    if not ACTIVE_RUNS_DIR.exists():
        return 0

    cutoff = time.time() - max_age_seconds
    removed = 0
    for child in ACTIVE_RUNS_DIR.iterdir():
        if not child.is_dir():
            continue
        try:
            if child.stat().st_mtime >= cutoff:
                continue
        except FileNotFoundError:
            continue
        try:
            shutil.rmtree(child, ignore_errors=False)
            removed += 1
            logger.info("Swept orphan workspace: %s", child.name)
        except Exception as exc:
            logger.warning("Failed to sweep %s: %s", child, exc)
    return removed


def sweep_ephemeral_runs(max_age_seconds: int = 1800) -> int:
    """Delete on-disk artifacts for ephemeral (individual-mode) runs after TTL.

    A run dir is considered ephemeral if it contains a `.ephemeral` sentinel
    file. We use the sentinel's mtime (not the dir's) so that ongoing writes
    inside the run dir don't keep extending the TTL. Also evicts the run from
    the in-memory ephemeral store.

    Default TTL of 30 min lets the user view results in the active browser
    session (HTML report iframe, neural panel) while still reclaiming disk
    soon after.
    """
    import time

    if not RUNS_DIR.exists():
        return 0

    cutoff = time.time() - max_age_seconds
    removed = 0
    # Import lazily to avoid a circular dep at module load (services ↔ repos)
    from app.repositories import run_repository

    for child in RUNS_DIR.iterdir():
        if not child.is_dir():
            continue
        marker = child / ".ephemeral"
        if not marker.exists():
            continue
        try:
            if marker.stat().st_mtime >= cutoff:
                continue
        except FileNotFoundError:
            continue
        try:
            shutil.rmtree(child, ignore_errors=False)
            run_repository.evict_ephemeral(child.name)
            removed += 1
            logger.info("Swept ephemeral run: %s", child.name)
        except Exception as exc:
            logger.warning("Failed to sweep ephemeral run %s: %s", child, exc)
    return removed


def write_text_atomic(path: Path, content: str, encoding: str = "utf-8") -> None:
    """Write a text file atomically via tmp+rename.

    Prevents a concurrent reader (e.g. the Playwright subprocess) from seeing
    a half-written file. The temp file lives in the same directory so the
    rename is on the same filesystem.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding=encoding) as f:
            f.write(content)
        os.replace(tmp_path, path)
    except Exception:
        try:
            os.unlink(tmp_path)
        except FileNotFoundError:
            pass
        raise
