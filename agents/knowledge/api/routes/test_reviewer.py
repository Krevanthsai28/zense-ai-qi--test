"""
ZenseAI.QI Knowledge Service — Test Reviewer LLM Evaluator

Provides POST /api/test-reviewer/evaluate-llm-rules.

For each LLM-backed policy rule, this endpoint:
  1. (Optional) Retrieves KB chunks via smart-retrieve for grounding
  2. Sends a structured prompt (rule + KB context + test-case summary)
     to the configured LLM
  3. Parses JSON output: passed / message / offending IDs / suggestion
  4. Returns merged findings with citations

Re-uses existing helpers in smart_retrieve.py:
  - _resolve_llm_fn  → resolves an LLM caller from request overrides or DB
  - _build_llm_caller → low-level OpenAI/Anthropic POST wrapper

Design notes:
  - Frontend cannot call LLMs directly (no browser-side keys), so the
    Test Reviewer pipeline routes through this endpoint.
  - KB grounding is optional per rule; if `kb_query` is omitted we skip retrieval.
  - All errors are caught per-rule so a single LLM/KB failure does not break the batch.
"""

from __future__ import annotations

import json
import logging
import re
import time
from typing import List, Optional, Dict, Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from db import get_db
from core.embeddings import (
    get_embedding_service,
    EmbeddingService,
    set_embedding_config,
    clear_embedding_config,
)

from .smart_retrieve import (
    SmartRetrieveRequest,
    RAGModeEnum,
    _build_llm_caller,
    _resolve_llm_fn,
    _do_vector_search,
)

from schemas import RetrieveFilters, IntegrationConfig

logger = logging.getLogger("knowledge.test_reviewer")

router = APIRouter()


# ═══════════════════════════════════════════════════════════════════════════
# Schemas
# ═══════════════════════════════════════════════════════════════════════════


class LLMRule(BaseModel):
    """A single LLM-evaluated policy rule."""

    id: str
    name: str
    severity: str = Field("warning", description="blocker | warning | info")
    description: Optional[str] = None
    prompt: str = Field(
        ...,
        description=(
            "Free-form policy prompt. The reviewer will append the test-case "
            "list and KB context, and instruct the model to return JSON."
        ),
    )
    kb_query: Optional[str] = Field(
        None,
        description=(
            "If provided, the reviewer retrieves KB chunks for this query "
            "and includes them as grounding context for the LLM call."
        ),
    )
    category: Optional[str] = None


class TestCaseSummary(BaseModel):
    """Compact representation of a CaseGeni test case for prompting."""

    model_config = {"extra": "allow"}

    id: str
    title: Optional[str] = None
    description: Optional[str] = None
    layer: Optional[str] = None
    type: Optional[str] = None
    scenario_type: Optional[str] = None
    priority: Optional[str] = None
    requirementId: Optional[str] = None


class Citation(BaseModel):
    title: str = ""
    snippet: str = ""
    score: float = 0.0
    agent_source: Optional[str] = None
    external_id: Optional[str] = None
    external_url: Optional[str] = None


class LLMRuleResult(BaseModel):
    rule_id: str
    rule_name: str
    severity: str
    passed: bool
    message: str
    offending_ids: List[str] = []
    suggestion: Optional[str] = None
    citations: List[Citation] = []
    error: Optional[str] = None


class EvaluateLLMRulesRequest(BaseModel):
    rules: List[LLMRule]
    test_cases: List[TestCaseSummary]
    kb_project_ids: List[str] = []
    use_kb: bool = True
    # LLM overrides (caller-supplied frontend LLM config)
    llm_endpoint: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_model: Optional[str] = None
    llm_temperature: float = 0.0
    integration: Optional[IntegrationConfig] = None


class EvaluateLLMRulesResponse(BaseModel):
    success: bool
    results: List[LLMRuleResult]
    elapsed_ms: float
    rules_evaluated: int
    rules_failed: int


# ═══════════════════════════════════════════════════════════════════════════
# Helpers
# ═══════════════════════════════════════════════════════════════════════════


def _format_test_cases(cases: List[TestCaseSummary], max_cases: int = 80) -> str:
    """Compact, line-by-line test-case rendering for the LLM prompt."""
    if not cases:
        return "(no test cases provided)"
    rows: List[str] = []
    for c in cases[:max_cases]:
        parts = [f"- {c.id}"]
        if c.title:
            parts.append(c.title)
        meta_bits = [b for b in (c.layer, c.type, c.scenario_type, c.priority) if b]
        if meta_bits:
            parts.append(f"[{' / '.join(meta_bits)}]")
        if c.requirementId:
            parts.append(f"(req: {c.requirementId})")
        rows.append(" ".join(parts))
    if len(cases) > max_cases:
        rows.append(f"… (+{len(cases) - max_cases} more test cases truncated)")
    return "\n".join(rows)


def _format_citations(sources: List[Any]) -> str:
    if not sources:
        return ""
    lines = []
    for i, s in enumerate(sources[:5], start=1):
        title = getattr(s, "title", "") or ""
        content = getattr(s, "content", "") or ""
        snippet = content[:400].replace("\n", " ").strip()
        lines.append(f"[{i}] {title}\n{snippet}")
    return "\n\n".join(lines)


_JSON_BLOCK_RE = re.compile(r"\{.*\}", re.DOTALL)


def _extract_json(text: str) -> Optional[Dict[str, Any]]:
    """Best-effort JSON extraction from an LLM response."""
    if not text:
        return None
    text = text.strip()
    # Strip markdown code fences
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```\s*$", "", text)
    try:
        return json.loads(text)
    except Exception:
        pass
    m = _JSON_BLOCK_RE.search(text)
    if m:
        try:
            return json.loads(m.group(0))
        except Exception:
            return None
    return None


async def _retrieve_kb_for_rule(
    rule: LLMRule,
    project_ids: List[str],
    req: EvaluateLLMRulesRequest,
    db: AsyncSession,
    embedding_service: EmbeddingService,
) -> List[Any]:
    """Retrieve KB chunks for a rule's grounding query.

    Aggregates across all selected project IDs and returns the top-N hits.
    """
    if not rule.kb_query:
        return []

    aggregated: List[Any] = []
    for pid in project_ids or [None]:  # pyright: ignore[reportArgumentType]
        try:
            sources = await _do_vector_search(
                db=db,
                embedding_service=embedding_service,
                query=rule.kb_query,
                project_id=pid,
                include_global=True,
                agent_sources=None,
                content_types=None,
                min_score=0.3,
                limit=5,
            )
            aggregated.extend(sources)
        except Exception as e:  # noqa: BLE001
            logger.debug(f"[test-reviewer] KB lookup failed for rule {rule.id}: {e}")
            continue

    # Dedupe by id and keep top 5 by similarity
    seen = set()
    unique: List[Any] = []
    for s in sorted(aggregated, key=lambda x: getattr(x, "similarity_score", 0.0), reverse=True):
        sid = getattr(s, "id", None)
        if sid and sid in seen:
            continue
        if sid:
            seen.add(sid)
        unique.append(s)
        if len(unique) >= 5:
            break
    return unique


def _build_evaluation_prompt(
    rule: LLMRule,
    cases_text: str,
    citations_text: str,
) -> str:
    """Build the full prompt for a single LLM rule evaluation."""
    parts: List[str] = []
    parts.append(
        "You are a senior QA reviewer. Evaluate the following test suite "
        "against ONE specific policy rule and return strict JSON only."
    )
    parts.append("")
    parts.append(f"POLICY RULE: {rule.name}")
    parts.append(f"SEVERITY: {rule.severity}")
    if rule.description:
        parts.append(f"DESCRIPTION: {rule.description}")
    parts.append("")
    parts.append("RULE PROMPT:")
    parts.append(rule.prompt.strip())
    parts.append("")
    parts.append("TEST SUITE:")
    parts.append(cases_text)
    parts.append("")
    if citations_text:
        parts.append("REFERENCE KNOWLEDGE BASE EXCERPTS (use these to ground your decision):")
        parts.append(citations_text)
        parts.append("")
    parts.append(
        "Respond with STRICT JSON ONLY (no markdown, no commentary) in this shape:"
    )
    parts.append(
        '{\n'
        '  "passed": boolean,\n'
        '  "message": "one-sentence verdict explaining why",\n'
        '  "offending_ids": ["TC-001", "TC-002"],   // empty array if passed\n'
        '  "suggestion": "concrete suggestion to close the gap (omit if passed)"\n'
        '}'
    )
    parts.append("")
    parts.append("Rules:")
    parts.append("- offending_ids must be a subset of the test-case IDs above (case-sensitive).")
    parts.append("- If the suite has no relevant test cases for this rule, return passed=false.")
    parts.append("- Do NOT include any other fields.")
    return "\n".join(parts)


# ═══════════════════════════════════════════════════════════════════════════
# Endpoint
# ═══════════════════════════════════════════════════════════════════════════


@router.post(
    "/test-reviewer/evaluate-llm-rules",
    response_model=EvaluateLLMRulesResponse,
    tags=["Test Reviewer"],
)
async def evaluate_llm_rules(
    payload: EvaluateLLMRulesRequest,
    db: AsyncSession = Depends(get_db),
    embedding_service: EmbeddingService = Depends(get_embedding_service),
):
    """Evaluate LLM-backed policy rules with optional KB grounding."""
    start = time.monotonic()

    if not payload.rules:
        return EvaluateLLMRulesResponse(
            success=True,
            results=[],
            elapsed_ms=0.0,
            rules_evaluated=0,
            rules_failed=0,
        )

    # Apply embedding override if provided (consistent with smart-retrieve)
    if payload.integration:
        set_embedding_config(
            provider=payload.integration.embedding_provider.value
            if payload.integration.embedding_provider
            else None,
            azure_endpoint=payload.integration.azure_endpoint,
            azure_api_key=payload.integration.azure_api_key,
            azure_model=payload.integration.azure_model,
            google_api_key=payload.integration.google_api_key,
            google_model=payload.integration.google_model,
            ollama_host=payload.integration.ollama_host,
            ollama_model=payload.integration.ollama_model,
        )

    try:
        # Resolve LLM caller (frontend overrides → DB fallback)
        if payload.llm_endpoint and payload.llm_api_key and payload.llm_model:
            llm_fn = _build_llm_caller(
                payload.llm_endpoint, payload.llm_api_key, payload.llm_model
            )
        else:
            # Fake a SmartRetrieveRequest just to reuse the resolver
            placeholder = SmartRetrieveRequest(
                query="_",
                rag_mode=RAGModeEnum.FAST,
                filters=RetrieveFilters(),
            )
            llm_fn = await _resolve_llm_fn(placeholder, db)

        if llm_fn is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "No LLM available — provide llm_endpoint/llm_api_key/llm_model "
                    "or configure a provider in the Integrations page."
                ),
            )

        cases_text = _format_test_cases(payload.test_cases)

        results: List[LLMRuleResult] = []
        rules_failed = 0

        for rule in payload.rules:
            citations: List[Citation] = []
            citations_text = ""

            # 1. KB grounding (optional, per-rule)
            if payload.use_kb and rule.kb_query and payload.kb_project_ids:
                try:
                    kb_sources = await _retrieve_kb_for_rule(
                        rule, payload.kb_project_ids, payload, db, embedding_service
                    )
                    citations_text = _format_citations(kb_sources)
                    citations = [
                        Citation(
                            title=getattr(s, "title", "") or "",
                            snippet=(getattr(s, "content", "") or "")[:500],
                            score=float(getattr(s, "similarity_score", 0.0) or 0.0),
                            agent_source=getattr(s, "agent_source", None),
                            external_id=getattr(s, "external_id", None),
                            external_url=getattr(s, "external_url", None),
                        )
                        for s in kb_sources
                    ]
                except Exception as e:  # noqa: BLE001
                    logger.warning(f"[test-reviewer] KB grounding failed for {rule.id}: {e}")

            # 2. LLM call
            prompt = _build_evaluation_prompt(rule, cases_text, citations_text)

            try:
                # Estimate tokens conservatively; allow up to ~700 output tokens
                raw = await llm_fn(prompt, max_tokens=900, temperature=payload.llm_temperature)
            except Exception as e:  # noqa: BLE001
                rules_failed += 1
                results.append(
                    LLMRuleResult(
                        rule_id=rule.id,
                        rule_name=rule.name,
                        severity=rule.severity,
                        passed=False,
                        message=f"LLM error — rule could not be evaluated.",
                        offending_ids=[],
                        suggestion=None,
                        citations=citations,
                        error=str(e)[:300],
                    )
                )
                continue

            # 3. Parse JSON
            data = _extract_json(raw or "")
            if not data:
                rules_failed += 1
                results.append(
                    LLMRuleResult(
                        rule_id=rule.id,
                        rule_name=rule.name,
                        severity=rule.severity,
                        passed=False,
                        message="LLM returned a non-parseable response.",
                        offending_ids=[],
                        suggestion=None,
                        citations=citations,
                        error=(raw or "")[:200],
                    )
                )
                continue

            passed_val = bool(data.get("passed", False))
            results.append(
                LLMRuleResult(
                    rule_id=rule.id,
                    rule_name=rule.name,
                    severity=rule.severity,
                    passed=passed_val,
                    message=str(data.get("message") or "").strip()[:600]
                    or ("Passed." if passed_val else "Gap detected."),
                    offending_ids=[
                        str(x) for x in (data.get("offending_ids") or []) if x
                    ][:50],
                    suggestion=(
                        str(data.get("suggestion")).strip()[:600]
                        if data.get("suggestion")
                        else None
                    ),
                    citations=citations,
                )
            )

        return EvaluateLLMRulesResponse(
            success=True,
            results=results,
            elapsed_ms=(time.monotonic() - start) * 1000.0,
            rules_evaluated=len(payload.rules),
            rules_failed=rules_failed,
        )

    finally:
        clear_embedding_config()
