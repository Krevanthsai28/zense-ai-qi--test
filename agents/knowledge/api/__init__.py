"""
ZenseAI.QI Knowledge Service - API Module

Exports routers and dependencies.
"""

from .routes.core import router as core_router
from .dependencies import get_db, get_embeddings, get_chunker

__all__ = [
    "core_router",
    "get_db",
    "get_embeddings",
    "get_chunker",
]
