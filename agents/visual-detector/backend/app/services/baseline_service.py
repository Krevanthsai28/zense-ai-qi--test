"""
Fetch Figma element properties and page image; cache in shared storage;
snapshot a copy per run.
"""
import asyncio
import json
import logging
from datetime import datetime, timezone
from pathlib import Path

from app.core.paths import shared_baseline_dir, run_baseline_dir
from app.services import figma_service
from app.models.run import RunBaseline

logger = logging.getLogger(__name__)

_PROPS_FILENAME = "figma-element-properties.json"
_IMAGE_FILENAME = "figma-page-baseline.png"


async def fetch_and_cache(
    file_key: str,
    node_id: str,
    token: str,
    run_id: str,
    force_refresh: bool = False,
    figma_scale: float = 2.0,
) -> RunBaseline:
    """
    1. Check shared baseline cache.
    2. If miss (or force_refresh), fetch from Figma API and save.
    3. Snapshot into run-specific dir.
    Returns RunBaseline with paths relative to storage root.
    """
    shared_dir = shared_baseline_dir(file_key, node_id)
    shared_dir.mkdir(parents=True, exist_ok=True)

    props_path = shared_dir / _PROPS_FILENAME
    image_path = shared_dir / _IMAGE_FILENAME

    cache_hit = props_path.exists() and image_path.exists() and not force_refresh

    if not cache_hit:
        logger.info("Baseline cache MISS — fetching from Figma API (file=%s, node=%s)", file_key, node_id)
        await _fetch_properties(file_key, node_id, token, props_path)
        # Pause between Figma API calls to avoid 429 rate-limit on the image fetch
        await asyncio.sleep(5)
        await _fetch_image(file_key, node_id, token, image_path, figma_scale)
    else:
        logger.info("Baseline cache HIT (file=%s, node=%s)", file_key, node_id)

    # Snapshot copy into run dir
    run_bl_dir = run_baseline_dir(run_id)
    run_bl_dir.mkdir(parents=True, exist_ok=True)
    _copy_file(props_path, run_bl_dir / _PROPS_FILENAME)
    _copy_file(image_path, run_bl_dir / _IMAGE_FILENAME)

    return RunBaseline(
        jsonPath=str(props_path),
        imagePath=str(image_path),
        cacheHit=cache_hit,
    )


async def _fetch_properties(file_key: str, node_id: str, token: str, dest: Path) -> None:
    doc = await figma_service.get_node_document(file_key, node_id, token)
    payload = {
        "fileKey": file_key,
        "nodeId": node_id,
        "extractedAt": datetime.now(timezone.utc).isoformat(),
        "root": figma_service.map_node(doc),
    }
    dest.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    logger.info("Saved element properties → %s", dest)


async def _fetch_image(file_key: str, node_id: str, token: str, dest: Path, scale: float = 2.0) -> None:
    url = await figma_service.get_image_url(file_key, node_id, token, scale=scale)
    data = await figma_service.download_image(url)
    dest.write_bytes(data)
    logger.info("Saved baseline image (%.1f KB) → %s", len(data) / 1024, dest)


def _copy_file(src: Path, dst: Path) -> None:
    if src.exists():
        import shutil
        shutil.copy2(src, dst)
