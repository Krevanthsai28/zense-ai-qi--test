"""
ZenseAI.QI Knowledge Service - LLM Integration Configuration API

CRUD endpoints for managing LLM provider configurations in PostgreSQL.
Frontend Integrations page saves/loads from here instead of localStorage only.
"""

import uuid
import ssl
import os
import json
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

    # Detect AI Foundry (services.ai.azure.com) vs Azure OpenAI (openai.azure.com)
    is_foundry_domain = "services.ai.azure.com" in base.lower() or "cognitiveservices.azure.com" in base.lower()

    # Allow skipping SSL verification for corporate proxies
    verify_ssl = os.getenv("AZURE_SSL_VERIFY", "true").lower() != "false"

    async with httpx.AsyncClient(
        timeout=30.0,
        verify=verify_ssl,
        headers={"api-key": api_key},
    ) as client:

        # Helper to parse model list responses
        def _parse_openai_models(data: dict, deployed_only: bool = False) -> list[AzureDeployedModel]:
            """Parse OpenAI-style /models or /deployments response.
            
            When deployed_only=True (used for /openai/models fallback), only
            include models that have deployment metadata — filters out catalog-
            only entries that aren't actually deployed on this resource.
            """
            parsed: list[AzureDeployedModel] = []
            items = data.get("data") or data.get("value") or []
            for d in items:
                dep_id = d.get("id") or d.get("name") or ""
                model_name = d.get("model") or dep_id

                # When filtering for deployed models only, check for deployment
                # indicators.  Azure /openai/models returns catalog models with
                # status "succeeded" and a created_at timestamp when deployed.
                # Catalog-only models often lack these or have lifecycle_stage.
                if deployed_only:
                    status = d.get("status", "").lower()
                    # Models with lifecycle_stage but no "succeeded" status are catalog entries
                    has_lifecycle = "lifecycle_stage" in d
                    has_deployment_status = status in ("succeeded", "running", "updating")
                    # created_at > 0 is a strong signal of an actual deployment
                    created = d.get("created_at") or d.get("created") or 0
                    if has_lifecycle and not has_deployment_status and not created:
                        logger.debug(f"Skipping catalog-only model: {dep_id}")
                        continue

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
                        raw_data = resp.json()
                        items = raw_data.get("data") or raw_data.get("value") or []
                        logger.info(f"/openai/models returned {len(items)} entries")
                        # On openai.azure.com, >50 entries = full Azure catalog (not deployments)
                        # On services.ai.azure.com (Foundry), /openai/models returns actual deployments
                        if len(items) > 50 and not is_foundry_domain:
                            logger.info(f"Skipping /openai/models: {len(items)} entries looks like full catalog, not deployments")
                            break
                        if items:
                            logger.info(f"Sample model entry: {json.dumps(items[0], default=str)[:300]}")
                        parsed = _parse_openai_models(raw_data, deployed_only=True)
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
                    raw_data = resp.json()
                    items = raw_data.get("data") or raw_data.get("value") or []
                    if len(items) > 50 and not is_foundry_domain:
                        logger.info(f"Skipping /openai/v1/models: {len(items)} entries looks like full catalog")
                    else:
                        parsed = _parse_openai_models(raw_data)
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
                    if len(items) > 50 and not is_foundry_domain:
                        logger.info(f"Skipping /models: {len(items)} entries looks like full catalog")
                        items = []  # clear so nothing gets added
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
                            "x-api-key": api_key,
                            "anthropic-version": "2023-06-01",
                            "Content-Type": "application/json",
                        },
                        json={
                            "model": cid,
                            "max_tokens": 1,
                            "messages": [{"role": "user", "content": "hi"}],
                        },
                    )
                    logger.info(f"Claude probe {cid} → {resp.status_code}")
                    # 200 = works, 429 = rate limited (exists), 400 = bad request (exists)
                    if resp.status_code in (200, 400, 429):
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

    # ── 7. Probe common GPT/OpenAI deployments ────────────────────────
    # When catalog was skipped, we also need to probe GPT deployments
    GPT_CANDIDATES = [
        "gpt-5.4", "gpt-5.4-1", "gpt-5.4-mini", "gpt-5.4-mini-1",
        "gpt-5.4-pro", "gpt-5.4-nano",
        "gpt-4o", "gpt-4o-1", "gpt-4o-mini", "gpt-4o-mini-1",
        "gpt-4-turbo", "gpt-4", "gpt-35-turbo",
        "o4-mini", "o3", "o3-mini", "o1", "o1-mini", "o1-preview",
    ]
    EMBEDDING_CANDIDATES = [
        "text-embedding-3-small", "text-embedding-3-large", "text-embedding-ada-002",
    ]
    OTHER_CANDIDATES = [
        "deepseek-r1", "deepseek-v3",
        "Llama-3.3-70B-Instruct", "Llama-3.1-70B-Instruct",
        "Mistral-Large-2", "Mistral-Small-3.1",
    ]
    all_gpt_probes = [c for c in GPT_CANDIDATES + EMBEDDING_CANDIDATES + OTHER_CANDIDATES if c not in seen_ids]
    if all_gpt_probes:
        import asyncio as _aio2

        async def _probe_openai(dep_id: str) -> Optional[AzureDeployedModel]:
            try:
                async with httpx.AsyncClient(timeout=8.0, verify=verify_ssl) as c3:
                    # Lightweight GET to check if deployment exists
                    resp = await c3.get(
                        f"{base}/openai/deployments/{dep_id}",
                        headers={"api-key": api_key},
                        params={"api-version": "2024-10-01-preview"},
                    )
                    logger.info(f"GPT probe GET {dep_id} → {resp.status_code}")
                    if resp.status_code == 200:
                        is_embed = "embed" in dep_id.lower()
                        return AzureDeployedModel(
                            id=dep_id, model=dep_id,
                            model_type="embeddings" if is_embed else "chat-completion",
                            provider=_infer_provider(dep_id),
                        )
                    # Only fall back to POST if GET returned 405 (method not allowed)
                    # — meaning the endpoint exists but doesn't support GET
                    if resp.status_code == 405:
                        is_embed = "embed" in dep_id.lower()
                        if is_embed:
                            resp2 = await c3.post(
                                f"{base}/openai/deployments/{dep_id}/embeddings",
                                headers={"api-key": api_key, "Content-Type": "application/json"},
                                params={"api-version": "2024-10-01-preview"},
                                json={"input": "test"},
                            )
                        else:
                            resp2 = await c3.post(
                                f"{base}/openai/deployments/{dep_id}/chat/completions",
                                headers={"api-key": api_key, "Content-Type": "application/json"},
                                params={"api-version": "2024-10-01-preview"},
                                json={"messages": [{"role": "user", "content": "hi"}], "max_tokens": 1},
                            )
                        logger.debug(f"GPT probe POST {dep_id} → {resp2.status_code}")
                        # Only 200 or 400 (bad request but endpoint exists) = deployed
                        # 404 = not deployed, anything else = skip
                        if resp2.status_code in (200, 400, 429):
                            return AzureDeployedModel(
                                id=dep_id, model=dep_id,
                                model_type="embeddings" if is_embed else "chat-completion",
                                provider=_infer_provider(dep_id),
                            )
            except Exception as e:
                logger.debug(f"GPT probe {dep_id}: {e}")
            return None

        gpt_results = await _aio2.gather(*[_probe_openai(d) for d in all_gpt_probes])
        for gr in gpt_results:
            if gr and gr.id not in seen_ids:
                seen_ids.add(gr.id)
                models.append(gr)

    logger.info(f"Discovery complete: {len(models)} model(s) found, endpoint_type={endpoint_type}, base={base}")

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
                        # Claude models: /anthropic/v1/messages with x-api-key auth
                        resp = await client.post(
                            f"{base}/anthropic/v1/messages",
                            headers={
                                "x-api-key": body.api_key,
                                "anthropic-version": "2023-06-01",
                                "Content-Type": "application/json",
                            },
                            json={
                                "model": model_id,
                                "max_tokens": 1,
                                "messages": [{"role": "user", "content": "hi"}],
                            },
                        )
                        # Only 404 = truly not deployed
                        is_deployed = resp.status_code != 404
                    else:
                        # POST chat/completions — works on both openai.azure.com
                        # and services.ai.azure.com (Foundry)
                        resp = await client.post(
                            f"{base}/openai/deployments/{model_id}/chat/completions",
                            headers={"api-key": body.api_key},
                            params={"api-version": "2024-10-01-preview"},
                            json={"messages": [{"role": "user", "content": "hi"}], "max_tokens": 1},
                        )
                        # 200/400/429 = deployed (400 = bad request but model exists,
                        # 429 = rate limited = definitely exists)
                        # 404 = not deployed
                        is_deployed = resp.status_code in (200, 400, 429)

                    logger.info(f"Probe {model_id} → {resp.status_code} ({'deployed' if is_deployed else 'NOT deployed'})")
                    return (model_id, is_deployed)
                except Exception as e:
                    logger.debug(f"Probe {model_id} error: {e}")
                    return (model_id, True)  # connection error = benefit of doubt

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


# ─── Google Gemini — List Models ──────────────────────────────────────────────

class GeminiListRequest(BaseModel):
    api_key: str

class GeminiModel(BaseModel):
    id: str
    display_name: str
    description: str = ""
    input_token_limit: int = 0
    output_token_limit: int = 0

class GeminiListResponse(BaseModel):
    models: list[GeminiModel]
    total: int

@router.post("/google/list-models", response_model=GeminiListResponse)
async def list_gemini_models(body: GeminiListRequest):
    """Fetch available Gemini models from the Google AI API."""
    url = f"https://generativelanguage.googleapis.com/v1beta/models?key={body.api_key}"
    ssl_ctx = ssl.create_default_context()
    try:
        async with httpx.AsyncClient(verify=ssl_ctx, timeout=15) as client:
            resp = await client.get(url)
            if resp.status_code == 401 or resp.status_code == 403:
                raise HTTPException(status_code=401, detail="Invalid Google API key")
            if resp.status_code != 200:
                raise HTTPException(status_code=resp.status_code, detail=f"Google API error: {resp.text[:300]}")
            data = resp.json()
    except httpx.ConnectError as e:
        raise HTTPException(status_code=502, detail=f"Cannot reach Google API: {e}")

    # Filter to chat-capable Gemini models only (exclude imagen, veo, embedding-only, etc.)
    chat_models: list[GeminiModel] = []
    for m in data.get("models", []):
        name: str = m.get("name", "")  # e.g. "models/gemini-2.5-flash"
        model_id = name.removeprefix("models/")
        methods = m.get("supportedGenerationMethods", [])
        # Must support generateContent (chat) and be a gemini model
        if "generateContent" not in methods:
            continue
        if not model_id.startswith("gemini"):
            continue
        # Skip embedding, image, tts, live, robotics variants
        skip_keywords = ("embedding", "image", "tts", "live", "robotics", "aqa", "bisheng")
        if any(kw in model_id.lower() for kw in skip_keywords):
            continue
        # Skip deprecated models
        deprecated_keywords = ("deprecated", "1.0", "1.5-ent")
        if any(kw in model_id.lower() for kw in deprecated_keywords):
            continue
        chat_models.append(GeminiModel(
            id=model_id,
            display_name=m.get("displayName", model_id),
            description=m.get("description", "")[:200],
            input_token_limit=m.get("inputTokenLimit", 0),
            output_token_limit=m.get("outputTokenLimit", 0),
        ))

    # Sort: stable versions first, then by name
    def sort_key(m: GeminiModel):
        is_preview = "preview" in m.id.lower()
        is_exp = "exp" in m.id.lower()
        return (is_exp, is_preview, m.id)
    chat_models.sort(key=sort_key)

    logger.info(f"Google Gemini: found {len(chat_models)} chat-capable models")
    return GeminiListResponse(models=chat_models, total=len(chat_models))


# ── LLM Provider Health Validation ────────────────────────────────────────────

class LLMValidateRequest(BaseModel):
    """Request to validate an LLM provider connection."""
    provider_id: str = Field(..., description="Provider ID (openai, gemini, claude, azure-foundry, etc.)")
    model: str = Field(..., description="Model name to test")
    api_key: str = Field(..., description="API key")
    endpoint: Optional[str] = Field(None, description="Endpoint URL (for Azure)")


class LLMValidateResponse(BaseModel):
    """Result of LLM provider validation."""
    status: str = Field(..., description="'ok' or 'error'")
    message: str = Field(..., description="Human-readable status message")
    latency_ms: Optional[int] = Field(None, description="Round-trip latency in ms")


def _build_openai_body(model: str) -> dict:
    """Build minimal OpenAI-compatible request body for a probe."""
    return {
        "model": model,
        "messages": [{"role": "user", "content": "Say OK"}],
        "max_completion_tokens": 5,
        "stream": False,
    }


@router.post("/llm/validate", response_model=LLMValidateResponse)
async def validate_llm_provider(body: LLMValidateRequest):
    """
    Validate an LLM provider connection server-side.

    Strategy (no tokens consumed where possible):
      - OpenAI:        GET /v1/models/{model}  (free metadata check)
      - Gemini:        GET /v1beta/models/{model}?key=...  (free)
      - Claude:        GET /v1/models/{model}  (free, with API key)
      - Azure Foundry: GET /openai/deployments/{model} or POST probe
    Falls back to a minimal completion call only when a metadata endpoint
    is unavailable.
    """
    import time

    provider = body.provider_id
    model = body.model
    api_key = body.api_key
    endpoint = body.endpoint

    start = time.monotonic()

    try:
        async with httpx.AsyncClient(timeout=15.0, verify=False) as client:

            if provider == "openai":
                # Try free metadata check first
                resp = await client.get(
                    f"https://api.openai.com/v1/models/{model}",
                    headers={"Authorization": f"Bearer {api_key}"},
                )
                # If 404, the model may still work — fall back to a completion probe
                if resp.status_code == 404:
                    resp = await client.post(
                        "https://api.openai.com/v1/chat/completions",
                        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                        json=_build_openai_body(model),
                    )

            elif provider == "gemini":
                # Free metadata check — no tokens consumed
                resp = await client.get(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model}?key={api_key}",
                )

            elif provider == "claude":
                # Anthropic model metadata endpoint (free)
                resp = await client.get(
                    f"https://api.anthropic.com/v1/models/{model}",
                    headers={
                        "x-api-key": api_key,
                        "anthropic-version": "2023-06-01",
                    },
                )

            elif provider == "azure-foundry":
                if not endpoint:
                    return LLMValidateResponse(status="error", message="Azure endpoint not configured")
                base = endpoint.rstrip("/")
                is_claude = "claude" in model.lower()
                if is_claude:
                    # Azure Claude: lightweight POST with max_tokens=1
                    resp = await client.post(
                        f"{base}/anthropic/v1/messages",
                        headers={
                            "Authorization": f"Bearer {api_key}",
                            "x-api-key": api_key,
                            "anthropic-version": "2023-06-01",
                            "Content-Type": "application/json",
                        },
                        json={"model": model, "messages": [{"role": "user", "content": "Hi"}], "max_tokens": 1},
                    )
                else:
                    # Direct completion probe using correct Azure deployment URL.
                    # Use max_completion_tokens (required by GPT-5.x / o-series);
                    # older models ignore it gracefully.
                    resp = await client.post(
                        f"{base}/openai/deployments/{model}/chat/completions",
                        headers={"api-key": api_key, "Content-Type": "application/json"},
                        params={"api-version": "2024-08-01-preview"},
                        json={
                            "messages": [{"role": "user", "content": "Say OK"}],
                            "max_completion_tokens": 1,
                            "stream": False,
                        },
                    )

            else:
                return LLMValidateResponse(status="ok", message="Connected (unverified)")

        latency_ms = int((time.monotonic() - start) * 1000)

        if resp.status_code in (200, 201):
            return LLMValidateResponse(status="ok", message=f"Connected · {latency_ms}ms", latency_ms=latency_ms)

        # Parse error body
        try:
            err = resp.json()
        except Exception:
            err = {}
        detail = (
            err.get("error", {}).get("message")
            or err.get("detail")
            or err.get("message")
            or f"HTTP {resp.status_code}"
        )
        short = str(detail)[:120]

        if resp.status_code in (401, 403):
            return LLMValidateResponse(status="error", message=f"Invalid API key — {short}", latency_ms=latency_ms)
        if resp.status_code == 404:
            return LLMValidateResponse(status="error", message=f'Model "{model}" not found', latency_ms=latency_ms)
        if resp.status_code == 429:
            return LLMValidateResponse(status="ok", message=f"Connected (rate limited) · {latency_ms}ms", latency_ms=latency_ms)

        # 400 with token/parameter complaints still proves the model is reachable.
        # For Azure Foundry specifically, any 400 = deployment exists & auth passed
        # (non-existent deployments return 404, not 400).
        if resp.status_code == 400:
            if provider == "azure-foundry":
                return LLMValidateResponse(status="ok", message=f"Connected · {latency_ms}ms", latency_ms=latency_ms)
            low = short.lower()
            if any(s in low for s in ("max_tokens", "max_completion_tokens", "output limit", "could not finish", "unsupported parameter")):
                return LLMValidateResponse(status="ok", message=f"Connected · {latency_ms}ms", latency_ms=latency_ms)

        return LLMValidateResponse(status="error", message=short, latency_ms=latency_ms)

    except httpx.TimeoutException:
        latency_ms = int((time.monotonic() - start) * 1000)
        return LLMValidateResponse(status="error", message="Connection timed out (15s)", latency_ms=latency_ms)
    except httpx.ConnectError:
        latency_ms = int((time.monotonic() - start) * 1000)
        return LLMValidateResponse(status="error", message="Cannot reach provider — network error", latency_ms=latency_ms)
    except Exception as e:
        latency_ms = int((time.monotonic() - start) * 1000)
        logger.error(f"LLM validation error ({provider}/{model}): {e}")
        return LLMValidateResponse(status="error", message=str(e)[:120], latency_ms=latency_ms)
