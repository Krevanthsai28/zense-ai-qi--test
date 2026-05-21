from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.logging import configure_logging
from app.core.paths import ensure_dirs
from app.core.settings import settings
from app.repositories import db as pg_db
from app.api.routes import health, runs, reports, artifacts, analysis, comparison, cloud_devices

configure_logging()


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_dirs()
    await pg_db.init_pool()
    yield
    await pg_db.close_pool()


app = FastAPI(
    title="Visual Detector Agent API",
    version="1.0.0",
    description="Figma-to-live visual comparison with AI-powered design analysis — integrated with ZenseAI.QI platform.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Structured error handler ─────────────────────────────────────────────────

@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    import logging
    logging.getLogger(__name__).exception("Unhandled error: %s", exc)
    return JSONResponse(
        status_code=500,
        content={"code": "INTERNAL_SERVER_ERROR", "message": str(exc), "details": {}},
    )


# ── Routers ──────────────────────────────────────────────────────────────────

app.include_router(health.router, prefix="/api")
app.include_router(runs.router, prefix="/api")
app.include_router(reports.router, prefix="/api")
app.include_router(artifacts.router, prefix="/api")
app.include_router(analysis.router, prefix="/api")
app.include_router(comparison.router, prefix="/api")
app.include_router(cloud_devices.router, prefix="/api")

# Platform-integrated endpoint: accepts standard request format with LLM injection
from app.api.routes import platform_run  # noqa: E402
app.include_router(platform_run.router)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8013, reload=True)
