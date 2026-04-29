"""
ZenseAI.QI Knowledge Service Configuration

Loads settings from environment variables and agents/.env
"""

import os
from pathlib import Path
from functools import lru_cache
from pydantic_settings import BaseSettings
from pydantic import Field
from dotenv import load_dotenv

# Load shared agents/.env
AGENTS_DIR = Path(__file__).parent.parent.parent
ENV_PATH = AGENTS_DIR / ".env"
if ENV_PATH.exists():
    load_dotenv(ENV_PATH)


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""
    
    # ── Service Configuration ──────────────────────────────────────
    SERVICE_NAME: str = "ZenseAI Knowledge Service"
    SERVICE_VERSION: str = "1.0.0"
    DEBUG: bool = Field(default=False, alias="DEBUG")
    HOST: str = Field(default="0.0.0.0")
    PORT: int = Field(default=8009)
    
    # ── Database Configuration ─────────────────────────────────────
    KNOWLEDGE_DB_HOST: str = Field(default="localhost")
    KNOWLEDGE_DB_PORT: int = Field(default=5433)
    KNOWLEDGE_DB_NAME: str = Field(default="zenseai_knowledge")
    KNOWLEDGE_DB_USER: str = Field(default="zenseai")
    KNOWLEDGE_DB_PASSWORD: str = Field(default="zenseai_secure_password")
    
    @property
    def DATABASE_URL(self) -> str:
        """Async PostgreSQL connection string."""
        return (
            f"postgresql+asyncpg://{self.KNOWLEDGE_DB_USER}:{self.KNOWLEDGE_DB_PASSWORD}"
            f"@{self.KNOWLEDGE_DB_HOST}:{self.KNOWLEDGE_DB_PORT}/{self.KNOWLEDGE_DB_NAME}"
            f"?ssl=disable"
        )
    
    @property
    def DATABASE_URL_SYNC(self) -> str:
        """Sync PostgreSQL connection string for migrations (psycopg2).
        Note: psycopg2 uses 'sslmode' not the asyncpg '?ssl=' query param.
        """
        return (
            f"postgresql://{self.KNOWLEDGE_DB_USER}:{self.KNOWLEDGE_DB_PASSWORD}"
            f"@{self.KNOWLEDGE_DB_HOST}:{self.KNOWLEDGE_DB_PORT}/{self.KNOWLEDGE_DB_NAME}"
            f"?sslmode=disable"
        )
    
    # ── Embedding Configuration ────────────────────────────────────
    # Note: Uses KB_ prefix from agents/.env (e.g., KB_EMBEDDING_PROVIDER)
    EMBEDDING_PROVIDER: str = Field(default="google", validation_alias="KB_EMBEDDING_PROVIDER")
    EMBEDDING_MODEL: str = Field(default="text-embedding-3-small")  # Deprecated, use provider-specific models
    EMBEDDING_DIMENSION: int = Field(default=3072)  # Default for Google, will be overridden per provider
    
    # ── Azure OpenAI (for embeddings) ──────────────────────────────
    # Falls back to KB_AZURE_EMBEDDING_* vars from .env
    AZURE_OPENAI_ENDPOINT: str = Field(default="")
    AZURE_OPENAI_API_KEY: str = Field(default="")
    AZURE_EMBEDDING_ENDPOINT: str = Field(default="", validation_alias="KB_AZURE_EMBEDDING_ENDPOINT")
    AZURE_EMBEDDING_API_KEY: str = Field(default="", validation_alias="KB_AZURE_EMBEDDING_API_KEY")
    AZURE_EMBEDDING_MODEL: str = Field(default="text-embedding-ada-002", validation_alias="KB_AZURE_EMBEDDING_MODEL")
    
    # ── Google AI (for embeddings) ─────────────────────────────────
    GOOGLE_API_KEY: str = Field(default="")
    GOOGLE_EMBEDDING_API_KEY: str = Field(default="", validation_alias="KB_GOOGLE_EMBEDDING_API_KEY")
    GOOGLE_EMBEDDING_MODEL: str = Field(default="models/gemini-embedding-001", validation_alias="KB_GOOGLE_EMBEDDING_MODEL")
    
    # ── Ollama (for local embeddings) ──────────────────────────────
    OLLAMA_HOST: str = Field(default="http://localhost:11434")
    OLLAMA_MODEL: str = Field(default="nomic-embed-text")
    
    # ── LLM Configuration (for insights generation) ───────────────
    LLM_PROVIDER: str = Field(default="google")
    GOOGLE_MODEL: str = Field(default="gemini-2.5-flash")
    AZURE_OPENAI_MODEL: str = Field(default="Llama-3.3-70B-Instruct")
    
    # ── Jira Configuration (existing) ─────────────────────────────
    JIRA_SERVER: str = Field(default="")
    JIRA_EMAIL: str = Field(default="")
    JIRA_API_TOKEN: str = Field(default="")
    
    # ── GitHub Configuration ───────────────────────────────────────
    GITHUB_TOKEN: str = Field(default="")
    
    # ── Chunking Configuration ─────────────────────────────────────
    CHUNK_SIZE: int = Field(default=1000)
    CHUNK_OVERLAP: int = Field(default=200)
    MIN_CHUNK_SIZE: int = Field(default=100)
    
    # ── Search Configuration ───────────────────────────────────────
    DEFAULT_SEARCH_LIMIT: int = Field(default=10)
    MAX_SEARCH_LIMIT: int = Field(default=100)
    SIMILARITY_THRESHOLD: float = Field(default=0.7)
    
    # ── API Configuration ──────────────────────────────────────────
    API_PREFIX: str = "/api"
    CORS_ORIGINS: list[str] = Field(default=["http://localhost:3000"])
    
    class Config:
        env_file = str(ENV_PATH)
        env_file_encoding = "utf-8"
        extra = "ignore"


@lru_cache()
def get_settings() -> Settings:
    """Get cached settings instance."""
    return Settings()


# Convenience access
settings = get_settings()
