"""
Async connection pool for the platform's shared PostgreSQL database.

Initialized during FastAPI lifespan and used by all repository modules.
"""
from __future__ import annotations

import logging
import asyncpg
from app.core.settings import settings

logger = logging.getLogger(__name__)

_pool: asyncpg.Pool | None = None


async def init_pool() -> None:
    global _pool
    if _pool is not None:
        return
    dsn = settings.DATABASE_URL
    if not dsn:
        logger.warning("DATABASE_URL not set — Postgres features disabled")
        return
    # Strip Prisma-specific ?schema=public — asyncpg doesn't understand it
    clean_dsn = dsn.split("?")[0]
    _pool = await asyncpg.create_pool(dsn=clean_dsn, min_size=2, max_size=10)
    logger.info("Postgres connection pool initialized")


async def close_pool() -> None:
    global _pool
    if _pool:
        await _pool.close()
        _pool = None
        logger.info("Postgres connection pool closed")


async def get_pool() -> asyncpg.Pool:
    if _pool is None:
        await init_pool()
    if _pool is None:
        raise RuntimeError("Database pool not available — check DATABASE_URL")
    return _pool
