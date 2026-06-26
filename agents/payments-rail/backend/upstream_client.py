"""Upstream agent clients — DeepSpeci + CaseGeni.

Payments Rail acts as the orchestrator: it can optionally call DeepSpeci to
refine raw requirements into clean user stories, then CaseGeni to produce
generic test cases, before applying its own domain-specific (rail + region +
compliance) enrichment on top.

Both upstream agents expose SSE streaming endpoints; these helpers consume
the stream, collect the final ``complete`` event, and return the result dict
(or ``None`` on timeout / error so the caller can fall back gracefully).
"""
from __future__ import annotations

import json
import logging
import os
from dataclasses import dataclass
from typing import Any, Optional

import httpx

logger = logging.getLogger(__name__)


DEEPSPECI_URL = os.environ.get("DEEPSPECI_URL", "http://localhost:8000")
CASEGENI_URL = os.environ.get("CASEGENI_URL", "http://localhost:8001")
UPSTREAM_ENABLED_DEFAULT = (
    os.environ.get("PAYMENTS_RAIL_USE_UPSTREAM", "true").lower() != "false"
)


@dataclass
class LLMConfig:
    """Shared LLM configuration passed down to upstream agents."""

    provider: Optional[str] = None
    model: Optional[str] = None
    api_key: Optional[str] = None
    endpoint: Optional[str] = None
    temperature: float = 0.3


# ─── SSE consumption ─────────────────────────────────────────────────────────


async def _consume_sse(
    url: str,
    payload: dict[str, Any],
    timeout_s: float,
    agent_label: str,
) -> Optional[dict[str, Any]]:
    """POST ``payload`` to ``url`` expecting an SSE stream. Returns the
    ``result`` field of the final ``complete`` event, or ``None`` on error.

    Errors are logged but never raised — the orchestrator continues with
    the standalone pipeline when an upstream agent is unavailable.
    """
    try:
        timeout = httpx.Timeout(timeout_s, connect=10.0)
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream(
                "POST",
                url,
                json=payload,
                headers={"Accept": "text/event-stream"},
            ) as response:
                if response.status_code >= 400:
                    body = (await response.aread()).decode("utf-8", errors="replace")[:500]
                    logger.warning(
                        "[%s] HTTP %s from %s: %s",
                        agent_label, response.status_code, url, body,
                    )
                    return None
                async for line in response.aiter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if not raw:
                        continue
                    try:
                        evt = json.loads(raw)
                    except json.JSONDecodeError:
                        continue
                    name = evt.get("event")
                    if name == "complete":
                        return evt.get("result")
                    if name == "error":
                        logger.warning(
                            "[%s] upstream emitted error: %s",
                            agent_label, evt.get("detail"),
                        )
                        return None
                    if name == "cancelled":
                        logger.info("[%s] upstream cancelled", agent_label)
                        return None
    except httpx.TimeoutException:
        logger.warning("[%s] timed out after %.1fs", agent_label, timeout_s)
        return None
    except httpx.ConnectError as exc:
        logger.warning("[%s] unreachable at %s: %s", agent_label, url, exc)
        return None
    except Exception as exc:  # pragma: no cover — defensive
        logger.exception("[%s] unexpected error: %s", agent_label, exc)
        return None
    return None


# ─── DeepSpeci ───────────────────────────────────────────────────────────────


async def call_deepspeci(
    prompt: str,
    llm: LLMConfig,
    kb_project_ids: list[str] | None = None,
    sector_hint: str = "bfsi",
    timeout_s: float = 180.0,
    embedding_integration: dict[str, Any] | None = None,
) -> Optional[dict[str, Any]]:
    """Run DeepSpeci ``/process/stream`` and return its final result dict.

    Maps Payments Rail's LLM provider names to DeepSpeci's expected values
    where they differ.
    """
    if not prompt or not prompt.strip():
        return None

    # DeepSpeci is a structured-output task (JSON user stories). High
    # temperature increases the chance of malformed JSON which forces
    # text-fallback parsing and collapses the story list to 1. Override
    # to 0.3 unless the caller explicitly set something low already.
    ds_temperature = llm.temperature if (llm.temperature is not None and llm.temperature <= 0.5) else 0.3
    payload: dict[str, Any] = {
        "text": prompt,
        "sector_hint": sector_hint,
        "kb_project_ids": kb_project_ids or ["global"],
        "kb_enabled": bool(kb_project_ids),
        "llm_temperature": ds_temperature,
        # Payments Rail only needs user_stories[] — quality gates, NLP preprocess,
        # ambiguity/conflict/testability, critique+refine loop, golden checklist
        # and LLM judge are not used downstream. skip_quality_gates routes the
        # LangGraph workflow directly from structure_stories → acceptance_criteria
        # → END, saving ~45s of unnecessary analysis per run.
        "skip_quality_gates": True,
        # Setting to 1 skips the costly second refinement pass (~30s saving).
        "max_refinement_attempts": 1,
    }
    if llm.provider:
        payload["llm_provider"] = llm.provider
    if llm.model:
        payload["llm_model"] = llm.model
    if llm.api_key:
        payload["llm_api_key"] = llm.api_key
    if llm.endpoint:
        payload["llm_endpoint"] = llm.endpoint
    # Use a stronger eval model for the quality/analysis agents — matches
    # what the DeepSpeci UI sends and dramatically improves the chances
    # that multi-story prompts survive refinement intact.
    if llm.provider:
        payload.setdefault("eval_llm_provider", llm.provider)
    payload.setdefault("eval_llm_model", "claude-opus-4-6-demo")
    payload.setdefault("eval_llm_temperature", 0.1)
    
    # Forward embedding_integration so DeepSpeci can pass it to KB
    if embedding_integration:
        payload["embedding_integration"] = embedding_integration
        print(f"[payments-rail->deepspeci] ✓ forwarding embedding_integration (provider={embedding_integration.get('embedding_provider')})")
    else:
        print("[payments-rail->deepspeci] ✗ NO embedding_integration to forward")

    url = f"{DEEPSPECI_URL.rstrip('/')}/process/stream"
    print(
        f"[payments-rail->deepspeci] POST {url} "
        f"kb_project_ids={payload['kb_project_ids']!r} kb_enabled={payload['kb_enabled']}"
    )
    return await _consume_sse(url, payload, timeout_s, agent_label="deepspeci")


# ─── CaseGeni ────────────────────────────────────────────────────────────────


async def call_casegeni(
    text: str,
    llm: LLMConfig,
    kb_project_ids: list[str] | None = None,
    sector_hint: str = "bfsi",
    layers: list[str] | None = None,
    test_types: list[str] | None = None,
    max_test_count: int = 40,
    max_per_ac: int = 5,
    timeout_s: float = 180.0,
    embedding_integration: dict[str, Any] | None = None,
) -> Optional[dict[str, Any]]:
    """Run CaseGeni ``/generate/stream`` and return its final result dict."""
    if not text or not text.strip():
        return None

    payload: dict[str, Any] = {
        "text": text,
        "execution_mode": "online",
        "reviewer_mode": "online",
        "layers": layers or ["UI", "API"],
        "test_types": test_types or ["Functional"],
        "nf_subtypes": ["Security"],
        "execution_tags": ["Smoke", "Regression"],
        "max_test_count": max_test_count,
        "max_per_ac": max_per_ac,
        # Payments Rail only uses test_cases[] — A6 (prioritization),
        # A7 (optimization), A8 (traceability), A9 (reviewer) and A10 (dashboard)
        # are all skipped. Saves ~20s per story call.
        "lite_mode": True,
        "use_llm": True,
        "sector_hint": sector_hint,
        "kb_enabled": bool(kb_project_ids),
        "kb_project_ids": kb_project_ids or ["global"],
    }
    if llm.provider:
        payload["llm_provider"] = llm.provider
    if llm.model:
        payload["llm_model"] = llm.model
    if llm.api_key:
        payload["llm_api_key"] = llm.api_key
    if llm.endpoint:
        payload["llm_endpoint"] = llm.endpoint
    if llm.temperature is not None:
        payload["llm_temperature"] = llm.temperature
    
    # Forward embedding_integration so CaseGeni can pass it to KB
    if embedding_integration:
        payload["embedding_integration"] = embedding_integration
        print(f"[payments-rail->casegeni] ✓ forwarding embedding_integration (provider={embedding_integration.get('embedding_provider')})")
    else:
        print("[payments-rail->casegeni] ✗ NO embedding_integration to forward")

    url = f"{CASEGENI_URL.rstrip('/')}/generate/stream"
    print(
        f"[payments-rail->casegeni] POST {url} "
        f"kb_project_ids={payload['kb_project_ids']!r} kb_enabled={payload['kb_enabled']}"
    )
    return await _consume_sse(url, payload, timeout_s, agent_label="casegeni")
