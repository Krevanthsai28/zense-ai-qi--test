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
TEMP_DIR = STORAGE_DIR / "temp"
ANALYSIS_DIR = STORAGE_DIR / "analysis"
TRENDS_DIR = STORAGE_DIR / "trends"
SNAPSHOTS_DIR = STORAGE_DIR / "snapshots"
IGNORE_REGIONS_DIR = STORAGE_DIR / "ignore_regions"

# The existing Playwright project we orchestrate
PLAYWRIGHT_PROJECT_DIR = Path(settings.PLAYWRIGHT_PROJECT_DIR)

# Paths inside the Playwright project that we read after each run
def playwright_report_dir() -> Path:
    return PLAYWRIGHT_PROJECT_DIR / "playwright-report"

def playwright_test_results_json() -> Path:
    return PLAYWRIGHT_PROJECT_DIR / "test-results" / "test-results.json"

def playwright_custom_report() -> Path:
    return PLAYWRIGHT_PROJECT_DIR / "reports" / "custom-visual-report.html"

def playwright_mk_report_dir() -> Path:
    return PLAYWRIGHT_PROJECT_DIR / "MK_Report"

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
    for d in [DB_PATH.parent, STORAGE_DIR, BASELINES_DIR, RUNS_DIR, TEMP_DIR, ANALYSIS_DIR, TRENDS_DIR, SNAPSHOTS_DIR, IGNORE_REGIONS_DIR]:
        d.mkdir(parents=True, exist_ok=True)
