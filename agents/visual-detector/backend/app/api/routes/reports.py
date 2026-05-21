from fastapi import APIRouter, HTTPException
from fastapi.responses import RedirectResponse
from app.schemas.report_schemas import ReportSummaryResponse
from app.schemas.run_schemas import RunSummaryResponse, RunArtifactsResponse
from app.repositories import run_repository
from app.core.paths import run_reports_dir

router = APIRouter(prefix="/reports", tags=["Reports"])


@router.get("/{run_id}/summary", response_model=ReportSummaryResponse)
async def get_report_summary(run_id: str) -> ReportSummaryResponse:
    run = await run_repository.get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail={"code": "RUN_NOT_FOUND", "message": f"Run '{run_id}' not found."})

    html_url = f"/api/reports/{run_id}/html"
    return ReportSummaryResponse(
        runId=run.id,
        status=run.status,
        summary=RunSummaryResponse(**run.summary.model_dump()) if run.summary else None,
        htmlReportUrl=html_url,
        artifacts=RunArtifactsResponse(**run.artifacts.model_dump()) if run.artifacts else None,
    )


@router.get("/{run_id}/html")
async def get_report_html(run_id: str) -> RedirectResponse:
    """
    Redirect to the artifacts endpoint so the browser resolves relative
    JS/CSS/data paths correctly (Playwright's HTML report is not a single file).
    """
    run = await run_repository.get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail={"code": "RUN_NOT_FOUND", "message": f"Run '{run_id}' not found."})

    html_path = run.artifacts.htmlReportIndexPath if run.artifacts else None
    if not html_path:
        raise HTTPException(
            status_code=404,
            detail={"code": "REPORT_NOT_FOUND", "message": "HTML report not available yet. Run may still be in progress."},
        )

    from pathlib import Path
    path = Path(html_path)
    if not path.exists():
        raise HTTPException(status_code=404, detail={"code": "REPORT_FILE_MISSING", "message": "Report file not found on disk."})

    # Compute path relative to the run's reports root so the artifacts endpoint can serve it
    relative = path.relative_to(run_reports_dir(run_id))
    return RedirectResponse(url=f"/api/artifacts/{run_id}/{relative}", status_code=302)
