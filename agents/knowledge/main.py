"""
ZenseAI.QI Knowledge Service

A shared RAG-powered knowledge base for all ZenseAI.QI agents.
Provides ingestion, retrieval, and search capabilities using
PostgreSQL with pgvector for vector similarity search.

Features:
- Multi-agent knowledge sharing
- Project-scoped isolation
- Vector similarity search (cosine distance)
- Hybrid search (vector + keyword)
- Full-text search with PostgreSQL tsvector
- Content deduplication
- Relationship tracking between knowledge items

API Endpoints:
- GET  /health     - Health check
- POST /api/ingest - Ingest content into knowledge base
- POST /api/retrieve - Retrieve relevant content via vector search
- POST /api/search   - Hybrid search (vector + keyword)
"""

import logging
import os
from contextlib import asynccontextmanager
from typing import AsyncGenerator

# Fix gRPC SSL on macOS — must happen before any grpc/google imports
try:
    import certifi
    os.environ.setdefault("GRPC_DEFAULT_SSL_ROOTS_FILE_PATH", certifi.where())
except ImportError:
    pass

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from core.config import settings
from db import init_db
from api import core_router
from api.routes.connectors import router as connectors_router
from api.routes.projects import router as projects_router
from api.routes.traceability import router as traceability_router
from api.routes.integrations import router as integrations_router
from api.routes.smart_retrieve import router as smart_retrieve_router
from api.routes.prompt_hub import router as prompt_hub_router
from api.routes.test_reviewer import router as test_reviewer_router


# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """
    Application lifespan handler.
    
    - Startup: Initialize database connection, run migrations
    - Shutdown: Close connections gracefully
    """
    logger.info("=" * 60)
    logger.info("ZenseAI.QI Knowledge Service Starting...")
    logger.info("=" * 60)
    
    # Initialize database
    try:
        await init_db()
        logger.info("[OK] Database initialized successfully")
    except Exception as e:
        logger.error(f"[FAIL] Database initialization failed: {e}")
        raise
    
    logger.info(f"[OK] Embedding provider: {settings.EMBEDDING_PROVIDER}")
    logger.info(f"[OK] Server running on port {settings.PORT}")
    logger.info("=" * 60)
    
    yield
    
    # Shutdown
    logger.info("Knowledge Service shutting down...")


# Create FastAPI app
app = FastAPI(
    title="ZenseAI.QI Knowledge Service",
    description="RAG-powered shared knowledge base for all agents",
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)


# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Configure appropriately for production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Register routers
app.include_router(core_router, prefix="/api", tags=["Core"])
app.include_router(connectors_router, prefix="/api", tags=["Connectors"])
app.include_router(projects_router, prefix="/api", tags=["Projects"])
app.include_router(traceability_router, prefix="/api", tags=["Traceability"])
app.include_router(integrations_router, prefix="/api", tags=["Integrations"])
app.include_router(smart_retrieve_router, prefix="/api", tags=["Smart Retrieve"])
app.include_router(prompt_hub_router, prefix="/api", tags=["PromptHub"])
app.include_router(test_reviewer_router, prefix="/api", tags=["Test Reviewer"])


# Root endpoint
@app.get("/", tags=["Root"])
async def root():
    """Root endpoint with service information."""
    return {
        "service": "ZenseAI.QI Knowledge Service",
        "version": "1.0.0",
        "docs": "/docs",
        "health": "/api/health",
    }


# Health endpoint at root level as well
@app.get("/health", tags=["Health"])
async def health():
    """Quick health check (no DB)."""
    return {"status": "ok"}


if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host=settings.HOST,
        port=settings.PORT,
        reload=settings.DEBUG,
        log_level="info",
    )
