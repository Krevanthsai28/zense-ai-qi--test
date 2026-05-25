from typing import Optional
from pydantic import BaseModel
from app.schemas.run_schemas import RunSummaryResponse, RunArtifactsResponse


class ReportSummaryResponse(BaseModel):
    runId: str
    status: str
    summary: Optional[RunSummaryResponse] = None
    htmlReportUrl: str
    artifacts: Optional[RunArtifactsResponse] = None


class ErrorResponse(BaseModel):
    code: str
    message: str
    details: dict = {}
