"""
Snapshot repository — CRUD on ``visual_detector_snapshots``.
"""
import logging
import uuid
from datetime import datetime, timezone
from typing import Optional
from dataclasses import dataclass

from app.repositories.db import get_pool

logger = logging.getLogger(__name__)


@dataclass
class Snapshot:
    id: str
    figma_file_key: str
    figma_node_id: str
    version_id: str
    image_path: str
    status: str  # pending | accepted | rejected
    created_at: str
    reviewed_at: Optional[str]
    reviewed_by: Optional[str]


def _row_to_snapshot(row: dict) -> Snapshot:
    return Snapshot(
        id=row["id"],
        figma_file_key=row["figma_file_key"],
        figma_node_id=row["figma_node_id"],
        version_id=row["version_id"],
        image_path=row["image_path"],
        status=row["status"],
        created_at=row["created_at"].isoformat() if row.get("created_at") else "",
        reviewed_at=row["reviewed_at"].isoformat() if row.get("reviewed_at") else None,
        reviewed_by=row.get("reviewed_by"),
    )


async def list_snapshots(
    tenant_id: str, file_key: str, node_id: str,
) -> list[Snapshot]:
    pool = await get_pool()
    rows = await pool.fetch(
        """
        SELECT * FROM visual_detector_snapshots
        WHERE tenant_id = $1 AND figma_file_key = $2 AND figma_node_id = $3
        ORDER BY created_at DESC
        """,
        tenant_id, file_key, node_id,
    )
    return [_row_to_snapshot(dict(r)) for r in rows]


async def create_snapshot(
    tenant_id: str, file_key: str, node_id: str,
    version_id: str, image_path: str,
) -> Snapshot:
    pool = await get_pool()
    row = await pool.fetchrow(
        """
        INSERT INTO visual_detector_snapshots
            (id, tenant_id, figma_file_key, figma_node_id, version_id, image_path, status)
        VALUES ($1, $2, $3, $4, $5, $6, 'pending')
        RETURNING *
        """,
        str(uuid.uuid4()), tenant_id, file_key, node_id, version_id, image_path,
    )
    return _row_to_snapshot(dict(row))


async def review_snapshot(
    tenant_id: str, snapshot_id: str, status: str, user_id: Optional[str] = None,
) -> Optional[Snapshot]:
    pool = await get_pool()
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    row = await pool.fetchrow(
        """
        UPDATE visual_detector_snapshots
        SET status = $3, reviewed_at = $4, reviewed_by = $5
        WHERE id = $1 AND tenant_id = $2
        RETURNING *
        """,
        snapshot_id, tenant_id, status, now, user_id,
    )
    return _row_to_snapshot(dict(row)) if row else None
