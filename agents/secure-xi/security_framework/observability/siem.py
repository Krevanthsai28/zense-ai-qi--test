from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from security_framework.internal_logging import get_logger, get_correlation_id, log_event

LOGGER = get_logger(__name__)


class SiemForwarder:
    def __init__(
        self,
        webhook_url: str | None = None,
        auth_token: str | None = None,
    ) -> None:
        self._url = webhook_url or os.getenv("SECURITY_SIEM_WEBHOOK_URL", "").strip()
        self._token = auth_token or os.getenv("SECURITY_SIEM_TOKEN", "").strip()
        self._enabled = bool(self._url)

    @property
    def enabled(self) -> bool:
        return self._enabled

    def forward(self, event_type: str, payload: Dict[str, Any], severity: str = "INFO") -> bool:
        if not self._enabled:
            return False

        try:
            import httpx
        except ImportError:
            log_event(LOGGER, "siem_httpx_not_available")
            return False

        record = {
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
            "event_type": event_type,
            "severity": severity,
            "correlation_id": get_correlation_id(),
            "payload": payload,
        }

        headers: Dict[str, str] = {"Content-Type": "application/json"}
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"

        try:
            resp = httpx.post(self._url, json=record, headers=headers, timeout=10.0)
            if resp.status_code >= 400:
                log_event(
                    LOGGER,
                    "siem_forward_error",
                    status_code=resp.status_code,
                    event_type=event_type,
                )
                return False
            return True
        except Exception as exc:
            log_event(LOGGER, "siem_forward_exception", error=str(exc), event_type=event_type)
            return False

    def forward_alert(self, alert_type: str, details: Dict[str, Any]) -> bool:
        return self.forward(f"alert:{alert_type}", details, severity="CRITICAL")

    def check_thresholds(
        self,
        *,
        total_agents: int = 0,
        failed_agents: int = 0,
        scan_duration_seconds: float = 0.0,
        critical_findings: int = 0,
    ) -> None:
        if critical_findings > 0:
            self.forward_alert(
                "critical_finding",
                {"critical_findings": critical_findings},
            )
        if total_agents > 0 and failed_agents / total_agents > 0.2:
            self.forward_alert(
                "high_agent_failure_rate",
                {"total": total_agents, "failed": failed_agents, "rate": round(failed_agents / total_agents, 2)},
            )
        if scan_duration_seconds > 600:
            self.forward_alert(
                "scan_duration_exceeded",
                {"duration_seconds": round(scan_duration_seconds, 2)},
            )
