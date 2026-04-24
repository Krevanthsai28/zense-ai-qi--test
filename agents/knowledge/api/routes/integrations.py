"""
ZenseAI.QI Knowledge Service - LLM Integration Configuration API

CRUD endpoints for managing LLM provider configurations in PostgreSQL.
Frontend Integrations page saves/loads from here instead of localStorage only.
"""

import uuid
from datetime import datetime
from typing import List, Optional, Dict, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select, delete
from sqlalchemy.ext.asyncio import AsyncSession

from db.database import get_db
from db.models import LLMConfiguration
from core.embeddings import invalidate_db_config_cache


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
