"""
ZenseAI.QI Knowledge Service - Multi-Provider Embedding Service

Supports Azure OpenAI, Google Gemini, and Ollama for embeddings.
Supports per-request configuration via integration settings.
"""

import hashlib
import os
import threading
import contextvars
from typing import List, Optional, Dict, Any
from abc import ABC, abstractmethod

from tenacity import retry, retry_if_not_exception_type, stop_after_attempt, wait_exponential

from core.config import settings


# ── Storage dimension ───────────────────────────────────────────────
# Every embedding is normalized to this many dimensions before it is stored or
# used as a query vector. It MUST match the pgvector column definition
# `KnowledgeItem.embedding = Vector(3072)` in db/models.py.
#
# Providers/models emit different native dimensions (Google gemini-embedding =
# 3072, Azure text-embedding-3-large = 3072, text-embedding-3-small = 1536,
# Ollama nomic = 768). text-embedding-3-small in particular CANNOT be asked for
# 3072 (its max is 1536), so we normalize at the storage boundary instead: pad
# shorter vectors with zeros, truncate longer ones. Zero-padding is lossless for
# cosine / L2 similarity provided the query vector is padded identically — and
# it is, because queries also flow through `EmbeddingService.embed_query`.
STORAGE_EMBEDDING_DIM = 3072


def fit_embedding_dim(vector: List[float], dim: int = STORAGE_EMBEDDING_DIM) -> List[float]:
    """Pad (with zeros) or truncate an embedding to exactly ``dim`` dimensions."""
    n = len(vector)
    if n == dim:
        return list(vector)
    if n < dim:
        return list(vector) + [0.0] * (dim - n)
    return list(vector[:dim])


# ── gRPC SSL certificate fix for google.generativeai ───────────────
# gRPC uses compiled-in BoringSSL which doesn't trust macOS system certs.
# Setting GRPC_DEFAULT_SSL_ROOTS_FILE_PATH to certifi's bundle makes gRPC
# use certifi's trusted CA certificates for SSL verification.
os.environ.setdefault("GRPC_VERBOSITY", "ERROR")

try:
    import certifi
    # Point gRPC to certifi's CA bundle — must be set BEFORE grpc is imported
    os.environ.setdefault("GRPC_DEFAULT_SSL_ROOTS_FILE_PATH", certifi.where())
except ImportError:
    pass


# ── Context-var storage for per-request configuration ──────────────
# contextvars work correctly across async/await boundaries (unlike threading.local)
_ctx_override_provider: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar('_ctx_override_provider', default=None)
_ctx_azure_endpoint: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar('_ctx_azure_endpoint', default=None)
_ctx_azure_api_key: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar('_ctx_azure_api_key', default=None)
_ctx_azure_model: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar('_ctx_azure_model', default=None)
_ctx_google_api_key: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar('_ctx_google_api_key', default=None)
_ctx_google_model: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar('_ctx_google_model', default=None)
_ctx_ollama_host: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar('_ctx_ollama_host', default=None)
_ctx_ollama_model: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar('_ctx_ollama_model', default=None)
_ctx_cached_provider: contextvars.ContextVar[Optional[Any]] = contextvars.ContextVar('_ctx_cached_provider', default=None)
_ctx_cached_provider_name: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar('_ctx_cached_provider_name', default=None)

# Keep _thread_local for legacy compatibility (non-async code paths)
_thread_local = threading.local()


def set_embedding_config(
    provider: str = None,
    azure_endpoint: str = None,
    azure_api_key: str = None,
    azure_model: str = None,
    google_api_key: str = None,
    google_model: str = None,
    ollama_host: str = None,
    ollama_model: str = None,
):
    """Set per-request embedding configuration (called from API routes).
    
    This allows the frontend to override the default embedding provider
    via integration settings, similar to how agents handle LLM config.
    Uses contextvars to survive across async/await boundaries.
    """
    _ctx_override_provider.set(provider)
    _ctx_azure_endpoint.set(azure_endpoint)
    _ctx_azure_api_key.set(azure_api_key)
    _ctx_azure_model.set(azure_model)
    _ctx_google_api_key.set(google_api_key)
    _ctx_google_model.set(google_model)
    _ctx_ollama_host.set(ollama_host)
    _ctx_ollama_model.set(ollama_model)
    # Clear cached provider so it gets recreated with new config
    _ctx_cached_provider.set(None)
    _ctx_cached_provider_name.set(None)
    
    if provider:
        print(f"[Embedding Config] Per-request override: provider={provider}")


def clear_embedding_config():
    """Clear per-request embedding configuration."""
    _ctx_override_provider.set(None)
    _ctx_azure_endpoint.set(None)
    _ctx_azure_api_key.set(None)
    _ctx_azure_model.set(None)
    _ctx_google_api_key.set(None)
    _ctx_google_model.set(None)
    _ctx_ollama_host.set(None)
    _ctx_ollama_model.set(None)
    _ctx_cached_provider.set(None)
    _ctx_cached_provider_name.set(None)


def get_embedding_config() -> Dict[str, Any]:
    """Get current embedding configuration.

    Priority order:
      1. ContextVar per-request override (set by API route from frontend's integration field)
      2. DB config (from llm_configurations table — synced from Integrations page)
      3. .env fallback
    """
    # ── 1. ContextVar overrides (per-request from frontend) ───────
    tl_provider = _ctx_override_provider.get()
    if tl_provider:
        return {
            "provider": tl_provider,
            "azure_endpoint": _ctx_azure_endpoint.get() or settings.AZURE_EMBEDDING_ENDPOINT or settings.AZURE_OPENAI_ENDPOINT,
            "azure_api_key": _ctx_azure_api_key.get() or settings.AZURE_EMBEDDING_API_KEY or settings.AZURE_OPENAI_API_KEY,
            "azure_model": _ctx_azure_model.get() or settings.AZURE_EMBEDDING_MODEL,
            "google_api_key": _ctx_google_api_key.get() or settings.GOOGLE_EMBEDDING_API_KEY or settings.GOOGLE_API_KEY,
            "google_model": _ctx_google_model.get() or settings.GOOGLE_EMBEDDING_MODEL,
            "ollama_host": _ctx_ollama_host.get() or settings.OLLAMA_HOST,
            "ollama_model": _ctx_ollama_model.get() or settings.OLLAMA_MODEL,
        }

    # ── 2. DB config (synced from Integrations page) ──────────────
    db_cfg = _get_db_llm_config_sync()
    if db_cfg:
        provider = db_cfg.get("provider", settings.EMBEDDING_PROVIDER)
        return {
            "provider": provider,
            "azure_endpoint": db_cfg.get("azure_endpoint") or settings.AZURE_EMBEDDING_ENDPOINT or settings.AZURE_OPENAI_ENDPOINT,
            "azure_api_key": db_cfg.get("azure_api_key") or settings.AZURE_EMBEDDING_API_KEY or settings.AZURE_OPENAI_API_KEY,
            "azure_model": db_cfg.get("azure_model") or settings.AZURE_EMBEDDING_MODEL,
            "google_api_key": db_cfg.get("google_api_key") or settings.GOOGLE_EMBEDDING_API_KEY or settings.GOOGLE_API_KEY,
            "google_model": db_cfg.get("google_model") or settings.GOOGLE_EMBEDDING_MODEL,
            "ollama_host": settings.OLLAMA_HOST,
            "ollama_model": settings.OLLAMA_MODEL,
        }

    # ── 3. .env fallback ──────────────────────────────────────────
    return {
        "provider": settings.EMBEDDING_PROVIDER,
        "azure_endpoint": settings.AZURE_EMBEDDING_ENDPOINT or settings.AZURE_OPENAI_ENDPOINT,
        "azure_api_key": settings.AZURE_EMBEDDING_API_KEY or settings.AZURE_OPENAI_API_KEY,
        "azure_model": settings.AZURE_EMBEDDING_MODEL,
        "google_api_key": settings.GOOGLE_EMBEDDING_API_KEY or settings.GOOGLE_API_KEY,
        "google_model": settings.GOOGLE_EMBEDDING_MODEL,
        "ollama_host": settings.OLLAMA_HOST,
        "ollama_model": settings.OLLAMA_MODEL,
    }


# ── DB Fallback for LLM Config ─────────────────────────────────────

_db_config_cache: Dict[str, Any] = {}
_db_config_loaded = False


def _get_db_llm_config_sync() -> Optional[Dict[str, Any]]:
    """
    Read LLM config directly from PostgreSQL (cached).
    
    Uses a synchronous DB query instead of HTTP to avoid deadlock
    when the KB service would otherwise call its own API mid-request.
    
    For embeddings, we look for a provider that has an embeddingModel
    configured in extra_config. If multiple providers have embedding
    models, prefer the one explicitly configured; otherwise use the
    default provider.
    """
    global _db_config_cache, _db_config_loaded

    if _db_config_loaded:
        return _db_config_cache.get("resolved")

    try:
        from sqlalchemy import create_engine, text as sa_text

        # Use the dedicated sync URL (psycopg2-compatible, with sslmode=disable)
        sync_url = settings.DATABASE_URL_SYNC
        eng = create_engine(sync_url, pool_pre_ping=True)

        with eng.connect() as conn:
            rows = conn.execute(
                sa_text("SELECT provider_id, api_key, endpoint, default_model, extra_config, is_default FROM llm_configurations")
            ).fetchall()
        eng.dispose()

        _db_config_loaded = True
        azure_cfg = None
        google_cfg = None
        default_cfg = None
        explicit_embedding_cfg = None
        default_has_explicit_embedding = False

        for row in rows:
            pid, api_key, endpoint, default_model, extra, is_default = row
            extra = extra or {}
            pid = (pid or "").strip().lower()
            is_azure = "azure" in pid
            is_google = pid == "gemini" or "google" in pid

            if is_azure:
                embedding_model = extra.get("embeddingModel") or settings.AZURE_EMBEDDING_MODEL or "text-embedding-3-large"
                embedding_endpoint = extra.get("embeddingEndpoint") or endpoint or ""
                current_cfg = {
                    "provider": "azure",
                    "azure_endpoint": embedding_endpoint,
                    "azure_api_key": api_key or "",
                    "azure_model": embedding_model,
                }
                azure_cfg = current_cfg
                if is_default:
                    default_cfg = current_cfg
                    default_has_explicit_embedding = bool(extra.get("embeddingModel"))
                elif extra.get("embeddingModel"):
                    explicit_embedding_cfg = current_cfg
            elif is_google:
                embedding_model = extra.get("embeddingModel") or settings.GOOGLE_EMBEDDING_MODEL or "models/gemini-embedding-2"
                current_cfg = {
                    "provider": "google",
                    "google_api_key": api_key or "",
                    "google_model": embedding_model,
                }
                google_cfg = current_cfg
                if is_default:
                    default_cfg = current_cfg
                    default_has_explicit_embedding = bool(extra.get("embeddingModel"))
                elif extra.get("embeddingModel"):
                    explicit_embedding_cfg = current_cfg

        resolved = default_cfg or explicit_embedding_cfg or azure_cfg or google_cfg
        if resolved:
            print(f"[Embedding Config] Using DB config: provider={resolved['provider']}"
                  f"{', explicit_embedding=True' if default_has_explicit_embedding or explicit_embedding_cfg else ''}")
            _db_config_cache["resolved"] = resolved
            return resolved
    except Exception as e:
        print(f"[Embedding Config] DB lookup failed, falling back to .env: {e}")

    return None



def invalidate_db_config_cache():
    """Reset cached DB config and provider so the next request re-reads the DB.
    Called automatically when the Integrations page syncs new LLM configs.
    """
    global _db_config_cache, _db_config_loaded
    _db_config_cache = {}
    _db_config_loaded = False
    EmbeddingService._default_provider = None
    EmbeddingService._default_provider_name = None


def get_active_provider() -> str:
    """Get the active embedding provider name (DB-aware)."""
    override = _ctx_override_provider.get()
    if override:
        return override.lower()
    # Check DB config (may override .env provider)
    config = get_embedding_config()
    return config["provider"].lower()


class EmbeddingProvider(ABC):
    """Abstract base class for embedding providers."""
    
    @abstractmethod
    async def embed_texts(self, texts: List[str]) -> List[List[float]]:
        """Generate embeddings for a list of texts."""
        pass
    
    @abstractmethod
    async def embed_query(self, text: str) -> List[float]:
        """Generate embedding for a single query."""
        pass


class AzureEmbeddingProvider(EmbeddingProvider):
    """Azure OpenAI / Azure AI Foundry embedding provider."""
    
    def __init__(self, endpoint: str = None, api_key: str = None, model: str = None):
        from openai import AsyncAzureOpenAI, AsyncOpenAI
        
        # Use provided config or fall back to settings
        config = get_embedding_config()
        self.endpoint = (endpoint or config["azure_endpoint"]).rstrip("/")
        self.api_key = api_key or config["azure_api_key"]
        self.model = model or config["azure_model"]
        
        # SSL verification control for corporate proxies
        # Set KB_SSL_VERIFY=false in .env if behind SSL inspection proxy
        verify_ssl = os.environ.get("KB_SSL_VERIFY", "true").lower() in ("true", "1", "yes")
        
        # Detect Azure AI Foundry serverless endpoint
        # Foundry uses /models/ paths, not /openai/deployments/
        is_foundry = (
            ".services.ai.azure.com" in self.endpoint
            or "/openai/v1" in self.endpoint
            or "/models" in self.endpoint
        )
        
        if is_foundry:
            # Strip trailing path segments for clean base URL
            base = self.endpoint
            for suffix in ("/openai/v1", "/models", "/chat/completions"):
                base = base.replace(suffix, "")
            base = base.rstrip("/")
            # Use standard OpenAI client pointed at Foundry's OpenAI-compatible endpoint
            # Pass verify=verify_ssl to control SSL certificate verification
            self.client = AsyncOpenAI(
                api_key=self.api_key,
                base_url=f"{base}/openai/v1",
                http_client=__import__('httpx').AsyncClient(verify=verify_ssl),
            )
            self._is_foundry = True
            print(f"[Embedding] Azure AI Foundry mode: base_url={base}/openai/v1, model={self.model}, verify_ssl={verify_ssl}")
        else:
            # Standard Azure endpoint (not Foundry)
            self.client = AsyncAzureOpenAI(
                api_key=self.api_key,
                api_version="2024-02-01",
                azure_endpoint=self.endpoint,
                # For AsyncAzureOpenAI, pass http_client with verify setting
                http_client=__import__('httpx').AsyncClient(verify=verify_ssl),
            )
            self._is_foundry = False
            print(f"[Embedding] Azure OpenAI mode: endpoint={self.endpoint}, verify_ssl={verify_ssl}")
    
    @retry(
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=1, min=2, max=10),
        retry=retry_if_not_exception_type(Exception),  # Will be narrowed below
        reraise=True,
    )
    async def embed_texts(self, texts: List[str]) -> List[List[float]]:
        """Generate embeddings using Azure OpenAI."""
        from openai import BadRequestError

        # Safety: truncate texts exceeding Azure token limit (~8191 tokens ≈ 30k chars)
        MAX_CHARS = 30000
        truncated_texts = [t[:MAX_CHARS] if len(t) > MAX_CHARS else t for t in texts]

        # Batch process in chunks of 2048 (Azure OpenAI API limit per request)
        all_embeddings = []
        batch_size = 2048
        
        for i in range(0, len(truncated_texts), batch_size):
            batch = truncated_texts[i:i + batch_size]
            try:
                response = await self.client.embeddings.create(
                    model=self.model,
                    input=batch,
                )
                all_embeddings.extend([e.embedding for e in response.data])
            except BadRequestError as e:
                # Don't retry on 400 — the model is likely not deployed or input is invalid
                raise ValueError(
                    f"Embedding failed (Azure 400): model '{self.model}' may not be deployed "
                    f"on endpoint '{self.endpoint}'. Verify that this embedding model is "
                    f"deployed in your Azure OpenAI resource. Original error: {e}"
                ) from e
        
        return all_embeddings
    
    async def embed_query(self, text: str) -> List[float]:
        """Generate embedding for a single query."""
        embeddings = await self.embed_texts([text])
        return embeddings[0]


class GoogleEmbeddingProvider(EmbeddingProvider):
    """Google Gemini embedding provider — uses REST API (httpx) to avoid gRPC SSL issues."""

    _EMBED_URL = "https://generativelanguage.googleapis.com/v1beta/{model}:embedContent"

    def __init__(self, api_key: str = None, model: str = None):
        # Use provided config or fall back to settings
        config = get_embedding_config()
        self.api_key = api_key or config["google_api_key"]
        self.model = model or config["google_model"] or "models/gemini-embedding-001"
        # Ensure model has 'models/' prefix for the REST API URL
        if self.model and not self.model.startswith("models/"):
            self.model = f"models/{self.model}"

    async def _embed_one(self, client, text: str, task_type: str) -> List[float]:
        """Call Google Gemini embedding REST endpoint for a single text."""
        url = self._EMBED_URL.format(model=self.model)
        payload = {
            "model": self.model,
            "content": {"parts": [{"text": text}]},
            "taskType": task_type,
        }
        resp = await client.post(url, json=payload, params={"key": self.api_key})
        resp.raise_for_status()
        data = resp.json()
        return data["embedding"]["values"]

    _BATCH_EMBED_URL = "https://generativelanguage.googleapis.com/v1beta/{model}:batchEmbedContents"

    @retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=1, min=2, max=10))
    async def embed_texts(self, texts: List[str]) -> List[List[float]]:
        """Generate embeddings using Google Gemini batch REST API (up to 100 per call)."""
        import httpx

        BATCH_SIZE = 100  # Google API limit per batchEmbedContents call

        async with httpx.AsyncClient(timeout=120.0) as client:
            all_embeddings = []
            for i in range(0, len(texts), BATCH_SIZE):
                batch = texts[i:i + BATCH_SIZE]
                embeddings = await self._embed_batch(client, batch, "RETRIEVAL_DOCUMENT")
                all_embeddings.extend(embeddings)
        return all_embeddings

    async def _embed_batch(self, client, texts: List[str], task_type: str) -> List[List[float]]:
        """Call Google Gemini batchEmbedContents for multiple texts at once."""
        url = self._BATCH_EMBED_URL.format(model=self.model)
        requests_payload = [
            {
                "model": self.model,
                "content": {"parts": [{"text": text}]},
                "taskType": task_type,
            }
            for text in texts
        ]
        resp = await client.post(
            url,
            json={"requests": requests_payload},
            params={"key": self.api_key},
        )
        resp.raise_for_status()
        data = resp.json()
        return [item["values"] for item in data["embeddings"]]

    async def embed_query(self, text: str) -> List[float]:
        """Generate embedding for a single query using REST API."""
        import httpx

        async with httpx.AsyncClient(timeout=60.0) as client:
            return await self._embed_one(client, text, "RETRIEVAL_QUERY")


class OllamaEmbeddingProvider(EmbeddingProvider):
    """Ollama local embedding provider."""
    
    def __init__(self, host: str = None, model: str = None):
        # Use provided config or fall back to settings
        config = get_embedding_config()
        self.host = host or config["ollama_host"]
        self.model = model or config["ollama_model"]
    
    @retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=1, min=2, max=10))
    async def embed_texts(self, texts: List[str]) -> List[List[float]]:
        """Generate embeddings using Ollama."""
        import httpx
        
        # SSL verification control for corporate proxies
        verify_ssl = os.environ.get("KB_SSL_VERIFY", "true").lower() in ("true", "1", "yes")
        
        all_embeddings = []
        async with httpx.AsyncClient(timeout=60.0, verify=verify_ssl) as client:
            for text in texts:
                response = await client.post(
                    f"{self.host}/api/embeddings",
                    json={"model": self.model, "prompt": text},
                )
                response.raise_for_status()
                data = response.json()
                all_embeddings.append(data["embedding"])
        
        return all_embeddings
    
    async def embed_query(self, text: str) -> List[float]:
        """Generate embedding for a single query."""
        embeddings = await self.embed_texts([text])
        return embeddings[0]


class EmbeddingService:
    """
    Multi-provider embedding service.
    
    Automatically selects provider based on configuration.
    Supports per-request configuration via integration settings.
    """
    
    _default_provider: Optional[EmbeddingProvider] = None
    _default_provider_name: Optional[str] = None
    
    def __init__(self):
        # Default provider is created lazily in _get_active_provider
        # to allow DB config to be loaded first
        pass
    
    def _create_provider(self, provider_name: str, **kwargs) -> EmbeddingProvider:
        """Create embedding provider based on configuration."""
        provider_name = provider_name.lower()
        
        if provider_name == "azure":
            return AzureEmbeddingProvider(**kwargs)
        elif provider_name == "google":
            return GoogleEmbeddingProvider(**kwargs)
        elif provider_name == "ollama":
            return OllamaEmbeddingProvider(**kwargs)
        else:
            # Default to Google (most reliable)
            print(f"Unknown embedding provider '{provider_name}', defaulting to Google")
            return GoogleEmbeddingProvider(**kwargs)
    
    def _get_active_provider(self) -> EmbeddingProvider:
        """Get the active provider (contextvar override or DB-configured default)."""
        override_provider = _ctx_override_provider.get()
        
        if override_provider:
            # Cache the override provider on the contextvar to avoid recreating
            # it on every embed_texts() call within the same request.
            cached = _ctx_cached_provider.get()
            cached_name = _ctx_cached_provider_name.get()
            if cached and cached_name == override_provider.lower():
                return cached
            
            config = get_embedding_config()
            provider_name = override_provider.lower()
            
            if provider_name == "azure":
                provider = AzureEmbeddingProvider(
                    endpoint=config.get("azure_endpoint"),
                    api_key=config.get("azure_api_key"),
                    model=config.get("azure_model"),
                )
            elif provider_name == "google":
                provider = GoogleEmbeddingProvider(
                    api_key=config.get("google_api_key"),
                    model=config.get("google_model"),
                )
            elif provider_name == "ollama":
                provider = OllamaEmbeddingProvider(
                    host=config.get("ollama_host"),
                    model=config.get("ollama_model"),
                )
            else:
                provider = self._create_provider(provider_name)
            
            _ctx_cached_provider.set(provider)
            _ctx_cached_provider_name.set(provider_name)
            return provider
        
        # Lazy-init default provider using DB-aware config
        config = get_embedding_config()
        current_provider = config["provider"].lower()
        if (EmbeddingService._default_provider is None 
                or EmbeddingService._default_provider_name != current_provider):
            EmbeddingService._default_provider_name = current_provider
            EmbeddingService._default_provider = self._create_provider(current_provider)
        
        return EmbeddingService._default_provider
    
    @property
    def provider_name(self) -> str:
        """Get the name of the current embedding provider."""
        return get_active_provider()
    
    @property
    def embedding_dimension(self) -> int:
        """Get embedding dimension based on provider and model."""
        provider = self.provider_name
        config = get_embedding_config()
        
        if provider == "google":
            return 3072  # Google Gemini embedding-2 (supports 128-3072, using max)
        elif provider == "azure":
            # text-embedding-ada-002: 1536, text-embedding-3-small: 1536, text-embedding-3-large: 3072
            model = (config.get("azure_model") or "").lower()
            if "3-large" in model:
                return 3072
            return 1536
        elif provider == "ollama":
            # nomic-embed-text: 768
            return 768
        return 1536  # Default
    
    async def embed_texts(self, texts: List[str]) -> List[List[float]]:
        """Generate embeddings for multiple texts, normalized to the storage dimension."""
        provider = self._get_active_provider()
        vectors = await provider.embed_texts(texts)
        return [fit_embedding_dim(v) for v in vectors]

    async def embed_query(self, text: str) -> List[float]:
        """Generate embedding for a single query, normalized to the storage dimension."""
        provider = self._get_active_provider()
        return fit_embedding_dim(await provider.embed_query(text))
    
    @staticmethod
    def content_hash(text: str) -> str:
        """Generate SHA-256 hash of content for deduplication."""
        return hashlib.sha256(text.encode("utf-8")).hexdigest()


# Default service instance
_embedding_service: Optional[EmbeddingService] = None


def get_embedding_service() -> EmbeddingService:
    """Get embedding service instance."""
    global _embedding_service
    if _embedding_service is None:
        _embedding_service = EmbeddingService()
    return _embedding_service
