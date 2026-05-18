"""
security_framework/response.py
--------------------------------
Standardized API response envelope used by every endpoint and agent output.

ALL external-facing endpoints MUST wrap their data in ApiResponse.
The UI can always rely on:

  {
    "status":    "success" | "error" | "partial",
    "data":       { ... },          # present on success / partial
    "errors":    [...],             # present on error / partial
    "trace_id":  "...",
    "timestamp": "...",
    "version":   "2.0.0"
  }

Confidence field (0.0–1.0):
  Agents emit confidence per Finding.  The envelope carries the aggregated
  pipeline confidence so the UI can display a trust indicator.

LLM provenance:
  llm_provider / llm_mode tell the UI whether outputs were AI-generated or
  deterministic, enabling appropriate trust labels in the frontend.
"""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field

_VERSION = os.getenv("SECUREXI_VERSION", "2.0.0")


# ---------------------------------------------------------------------------
# Error descriptor
# ---------------------------------------------------------------------------

class ApiError(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(..., description="Machine-readable error code, e.g. AGENT_FAILED")
    message: str = Field(..., description="Human-readable error message")
    agent_id: Optional[str] = None
    detail: Optional[Any] = None


# ---------------------------------------------------------------------------
# Pagination (for list endpoints)
# ---------------------------------------------------------------------------

class Pagination(BaseModel):
    model_config = ConfigDict(extra="forbid")

    total: int = 0
    page: int = 1
    page_size: int = 50
    has_more: bool = False


# ---------------------------------------------------------------------------
# Main envelope
# ---------------------------------------------------------------------------

class ApiResponse(BaseModel):
    """
    Universal response envelope.

    Use the factory helpers:
        ApiResponse.ok(data)
        ApiResponse.fail([errors])
        ApiResponse.partial(data, [errors])
    """

    model_config = ConfigDict(extra="forbid")

    status: str = Field(
        ...,
        description="success | error | partial",
        pattern="^(success|error|partial)$",
    )
    data: Optional[Dict[str, Any]] = Field(
        default=None,
        description="Payload on success or partial success",
    )
    errors: List[ApiError] = Field(
        default_factory=list,
        description="Error list on failure or partial success",
    )
    trace_id: str = Field(
        default_factory=lambda: uuid4().hex[:16].upper(),
        description="Correlation / trace ID for log correlation",
    )
    timestamp: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat(),
        description="ISO-8601 UTC response timestamp",
    )
    version: str = Field(
        default=_VERSION,
        description="Platform version",
    )
    # Optional metadata surfaced only when applicable
    llm_provider: Optional[str] = Field(default=None)
    llm_mode: Optional[str] = Field(default=None)
    confidence: Optional[float] = Field(
        default=None,
        ge=0.0,
        le=1.0,
        description="Aggregate output confidence (0–1)",
    )
    pagination: Optional[Pagination] = None

    # ------------------------------------------------------------------
    # Factory helpers
    # ------------------------------------------------------------------

    @classmethod
    def ok(
        cls,
        data: Dict[str, Any],
        *,
        trace_id: str | None = None,
        llm_provider: str | None = None,
        llm_mode: str | None = None,
        confidence: float | None = None,
        pagination: Pagination | None = None,
    ) -> "ApiResponse":
        return cls(
            status="success",
            data=data,
            errors=[],
            trace_id=trace_id or uuid4().hex[:16].upper(),
            llm_provider=llm_provider,
            llm_mode=llm_mode,
            confidence=confidence,
            pagination=pagination,
        )

    @classmethod
    def fail(
        cls,
        errors: List[ApiError],
        *,
        trace_id: str | None = None,
        data: Dict[str, Any] | None = None,
    ) -> "ApiResponse":
        return cls(
            status="error",
            data=data,
            errors=errors,
            trace_id=trace_id or uuid4().hex[:16].upper(),
        )

    @classmethod
    def partial(
        cls,
        data: Dict[str, Any],
        errors: List[ApiError],
        *,
        trace_id: str | None = None,
        llm_provider: str | None = None,
        llm_mode: str | None = None,
        confidence: float | None = None,
    ) -> "ApiResponse":
        return cls(
            status="partial",
            data=data,
            errors=errors,
            trace_id=trace_id or uuid4().hex[:16].upper(),
            llm_provider=llm_provider,
            llm_mode=llm_mode,
            confidence=confidence,
        )

    @classmethod
    def from_pipeline_report(
        cls,
        report_dict: Dict[str, Any],
        *,
        trace_id: str | None = None,
        failed_agents: List[str] | None = None,
    ) -> "ApiResponse":
        """
        Build a standardized ApiResponse from a PipelineReport dict.

        Uses ApiResponse.partial() when some agents failed,
        ApiResponse.ok() when all succeeded.
        """
        failed = failed_agents or report_dict.get("failed_agents", [])
        errs: List[ApiError] = [
            ApiError(
                code="AGENT_FAILED",
                message=f"Agent '{a}' failed during pipeline execution",
                agent_id=a,
            )
            for a in failed
        ]

        llm_provider = report_dict.get("llm_provider") or "none"
        llm_mode = report_dict.get("content_source_mode") or "deterministic"

        # Compute aggregate confidence from findings
        findings = report_dict.get("findings", [])
        if findings:
            confs = [f.get("confidence", 0.5) for f in findings if isinstance(f, dict)]
            agg_confidence = round(sum(confs) / max(1, len(confs)), 3) if confs else None
        else:
            agg_confidence = None

        tid = trace_id or report_dict.get("run_id", uuid4().hex[:16].upper())

        if errs:
            return cls.partial(
                data=report_dict,
                errors=errs,
                trace_id=tid,
                llm_provider=llm_provider,
                llm_mode=llm_mode,
                confidence=agg_confidence,
            )
        return cls.ok(
            data=report_dict,
            trace_id=tid,
            llm_provider=llm_provider,
            llm_mode=llm_mode,
            confidence=agg_confidence,
        )
