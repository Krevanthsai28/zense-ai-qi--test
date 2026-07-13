"""Impact Analyzer API Routes."""
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from typing import Optional, List, Any
import asyncio
import json
import uuid
import traceback
import logging
import os
import httpx
import re
from dataclasses import dataclass

router = APIRouter()
logger = logging.getLogger(__name__)

KB_BASE_URL = os.getenv("KB_BASE_URL", "http://localhost:8009")
CASEGENI_URL = os.getenv("CASEGENI_URL", "http://localhost:8001")


@dataclass
class _AnalysisRuntimeContext:
    """Per-analysis runtime context for lightweight caching and diagnostics."""
    analysis_id: str
    kb_cache: dict[tuple[str, str, int], List[dict[str, Any]]]


# ─────────────────────────────────────────────────────────────────────────────
# Request/Response Models
# ─────────────────────────────────────────────────────────────────────────────


class ImpactAnalyzerRequest(BaseModel):
    """Request to analyze impact of a change request."""
    change_request: str  # Description of the change request
    llm_model: str = "gemini-2.5-flash"
    llm_temperature: float = 1.0
    llm_provider: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_endpoint: Optional[str] = None
    # Knowledge base integration
    kb_project_ids: Optional[List[str]] = ["global"]
    kb_enabled: bool = True


class ImpactedTestCase(BaseModel):
    """A test case impacted by the change request."""
    test_case_id: str
    test_case_title: str
    preconditions: Optional[List[str]] = None
    test_data: Optional[List[str]] = None
    expected_result: Optional[str] = None
    test_steps: Optional[List[str]] = None
    priority: str  # Must Have, Should Have, Could Have, Exclusions
    impact_level: str  # High, Medium, Low
    impact_reason: str
    impact_primary_reason: Optional[str] = None
    impact_evidence: Optional[List[str]] = None
    why_not_lower: Optional[str] = None
    why_not_higher: Optional[str] = None
    impact_decision_source: Optional[str] = None
    linked_requirement_id: Optional[str] = None
    linked_requirement_title: Optional[str] = None
    linked_user_story_ids: Optional[List[str]] = None
    linked_defect_ids: Optional[List[str]] = None
    linked_business_rules: Optional[List[str]] = None
    coverage_type: str  # Positive, Negative, Edge Case, etc.


class CoverageGap(BaseModel):
    """A test coverage gap identified during analysis."""
    gap_id: str
    description: str
    affected_area: str
    severity: str  # High, Medium, Low
    suggested_test_count: int


class SummaryStats(BaseModel):
    """Summary statistics for impact analysis."""
    total_impacted_test_cases: int
    high_impact_count: int
    medium_impact_count: int
    low_impact_count: int
    coverage_percentage: float
    coverage_gaps: List[CoverageGap]
    optimization_opportunities: List[str]


class GeneratedTestCase(BaseModel):
    """A newly generated test case."""
    test_case_id: str
    test_case_title: str
    description: str
    preconditions: Optional[List[str]] = None
    test_data: Optional[List[str]] = None
    expected_result: Optional[str] = None
    acceptance_criteria: List[str]
    priority: str
    scenario_type: str = "Functional"
    layer: str = "UI"
    generated_by: str  # Agent name (deepspeci, casegeni, etc.)


class AnalysisResponse(BaseModel):
    """Response from impact analysis."""
    analysis_id: str
    change_request: str
    impacted_test_cases: List[ImpactedTestCase]
    summary_stats: SummaryStats
    generated_test_cases: Optional[List[GeneratedTestCase]] = None


# ─────────────────────────────────────────────────────────────────────────────
# Health & Status Endpoints
# ─────────────────────────────────────────────────────────────────────────────


@router.get("/health")
def health():
    """Health check endpoint."""
    return {
        "status": "ok",
        "service": "impact-analyzer",
        "version": "1.0.0",
    }


# ─────────────────────────────────────────────────────────────────────────────
# Main Analysis Endpoints
# ─────────────────────────────────────────────────────────────────────────────


@router.post("/analyze")
async def analyze_impact(request: ImpactAnalyzerRequest):
    """
    Analyze the impact of a change request on existing test cases.
    Returns impacted test cases, coverage gaps, and generated test cases.
    """
    analysis_id = str(uuid.uuid4())
    runtime_context = _AnalysisRuntimeContext(analysis_id=analysis_id, kb_cache={})
    
    try:
        logger.info(f"[{analysis_id}] Starting impact analysis for CR: {request.change_request[:100]}")
        
        # ─── Step 1: Derive impacted test cases ───────────────────────────────
        impacted_test_cases = _derive_impacted_test_cases(
            request.change_request,
            request.llm_model,
            request.llm_temperature,
            request.llm_provider,
            request.llm_api_key,
            request.llm_endpoint,
            request.kb_project_ids,
            request.kb_enabled,
            runtime_context,
        )
        logger.info(f"[{analysis_id}] Derived {len(impacted_test_cases)} impacted test cases")
        
        # ─── Step 2: Generate summary statistics ──────────────────────────────
        summary_stats = _generate_summary_stats(impacted_test_cases)
        logger.info(f"[{analysis_id}] Generated summary statistics")
        
        # ─── Step 3: Generate new test cases ──────────────────────────────────
        generated_test_cases = _generate_new_test_cases(
            request.change_request,
            impacted_test_cases,
            summary_stats.coverage_gaps,
            request.llm_model,
            request.llm_temperature,
            request.llm_provider,
            request.llm_api_key,
            request.llm_endpoint,
            request.kb_project_ids,
            request.kb_enabled,
        )
        logger.info(f"[{analysis_id}] Generated {len(generated_test_cases)} new test cases")
        
        response = AnalysisResponse(
            analysis_id=analysis_id,
            change_request=request.change_request,
            impacted_test_cases=impacted_test_cases,
            summary_stats=summary_stats,
            generated_test_cases=generated_test_cases,
        )
        
        return response
        
    except Exception as e:
        logger.error(f"[{analysis_id}] Error during analysis: {str(e)}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/analyze/stream")
async def analyze_impact_stream(request: ImpactAnalyzerRequest):
    """
    Analyze impact with streaming progress updates.
    """
    analysis_id = str(uuid.uuid4())
    runtime_context = _AnalysisRuntimeContext(analysis_id=analysis_id, kb_cache={})
    logger.info(f"[{analysis_id}] START /analyze/stream: change_request={request.change_request[:100]}")
    
    async def event_generator():
        try:
            # Yield initial start event
            yield f"data: {json.dumps({'type': 'start', 'analysis_id': analysis_id})}\n\n"
            
            # Step 1: Derive impacted test cases
            yield f"data: {json.dumps({'type': 'progress', 'stage': 'deriving_impacted_tests', 'percent': 10})}\n\n"
            impacted_test_cases = await asyncio.to_thread(
                _derive_impacted_test_cases,
                request.change_request,
                request.llm_model,
                request.llm_temperature,
                request.llm_provider,
                request.llm_api_key,
                request.llm_endpoint,
                request.kb_project_ids,
                request.kb_enabled,
                runtime_context,
            )
            yield f"data: {json.dumps({'type': 'progress', 'stage': 'impacted_tests_derived', 'percent': 40, 'count': len(impacted_test_cases)})}\n\n"
            
            # Step 2: Generate summary statistics
            yield f"data: {json.dumps({'type': 'progress', 'stage': 'generating_statistics', 'percent': 50})}\n\n"
            summary_stats = await asyncio.to_thread(_generate_summary_stats, impacted_test_cases)
            yield f"data: {json.dumps({'type': 'progress', 'stage': 'statistics_generated', 'percent': 65})}\n\n"
            
            # Step 3: Generate new test cases
            yield f"data: {json.dumps({'type': 'progress', 'stage': 'generating_new_tests', 'percent': 70})}\n\n"
            generated_test_cases = await asyncio.to_thread(
                _generate_new_test_cases,
                request.change_request,
                impacted_test_cases,
                summary_stats.coverage_gaps,
                request.llm_model,
                request.llm_temperature,
                request.llm_provider,
                request.llm_api_key,
                request.llm_endpoint,
                request.kb_project_ids,
                request.kb_enabled,
            )
            yield f"data: {json.dumps({'type': 'progress', 'stage': 'new_tests_generated', 'percent': 90, 'count': len(generated_test_cases)})}\n\n"
            
            # Final response
            response = AnalysisResponse(
                analysis_id=analysis_id,
                change_request=request.change_request,
                impacted_test_cases=impacted_test_cases,
                summary_stats=summary_stats,
                generated_test_cases=generated_test_cases,
            )
            
            yield f"data: {json.dumps({'type': 'complete', 'result': response.model_dump(), 'percent': 100})}\n\n"
            
        except Exception as e:
            logger.error(f"[{analysis_id}] Stream error: {str(e)}\n{traceback.format_exc()}")
            yield f"data: {json.dumps({'type': 'error', 'error': str(e)})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# ─────────────────────────────────────────────────────────────────────────────
# Helper Functions
# ─────────────────────────────────────────────────────────────────────────────


def _derive_impacted_test_cases(
    change_request: str,
    llm_model: str,
    llm_temperature: float,
    llm_provider: Optional[str],
    llm_api_key: Optional[str],
    llm_endpoint: Optional[str],
    kb_project_ids: Optional[List[str]],
    kb_enabled: bool,
    runtime_context: Optional[_AnalysisRuntimeContext] = None,
) -> List[ImpactedTestCase]:
    """
    Derive impacted test cases based on the change request.
    This will analyze how the change impacts existing business capabilities
    and map to impacted test cases.
    """
    
    if not kb_enabled:
        logger.info(f"[{runtime_context.analysis_id if runtime_context else 'unknown'}] KB disabled, returning empty impacted tests")
        return []

    logger.info(f"[{runtime_context.analysis_id if runtime_context else 'unknown'}] _derive_impacted_test_cases START")
    query = f"{change_request}\n\nIdentify impacted test cases, acceptance criteria, and regression risks."
    project_ids = _normalized_kb_project_ids(kb_project_ids)

    by_key: dict[str, ImpactedTestCase] = {}
    for pid in project_ids:
        kb_items = _kb_search(query=query, project_id=pid, limit=18, runtime_context=runtime_context)
        for idx, item in enumerate(kb_items, start=1):
            candidate = _to_impacted_test_case(item, change_request, idx)
            if not candidate:
                continue
            dedupe_key = f"{candidate.test_case_id}|{candidate.test_case_title.lower()}"
            by_key[dedupe_key] = candidate

    impacted_cases = list(by_key.values())

    impacted_cases = _rerank_impacted_test_cases_with_llm(
        change_request=change_request,
        impacted_test_cases=impacted_cases,
        llm_model=llm_model,
        llm_temperature=llm_temperature,
        llm_provider=llm_provider,
        llm_api_key=llm_api_key,
        llm_endpoint=llm_endpoint,
    )

    # Sort impacted tests only by impact level (priority is for prioritized-plan stage)
    impact_order = {"High": 0, "Medium": 1, "Low": 2}

    impacted_cases.sort(
        key=lambda x: (impact_order.get(x.impact_level, 999), x.test_case_title.lower())
    )

    logger.info(f"[{runtime_context.analysis_id if runtime_context else 'unknown'}] _derive_impacted_test_cases DONE: {len(impacted_cases[:50])} impacted tests returned")
    return impacted_cases[:50]


def _generate_summary_stats(
    impacted_test_cases: List[ImpactedTestCase],
) -> SummaryStats:
    """Generate summary statistics from impacted test cases."""
    
    high_count = sum(1 for tc in impacted_test_cases if tc.impact_level == "High")
    medium_count = sum(1 for tc in impacted_test_cases if tc.impact_level == "Medium")
    low_count = sum(1 for tc in impacted_test_cases if tc.impact_level == "Low")
    
    coverage_types = {tc.coverage_type.lower() for tc in impacted_test_cases if tc.coverage_type}
    coverage_gaps: List[CoverageGap] = []

    if "negative" not in coverage_types:
        coverage_gaps.append(
            CoverageGap(
                gap_id="GAP-NEGATIVE",
                description="Negative path coverage appears limited for the impacted scope",
                affected_area="Validation and error handling",
                severity="High" if high_count > 0 else "Medium",
                suggested_test_count=max(1, min(4, len(impacted_test_cases) // 2 or 1)),
            )
        )

    if "edge case" not in coverage_types:
        coverage_gaps.append(
            CoverageGap(
                gap_id="GAP-EDGE",
                description="Edge-condition scenarios are not sufficiently represented",
                affected_area="Boundary and resilience",
                severity="Medium",
                suggested_test_count=max(1, min(3, len(impacted_test_cases) // 3 or 1)),
            )
        )

    if high_count >= max(1, len(impacted_test_cases) // 2):
        coverage_gaps.append(
            CoverageGap(
                gap_id="GAP-REGRESSION",
                description="High-impact concentration suggests regression pack hardening is needed",
                affected_area="Regression suite",
                severity="High",
                suggested_test_count=max(2, min(6, high_count)),
            )
        )

    gap_penalty = min(45.0, len(coverage_gaps) * 9.0)
    coverage_percentage = max(35.0, min(98.0, 92.0 - gap_penalty + (len(impacted_test_cases) * 0.5)))
    
    return SummaryStats(
        total_impacted_test_cases=len(impacted_test_cases),
        high_impact_count=high_count,
        medium_impact_count=medium_count,
        low_impact_count=low_count,
        coverage_percentage=round(coverage_percentage, 1),
        coverage_gaps=coverage_gaps,
        optimization_opportunities=[
            "Consolidate duplicate impacted tests by scenario tag and expected outcome",
            "Prioritize automation for Must Have and Should Have impacted tests before broader regression",
            "Link generated tests back to affected requirements for traceability coverage",
        ],
    )


def _generate_new_test_cases(
    change_request: str,
    impacted_test_cases: List[ImpactedTestCase],
    coverage_gaps: List[CoverageGap],
    llm_model: str,
    llm_temperature: float,
    llm_provider: Optional[str],
    llm_api_key: Optional[str],
    llm_endpoint: Optional[str],
    kb_project_ids: Optional[List[str]],
    kb_enabled: bool,
) -> List[GeneratedTestCase]:
    """
    Generate new test cases to cover identified gaps.
    Uses DeepSpeci for requirement analysis and CaseGeni for test generation.
    """
    
    generated = _generate_tests_via_casegeni(
        change_request=change_request,
        impacted_test_cases=impacted_test_cases,
        coverage_gaps=coverage_gaps,
        llm_model=llm_model,
        llm_temperature=llm_temperature,
        llm_provider=llm_provider,
        llm_api_key=llm_api_key,
        llm_endpoint=llm_endpoint,
        kb_project_ids=kb_project_ids,
        kb_enabled=kb_enabled,
    )
    return generated


def _normalized_kb_project_ids(project_ids: Optional[List[str]]) -> List[str]:
    ids = [p for p in (project_ids or ["global"]) if isinstance(p, str) and p.strip()]
    filtered = [p for p in ids if not p.startswith("connector::")]
    return filtered or ["global"]


def _kb_search(
    query: str,
    project_id: str,
    limit: int = 12,
    runtime_context: Optional[_AnalysisRuntimeContext] = None,
) -> List[dict[str, Any]]:
    cache_key = (query, project_id, limit)
    if runtime_context and cache_key in runtime_context.kb_cache:
        logger.info(
            "[ImpactAnalyzer][%s] KB cache hit project_id=%s limit=%s",
            runtime_context.analysis_id,
            project_id,
            limit,
        )
        return runtime_context.kb_cache[cache_key]

    try:
        payload: dict[str, Any] = {
            "query": query,
            "project_id": project_id,
            "limit": limit,
            "search_mode": "hybrid",
            "filters": {"min_score": 0.2},
        }
        if runtime_context:
            logger.info(
                "[ImpactAnalyzer][%s] KB search start project_id=%s limit=%s",
                runtime_context.analysis_id,
                project_id,
                limit,
            )
        resp = httpx.post(f"{KB_BASE_URL}/api/search", json=payload, timeout=30)
        if resp.status_code != 200:
            logger.warning("[ImpactAnalyzer] KB search failed (%s): %s", resp.status_code, resp.text[:200])
            return []
        data = resp.json() or {}
        items = data.get("items") or data.get("results") or data.get("chunks") or []
        normalized = [it for it in items if isinstance(it, dict)]
        if runtime_context:
            runtime_context.kb_cache[cache_key] = normalized
            logger.info(
                "[ImpactAnalyzer][%s] KB search done project_id=%s returned=%s",
                runtime_context.analysis_id,
                project_id,
                len(normalized),
            )
        return normalized
    except Exception as exc:
        logger.warning("[ImpactAnalyzer] KB search exception: %s", exc)
        return []


def _infer_priority(text: str) -> str:
    t = text.lower()
    if any(k in t for k in ["critical", "auth", "payment", "security", "login", "p0"]):
        return "Must Have"
    if any(k in t for k in ["high", "session", "transaction", "p1"]):
        return "Should Have"
    if any(k in t for k in ["medium", "api", "integration", "p2"]):
        return "Could Have"
    return "Exclusions"


def _infer_impact(score: float) -> str:
    if score >= 0.8:
        return "High"
    if score >= 0.5:
        return "Medium"
    return "Low"


def _normalize_impact_level_text(value: str) -> str:
    text = (value or "").strip().lower()
    if text.startswith("high"):
        return "High"
    if text.startswith("medium"):
        return "Medium"
    if text.startswith("low"):
        return "Low"
    if text.startswith("not"):
        return "Not Impacted"
    return ""


def _resolve_rerank_llm_config(
    llm_model: str,
    llm_provider: Optional[str],
    llm_api_key: Optional[str],
    llm_endpoint: Optional[str],
) -> Optional[dict[str, str]]:
    provider = (llm_provider or os.getenv("LLM_PROVIDER", "google")).strip().lower().replace("-", "_")
    model = (llm_model or "").strip() or os.getenv("GOOGLE_MODEL", "gemini-2.5-flash")

    if provider in {"azure", "azure_foundry"}:
        endpoint = (llm_endpoint or "").strip() or os.getenv("AZURE_OPENAI_ENDPOINT", "").strip()
        api_key = (llm_api_key or "").strip() or os.getenv("AZURE_OPENAI_API_KEY", "").strip()
        if not endpoint or not api_key:
            return None
        base = endpoint.rstrip("/")
        if not any(seg in base.lower() for seg in ["/openai/v1", "/openai/responses", "/openai/deployments"]):
            if "services.ai.azure.com" in base.lower():
                base = f"{base}/openai/v1"
            else:
                base = f"{base}/openai/v1"
        return {
            "provider": provider,
            "model": model,
            "base_url": base,
            "api_key": api_key,
            "auth_header": "api-key",
        }

    if provider == "openai":
        api_key = (llm_api_key or "").strip() or os.getenv("OPENAI_API_KEY", "").strip()
        if not api_key:
            return None
        return {
            "provider": provider,
            "model": model or "gpt-4o-mini",
            "base_url": "https://api.openai.com/v1",
            "api_key": api_key,
            "auth_header": "authorization",
        }

    api_key = (llm_api_key or "").strip() or os.getenv("GOOGLE_API_KEY", "").strip()
    if not api_key:
        return None
    return {
        "provider": "google",
        "model": model or os.getenv("GOOGLE_MODEL", "gemini-2.5-flash"),
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
        "api_key": api_key,
        "auth_header": "authorization",
    }


def _call_openai_compatible_json(
    llm_cfg: dict[str, str],
    system_prompt: str,
    user_prompt: str,
    temperature: float,
) -> Optional[dict[str, Any]]:
    try:
        headers = {"Content-Type": "application/json"}
        auth_header = llm_cfg.get("auth_header", "authorization")
        if auth_header == "api-key":
            headers["api-key"] = llm_cfg["api_key"]
        else:
            headers["Authorization"] = f"Bearer {llm_cfg['api_key']}"

        payload: dict[str, Any] = {
            "model": llm_cfg["model"],
            "temperature": max(0.0, min(1.0, float(temperature))),
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }

        resp = httpx.post(
            f"{llm_cfg['base_url'].rstrip('/')}/chat/completions",
            headers=headers,
            json=payload,
            timeout=45,
        )
        if resp.status_code >= 400:
            logger.warning("[ImpactAnalyzer] LLM rerank call failed (%s): %s", resp.status_code, resp.text[:300])
            return None
        data = resp.json() or {}
        choices = data.get("choices") or []
        if not choices:
            return None
        msg = choices[0].get("message") if isinstance(choices[0], dict) else None
        content = msg.get("content") if isinstance(msg, dict) else None
        if not isinstance(content, str) or not content.strip():
            return None
        parsed = json.loads(content)
        return parsed if isinstance(parsed, dict) else None
    except Exception as exc:
        logger.warning("[ImpactAnalyzer] LLM rerank exception: %s", exc)
        return None


def _rerank_impacted_test_cases_with_llm(
    change_request: str,
    impacted_test_cases: List[ImpactedTestCase],
    llm_model: str,
    llm_temperature: float,
    llm_provider: Optional[str],
    llm_api_key: Optional[str],
    llm_endpoint: Optional[str],
) -> List[ImpactedTestCase]:
    if not impacted_test_cases:
        return impacted_test_cases

    llm_cfg = _resolve_rerank_llm_config(
        llm_model=llm_model,
        llm_provider=llm_provider,
        llm_api_key=llm_api_key,
        llm_endpoint=llm_endpoint,
    )
    if not llm_cfg:
        return impacted_test_cases

    items_payload = [
        {
            "id": tc.test_case_id,
            "title": tc.test_case_title,
            "impact_level": tc.impact_level,
            "impact_reason": tc.impact_reason,
            "impact_primary_reason": tc.impact_primary_reason,
            "impact_evidence": tc.impact_evidence or [],
            "linked_requirement_title": tc.linked_requirement_title,
            "linked_business_rules": tc.linked_business_rules or [],
            "expected_result": tc.expected_result,
        }
        for tc in impacted_test_cases[:60]
    ]

    system_prompt = (
        "You are a senior QA impact analyst. Given a change request and candidate impacted test cases, "
        "decide which test cases are actually impacted. Return STRICT JSON only."
    )
    user_prompt = (
        "Change Request:\n"
        f"{change_request}\n\n"
        "Candidate Tests JSON:\n"
        f"{json.dumps(items_payload, ensure_ascii=False)}\n\n"
        "Return JSON with this shape:\n"
        "{\n"
        "  \"decisions\": [\n"
        "    {\"id\": \"...\", \"impact_level\": \"High|Medium|Low|Not Impacted\", \"reason\": \"short reason\", \"evidence\": [\"...\"], \"why_not_lower\": \"...\", \"why_not_higher\": \"...\"}\n"
        "  ]\n"
        "}\n"
        "Rules: Keep only relevant impacted tests. If unsure mark Low, not Not Impacted. evidence should be concrete and tied to CR impact."
    )

    logger.info(f"[Impact Analyzer] Calling LLM for reranking decision...")
    parsed = _call_openai_compatible_json(
        llm_cfg=llm_cfg,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        temperature=min(max(float(llm_temperature), 0.0), 0.4),
    )
    if not parsed:
        logger.warning(f"[Impact Analyzer] LLM call returned no result, falling back to KB results")
        return impacted_test_cases
    
    logger.info(f"[Impact Analyzer] LLM response parsed successfully")

    decisions_raw = parsed.get("decisions") if isinstance(parsed, dict) else None
    if not isinstance(decisions_raw, list):
        logger.warning(f"[Impact Analyzer] LLM response missing 'decisions' array, falling back to KB results")
        return impacted_test_cases

    logger.info(f"[Impact Analyzer] LLM returned {len(decisions_raw)} decisions")

    decision_map: dict[str, dict[str, Any]] = {}
    for row in decisions_raw:
        if not isinstance(row, dict):
            continue
        tc_id = str(row.get("id") or "").strip()
        if not tc_id:
            continue
        impact_level = _normalize_impact_level_text(str(row.get("impact_level") or ""))
        reason = str(row.get("reason") or "").strip()
        evidence = row.get("evidence") if isinstance(row.get("evidence"), list) else []
        evidence_list = [str(item).strip() for item in evidence if str(item).strip()][:6]
        why_not_lower = str(row.get("why_not_lower") or "").strip()
        why_not_higher = str(row.get("why_not_higher") or "").strip()
        decision_map[tc_id] = {
            "impact_level": impact_level,
            "reason": reason,
            "evidence": evidence_list,
            "why_not_lower": why_not_lower,
            "why_not_higher": why_not_higher,
        }

    if not decision_map:
        logger.warning(f"[Impact Analyzer] No valid decisions parsed from LLM response, falling back to KB results")
        return impacted_test_cases
    
    logger.info(f"[Impact Analyzer] Parsed {len(decision_map)} decisions from LLM")

    reranked: List[ImpactedTestCase] = []
    filtered_count = 0
    for tc in impacted_test_cases:
        decision = decision_map.get(tc.test_case_id)
        if not decision:
            reranked.append(tc)
            continue
        if decision.get("impact_level") == "Not Impacted":
            logger.info(f"[Impact Analyzer]   → Test {tc.test_case_id} filtered as 'Not Impacted'")
            filtered_count += 1
            continue
        new_level = decision.get("impact_level") or tc.impact_level
        new_reason = decision.get("reason") or tc.impact_reason
        new_evidence = decision.get("evidence") or tc.impact_evidence or []
        new_why_not_lower = decision.get("why_not_lower") or tc.why_not_lower
        new_why_not_higher = decision.get("why_not_higher") or tc.why_not_higher
        level_changed = new_level != tc.impact_level
        if level_changed:
            logger.info(f"[Impact Analyzer]   → Test {tc.test_case_id}: {tc.impact_level} → {new_level} (reason: {new_reason[:60]}...)")
        tc.impact_level = new_level
        tc.impact_reason = new_reason
        tc.impact_primary_reason = new_reason
        tc.impact_evidence = new_evidence
        tc.why_not_lower = new_why_not_lower
        tc.why_not_higher = new_why_not_higher
        tc.impact_decision_source = "llm_rerank"
        reranked.append(tc)

    logger.info(f"[Impact Analyzer] LLM reranking complete: {len(impacted_test_cases)} → {len(reranked)} tests (filtered {filtered_count})")
    return reranked or impacted_test_cases


def _coerce_to_str_list(value: Any) -> Optional[List[str]]:
    if value is None:
        return None
    if isinstance(value, list):
        cleaned = [str(item).strip() for item in value if str(item).strip()]
        return cleaned or None
    text = str(value).strip()
    if not text:
        return None
    parts = [segment.strip(" -*#\t") for segment in re.split(r"\r?\n|\s*[;|]\s*", text) if segment.strip()]
    return parts or [text]


def _extract_test_steps(metadata: dict[str, Any], content: str) -> Optional[List[str]]:
    candidates = [
        metadata.get("test_steps"),
        metadata.get("testSteps"),
        metadata.get("steps"),
        metadata.get("procedure"),
        metadata.get("actions"),
    ]
    for candidate in candidates:
        steps = _coerce_to_str_list(candidate)
        if steps:
            return steps

    if not content:
        return None

    extracted: List[str] = []
    for raw_line in str(content).splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if re.match(r"^(step\s*\d+|\d+[\.)]|[-*])\s+", line, flags=re.IGNORECASE):
            cleaned = re.sub(r"^(step\s*\d+|\d+[\.)]|[-*])\s*", "", line, flags=re.IGNORECASE).strip()
            if cleaned:
                extracted.append(cleaned)
    return extracted or None


def _normalize_id_like(value: str) -> str:
    return re.sub(r"[^a-zA-Z0-9]", "", value or "").lower()


def _is_generic_impact_text(value: str) -> bool:
    return bool(re.match(r"^(high|medium|low)\s+impact\s*:", (value or "").strip(), flags=re.IGNORECASE))


def _clean_title_candidate(value: str, test_case_id: str) -> str:
    if not value:
        return ""
    text = str(value).strip()
    if not text:
        return ""

    escaped_id = re.escape(test_case_id)
    text = re.sub(rf"^(?:\[?{escaped_id}\]?[\s|:_-]*)+", "", text, flags=re.IGNORECASE).strip()
    text = re.sub(r"\s{2,}", " ", text)

    if not text:
        return ""
    if _normalize_id_like(text) == _normalize_id_like(test_case_id):
        return ""
    if _is_generic_impact_text(text):
        return ""
    return text


def _extract_content_title(content: str, test_case_id: str) -> str:
    if not content:
        return ""

    lines = [ln.strip() for ln in str(content).splitlines()]
    for line in lines:
        if not line:
            continue
        line = re.sub(r"^[-*#>\d\.\)\s]+", "", line).strip()
        if len(line) < 8:
            continue
        cleaned = _clean_title_candidate(line, test_case_id)
        if not cleaned:
            continue
        if re.match(r"^(description|summary|details|expected|steps?)\s*:", cleaned, flags=re.IGNORECASE):
            cleaned = re.sub(r"^[^:]+:\s*", "", cleaned).strip()
        if cleaned:
            return cleaned[:180]

    sentence = re.split(r"[\.!?]\s+", str(content).strip())[0].strip()
    return _clean_title_candidate(sentence[:180], test_case_id)


def _resolve_test_case_title(metadata: dict[str, Any], item: dict[str, Any], content: str, test_case_id: str, idx: int) -> str:
    candidates = [
        metadata.get("test_case_title"),
        metadata.get("scenario"),
        metadata.get("scenario_title"),
        metadata.get("summary"),
        metadata.get("defect_summary"),
        metadata.get("issue_summary"),
        metadata.get("requirement_title"),
        metadata.get("linked_requirement_title"),
        metadata.get("title"),
        item.get("title"),
        item.get("source"),
    ]

    for candidate in candidates:
        cleaned = _clean_title_candidate(str(candidate or ""), test_case_id)
        if cleaned:
            return cleaned

    extracted = _extract_content_title(content, test_case_id)
    if extracted:
        return extracted

    return f"Impacted scenario {idx}"


def _to_impacted_test_case(item: dict[str, Any], change_request: str, idx: int) -> Optional[ImpactedTestCase]:
    metadata = item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
    content = item.get("content") or item.get("text") or item.get("chunk") or ""
    test_case_id = (
        metadata.get("test_case_id")
        or item.get("external_id")
        or f"TC-KB-{idx:03d}"
    )

    title = _resolve_test_case_title(metadata, item, content, str(test_case_id), idx)
    if not title and not content:
        return None

    score_raw = item.get("score") or item.get("similarity_score") or metadata.get("score") or 0.4
    try:
        score = float(score_raw)
    except Exception:
        score = 0.4

    joined = f"{title} {content}"
    coverage_type = metadata.get("coverage_type") or ("Negative" if "negative" in joined.lower() else "Positive")

    def _ensure_list(v: Any) -> Optional[List[str]]:
        if v is None:
            return None
        if isinstance(v, list):
            return [str(x) for x in v if str(x).strip()]
        return [str(v)] if str(v).strip() else None

    reason = (
        f"Matched Knowledge Base artifact for requested change scope. "
        f"Relevance={score:.2f} against current change request."
    )

    base_evidence: List[str] = [
        f"Knowledge-base relevance score: {score:.2f}.",
        "Candidate retrieved via hybrid semantic + keyword search.",
    ]
    requirement_title = metadata.get("requirement_title") or metadata.get("linked_requirement_title")
    if requirement_title:
        base_evidence.append(f"Linked requirement: {str(requirement_title).strip()}.")
    business_rules_raw = metadata.get("business_rules") or metadata.get("linked_business_rules")
    if isinstance(business_rules_raw, list) and business_rules_raw:
        base_evidence.append(f"Business rules linked: {len([r for r in business_rules_raw if str(r).strip()])}.")

    if score >= 0.8:
        why_not_lower = "Not lower because relevance is strong and directly aligned with change scope."
        why_not_higher = "Already classified as High based on strongest retrieved relevance."
    elif score >= 0.5:
        why_not_lower = "Not lower because retrieval confidence is moderate with direct matching context."
        why_not_higher = "Not High because match confidence is moderate, not dominant."
    else:
        why_not_lower = "Already classified as Low due to weak or indirect retrieval confidence."
        why_not_higher = "Not higher because retrieval confidence is currently low."

    preconditions = _coerce_to_str_list(
        metadata.get("preconditions")
        or metadata.get("pre_conditions")
        or metadata.get("preConditions")
        or metadata.get("prerequisites")
    )
    test_data = _coerce_to_str_list(
        metadata.get("test_data")
        or metadata.get("testData")
        or metadata.get("data")
        or metadata.get("sample_data")
    )
    expected_result_raw = (
        metadata.get("expected_result")
        or metadata.get("expectedResult")
        or metadata.get("expected")
        or metadata.get("result")
        or metadata.get("outcome")
    )
    expected_result = str(expected_result_raw).strip() if expected_result_raw else None
    test_steps = _extract_test_steps(metadata, str(content))

    return ImpactedTestCase(
        test_case_id=str(test_case_id),
        test_case_title=str(title) if title else f"Impacted scenario derived from KB item {idx}",
        preconditions=preconditions,
        test_data=test_data,
        expected_result=expected_result,
        test_steps=test_steps,
        priority=_infer_priority(joined),
        impact_level=_infer_impact(score),
        impact_reason=reason,
        impact_primary_reason=reason,
        impact_evidence=base_evidence,
        why_not_lower=why_not_lower,
        why_not_higher=why_not_higher,
        impact_decision_source="knowledge_base",
        linked_requirement_id=metadata.get("requirement_id") or metadata.get("linked_requirement_id"),
        linked_requirement_title=metadata.get("requirement_title") or metadata.get("linked_requirement_title"),
        linked_user_story_ids=_ensure_list(metadata.get("user_story_ids") or metadata.get("linked_user_story_ids")),
        linked_defect_ids=_ensure_list(metadata.get("defect_ids") or metadata.get("linked_defect_ids")),
        linked_business_rules=_ensure_list(metadata.get("business_rules") or metadata.get("linked_business_rules")),
        coverage_type=str(coverage_type),
    )


def _extract_casegeni_result_from_sse(lines: Any) -> Optional[dict[str, Any]]:
    for line in lines:
        if not line:
            continue
        if isinstance(line, bytes):
            try:
                line = line.decode("utf-8", errors="replace")
            except Exception:
                continue
        if not isinstance(line, str) or not line.startswith("data: "):
            continue
        raw = line[6:]
        try:
            evt = json.loads(raw)
        except Exception:
            continue
        if evt.get("event") == "complete":
            result = evt.get("result")
            if isinstance(result, dict):
                return result
        if evt.get("event") == "error":
            logger.warning("[ImpactAnalyzer] CaseGeni stream error: %s", evt.get("detail") or evt)
            return None
    return None


def _format_casegeni_input(change_request: str) -> str:
    return (
        "# Impact Analyzer Request\n\n"
        f"Change Request:\n{change_request}\n\n"
        "## Impact Context Objective\n"
        "Use the impacted tests and KG/KB relation context to generate high-value net-new tests for the change request.\n\n"
        "## Generation Constraints\n"
        "- Do NOT generate test cases that validate generation policy/configuration itself.\n"
        "- Do NOT generate test cases whose titles or expected outcomes are about: scenario titles, instructional wording, outcome wording, title length, title format, save/rejection of input fields, or any other UI validation of the test authoring tool itself.\n"
        "- Examples of FORBIDDEN titles (never generate these or anything similar):\n"
        "    * 'Concise scenario title and expected outcome are saved successfully'\n"
        "    * 'Blank scenario title is rejected on save'\n"
        "    * 'Instructional wording in expected outcome is flagged'\n"
        "    * 'Long precise scenario title is saved without truncation'\n"
        "- Treat layer/type/allowlist/exclusion controls as internal generation rules, not test scenarios.\n"
        "- Ignore instruction phrasing and control metadata; generate only business-behavior test cases from the CR and impacted context.\n"
        "- Focus on business behavior and user/system outcomes impacted by the CR.\n"
        "- Keep scenarios precise and execution-ready; avoid meta/instructional wording in titles and expected outcomes.\n"
    )


def _build_casegeni_analysis_context(
    change_request: str,
    impacted_test_cases: List[ImpactedTestCase],
    kb_project_ids: Optional[List[str]],
) -> dict[str, Any]:
    project_ids = _normalized_kb_project_ids(kb_project_ids)

    impacted = [
        {
            "test_case_id": tc.test_case_id,
            "test_case_title": tc.test_case_title,
            "priority": tc.priority,
            "impact_level": tc.impact_level,
            "impact_reason": tc.impact_reason,
            "coverage_type": tc.coverage_type,
            "linked_requirement_id": tc.linked_requirement_id,
            "linked_requirement_title": tc.linked_requirement_title,
            "linked_user_story_ids": tc.linked_user_story_ids or [],
            "linked_defect_ids": tc.linked_defect_ids or [],
            "linked_business_rules": tc.linked_business_rules or [],
        }
        for tc in impacted_test_cases
    ]

    relation_hints: dict[str, list[str]] = {
        "requirement_ids": sorted({
            str(tc.linked_requirement_id).strip()
            for tc in impacted_test_cases
            if tc.linked_requirement_id and str(tc.linked_requirement_id).strip()
        }),
        "user_story_ids": sorted({
            str(story_id).strip()
            for tc in impacted_test_cases
            for story_id in (tc.linked_user_story_ids or [])
            if str(story_id).strip()
        }),
        "business_rules": sorted({
            str(rule).strip()
            for tc in impacted_test_cases
            for rule in (tc.linked_business_rules or [])
            if str(rule).strip()
        }),
    }

    return {
        "change_request": change_request,
        "kb_project_ids": project_ids,
        "impacted_tests": impacted,
        "kg_relation_context": relation_hints,
    }


def _infer_allowed_layers(
    change_request: str,
    impacted_test_cases: List[ImpactedTestCase],
) -> List[str]:
    cr = (change_request or "").lower()

    keyword_map = {
        "API": [
            r"\bapi\b",
            r"\bendpoints?\b",
            r"\brest\b",
            r"\bgraphql\b",
            r"\bwebhook\b",
            r"\bhttp\b",
            r"\brequest payload\b",
            r"\bresponse body\b",
            r"\bstatus code\b",
            r"\bjson response\b",
            r"\bauth token\b",
        ],
        "Database": [
            r"\bdatabase\b",
            r"\bdb\b",
            r"\bsql\b",
            r"\bquery\b",
            r"\bschema\b",
            r"\btable\b",
            r"\bcolumn\b",
            r"\bmigration\b",
            r"\bindex\b",
            r"\btransaction\b",
            r"\bpersist(?:ed|ence)?\b",
        ],
        "ETL": [
            r"\betl\b",
            r"\bpipeline\b",
            r"\bbatch\b",
            r"\bingest(?:ion)?\b",
            r"\btransform\b",
            r"\bwarehouse\b",
            r"\bdata sync\b",
            r"\bloader\b",
            r"\bdownstream\b",
            r"\breconciliation\b",
        ],
    }

    allowed: List[str] = ["UI"]

    def has_any_pattern(text: str, patterns: List[str]) -> bool:
        return any(re.search(pattern, text, flags=re.IGNORECASE) for pattern in patterns)

    evidence_text = " ".join(
        filter(
            None,
            [
                cr,
                *[
                    " ".join(
                        filter(
                            None,
                            [
                                str(tc.test_case_title or ""),
                                str(tc.expected_result or ""),
                                " ".join(tc.test_steps or []),
                                str(tc.linked_requirement_title or ""),
                                " ".join(tc.linked_business_rules or []),
                            ],
                        )
                    )
                    for tc in impacted_test_cases
                ],
            ],
        )
    ).lower()

    for layer_name, patterns in keyword_map.items():
        if has_any_pattern(evidence_text, patterns):
            allowed.append(layer_name)

    # Preserve order and uniqueness
    seen: set[str] = set()
    ordered = [layer for layer in allowed if not (layer in seen or seen.add(layer))]
    return ordered or ["UI"]


def _to_generated_test_case(tc: dict[str, Any], idx: int) -> Optional[GeneratedTestCase]:
    def _normalize_text(value: Any) -> str:
        return re.sub(r"\s+", " ", str(value or "")).strip()

    def _is_instructional_or_policy_text(value: Any) -> bool:
        text = _normalize_text(value).lower()
        if not text:
            return False

        policy_terms = [
            "test case title",
            "instructional language",
            "instructional wording",
            "outcome-only title",
            "wording in the title",
            "wording in expected",
            "wording in the expected",
            "empty title",
            "empty test case",
            "scenario title",
            "expected outcome is",
            "expected outcome are",
            "saved successfully" if "title" in text or "scenario" in text else "__no_match__",
            "rejected on save",
            "flagged on",
            "saved without truncation",
            "is rejected on",
            "is flagged",
        ]
        if any(term in text for term in policy_terms if term != "__no_match__"):
            return True

        # Patterns like "<adjective> scenario/title is <verb> on <action>"
        if re.search(
            r"\b(scenario|title|outcome|wording)\b.{0,40}\b(saved|rejected|flagged|truncated|accepted)\b",
            text,
        ):
            return True

        if re.match(r"^(accept|reject)\b", text) and "title" in text:
            return True

        return False

    def _first_valid_text(*candidates: Any) -> Optional[str]:
        for candidate in candidates:
            cleaned = _normalize_text(candidate)
            if cleaned and not _is_instructional_or_policy_text(cleaned):
                return cleaned
        return None

    title = _first_valid_text(tc.get("title"), tc.get("test_case_title"), tc.get("name"))
    if not title:
        return None

    tc_id = tc.get("test_id") or tc.get("id") or tc.get("test_case_id") or f"GEN-TC-{idx:03d}"
    objective = _first_valid_text(tc.get("objective"), tc.get("description")) or ""
    priority = str(tc.get("priority") or "P2").strip() or "P2"

    ac: List[str] = []
    raw_steps = tc.get("steps")
    if isinstance(raw_steps, list):
        for s in raw_steps[:6]:
            if isinstance(s, dict):
                step_txt = s.get("step") or s.get("action") or s.get("description")
                expected_txt = s.get("expected") or s.get("expected_result")
                valid_step = _first_valid_text(step_txt)
                valid_expected = _first_valid_text(expected_txt)
                if valid_step and valid_expected:
                    ac.append(f"When {valid_step}, then {valid_expected}")
                elif valid_step:
                    ac.append(valid_step)
            elif isinstance(s, str):
                valid_line = _first_valid_text(s)
                if valid_line:
                    ac.append(valid_line)

    expected = _first_valid_text(tc.get("expected_result"), tc.get("expected"))
    if not ac:
        if expected:
            ac = [f"Then {expected}"]
        elif objective:
            ac = [objective]
        else:
            return None

    def _to_str_list(value: Any) -> Optional[List[str]]:
        if value is None:
            return None
        if isinstance(value, list):
            cleaned = [str(v).strip() for v in value if str(v).strip()]
            return cleaned or None
        text = str(value).strip()
        return [text] if text else None

    preconditions = _to_str_list(tc.get("preconditions"))
    test_data = _to_str_list(tc.get("test_data"))
    expected_result = expected
    layer_raw = tc.get("test_case_layer") or tc.get("layer") or "UI"
    scenario_type_raw = tc.get("scenario_type") or tc.get("test_type") or "Functional"
    layer = str(layer_raw).strip() or "UI"
    scenario_type = str(scenario_type_raw).strip() or "Functional"

    return GeneratedTestCase(
        test_case_id=str(tc_id),
        test_case_title=str(title),
        description=str(objective),
        preconditions=preconditions,
        test_data=test_data,
        expected_result=expected_result,
        acceptance_criteria=ac,
        priority=priority,
        scenario_type=scenario_type,
        layer=layer,
        generated_by="casegeni",
    )


def _tokenize_relevance_text(text: str) -> set[str]:
    words = re.findall(r"[a-z0-9]+", (text or "").lower())
    stop_words = {
        "the", "and", "for", "with", "from", "that", "this", "your", "into", "over", "under", "when",
        "then", "are", "is", "was", "were", "be", "to", "of", "in", "on", "a", "an", "as", "by", "or",
        "at", "it", "its", "new", "test", "case", "cases", "user", "system", "flow", "scenario",
    }
    return {w for w in words if len(w) > 2 and w not in stop_words}


def _compute_relevance_score(change_request: str, test_case: GeneratedTestCase) -> int:
    cr_tokens = _tokenize_relevance_text(change_request)
    if not cr_tokens:
        return 0

    body_text = " ".join(
        [
            test_case.test_case_title or "",
            test_case.description or "",
            test_case.expected_result or "",
            " ".join(test_case.acceptance_criteria or []),
        ]
    )
    tc_tokens = _tokenize_relevance_text(body_text)
    return len(cr_tokens.intersection(tc_tokens))


def _order_and_renumber_generated_tests(
    change_request: str,
    generated: List[GeneratedTestCase],
) -> List[GeneratedTestCase]:
    ranked: List[tuple[GeneratedTestCase, int, int, bool, bool]] = []
    for idx, tc in enumerate(generated):
        scenario = str(tc.scenario_type or "").strip().lower()
        is_positive = scenario == "positive"
        relevance = _compute_relevance_score(change_request, tc)
        is_cr_relevant_positive = is_positive and relevance > 0
        ranked.append((tc, idx, relevance, is_cr_relevant_positive, is_positive))

    ranked.sort(key=lambda item: (0 if item[3] else 1 if item[4] else 2, -item[2], item[1]))
    ordered = [item[0] for item in ranked]

    for seq, tc in enumerate(ordered, start=1):
        tc.test_case_id = f"GEN-TC-{seq:03d}"

    return ordered


def _generate_tests_via_casegeni(
    change_request: str,
    impacted_test_cases: List[ImpactedTestCase],
    coverage_gaps: List[CoverageGap],
    llm_model: str,
    llm_temperature: float,
    llm_provider: Optional[str],
    llm_api_key: Optional[str],
    llm_endpoint: Optional[str],
    kb_project_ids: Optional[List[str]],
    kb_enabled: bool,
) -> List[GeneratedTestCase]:
    allowed_layers = _infer_allowed_layers(change_request, impacted_test_cases)

    analysis_context = _build_casegeni_analysis_context(
        change_request=change_request,
        impacted_test_cases=impacted_test_cases,
        kb_project_ids=kb_project_ids,
    )
    analysis_context["allowed_layers"] = allowed_layers

    payload: dict[str, Any] = {
        "text": _format_casegeni_input(change_request),
        "analysis_context": analysis_context,
        "execution_mode": "online",
        "reviewer_mode": "online",
        "layers": allowed_layers,
        "test_types": ["Functional"],
        "nf_subtypes": [],
        "execution_tags": ["Regression", "Smoke"],
        "max_test_count": 200,
        "max_per_ac": 8,
        "use_llm": True,
        "llm_model": llm_model,
        "llm_temperature": llm_temperature,
        "llm_provider": llm_provider,
        "llm_api_key": llm_api_key,
        "llm_endpoint": llm_endpoint,
        "kb_enabled": kb_enabled,
        "kb_project_ids": _normalized_kb_project_ids(kb_project_ids),
    }

    try:
        with httpx.stream(
            "POST",
            f"{CASEGENI_URL}/generate/stream",
            json=payload,
            timeout=240,
        ) as resp:
            if resp.status_code != 200:
                body = resp.read().decode("utf-8", errors="replace")
                logger.warning("[ImpactAnalyzer] CaseGeni call failed (%s): %s", resp.status_code, body[:300])
                return []

            result = _extract_casegeni_result_from_sse(resp.iter_lines())
            if not result:
                return []

        test_cases = result.get("test_cases")
        if not isinstance(test_cases, list):
            return []

        generated: List[GeneratedTestCase] = []
        allowed_lower = {l.lower() for l in allowed_layers}
        for idx, tc in enumerate(test_cases, start=1):
            if not isinstance(tc, dict):
                continue
            layer = str(tc.get("test_case_layer") or tc.get("layer") or "ui").strip().lower()
            scenario_type = str(tc.get("scenario_type") or "").strip().lower()
            if layer and layer not in allowed_lower:
                continue
            mapped = _to_generated_test_case(tc, idx)
            if mapped:
                generated.append(mapped)

        return _order_and_renumber_generated_tests(change_request, generated)
    except Exception as exc:
        logger.warning("[ImpactAnalyzer] CaseGeni integration exception: %s", exc)
        return []
