"""
ZenseAI.QI Knowledge Service - Database Connection

Async SQLAlchemy engine and session management.
"""

import asyncio
from contextlib import asynccontextmanager
from typing import AsyncGenerator

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool

from core.config import settings


# Create async engine
engine = create_async_engine(
    settings.DATABASE_URL,
    echo=settings.DEBUG,
    poolclass=NullPool,  # Use NullPool for better async behavior
    future=True,
)

# Session factory
async_session_maker = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)


class Base(DeclarativeBase):
    """Base class for all ORM models."""
    pass


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Dependency for getting database session."""
    async with async_session_maker() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


@asynccontextmanager
async def get_db_context() -> AsyncGenerator[AsyncSession, None]:
    """Context manager for database session (for non-FastAPI use)."""
    async with async_session_maker() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


async def init_db():
    """Initialize database — verify connectivity, enable extensions, and create tables."""
    import sqlalchemy.exc as sa_exc

    max_retries = 30
    retry_delay = 1  # seconds

    for attempt in range(1, max_retries + 1):
        try:
            async with engine.begin() as conn:
                await conn.execute(text("SELECT 1"))
                # Ensure pgvector extension is present (idempotent)
                await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
                # Keep connector_type enum forward-compatible for existing DBs.
                await conn.execute(text("""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'connector_type') THEN
                        ALTER TYPE connector_type ADD VALUE IF NOT EXISTS 'azure_search';
                    END IF;
                END
                $$;
                """))
                # Auto-create any new tables (e.g. llm_configurations)
                await conn.run_sync(Base.metadata.create_all)
            return  # Success
        except (OSError, ConnectionRefusedError) as e:
            # Transient connection error — retry
            if attempt == max_retries:
                raise
            print(f"[DB] Connection attempt {attempt}/{max_retries} failed: {e}")
            print(f"[DB] Retrying in {retry_delay}s...")
            await asyncio.sleep(retry_delay)
        except Exception as e:
            # Check if the root cause is a connection error (asyncpg wraps it)
            cause = e.__cause__ or e.__context__
            is_conn_error = isinstance(e, (OSError, ConnectionRefusedError)) or \
                            isinstance(cause, (OSError, ConnectionRefusedError)) or \
                            "Connection refused" in str(e) or \
                            "connect" in str(type(e).__name__).lower()
            if is_conn_error and attempt < max_retries:
                print(f"[DB] Connection attempt {attempt}/{max_retries} failed: {e}")
                print(f"[DB] Retrying in {retry_delay}s...")
                await asyncio.sleep(retry_delay)
            else:
                # Non-transient error (schema, permissions, etc.) — fail immediately
                raise


async def close_db():
    """Close database connections."""
    await engine.dispose()
