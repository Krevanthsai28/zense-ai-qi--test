from fastapi import APIRouter
from pydantic import BaseModel
from app.core.paths import PLAYWRIGHT_PROJECT_DIR, DB_PATH

router = APIRouter(tags=["Health"])


class HealthResponse(BaseModel):
    status: str
    playwright_project_found: bool
    db_found: bool


@router.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        playwright_project_found=PLAYWRIGHT_PROJECT_DIR.exists(),
        db_found=DB_PATH.exists(),
    )
