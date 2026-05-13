"""Defect Intelligence FastAPI application factory."""
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent.parent / ".env")  # agents/.env

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.routes import router


def create_app() -> FastAPI:
    app = FastAPI(
        title="Defect Intelligence API",
        description="AI-powered defect analysis & root cause analysis pipeline",
        version="1.0.0",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(router, prefix="/api/v1")
    app.include_router(router)  # bare paths for backward compat
    return app


app = create_app()
