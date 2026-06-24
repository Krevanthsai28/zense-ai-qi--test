"""
Parses Playwright JSON output and locates artifacts inside a run's storage dir.
"""
import json
import logging
from pathlib import Path
from typing import Any, Optional

from app.core.paths import run_reports_dir
from app.models.run import RunSummary, RunArtifacts

logger = logging.getLogger(__name__)


def parse_results(run_id: str, exit_code: int) -> RunSummary:
    """Build a RunSummary from test-results.json; fall back to exit_code."""
    results_file = run_reports_dir(run_id) / "test-results.json"
    if results_file.exists():
        try:
            data = json.loads(results_file.read_text(encoding="utf-8"))
            stats = data.get("stats", {})
            expected = int(stats.get("expected", 0))
            unexpected = int(stats.get("unexpected", 0))
            total = expected + unexpected
            duration_ms = int(stats.get("duration", 0))
            result = "PASSED" if exit_code == 0 and unexpected == 0 else "FAILED"
            return RunSummary(
                result=result,
                totalTests=total,
                passed=expected,
                failed=unexpected,
                durationMs=duration_ms,
            )
        except Exception as exc:
            logger.warning("Could not parse test-results.json for run %s: %s", run_id, exc)

    # Fallback: derive from exit code alone
    return RunSummary(
        result="PASSED" if exit_code == 0 else "FAILED",
        totalTests=0,
        passed=0,
        failed=0,
        durationMs=0,
    )


def collect_artifacts(run_id: str) -> RunArtifacts:
    """Locate all artefact paths under the run's reports dir."""
    reports = run_reports_dir(run_id)

    playwright_report = reports / "playwright-report"
    custom_report = reports / "custom-visual-report.html"

    # Find MK_<timestamp> directory (if present)
    mk_dir: Optional[Path] = None
    for child in sorted(reports.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        if child.is_dir() and child.name.startswith("MK_"):
            mk_dir = child
            break

    # The iframe-served HTML report: prefer the MK archive's index.html, then plain playwright-report
    html_index: Optional[Path] = None
    if mk_dir and (mk_dir / "index.html").exists():
        html_index = mk_dir / "index.html"
    elif (playwright_report / "index.html").exists():
        html_index = playwright_report / "index.html"

    return RunArtifacts(
        playwrightReportDir=str(playwright_report) if playwright_report.exists() else None,
        customReportPath=str(custom_report) if custom_report.exists() else None,
        mkArchiveDir=str(mk_dir) if mk_dir else None,
        htmlReportIndexPath=str(html_index) if html_index else None,
    )


def _read_extras_json(run_id: str, filename: str) -> Optional[dict[str, Any]]:
    """Read a JSON file the Playwright spec dropped under reports/mk-extras/."""
    path = run_reports_dir(run_id) / "mk-extras" / filename
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        logger.warning(
            "Could not parse mk-extras/%s for run %s: %s", filename, run_id, exc,
        )
        return None


def read_axe_results(run_id: str) -> Optional[dict[str, Any]]:
    """Load axe-core results from the Playwright spec, if present."""
    return _read_extras_json(run_id, "axe-results.json")


def read_link_health(run_id: str) -> Optional[dict[str, Any]]:
    """Load broken-link health check results from the Playwright spec, if present."""
    return _read_extras_json(run_id, "link-health.json")
