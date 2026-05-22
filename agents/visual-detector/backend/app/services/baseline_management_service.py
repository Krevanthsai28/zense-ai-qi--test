"""
Baseline Management Service — Applitools-style accept/reject workflow.

Features:
  - Snapshot versioning: keep history of baselines per page
  - Accept (promote actual → baseline) / Reject workflow
  - Snapshot timeline: list all versions for a page
"""
from __future__ import annotations

import json
import logging
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from app.core.paths import STORAGE_DIR, run_baseline_dir

logger = logging.getLogger(__name__)

SNAPSHOTS_DIR = STORAGE_DIR / "snapshots"


def _page_key(file_key: str, node_id: str) -> str:
    safe_node = node_id.replace(":", "_").replace("%3A", "_")
    return f"{file_key}__{safe_node}"


def _snapshot_dir(file_key: str, node_id: str) -> Path:
    return SNAPSHOTS_DIR / _page_key(file_key, node_id)


def _manifest_path(file_key: str, node_id: str) -> Path:
    return _snapshot_dir(file_key, node_id) / "manifest.json"


def _load_manifest(file_key: str, node_id: str) -> dict:
    path = _manifest_path(file_key, node_id)
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            pass
    return {
        "fileKey": file_key,
        "nodeId": node_id,
        "currentVersion": None,
        "versions": [],
    }


def _save_manifest(file_key: str, node_id: str, manifest: dict) -> None:
    d = _snapshot_dir(file_key, node_id)
    d.mkdir(parents=True, exist_ok=True)
    _manifest_path(file_key, node_id).write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8"
    )


# ── Record a snapshot from a completed run ────────────────────────────────────


def record_snapshot(
    run_id: str,
    file_key: str,
    node_id: str,
    target_url: str,
    label: str = "",
    comparison_result: Optional[dict] = None,
) -> dict:
    """
    Save a new snapshot version from a run's screenshots.
    Called automatically after each Playwright run completes.
    """
    from app.services.comparison_service import find_screenshots

    screenshots = find_screenshots(run_id)
    snap_dir = _snapshot_dir(file_key, node_id)
    manifest = _load_manifest(file_key, node_id)

    version_num = len(manifest["versions"]) + 1
    version_id = f"v{version_num}_{run_id}"
    version_dir = snap_dir / version_id
    version_dir.mkdir(parents=True, exist_ok=True)

    # Copy screenshots into the snapshot version
    files_saved: dict[str, Optional[str]] = {}
    for key in ("expected", "actual", "diff", "baseline_png"):
        src = screenshots.get(key)
        if src and Path(src).exists():
            dest = version_dir / f"{key}.png"
            shutil.copy2(src, dest)
            files_saved[key] = str(dest)
        else:
            files_saved[key] = None

    now = datetime.now(timezone.utc).isoformat()
    version_entry = {
        "versionId": version_id,
        "versionNumber": version_num,
        "runId": run_id,
        "label": label,
        "targetUrl": target_url,
        "createdAt": now,
        "status": "unreviewed",  # unreviewed | accepted | rejected
        "files": files_saved,
        "matchPercentage": comparison_result.get("result", {}).get("matchPercentage") if comparison_result else None,
    }

    manifest["versions"].append(version_entry)
    _save_manifest(file_key, node_id, manifest)

    logger.info("Snapshot %s recorded for %s/%s", version_id, file_key, node_id)
    return version_entry


# ── Accept: promote actual → new baseline ─────────────────────────────────────


def accept_snapshot(file_key: str, node_id: str, version_id: str) -> dict:
    """
    Accept a snapshot — this promotes the actual screenshot as the new baseline.
    Future comparisons will use this as the expected image.
    """
    manifest = _load_manifest(file_key, node_id)
    version = None
    for v in manifest["versions"]:
        if v["versionId"] == version_id:
            version = v
            break

    if not version:
        return {"error": "version_not_found", "message": f"Version {version_id} not found"}

    snap_dir = _snapshot_dir(file_key, node_id)
    version_dir = snap_dir / version_id
    actual_png = version_dir / "actual.png"

    if not actual_png.exists():
        return {"error": "actual_missing", "message": "Actual screenshot not found in this snapshot"}

    # Copy actual → accepted_baseline.png in the snapshot dir (golden copy)
    accepted = snap_dir / "accepted_baseline.png"
    shutil.copy2(actual_png, accepted)

    # Also update the run's baseline dir so next run uses this
    run_id = version.get("runId", "")
    if run_id:
        baseline_dir = run_baseline_dir(run_id)
        baseline_target = baseline_dir / "figma-page-baseline.png"
        if baseline_dir.exists():
            shutil.copy2(actual_png, baseline_target)

    # Update statuses
    version["status"] = "accepted"
    version["acceptedAt"] = datetime.now(timezone.utc).isoformat()
    manifest["currentVersion"] = version_id

    # Mark other unreviewed versions as superseded
    for v in manifest["versions"]:
        if v["versionId"] != version_id and v["status"] == "unreviewed":
            v["status"] = "superseded"

    _save_manifest(file_key, node_id, manifest)
    logger.info("Snapshot %s accepted as new baseline for %s/%s", version_id, file_key, node_id)
    return {"success": True, "versionId": version_id, "status": "accepted"}


# ── Reject: mark as rejected, keep current baseline ──────────────────────────


def reject_snapshot(file_key: str, node_id: str, version_id: str) -> dict:
    """Reject a snapshot — current baseline stays unchanged."""
    manifest = _load_manifest(file_key, node_id)
    for v in manifest["versions"]:
        if v["versionId"] == version_id:
            v["status"] = "rejected"
            v["rejectedAt"] = datetime.now(timezone.utc).isoformat()
            _save_manifest(file_key, node_id, manifest)
            logger.info("Snapshot %s rejected for %s/%s", version_id, file_key, node_id)
            return {"success": True, "versionId": version_id, "status": "rejected"}

    return {"error": "version_not_found", "message": f"Version {version_id} not found"}


# ── Timeline: list all versions ───────────────────────────────────────────────


def get_snapshot_timeline(file_key: str, node_id: str) -> dict:
    """Get the full snapshot history for a page."""
    manifest = _load_manifest(file_key, node_id)
    snap_dir = _snapshot_dir(file_key, node_id)
    has_accepted = (snap_dir / "accepted_baseline.png").exists()

    return {
        "fileKey": file_key,
        "nodeId": node_id,
        "currentVersion": manifest.get("currentVersion"),
        "hasAcceptedBaseline": has_accepted,
        "versions": list(reversed(manifest.get("versions", []))),  # newest first
        "totalVersions": len(manifest.get("versions", [])),
    }


def get_snapshot_image(file_key: str, node_id: str, version_id: str, image_type: str) -> Optional[bytes]:
    """Return raw PNG bytes for a specific snapshot version image."""
    snap_dir = _snapshot_dir(file_key, node_id)

    if version_id == "accepted" and image_type == "baseline":
        f = snap_dir / "accepted_baseline.png"
        return f.read_bytes() if f.exists() else None

    version_dir = snap_dir / version_id
    fname = f"{image_type}.png"
    f = version_dir / fname
    return f.read_bytes() if f.exists() else None


def list_all_pages() -> list[dict]:
    """List all pages that have snapshot history."""
    SNAPSHOTS_DIR.mkdir(parents=True, exist_ok=True)
    pages = []
    for d in sorted(SNAPSHOTS_DIR.iterdir()):
        if d.is_dir():
            manifest_file = d / "manifest.json"
            if manifest_file.exists():
                try:
                    m = json.loads(manifest_file.read_text(encoding="utf-8"))
                    pages.append({
                        "fileKey": m.get("fileKey", ""),
                        "nodeId": m.get("nodeId", ""),
                        "currentVersion": m.get("currentVersion"),
                        "totalVersions": len(m.get("versions", [])),
                        "latestRun": m["versions"][-1]["runId"] if m.get("versions") else None,
                        "latestStatus": m["versions"][-1]["status"] if m.get("versions") else None,
                        "latestMatch": m["versions"][-1].get("matchPercentage") if m.get("versions") else None,
                    })
                except (json.JSONDecodeError, OSError, KeyError):
                    pass
    return pages
