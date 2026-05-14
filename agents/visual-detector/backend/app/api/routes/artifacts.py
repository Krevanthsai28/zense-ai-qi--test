from pathlib import Path
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from app.core.paths import run_reports_dir, run_logs_dir

router = APIRouter(prefix="/artifacts", tags=["Artifacts"])

# Allowed file extensions for security
_ALLOWED_EXTENSIONS = {
    ".html", ".htm", ".json", ".png", ".jpg", ".jpeg",
    ".webp", ".gif", ".css", ".js", ".txt", ".log",
}


@router.get("/{run_id}/{file_path:path}")
async def serve_artifact(run_id: str, file_path: str) -> FileResponse:
    """
    Serve any file under storage/runs/{run_id}/.
    Used by the frontend to load report assets (images, CSS, JS) inside the iframe.
    """
    # Resolve within the run's reports directory (prevents path traversal)
    safe_root = run_reports_dir(run_id).resolve()
    requested = (safe_root / file_path).resolve()

    # Path traversal guard
    if not str(requested).startswith(str(safe_root)):
        # Also check logs dir
        logs_root = run_logs_dir(run_id).resolve()
        if not str(requested).startswith(str(logs_root)):
            raise HTTPException(status_code=403, detail={"code": "FORBIDDEN", "message": "Path traversal not allowed."})

    if not requested.exists() or not requested.is_file():
        raise HTTPException(status_code=404, detail={"code": "ARTIFACT_NOT_FOUND", "message": f"Artifact '{file_path}' not found."})

    suffix = requested.suffix.lower()
    if suffix not in _ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=403, detail={"code": "EXTENSION_NOT_ALLOWED", "message": f"Extension '{suffix}' not allowed."})

    return FileResponse(path=str(requested))
