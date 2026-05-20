"""
Ignore region repository — CRUD on ``visual_detector_ignore_regions``.
"""
import logging
import uuid
from typing import Optional
from dataclasses import dataclass

from app.repositories.db import get_pool

logger = logging.getLogger(__name__)


@dataclass
class IgnoreRegion:
    id: str
    figma_file_key: str
    figma_node_id: str
    x: float
    y: float
    width: float
    height: float
    label: Optional[str]


async def list_regions(tenant_id: str, file_key: str, node_id: str) -> list[IgnoreRegion]:
    pool = await get_pool()
    rows = await pool.fetch(
        """
        SELECT id, figma_file_key, figma_node_id, x, y, width, height, label
        FROM visual_detector_ignore_regions
        WHERE tenant_id = $1 AND figma_file_key = $2 AND figma_node_id = $3
        ORDER BY created_at
        """,
        tenant_id, file_key, node_id,
    )
    return [IgnoreRegion(**dict(r)) for r in rows]


async def save_regions(
    tenant_id: str,
    file_key: str,
    node_id: str,
    regions: list[dict],
) -> list[IgnoreRegion]:
    """Replace all regions for a page with the given list."""
    pool = await get_pool()
    async with pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute(
                """
                DELETE FROM visual_detector_ignore_regions
                WHERE tenant_id = $1 AND figma_file_key = $2 AND figma_node_id = $3
                """,
                tenant_id, file_key, node_id,
            )
            result = []
            for r in regions:
                row = await conn.fetchrow(
                    """
                    INSERT INTO visual_detector_ignore_regions
                        (id, tenant_id, figma_file_key, figma_node_id, x, y, width, height, label)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                    RETURNING id, figma_file_key, figma_node_id, x, y, width, height, label
                    """,
                    str(uuid.uuid4()), tenant_id, file_key, node_id,
                    r["x"], r["y"], r["width"], r["height"], r.get("label"),
                )
                result.append(IgnoreRegion(**dict(row)))
            return result


async def add_region(
    tenant_id: str, file_key: str, node_id: str, region: dict,
) -> IgnoreRegion:
    pool = await get_pool()
    row = await pool.fetchrow(
        """
        INSERT INTO visual_detector_ignore_regions
            (id, tenant_id, figma_file_key, figma_node_id, x, y, width, height, label)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING id, figma_file_key, figma_node_id, x, y, width, height, label
        """,
        str(uuid.uuid4()), tenant_id, file_key, node_id,
        region["x"], region["y"], region["width"], region["height"], region.get("label"),
    )
    return IgnoreRegion(**dict(row))


async def delete_region(tenant_id: str, region_id: str) -> bool:
    pool = await get_pool()
    result = await pool.execute(
        "DELETE FROM visual_detector_ignore_regions WHERE id = $1 AND tenant_id = $2",
        region_id, tenant_id,
    )
    return result == "DELETE 1"
