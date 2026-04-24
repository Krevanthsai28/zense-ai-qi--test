"""Game-Xi FastAPI application factory."""
import sys
import logging
import os
from pathlib import Path

import certifi
from dotenv import load_dotenv

# Ensure Python's SSL uses certifi's CA bundle (fixes macOS cert issues)
os.environ.setdefault("SSL_CERT_FILE", certifi.where())
# Force UTF-8 output on Windows (avoids UnicodeEncodeError with cp1252/charmap)
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

# Load shared agents/.env
load_dotenv(Path(__file__).resolve().parent.parent.parent / ".env")

# ── Logging setup ─────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(name)s] %(levelname)s — %(message)s",
    datefmt="%H:%M:%S",
)
# Quieten noisy libs
logging.getLogger("urllib3").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.routes import router


def create_app() -> FastAPI:
    app = FastAPI(
        title="Game-Xi API",
        description="Game Accessibility Testing Agent — XAG, GAG, ESA validation",
        version="1.0.0",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(router)
    return app


app = create_app()
