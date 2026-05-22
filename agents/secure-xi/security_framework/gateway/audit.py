from __future__ import annotations

import json
import os
import hashlib
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from typing import Any, Dict, Optional

from security_framework.internal_logging import get_correlation_id

_LOCK = Lock()


class AuditLogger:
    def __init__(self, log_path: str | None = None) -> None:
        if log_path is None:
            log_path = str(Path(__file__).resolve().parents[2] / "internal_logs" / "audit.jsonl")
        self._log_path = Path(log_path)
        self._log_path.parent.mkdir(parents=True, exist_ok=True)

    def log(
        self,
        *,
        caller_id: str,
        tenant_id: str,
        tool_id: str,
        operation: str,
        args_summary: str = "",
        result_code: int = 0,
        duration_ms: float = 0.0,
        correlation_id: str = "",
    ) -> None:
        record: Dict[str, Any] = {
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
            "correlation_id": correlation_id or get_correlation_id(),
            "caller_id": caller_id,
            "tenant_id": tenant_id,
            "tool_id": tool_id,
            "operation": operation,
            "args_hash": hashlib.sha256(args_summary.encode()).hexdigest()[:16] if args_summary else "",
            "result_code": result_code,
            "duration_ms": round(duration_ms, 2),
        }
        line = json.dumps(record, ensure_ascii=False, default=str) + "\n"
        with _LOCK:
            with self._log_path.open("a", encoding="utf-8") as fh:
                fh.write(line)
            try:
                os.chmod(str(self._log_path), 0o600)
            except OSError:
                pass
