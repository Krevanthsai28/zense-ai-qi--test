"""
Visual Comparison & Baseline Management API routes — Applitools Eyes-style features.

Endpoints:
  POST /api/comparison/{run_id}                 — run comparison at a match level
  GET  /api/comparison/{run_id}/images          — get screenshot URLs
  GET  /api/comparison/{run_id}/image/{key}     — serve raw screenshot PNG
  POST /api/comparison/{run_id}/onion-skin      — generate onion-skin blend
  POST /api/comparison/{run_id}/heatmap         — generate change heatmap

  GET  /api/ignore-regions/{file_key}/{node_id}     — list ignore regions
  PUT  /api/ignore-regions/{file_key}/{node_id}     — save ignore regions
  POST /api/ignore-regions/{file_key}/{node_id}     — add single region
  DELETE /api/ignore-regions/{file_key}/{node_id}/{region_id} — remove region

  GET  /api/snapshots                                          — list all pages with snapshots
  GET  /api/snapshots/{file_key}/{node_id}                     — snapshot timeline for a page
  GET  /api/snapshots/{file_key}/{node_id}/{version_id}/image/{image_type}  — snapshot image
  POST /api/snapshots/{file_key}/{node_id}/{version_id}/accept — accept snapshot
  POST /api/snapshots/{file_key}/{node_id}/{version_id}/reject — reject snapshot
"""
from __future__ import annotations

import logging
from typing import Optional

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel

from app.services import comparison_service, baseline_management_service
from app.repositories import run_repository

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Visual Comparison"])


# ── Request models ────────────────────────────────────────────────────────────


class ComparisonRequest(BaseModel):
    matchLevel: str = "strict"  # strict | layout | content
    ignoreRegions: Optional[list] = None


class IgnoreRegionBody(BaseModel):
    x: float
    y: float
    width: float
    height: float
    label: str = ""


class IgnoreRegionsBody(BaseModel):
    regions: list[dict]


class OnionSkinRequest(BaseModel):
    opacity: float = 0.5
    ignoreRegions: Optional[list] = None


# ── Comparison ────────────────────────────────────────────────────────────────


class ComparisonBodyRequest(BaseModel):
    """Accepts run_id in the body — used by the platform's altPath routing."""
    run_id: str
    matchLevel: str = "strict"
    ignoreRegions: Optional[list] = None


@router.post("/comparison")
async def run_comparison_from_body(req: ComparisonBodyRequest):
    """Platform-compatible wrapper: run_id in body instead of path."""
    return await run_comparison(req.run_id, ComparisonRequest(
        matchLevel=req.matchLevel,
        ignoreRegions=req.ignoreRegions,
    ))


@router.post("/comparison/{run_id}")
async def run_comparison(run_id: str, req: ComparisonRequest):
    """Run visual comparison at the specified match level."""
    run = await run_repository.get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")

    result = comparison_service.run_comparison(
        run_id=run_id,
        match_level=req.matchLevel,
        ignore_regions=req.ignoreRegions,
    )
    if result.get("error"):
        raise HTTPException(status_code=422, detail=result)

    # Auto-record snapshot
    try:
        baseline_management_service.record_snapshot(
            run_id=run_id,
            file_key=run.input.figmaFileKey,
            node_id=run.input.figmaNodeId or "",
            target_url=run.input.targetUrl,
            label=run.label or "",
            comparison_result=result,
        )
    except Exception as exc:
        logger.warning("Snapshot recording failed: %s", exc)

    return result


@router.get("/comparison/{run_id}/images")
async def get_screenshot_urls(run_id: str):
    """Get URLs for all available screenshots."""
    await _validate_run(run_id)
    urls = comparison_service.get_screenshot_urls(run_id)
    dims = comparison_service.get_image_dimensions(run_id)
    return {"urls": urls, "dimensions": dims}


@router.get("/comparison/{run_id}/image/{key}")
async def get_screenshot_image(run_id: str, key: str):
    """Serve a raw screenshot PNG."""
    data = comparison_service.get_screenshot_bytes(run_id, key)
    if not data:
        raise HTTPException(status_code=404, detail=f"Image '{key}' not found for run {run_id}")
    return Response(content=data, media_type="image/png")


@router.post("/comparison/{run_id}/onion-skin")
async def get_onion_skin(run_id: str, req: OnionSkinRequest):
    """Generate onion-skin blend of expected and actual."""
    await _validate_run(run_id)
    b64 = comparison_service.generate_onion_skin(run_id, req.opacity, req.ignoreRegions)
    if not b64:
        raise HTTPException(status_code=422, detail="Cannot generate onion skin — screenshots not found")
    return {"image": b64}


@router.post("/comparison/{run_id}/heatmap")
async def get_heatmap(run_id: str, req: ComparisonRequest):
    """Generate change intensity heatmap."""
    await _validate_run(run_id)
    b64 = comparison_service.generate_heatmap(run_id, req.ignoreRegions)
    if not b64:
        raise HTTPException(status_code=422, detail="Cannot generate heatmap — screenshots not found")
    return {"image": b64}


# ── Ignore Regions ────────────────────────────────────────────────────────────


@router.get("/ignore-regions/{file_key}/{node_id}")
async def list_ignore_regions(file_key: str, node_id: str):
    regions = comparison_service.get_ignore_regions(file_key, node_id)
    return {"regions": regions}


@router.put("/ignore-regions/{file_key}/{node_id}")
async def save_ignore_regions(file_key: str, node_id: str, body: IgnoreRegionsBody):
    regions = comparison_service.save_ignore_regions(file_key, node_id, body.regions)
    return {"regions": regions}


@router.post("/ignore-regions/{file_key}/{node_id}")
async def add_ignore_region(file_key: str, node_id: str, body: IgnoreRegionBody):
    region = {"x": body.x, "y": body.y, "width": body.width, "height": body.height, "label": body.label}
    regions = comparison_service.add_ignore_region(file_key, node_id, region)
    return {"regions": regions}


@router.delete("/ignore-regions/{file_key}/{node_id}/{region_id}")
async def delete_ignore_region(file_key: str, node_id: str, region_id: str):
    regions = comparison_service.remove_ignore_region(file_key, node_id, region_id)
    return {"regions": regions}


# ── Snapshot / Baseline Management ────────────────────────────────────────────


@router.get("/snapshots")
async def list_snapshot_pages():
    """List all pages that have snapshot history."""
    pages = baseline_management_service.list_all_pages()
    return {"pages": pages}


@router.get("/snapshots/{file_key}/{node_id}")
async def get_snapshot_timeline(file_key: str, node_id: str):
    """Get snapshot timeline for a specific page."""
    return baseline_management_service.get_snapshot_timeline(file_key, node_id)


@router.get("/snapshots/{file_key}/{node_id}/{version_id}/image/{image_type}")
async def get_snapshot_image(file_key: str, node_id: str, version_id: str, image_type: str):
    """Get a snapshot version's image (expected, actual, diff, baseline)."""
    data = baseline_management_service.get_snapshot_image(file_key, node_id, version_id, image_type)
    if not data:
        raise HTTPException(status_code=404, detail="Image not found")
    return Response(content=data, media_type="image/png")


@router.post("/snapshots/{file_key}/{node_id}/{version_id}/accept")
async def accept_snapshot(file_key: str, node_id: str, version_id: str):
    """Accept a snapshot — promote actual as new baseline."""
    result = baseline_management_service.accept_snapshot(file_key, node_id, version_id)
    if result.get("error"):
        raise HTTPException(status_code=404, detail=result)
    return result


@router.post("/snapshots/{file_key}/{node_id}/{version_id}/reject")
async def reject_snapshot(file_key: str, node_id: str, version_id: str):
    """Reject a snapshot — keep current baseline."""
    result = baseline_management_service.reject_snapshot(file_key, node_id, version_id)
    if result.get("error"):
        raise HTTPException(status_code=404, detail=result)
    return result


# ── Helpers ───────────────────────────────────────────────────────────────────


async def _validate_run(run_id: str) -> None:
    run = await run_repository.get_run(run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")
