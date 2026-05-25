from __future__ import annotations

import os
import threading
import time
from typing import Dict, Optional

_LOCK = threading.Lock()


class _Counter:
    def __init__(self, name: str) -> None:
        self.name = name
        self._values: Dict[str, float] = {}

    def inc(self, labels: Dict[str, str] | None = None, value: float = 1.0) -> None:
        key = _label_key(labels)
        with _LOCK:
            self._values[key] = self._values.get(key, 0.0) + value

    def collect(self) -> list[tuple[str, Dict[str, str], float]]:
        with _LOCK:
            return [(self.name, _parse_key(k), v) for k, v in self._values.items()]


class _Histogram:
    def __init__(self, name: str) -> None:
        self.name = name
        self._sums: Dict[str, float] = {}
        self._counts: Dict[str, int] = {}

    def observe(self, value: float, labels: Dict[str, str] | None = None) -> None:
        key = _label_key(labels)
        with _LOCK:
            self._sums[key] = self._sums.get(key, 0.0) + value
            self._counts[key] = self._counts.get(key, 0) + 1

    def collect(self) -> list[tuple[str, Dict[str, str], float, int]]:
        with _LOCK:
            return [
                (self.name, _parse_key(k), self._sums[k], self._counts[k])
                for k in self._sums
            ]


class _Gauge:
    def __init__(self, name: str) -> None:
        self.name = name
        self._values: Dict[str, float] = {}

    def set(self, value: float, labels: Dict[str, str] | None = None) -> None:
        key = _label_key(labels)
        with _LOCK:
            self._values[key] = value

    def collect(self) -> list[tuple[str, Dict[str, str], float]]:
        with _LOCK:
            return [(self.name, _parse_key(k), v) for k, v in self._values.items()]


def _label_key(labels: Dict[str, str] | None) -> str:
    if not labels:
        return ""
    return ",".join(f"{k}={v}" for k, v in sorted(labels.items()))


def _parse_key(key: str) -> Dict[str, str]:
    if not key:
        return {}
    return dict(pair.split("=", 1) for pair in key.split(","))


def _format_labels(labels: Dict[str, str]) -> str:
    if not labels:
        return ""
    inner = ",".join(f'{k}="{v}"' for k, v in sorted(labels.items()))
    return "{" + inner + "}"


class MetricsRegistry:
    _instance: Optional[MetricsRegistry] = None

    def __init__(self) -> None:
        self.scan_duration_seconds = _Histogram("scan_duration_seconds")
        self.findings_total = _Counter("findings_total")
        self.agent_error_total = _Counter("agent_error_total")
        self.tool_invocations_total = _Counter("tool_invocations_total")
        self.llm_latency_ms = _Histogram("llm_latency_ms")
        self.active_scans = _Gauge("active_scans")

    @classmethod
    def get(cls) -> MetricsRegistry:
        if cls._instance is None:
            cls._instance = MetricsRegistry()
        return cls._instance

    def prometheus_text(self) -> str:
        lines: list[str] = []

        for name, labels, total in self.findings_total.collect():
            lines.append(f"# TYPE {name} counter")
            lines.append(f"{name}{_format_labels(labels)} {total}")

        for name, labels, total in self.agent_error_total.collect():
            lines.append(f"# TYPE {name} counter")
            lines.append(f"{name}{_format_labels(labels)} {total}")

        for name, labels, total in self.tool_invocations_total.collect():
            lines.append(f"# TYPE {name} counter")
            lines.append(f"{name}{_format_labels(labels)} {total}")

        for name, labels, sum_val, count in self.scan_duration_seconds.collect():
            lines.append(f"# TYPE {name} histogram")
            lines.append(f"{name}_sum{_format_labels(labels)} {sum_val}")
            lines.append(f"{name}_count{_format_labels(labels)} {count}")

        for name, labels, sum_val, count in self.llm_latency_ms.collect():
            lines.append(f"# TYPE {name} histogram")
            lines.append(f"{name}_sum{_format_labels(labels)} {sum_val}")
            lines.append(f"{name}_count{_format_labels(labels)} {count}")

        for name, labels, val in self.active_scans.collect():
            lines.append(f"# TYPE {name} gauge")
            lines.append(f"{name}{_format_labels(labels)} {val}")

        return "\n".join(lines) + "\n"
