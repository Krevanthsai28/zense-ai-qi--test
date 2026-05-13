"""Game-Xi Pydantic request/response models."""
from __future__ import annotations

from typing import Any, Optional
from pydantic import BaseModel, Field


class InputSources(BaseModel):
    feature_description: Optional[str] = None
    config_file: Optional[dict[str, Any]] = None
    metadata_json: Optional[dict[str, Any]] = None
    screenshots: Optional[list[str]] = None   # base64 encoded
    runtime_logs: Optional[str] = None


class RiskWeights(BaseModel):
    player_impact: float = 0.35
    gameplay_impact: float = 0.25
    compliance_risk: float = 0.25
    discoverability_risk: float = 0.15


class ValidateRequest(BaseModel):
    game_title: str = "Untitled Game"
    platforms: list[str] = Field(default=["pc"])
    game_genre: Optional[str] = None
    input_sources: InputSources = Field(default_factory=InputSources)
    enabled_standards: list[str] = Field(default=["XAG", "GAG", "ESA"])
    enabled_categories: list[str] = Field(
        default=["visual", "audio", "motor", "cognitive"]
    )
    risk_weights: Optional[RiskWeights] = None
    target_score: int = 70
    # LLM config (frontend override)
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_temperature: Optional[float] = None
    llm_provider: Optional[str] = None
    llm_endpoint: Optional[str] = None
    llm_deployment_name: Optional[str] = None
    llm_api_version: Optional[str] = None
    # Evaluation LLM (LLM-as-a-Judge for scoring)
    eval_llm_model: Optional[str] = None
    eval_llm_api_key: Optional[str] = None
    eval_llm_provider: Optional[str] = None
    eval_llm_endpoint: Optional[str] = None
    # Knowledge Base config
    kb_enabled: bool = True
    kb_project_ids: list[str] = Field(default_factory=lambda: ["global"])
