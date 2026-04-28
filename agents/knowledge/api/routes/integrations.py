"""
ZenseAI.QI Knowledge Service - LLM Integration Configuration API

CRUD endpoints for managing LLM provider configurations in PostgreSQL.
Frontend Integrations page saves/loads from here instead of localStorage only.
"""

import uuid
import ssl
import os
import logging
from datetime import datetime
from typing import List, Optional, Dict, Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select, delete
from sqlalchemy.ext.asyncio import AsyncSession

from db.database import get_db
from db.models import LLMConfiguration
from core.embeddings import invalidate_db_config_cache

logger = logging.getLogger(__name__)


router = APIRouter(prefix="/integrations", tags=["Integrations"])


# ── Pydantic Schemas ───────────────────────────────────────────────

class LLMConfigCreate(BaseModel):
    """Create/update an LLM provider configuration."""
    provider_id: str = Field(..., description="Provider ID (e.g. 'azure-ai-foundry', 'google-gemini')")
    provider_name: str = Field(..., description="Display name")
    api_key: str = Field(..., description="API key")
    endpoint: Optional[str] = Field(None, description="Endpoint URL (for Azure)")
    default_model: Optional[str] = Field(None, description="Default model name")
    available_models: List[str] = Field(default_factory=list, description="List of available models")
    extra_config: Dict[str, Any] = Field(default_factory=dict, description="Additional config")
    is_default: bool = Field(False, description="Whether this is the default/primary provider")


class LLMConfigResponse(BaseModel):
    """LLM provider configuration response."""
    id: str
    provider_id: str
    provider_name: str
    api_key_masked: str  # Masked for display
    api_key: str  # Full key (needed by agents)
    endpoint: Optional[str] = None
    default_model: Optional[str] = None
    available_models: List[str] = []
    extra_config: Dict[str, Any] = {}
    is_default: bool = False
    created_at: str
    updated_at: str


class LLMConfigListResponse(BaseModel):
    """Response for listing all LLM configurations."""
    providers: List[LLMConfigResponse]
    total: int


# ── Helper ─────────────────────────────────────────────────────────

def _mask_key(key: str) -> str:
    """Mask API key for display (show first 4 and last 4 chars)."""
    if len(key) <= 12:
        return key[:3] + "..." + key[-3:] if len(key) > 6 else "***"
    return key[:4] + "..." + key[-4:]


def _model_to_response(config: LLMConfiguration) -> LLMConfigResponse:
    return LLMConfigResponse(
        id=str(config.id),
        provider_id=config.provider_id,
        provider_name=config.provider_name,
        api_key_masked=_mask_key(config.api_key),
        api_key=config.api_key,
        endpoint=config.endpoint,
        default_model=config.default_model,
        available_models=config.available_models or [],
        extra_config=config.extra_config or {},
        is_default=config.is_default,
        created_at=config.created_at.isoformat() if config.created_at else "",
        updated_at=config.updated_at.isoformat() if config.updated_at else "",
    )


# ── Endpoints ──────────────────────────────────────────────────────

@router.get("/llm", response_model=LLMConfigListResponse)
async def list_llm_configs(db: AsyncSession = Depends(get_db)):
    """List all configured LLM providers."""
    result = await db.execute(
        select(LLMConfiguration).order_by(LLMConfiguration.created_at)
    )
    configs = result.scalars().all()
    return LLMConfigListResponse(
        providers=[_model_to_response(c) for c in configs],
        total=len(configs),
    )


@router.get("/llm/{provider_id}", response_model=LLMConfigResponse)
async def get_llm_config(provider_id: str, db: AsyncSession = Depends(get_db)):
    """Get a specific LLM provider configuration."""
    result = await db.execute(
        select(LLMConfiguration).where(LLMConfiguration.provider_id == provider_id)
    )
    config = result.scalar_one_or_none()
    if not config:
        raise HTTPException(status_code=404, detail=f"Provider '{provider_id}' not configured")
    return _model_to_response(config)


@router.put("/llm/{provider_id}", response_model=LLMConfigResponse)
async def upsert_llm_config(
    provider_id: str,
    body: LLMConfigCreate,
    db: AsyncSession = Depends(get_db),
):
    """Create or update an LLM provider configuration (upsert)."""
    result = await db.execute(
        select(LLMConfiguration).where(LLMConfiguration.provider_id == provider_id)
    )
    config = result.scalar_one_or_none()

    if config:
        # Update existing
        config.provider_name = body.provider_name
        config.api_key = body.api_key
        config.endpoint = body.endpoint
        config.default_model = body.default_model
        config.available_models = body.available_models
        config.extra_config = body.extra_config
        config.is_default = body.is_default
        config.updated_at = datetime.utcnow()
    else:
        # Create new
        config = LLMConfiguration(
            provider_id=provider_id,
            provider_name=body.provider_name,
            api_key=body.api_key,
            endpoint=body.endpoint,
            default_model=body.default_model,
            available_models=body.available_models,
            extra_config=body.extra_config,
            is_default=body.is_default,
        )
        db.add(config)

    await db.flush()
    await db.refresh(config)
    invalidate_db_config_cache()
    return _model_to_response(config)


@router.delete("/llm/{provider_id}")
async def delete_llm_config(provider_id: str, db: AsyncSession = Depends(get_db)):
    """Delete an LLM provider configuration."""
    result = await db.execute(
        select(LLMConfiguration).where(LLMConfiguration.provider_id == provider_id)
    )
    config = result.scalar_one_or_none()
    if not config:
        raise HTTPException(status_code=404, detail=f"Provider '{provider_id}' not configured")

    await db.delete(config)
    invalidate_db_config_cache()
    return {"success": True, "deleted": provider_id}


@router.post("/llm/sync", response_model=LLMConfigListResponse)
async def sync_llm_configs(
    body: List[LLMConfigCreate],
    db: AsyncSession = Depends(get_db),
):
    """
    Bulk sync LLM configurations from the frontend Integrations page.
    Replaces all existing configs with the provided list.
    Called when user saves settings on the Integrations page.
    """
    # Delete all existing configs
    await db.execute(delete(LLMConfiguration))

    # Insert new configs
    configs = []
    for item in body:
        config = LLMConfiguration(
            provider_id=item.provider_id,
            provider_name=item.provider_name,
            api_key=item.api_key,
            endpoint=item.endpoint,
            default_model=item.default_model,
            available_models=item.available_models,
            extra_config=item.extra_config,
            is_default=item.is_default,
        )
        db.add(config)
        configs.append(config)

    await db.flush()
    for c in configs:
        await db.refresh(c)

    invalidate_db_config_cache()
    return LLMConfigListResponse(
        providers=[_model_to_response(c) for c in configs],
        total=len(configs),
    )


# ── Azure AI Foundry — Model Discovery ─────────────────────────────

class AzureDeployedModel(BaseModel):
    """A model deployed in Azure AI Foundry / Azure OpenAI."""
    id: str = Field(..., description="Deployment name or model ID")
    model: str = Field(..., description="Underlying model name (e.g. gpt-4o)")
    model_type: str = Field("chat-completion", description="chat-completion or embeddings")
    provider: str = Field("", description="Model provider (e.g. OpenAI, Meta, Anthropic)")


class AzureDiscoverRequest(BaseModel):
    """Request to discover deployed models from an Azure AI Foundry endpoint."""
    endpoint: str = Field(..., description="Azure AI Foundry base URL")
    api_key: str = Field(..., description="Azure API key")


class AzureDiscoverResponse(BaseModel):
    """Response with discovered models."""
    models: List[AzureDeployedModel]
    endpoint_type: str = Field("", description="Detected endpoint type: foundry | openai | unknown")
    total: int


@router.post("/azure/discover-models", response_model=AzureDiscoverResponse)
async def discover_azure_models(body: AzureDiscoverRequest):
    """
    Discover deployed models from an Azure AI Foundry or Azure OpenAI endpoint.

    Normalises the user-supplied endpoint (strips trailing /openai/v1, /openai,
    etc.) and probes multiple Azure REST APIs:
      1. GET {base}/openai/models           — Azure OpenAI models list
      2. GET {base}/openai/v1/models        — OpenAI-compat models list
      3. GET {base}/openai/deployments      — Azure OpenAI deployments
      4. GET {base}/models                  — AI Foundry serverless / MaaS
      5. GET {base}/models/info             — Single-model Foundry endpoints

    Acts as a CORS proxy so the browser can discover models.
    """
    raw_endpoint = body.endpoint.rstrip("/")
    api_key = body.api_key
    models: list[AzureDeployedModel] = []
    seen_ids: set[str] = set()
    endpoint_type = "unknown"

    # Normalise: strip common path suffixes so we always have the bare resource URL
    import re
    base = re.sub(r"/openai(/v\d+)?/?$", "", raw_endpoint, flags=re.IGNORECASE)
    base = base.rstrip("/")

    logger.info(f"Azure discover: raw={raw_endpoint}  base={base}")

    # Allow skipping SSL verification for corporate proxies
    verify_ssl = os.getenv("AZURE_SSL_VERIFY", "true").lower() != "false"

    async with httpx.AsyncClient(
        timeout=30.0,
        verify=verify_ssl,
        headers={"api-key": api_key},
    ) as client:

        # Helper to parse model list responses
        def _parse_openai_models(data: dict) -> list[AzureDeployedModel]:
            """Parse OpenAI-style /models or /deployments response."""
            parsed: list[AzureDeployedModel] = []
            items = data.get("data") or data.get("value") or []
            for d in items:
                dep_id = d.get("id") or d.get("name") or ""
                model_name = d.get("model") or dep_id
                # Detect model type from capabilities or id
                capabilities = d.get("capabilities") or d.get("properties", {}).get("capabilities", {})
                is_embedding = (
                    "embed" in (model_name or "").lower()
                    or "embed" in dep_id.lower()
                    or capabilities.get("embeddings") is True
                )
                if dep_id and dep_id not in seen_ids:
                    seen_ids.add(dep_id)
                    parsed.append(AzureDeployedModel(
                        id=dep_id,
                        model=model_name,
                        model_type="embeddings" if is_embedding else "chat-completion",
                        provider=_infer_provider(model_name),
                    ))
            return parsed

        # ── 1. Try /openai/deployments FIRST (returns only deployed) ──
        for api_version in ["2024-10-01-preview", "2024-06-01", "2023-05-15"]:
            try:
                resp = await client.get(
                    f"{base}/openai/deployments",
                    params={"api-version": api_version},
                )
                logger.debug(f"GET {base}/openai/deployments?v={api_version} → {resp.status_code}")
                if resp.status_code == 200:
                    parsed = _parse_openai_models(resp.json())
                    if parsed:
                        models.extend(parsed)
                        endpoint_type = "openai"
                        break
            except Exception as e:
                logger.debug(f"/openai/deployments v={api_version}: {e}")
                continue

        # ── 2. Try /openai/models (fallback — may include non-deployed) 
        if not models:
            for api_version in ["2024-10-01-preview", "2024-06-01", "2023-05-15"]:
                try:
                    resp = await client.get(
                        f"{base}/openai/models",
                        params={"api-version": api_version},
                    )
                    logger.debug(f"GET {base}/openai/models?v={api_version} → {resp.status_code}")
                    if resp.status_code == 200:
                        parsed = _parse_openai_models(resp.json())
                        if parsed:
                            models.extend(parsed)
                            endpoint_type = "openai"
                            break
                except Exception as e:
                    logger.debug(f"/openai/models v{api_version}: {e}")
                    continue

        # ── 3. Try /openai/v1/models  (OpenAI-compat) ─────────────────
        if not models:
            try:
                resp = await client.get(f"{base}/openai/v1/models")
                logger.debug(f"GET {base}/openai/v1/models → {resp.status_code}")
                if resp.status_code == 200:
                    parsed = _parse_openai_models(resp.json())
                    if parsed:
                        models.extend(parsed)
                        endpoint_type = "openai"
            except Exception as e:
                logger.debug(f"/openai/v1/models: {e}")

        # ── 4. Try /models  (AI Foundry serverless / MaaS) ────────────
        if not models:
            try:
                resp = await client.get(
                    f"{base}/models",
                    params={"api-version": "2024-10-01-preview"},
                )
                logger.debug(f"GET {base}/models → {resp.status_code}")
                if resp.status_code == 200:
                    data = resp.json()
                    items = data.get("data") or data.get("value") or (
                        [data] if data.get("model_name") else []
                    )
                    for m in items:
                        model_name = m.get("model_name") or m.get("id") or m.get("name") or ""
                        model_type = m.get("model_type") or "chat-completion"
                        provider_name = m.get("model_provider_name") or ""
                        if model_name and model_name not in seen_ids:
                            seen_ids.add(model_name)
                            models.append(AzureDeployedModel(
                                id=model_name,
                                model=model_name,
                                model_type=model_type,
                                provider=provider_name or _infer_provider(model_name),
                            ))
                    if models:
                        endpoint_type = "foundry"
            except Exception as e:
                logger.debug(f"/models: {e}")

        # ── 5. Try /models/info for single-model endpoints ─────────────
        if not models:
            try:
                resp = await client.get(
                    f"{base}/models/info",
                    params={"api-version": "2024-05-01-preview"},
                )
                logger.debug(f"GET {base}/models/info → {resp.status_code}")
                if resp.status_code == 200:
                    data = resp.json()
                    model_name = data.get("model_name") or ""
                    if model_name:
                        models.append(AzureDeployedModel(
                            id=model_name,
                            model=model_name,
                            model_type=data.get("model_type", "chat-completion"),
                            provider=data.get("model_provider_name", _infer_provider(model_name)),
                        ))
                        endpoint_type = "foundry"
            except Exception as e:
                logger.debug(f"/models/info: {e}")

    # ── 6. Probe Anthropic Claude models via /anthropic/v1/messages ─────
    # Claude models use a different path & auth header on the same base URL
    CLAUDE_CANDIDATES = [
        "claude-opus-4-6", "claude-sonnet-4-6", "claude-sonnet-4-5", "claude-haiku-4-5",
    ]
    claude_to_probe = [c for c in CLAUDE_CANDIDATES if c not in seen_ids]
    if claude_to_probe:
        import asyncio as _aio

        async def _probe_claude(cid: str) -> Optional[AzureDeployedModel]:
            try:
                async with httpx.AsyncClient(
                    timeout=10.0,
                    verify=verify_ssl,
                ) as c2:
                    resp = await c2.post(
                        f"{base}/anthropic/v1/messages",
                        headers={
                            "Authorization": f"Bearer {api_key}",
                            "Content-Type": "application/json",
                        },
                        json={
                            "model": cid,
                            "max_tokens": 1,
                            "messages": [{"role": "user", "content": "hi"}],
                        },
                    )
                    logger.debug(f"Claude probe {cid} → {resp.status_code}")
                    if resp.status_code != 404:
                        return AzureDeployedModel(
                            id=cid, model=cid, model_type="chat-completion", provider="Anthropic",
                        )
            except Exception as e:
                logger.debug(f"Claude probe {cid}: {e}")
            return None

        claude_results = await _aio.gather(*[_probe_claude(c) for c in claude_to_probe])
        for cr in claude_results:
            if cr and cr.id not in seen_ids:
                seen_ids.add(cr.id)
                models.append(cr)

    if not models:
        raise HTTPException(
            status_code=404,
            detail="No deployed models found. Verify the endpoint URL and API key are correct, "
                   "and that models are deployed in the Azure AI Foundry resource."
        )

    return AzureDiscoverResponse(
        models=models,
        endpoint_type=endpoint_type,
        total=len(models),
    )


class AzureValidateRequest(BaseModel):
    """Request to validate which model IDs are actually deployed."""
    endpoint: str = Field(..., description="Azure endpoint URL")
    api_key: str = Field(..., description="Azure API key")
    model_ids: List[str] = Field(..., description="Model IDs to check")


class AzureValidateResponse(BaseModel):
    """Response with validated (deployed) model IDs."""
    deployed: List[str]
    not_deployed: List[str]


@router.post("/azure/validate-deployments", response_model=AzureValidateResponse)
async def validate_azure_deployments(body: AzureValidateRequest):
    """
    Validate which model IDs are actually deployed on an Azure resource.

    Routes probes by model family:
      - Claude models  → POST {base}/anthropic/v1/messages  (Authorization: Bearer)
      - GPT/other      → POST {base}/openai/deployments/{id}/chat/completions  (api-key header)

    Returns 404 → not deployed, anything else → deployed.
    Runs probes concurrently for speed.
    """
    import asyncio
    import re

    raw_endpoint = body.endpoint.rstrip("/")
    base = re.sub(r"/openai(/v\d+)?/?$", "", raw_endpoint, flags=re.IGNORECASE).rstrip("/")

    verify_ssl = os.getenv("AZURE_SSL_VERIFY", "true").lower() != "false"
    deployed: list[str] = []
    not_deployed: list[str] = []

    def _is_claude(model_id: str) -> bool:
        return "claude" in model_id.lower()

    async with httpx.AsyncClient(
        timeout=15.0,
        verify=verify_ssl,
    ) as client:

        sem = asyncio.Semaphore(10)  # max 10 concurrent probes

        async def probe(model_id: str) -> tuple[str, bool]:
            async with sem:
                try:
                    if _is_claude(model_id):
                        # Claude models: /anthropic/v1/messages with Bearer auth
                        resp = await client.post(
                            f"{base}/anthropic/v1/messages",
                            headers={
                                "Authorization": f"Bearer {body.api_key}",
                                "Content-Type": "application/json",
                            },
                            json={
                                "model": model_id,
                                "max_tokens": 1,
                                "messages": [{"role": "user", "content": "hi"}],
                            },
                        )
                        # 200 or 400 (bad request but model exists) = deployed, 404 = not
                        is_deployed = resp.status_code != 404
                    else:
                        # GPT / other models: /openai/deployments/{id}/chat/completions
                        resp = await client.post(
                            f"{base}/openai/deployments/{model_id}/chat/completions",
                            headers={"api-key": body.api_key},
                            params={"api-version": "2024-10-01-preview"},
                            json={"messages": []},
                        )
                        is_deployed = resp.status_code != 404

                    logger.debug(f"Probe {model_id} → {resp.status_code} ({'deployed' if is_deployed else 'NOT deployed'})")
                    return (model_id, is_deployed)
                except Exception as e:
                    logger.debug(f"Probe {model_id} error: {e}")
                    return (model_id, True)  # benefit of doubt

        results = await asyncio.gather(*[probe(mid) for mid in body.model_ids])
        for mid, is_dep in results:
            if is_dep:
                deployed.append(mid)
            else:
                not_deployed.append(mid)

    return AzureValidateResponse(deployed=deployed, not_deployed=not_deployed)


def _infer_provider(model_name: str) -> str:
    """Infer the model provider from the model name."""
    name = model_name.lower()
    if any(x in name for x in ["gpt", "o1", "o3", "dall-e", "whisper", "tts"]):
        return "OpenAI"
    if "claude" in name:
        return "Anthropic"
    if "llama" in name:
        return "Meta"
    if "mistral" in name or "codestral" in name or "ministral" in name:
        return "Mistral"
    if "grok" in name:
        return "xAI"
    if "deepseek" in name:
        return "DeepSeek"
    if "command" in name or "cohere" in name:
        return "Cohere"
    if "phi" in name:
        return "Microsoft"
    if "embed" in name:
        return "Embeddings"
    return ""
