"""
Python port of extract-figma-properties.mjs and fetch-page-image.mjs.
Calls Figma REST API; does NOT read from .env — callers pass credentials directly.
"""
import asyncio
import logging
import os
from typing import Any, Optional

import httpx

logger = logging.getLogger(__name__)

FIGMA_API = "https://api.figma.com"

_MAX_RETRIES = 5
_INITIAL_BACKOFF = 10  # seconds

# SSL verification — disable with SSL_VERIFY=false for corporate proxies or macOS cert issues
_SSL_VERIFY: bool = os.getenv("SSL_VERIFY", "true").strip().lower() not in ("false", "0", "no")


class FigmaError(Exception):
    def __init__(self, code: str, message: str, http_status: int = 0) -> None:
        super().__init__(message)
        self.code = code
        self.http_status = http_status


# ── Node document ────────────────────────────────────────────────────────────


async def get_node_document(file_key: str, node_id: str, token: str) -> dict:
    """Fetch the document tree for a single Figma node."""
    normalized = _normalize_node_id(node_id)
    resp = await _figma_get_with_retry(
        f"{FIGMA_API}/v1/files/{file_key}/nodes",
        params={"ids": normalized},
        token=token,
    )
    _raise_for_figma_status(resp, file_key=file_key, node_id=node_id)
    data = resp.json()
    doc = data.get("nodes", {}).get(normalized, {}).get("document")
    if not doc:
        raise FigmaError(
            "FIGMA_NODE_NOT_FOUND",
            f"Node '{node_id}' not found in file '{file_key}'",
        )
    return doc


# ── Image URL + download ─────────────────────────────────────────────────────


async def get_image_url(file_key: str, node_id: str, token: str, scale: float = 2.0) -> str:
    """Get the rendered-image URL from the Figma Image API."""
    normalized = _normalize_node_id(node_id)
    resp = await _figma_get_with_retry(
        f"{FIGMA_API}/v1/images/{file_key}",
        params={"ids": normalized, "format": "png", "scale": scale},
        token=token,
        timeout=120.0,
    )
    _raise_for_figma_status(resp, file_key=file_key, node_id=node_id)
    images: dict = resp.json().get("images", {})
    url = images.get(normalized)
    if not url:
        raise FigmaError(
            "FIGMA_IMAGE_NOT_AVAILABLE",
            f"Figma returned no image URL for node '{node_id}'",
        )
    return url


async def download_image(url: str) -> bytes:
    async with httpx.AsyncClient(timeout=60.0, follow_redirects=True, verify=_SSL_VERIFY) as client:
        resp = await client.get(url)
        resp.raise_for_status()
        return resp.content


# ── Node tree mapping (port of mapNode from extract-figma-properties.mjs) ────


def map_node(node: dict, parent_path: Optional[list] = None) -> dict:
    if parent_path is None:
        parent_path = []
    bounds = node.get("absoluteBoundingBox") or node.get("absoluteRenderBounds") or {}
    current_path = parent_path + [node.get("name") or node.get("id", "")]

    characters = node.get("characters", "")
    text = characters if isinstance(characters, str) and characters.strip() else None

    mapped = _compact({
        "id": node.get("id"),
        "name": node.get("name"),
        "type": node.get("type"),
        "path": " > ".join(current_path),
        "visible": node.get("visible", True),
        "x": _r(bounds.get("x")),
        "y": _r(bounds.get("y")),
        "width": _r(bounds.get("width")),
        "height": _r(bounds.get("height")),
        "rotation": _r(node.get("rotation")),
        "opacity": _r(node.get("opacity")),
        "text": text,
        "style": _extract_style(node),
        "fills": _extract_paints(node.get("fills")),
        "strokes": _extract_paints(node.get("strokes")),
    })

    children = node.get("children") or []
    if children:
        mapped["children"] = [map_node(child, current_path) for child in children]

    return mapped


# ── Private helpers ───────────────────────────────────────────────────────────


async def _figma_get_with_retry(
    url: str, *, params: dict, token: str, timeout: float = 30.0
) -> httpx.Response:
    """GET with automatic retry on 429 (rate limit) using exponential backoff."""
    for attempt in range(_MAX_RETRIES + 1):
        async with httpx.AsyncClient(timeout=timeout, verify=_SSL_VERIFY) as client:
            resp = await client.get(
                url, params=params, headers={"X-Figma-Token": token}
            )
        if resp.status_code != 429 or attempt == _MAX_RETRIES:
            return resp
        wait = _INITIAL_BACKOFF * (2 ** attempt)
        logger.warning(
            "Figma 429 rate-limited — retrying in %ds (attempt %d/%d)",
            wait, attempt + 1, _MAX_RETRIES,
        )
        await asyncio.sleep(wait)
    return resp  # unreachable, but keeps type checker happy


def _normalize_node_id(node_id: str) -> str:
    return node_id.replace("%3A", ":").replace("-", ":")


def _raise_for_figma_status(resp: httpx.Response, **ctx: Any) -> None:
    if resp.status_code in (401, 403):
        raise FigmaError("FIGMA_AUTH_FAILED", "Figma token is invalid or expired", resp.status_code)
    if resp.status_code == 404:
        raise FigmaError("FIGMA_FILE_NOT_FOUND", f"Figma file not found: {ctx}", 404)
    if resp.status_code == 429:
        raise FigmaError("FIGMA_RATE_LIMITED", "Figma API rate limit exceeded — retry later", 429)
    resp.raise_for_status()


def _r(v: Any) -> Optional[float]:
    if isinstance(v, (int, float)):
        return round(float(v), 2)
    return None


def _compact(obj: dict) -> dict:
    return {
        k: v for k, v in obj.items()
        if v is not None and v != "" and not (isinstance(v, list) and len(v) == 0)
    }


def _extract_style(node: dict) -> Optional[dict]:
    style = node.get("style")
    if not style:
        return None
    result = _compact({
        "fontFamily": style.get("fontFamily"),
        "fontWeight": style.get("fontWeight"),
        "fontSize": _r(style.get("fontSize")),
        "lineHeightPx": _r(style.get("lineHeightPx")),
        "letterSpacing": _r(style.get("letterSpacing")),
        "textAlignHorizontal": style.get("textAlignHorizontal"),
        "textAlignVertical": style.get("textAlignVertical"),
    })
    return result or None


def _normalize_color(color: Optional[dict]) -> Optional[dict]:
    if not color:
        return None
    return {"r": _r(color.get("r")), "g": _r(color.get("g")), "b": _r(color.get("b")), "a": _r(color.get("a"))}


def _extract_paints(paints: Any) -> Optional[list]:
    if not isinstance(paints, list) or not paints:
        return None
    result = [
        _compact({
            "type": p.get("type"),
            "visible": p.get("visible", True),
            "opacity": _r(p.get("opacity")),
            "color": _normalize_color(p.get("color")),
            "blendMode": p.get("blendMode"),
        })
        for p in paints
    ]
    return [r for r in result if r] or None
