"""
AI Analysis API routes — exposes all AI-powered features.

Endpoints:
  POST /api/analysis/{run_id}         — trigger full AI analysis for a completed run
  GET  /api/analysis/{run_id}         — get cached analysis results
  GET  /api/analysis/{run_id}/narration    — visual diff narration only
  GET  /api/analysis/{run_id}/compliance   — compliance score only
  GET  /api/analysis/{run_id}/components   — component matching only
  GET  /api/analysis/{run_id}/tokens       — design token validation only
  GET  /api/analysis/{run_id}/accessibility — accessibility audit only
  GET  /api/analysis/{run_id}/css-fixes    — CSS fix suggestions only
  GET  /api/analysis/standards             — available design standards reference
  GET  /api/trends                         — historical trend dashboard data
  GET  /api/trends/page                    — per-page trend history
  POST /api/crawl/discover                 — discover pages on a target site
  POST /api/crawl/frames                   — get Figma file frames
  POST /api/crawl/map                      — auto-map Figma frames to site pages
  POST /api/figma-comments/{run_id}        — post results back to Figma
"""
import json
import logging
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from app.core.paths import run_dir, STORAGE_DIR
from app.repositories import run_repository
from app.services import ai_analysis_service, trend_service, crawl_service, figma_comment_service

logger = logging.getLogger(__name__)
router = APIRouter(tags=["AI Analysis"])

# ── Analysis cache ────────────────────────────────────────────────────────────

ANALYSIS_CACHE_DIR = STORAGE_DIR / "analysis"


def _get_cached_analysis(run_id: str) -> Optional[dict]:
    """Load cached analysis from disk."""
    cache_file = ANALYSIS_CACHE_DIR / f"{run_id}.json"
    if cache_file.exists():
        try:
            return json.loads(cache_file.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            pass
    return None


def _save_analysis_cache(run_id: str, data: dict) -> None:
    """Persist analysis results to disk."""
    ANALYSIS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_file = ANALYSIS_CACHE_DIR / f"{run_id}.json"
    cache_file.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


# ── Design Standards Reference (must be before {run_id} routes) ───────────────


@router.get("/analysis/standards")
async def get_design_standards():
    """Return the available design standards reference used for compliance scoring."""
    return {
        "standards": ai_analysis_service.DESIGN_STANDARDS,
        "recommendedModel": {
            "primary": "GPT-4o (OpenAI) — Best vision accuracy for UI comparison",
            "alternatives": [
                "Gemini 2.5 Flash (Google) — Fastest, good accuracy, cheapest",
                "Claude Sonnet 4 (Anthropic) — Best reasoning for complex layouts",
                "GPT-4o-mini (OpenAI) — Budget option with decent vision",
            ],
            "note": "Vision models are required for image comparison features. Text-only models (GPT-3.5, etc.) cannot perform visual analysis.",
        },
    }


# ── Full Analysis ─────────────────────────────────────────────────────────────


@router.post("/analysis/{run_id}")
async def trigger_analysis(run_id: str):
    """Trigger full AI analysis for a completed run."""
    run = await run_repository.get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail={"code": "RUN_NOT_FOUND", "message": f"Run '{run_id}' not found."})

    if run.status not in ("completed", "failed"):
        raise HTTPException(
            status_code=409,
            detail={"code": "RUN_NOT_COMPLETE", "message": "Analysis can only run on completed/failed runs."},
        )

    # Run full analysis
    results = await ai_analysis_service.run_full_analysis(run_id)

    # Cache results
    _save_analysis_cache(run_id, results)

    # Record in trends
    trend_service.record_analysis_result(run_id, results)

    return results


@router.get("/analysis/{run_id}")
async def get_analysis(run_id: str):
    """Get cached analysis results for a run."""
    run = await run_repository.get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail={"code": "RUN_NOT_FOUND", "message": f"Run '{run_id}' not found."})

    cached = _get_cached_analysis(run_id)
    if cached:
        return cached

    # If run is completed but no analysis exists, return empty with hint
    if run.status in ("completed", "failed"):
        return {
            "runId": run_id,
            "status": "not_analysed",
            "message": "No AI analysis available. Trigger analysis via POST /api/analysis/{run_id}",
        }

    return {
        "runId": run_id,
        "status": "pending",
        "message": "Run has not completed yet.",
    }


# ── Individual Analysis Endpoints ─────────────────────────────────────────────


@router.get("/analysis/{run_id}/narration")
async def get_narration(run_id: str):
    """Get visual diff narration for a run."""
    await _validate_run_exists(run_id)
    cached = _get_cached_analysis(run_id)
    if cached and cached.get("narration"):
        return {"narration": cached["narration"]}

    result = await ai_analysis_service.analyse_visual_diff(run_id)
    return result


@router.get("/analysis/{run_id}/compliance")
async def get_compliance(run_id: str):
    """Get design compliance score for a run."""
    await _validate_run_exists(run_id)
    cached = _get_cached_analysis(run_id)
    if cached and cached.get("compliance"):
        return {"compliance": cached["compliance"]}

    result = await ai_analysis_service.calculate_compliance_score(run_id)
    return result


@router.get("/analysis/{run_id}/components")
async def get_components(run_id: str):
    """Get component-level matching results for a run."""
    await _validate_run_exists(run_id)
    cached = _get_cached_analysis(run_id)
    if cached and cached.get("components"):
        return {"components": cached["components"]}

    result = await ai_analysis_service.match_components(run_id)
    return result


@router.get("/analysis/{run_id}/tokens")
async def get_tokens(run_id: str):
    """Get design token validation results for a run."""
    await _validate_run_exists(run_id)
    cached = _get_cached_analysis(run_id)
    if cached and cached.get("designTokens"):
        return {"designTokens": cached["designTokens"]}

    result = await ai_analysis_service.extract_design_tokens(run_id)
    return result


@router.get("/analysis/{run_id}/accessibility")
async def get_accessibility(run_id: str):
    """Get accessibility gap detection results for a run."""
    await _validate_run_exists(run_id)
    cached = _get_cached_analysis(run_id)
    if cached and cached.get("accessibility"):
        return {"accessibility": cached["accessibility"]}

    result = await ai_analysis_service.detect_accessibility_gaps(run_id)
    return result


@router.get("/analysis/{run_id}/css-fixes")
async def get_css_fixes(run_id: str):
    """Get CSS fix suggestions for a run."""
    await _validate_run_exists(run_id)
    cached = _get_cached_analysis(run_id)
    if cached and cached.get("cssFixes"):
        return {"cssFixes": cached["cssFixes"]}

    result = await ai_analysis_service.suggest_css_fixes(run_id)
    return result


# ── Historical Trends ─────────────────────────────────────────────────────────


@router.get("/trends")
async def get_trends():
    """Get historical trend data for the dashboard."""
    return trend_service.get_trends_overview()


@router.get("/trends/page")
async def get_page_trend(
    target_url: str = Query(..., description="Target URL of the page"),
    node_id: str = Query(..., description="Figma node ID"),
):
    """Get trend history for a specific page."""
    return trend_service.get_page_trend(target_url, node_id)


# ── Multi-Page Crawl & Mapping ────────────────────────────────────────────────


class DiscoverRequest(BaseModel):
    targetUrl: str
    maxPages: int = 20


class FramesRequest(BaseModel):
    figmaFileKey: str
    figmaToken: str


class MapRequest(BaseModel):
    figmaFileKey: str
    figmaToken: str
    targetUrl: str


@router.post("/crawl/discover")
async def discover_pages(req: DiscoverRequest):
    """Discover pages on a target website."""
    pages = await crawl_service.discover_site_pages(req.targetUrl, req.maxPages)
    return {"pages": pages, "count": len(pages)}


@router.post("/crawl/frames")
async def get_frames(req: FramesRequest):
    """Get all top-level frames from a Figma file."""
    frames = await crawl_service.get_figma_frames(req.figmaFileKey, req.figmaToken)
    return {"frames": frames, "count": len(frames)}


@router.post("/crawl/map")
async def auto_map(req: MapRequest):
    """Auto-map Figma frames to discovered site pages using AI."""
    result = await crawl_service.auto_map_frames_to_pages(
        file_key=req.figmaFileKey,
        token=req.figmaToken,
        target_url=req.targetUrl,
    )
    return result


# ── Figma Comment Writeback ───────────────────────────────────────────────────


class FigmaCommentRequest(BaseModel):
    figmaToken: str
    reportUrl: Optional[str] = None


@router.post("/figma-comments/{run_id}")
async def post_figma_comments(run_id: str, req: FigmaCommentRequest):
    """Post analysis results as comments in Figma."""
    run = await run_repository.get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail={"code": "RUN_NOT_FOUND", "message": f"Run '{run_id}' not found."})

    analysis = _get_cached_analysis(run_id)
    if not analysis:
        raise HTTPException(
            status_code=409,
            detail={"code": "NO_ANALYSIS", "message": "Run analysis first via POST /api/analysis/{run_id}"},
        )

    result = await figma_comment_service.post_results_to_figma(
        file_key=run.input.figmaFileKey,
        node_id=run.input.figmaNodeId or "",
        token=req.figmaToken,
        analysis=analysis,
        run_id=run_id,
        report_url=req.reportUrl,
    )
    return result


# ── Helpers ───────────────────────────────────────────────────────────────────


async def _validate_run_exists(run_id: str) -> None:
    run = await run_repository.get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail={"code": "RUN_NOT_FOUND", "message": f"Run '{run_id}' not found."})
