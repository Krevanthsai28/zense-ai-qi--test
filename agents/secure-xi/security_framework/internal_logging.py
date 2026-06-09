from __future__ import annotations

import json
import logging
import os
import sys
from datetime import datetime, timezone
from logging.handlers import RotatingFileHandler
from pathlib import Path
from threading import Lock
from typing import Any, Dict
from uuid import uuid4


_LOCK = Lock()
_LOGGING_CONFIGURED = False
_CORRELATION_ID: str = ""


def set_correlation_id(cid: str | None = None) -> str:
    global _CORRELATION_ID
    _CORRELATION_ID = cid or uuid4().hex[:16].upper()
    return _CORRELATION_ID


def get_correlation_id() -> str:
    return _CORRELATION_ID


def _trace_enabled() -> bool:
    value = os.getenv("SECURITY_TRACE_ENABLED", "1").strip().lower()
    return value not in {"0", "false", "no", "off"}


def _trace_dir() -> Path:
    configured = os.getenv("SECURITY_TRACE_DIR", "").strip()
    if configured:
        path = Path(configured).expanduser()
        if not path.is_absolute():
            path = Path.cwd() / path
        return path
    return Path(__file__).resolve().parents[1] / "internal_logs"


def _log_level() -> int:
    value = os.getenv("SECURITY_LOG_LEVEL", "INFO").strip().upper()
    return getattr(logging, value, logging.INFO)


def _logging_enabled() -> bool:
    value = os.getenv("SECURITY_APP_LOG_ENABLED", "1").strip().lower()
    return value not in {"0", "false", "no", "off"}


def _log_format() -> str:
    """Return 'json' or 'text' based on LOG_FORMAT env var."""
    return os.getenv("LOG_FORMAT", "json").strip().lower()


class _JsonFormatter(logging.Formatter):
    """Structured JSON log formatter for machine-readable output."""

    def format(self, record: logging.LogRecord) -> str:  # type: ignore[override]
        obj: Dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        if record.exc_info:
            obj["exception"] = self.formatException(record.exc_info)
        if record.stack_info:
            obj["stack_info"] = self.formatStack(record.stack_info)
        return json.dumps(obj, ensure_ascii=False, default=str)


def configure_app_logging(*, force: bool = False) -> None:
    global _LOGGING_CONFIGURED

    if _LOGGING_CONFIGURED and not force:
        return
    if not _logging_enabled():
        _LOGGING_CONFIGURED = True
        return

    logger = logging.getLogger("securexi")
    logger.setLevel(_log_level())
    logger.propagate = False

    if logger.handlers and not force:
        _LOGGING_CONFIGURED = True
        return

    for handler in list(logger.handlers):
        logger.removeHandler(handler)

    if _log_format() == "json":
        formatter: logging.Formatter = _JsonFormatter()
    else:
        formatter = logging.Formatter(
            fmt="%(asctime)s %(levelname)s %(name)s %(message)s",
            datefmt="%Y-%m-%dT%H:%M:%S%z",
        )

    stream_handler = logging.StreamHandler()
    stream_handler.setFormatter(formatter)
    logger.addHandler(stream_handler)

    log_dir = _trace_dir()
    try:
        log_dir.mkdir(parents=True, exist_ok=True)
        max_bytes = int(os.getenv("SECURITY_LOG_MAX_BYTES", "5242880"))
        backup_count = int(os.getenv("SECURITY_LOG_BACKUP_COUNT", "7"))
        log_file = log_dir / "securexi_app.log"
        file_handler = RotatingFileHandler(
            filename=str(log_file),
            maxBytes=max(1024 * 256, max_bytes),
            backupCount=max(1, backup_count),
            encoding="utf-8",
        )
        file_handler.setFormatter(formatter)
        logger.addHandler(file_handler)
        try:
            os.chmod(str(log_file), 0o600)
        except OSError:
            pass
    except Exception:
        # If file logging cannot initialize, console logging is still available.
        print("[securexi] WARNING: file logging could not be initialized", file=sys.stderr)

    _LOGGING_CONFIGURED = True


def get_logger(name: str = "app") -> logging.Logger:
    configure_app_logging()
    clean = name.replace(" ", "_")
    if clean.startswith("securexi"):
        return logging.getLogger(clean)
    return logging.getLogger(f"securexi.{clean}")


def log_event(logger: logging.Logger, event: str, **payload: Any) -> None:
    try:
        if _CORRELATION_ID:
            payload["correlation_id"] = _CORRELATION_ID
        logger.info("%s %s", event, json.dumps(payload, ensure_ascii=False, default=str))
    except Exception:
        # Logging should never break execution.
        logger.info("%s", event)


def trace_event(event_type: str, payload: Dict[str, Any]) -> None:
    if not _trace_enabled():
        return

    try:
        now = datetime.now(timezone.utc)
        if _CORRELATION_ID:
            payload["correlation_id"] = _CORRELATION_ID
        record: Dict[str, Any] = {
            "timestamp_utc": now.isoformat(),
            "event_type": event_type,
            "correlation_id": _CORRELATION_ID or "",
            "payload": payload,
        }
        directory = _trace_dir()
        directory.mkdir(parents=True, exist_ok=True)
        log_path = directory / f"security_trace_{now.strftime('%Y%m%d')}.jsonl"
        line = json.dumps(record, ensure_ascii=False, default=str)
        with _LOCK:
            with log_path.open("a", encoding="utf-8") as handle:
                handle.write(line + "\n")
            try:
                os.chmod(str(log_path), 0o600)
            except OSError:
                pass
    except Exception as exc:
        print(f"[securexi] TRACE ERROR: {exc}", file=sys.stderr)
    except Exception:
        # Logging must never break analysis execution paths.
        return
