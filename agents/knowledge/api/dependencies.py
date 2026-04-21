"""
ZenseAI.QI Knowledge Service - API Dependencies

FastAPI dependency injection for database sessions and services.
"""

from typing import AsyncGenerator

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from db import async_session_maker
from core.embeddings import EmbeddingService, get_embedding_service
from core.chunking import ContentChunker, get_content_chunker


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """
    Dependency that provides a database session.
    
    Automatically commits on success, rolls back on exception.
    """
    async with async_session_maker() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def get_embeddings(
    embedding_service: EmbeddingService = Depends(get_embedding_service),
) -> EmbeddingService:
    """Dependency that provides the embedding service."""
    return embedding_service


async def get_chunker(
    chunker: ContentChunker = Depends(get_content_chunker),
) -> ContentChunker:
    """Dependency that provides the content chunker."""
    return chunker
