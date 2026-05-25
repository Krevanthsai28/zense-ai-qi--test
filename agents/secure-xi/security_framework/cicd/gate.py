from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List

from security_framework.schemas import PipelineReport


def _gate_defaults() -> "GatePolicy":
    """Load gate thresholds from env/settings at runtime (avoid circular import)."""
    try:
        from config import settings
        s = settings.gate
        return GatePolicy(
            max_critical=s.max_critical,
            max_high=s.max_high,
            max_medium=s.max_medium,
            fail_on_scan_error=s.fail_on_scan_error,
        )
    except ImportError:
        return GatePolicy()


@dataclass
class GatePolicy:
    max_critical: int = 0
    max_high: int = 2
    max_medium: int = 10
    fail_on_scan_error: bool = True


@dataclass
class GateResult:
    passed: bool
    violations: List[str] = field(default_factory=list)
    exit_code: int = 0

    @property
    def summary(self) -> str:
        if self.passed:
            return "Security gate PASSED"
        return f"Security gate FAILED: {'; '.join(self.violations)}"


class SecurityGate:
    def __init__(self, policy: GatePolicy | None = None) -> None:
        self.policy = policy or _gate_defaults()

    def evaluate(self, report: PipelineReport) -> GateResult:
        violations: List[str] = []
        by_sev = report.findings_by_severity or {}
        critical = by_sev.get("CRITICAL", 0)
        high = by_sev.get("HIGH", 0)
        medium = by_sev.get("MEDIUM", 0)

        if critical > self.policy.max_critical:
            violations.append(
                f"CRITICAL findings: {critical} (max allowed: {self.policy.max_critical})"
            )
        if high > self.policy.max_high:
            violations.append(
                f"HIGH findings: {high} (max allowed: {self.policy.max_high})"
            )
        if medium > self.policy.max_medium:
            violations.append(
                f"MEDIUM findings: {medium} (max allowed: {self.policy.max_medium})"
            )

        if self.policy.fail_on_scan_error and report.failed_agents:
            violations.append(
                f"Failed agents: {', '.join(report.failed_agents)}"
            )

        passed = len(violations) == 0
        return GateResult(
            passed=passed,
            violations=violations,
            exit_code=0 if passed else 1,
        )
