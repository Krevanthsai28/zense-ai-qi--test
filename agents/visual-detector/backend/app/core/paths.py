from pathlib import Path
from app.core.settings import settings

# Root of the backend package
BACKEND_DIR = Path(__file__).parent.parent.parent.resolve()

# db.json
DB_PATH = BACKEND_DIR / "db" / "db.json"

# Storage roots
STORAGE_DIR = BACKEND_DIR / "storage"
BASELINES_DIR = STORAGE_DIR / "baselines" / "shared"
RUNS_DIR = STORAGE_DIR / "runs"
ACTIVE_RUNS_DIR = STORAGE_DIR / "active_runs"
TEMP_DIR = STORAGE_DIR / "temp"
ANALYSIS_DIR = STORAGE_DIR / "analysis"
TRENDS_DIR = STORAGE_DIR / "trends"
SNAPSHOTS_DIR = STORAGE_DIR / "snapshots"
IGNORE_REGIONS_DIR = STORAGE_DIR / "ignore_regions"

# Read-only Playwright project template; each run gets an isolated clone of this
# under ACTIVE_RUNS_DIR/{run_id}/ so parallel runs don't clobber each other.
PLAYWRIGHT_PROJECT_DIR = Path(settings.PLAYWRIGHT_PROJECT_DIR)


def run_workspace_dir(run_id: str) -> Path:
    """Per-run isolated clone of the Playwright project template."""
    return ACTIVE_RUNS_DIR / run_id

# Per-run storage helpers
def run_dir(run_id: str) -> Path:
    return RUNS_DIR / run_id

def run_logs_dir(run_id: str) -> Path:
    return run_dir(run_id) / "logs"

def run_reports_dir(run_id: str) -> Path:
    return run_dir(run_id) / "reports"

def run_baseline_dir(run_id: str) -> Path:
    return run_dir(run_id) / "baseline"

# Shared baseline helpers
def shared_baseline_dir(file_key: str, node_id: str) -> Path:
    safe_node = node_id.replace(":", "_").replace("%3A", "_")
    return BASELINES_DIR / file_key / safe_node

def ensure_dirs() -> None:
    for d in [DB_PATH.parent, STORAGE_DIR, BASELINES_DIR, RUNS_DIR, ACTIVE_RUNS_DIR, TEMP_DIR, ANALYSIS_DIR, TRENDS_DIR, SNAPSHOTS_DIR, IGNORE_REGIONS_DIR]:
        d.mkdir(parents=True, exist_ok=True)
