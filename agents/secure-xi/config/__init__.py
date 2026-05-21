"""
config/settings.py
--------------------
Central runtime configuration sourced entirely from environment variables.

All hardcoded defaults live here in ONE place. The rest of the codebase
imports from this module — never from os.getenv() scattered across files.

Usage::

    from config.settings import settings

    if settings.llm.provider != "none":
        ...
    print(settings.gate.max_critical)
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import List


# ---------------------------------------------------------------------------
# .env file loader — load before any os.getenv() calls
# ---------------------------------------------------------------------------

def _load_dotenv_file() -> None:
    """Load .env file from the project root without requiring python-dotenv.
    
    Reads KEY=VALUE pairs and sets them in os.environ only if the key is not
    already set (env vars set before import take precedence).
    """
    env_path = Path(__file__).parent.parent / ".env"
    if not env_path.is_file():
        return
    try:
        with open(env_path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                # Skip comments and empty lines
                if not line or line.startswith("#"):
                    continue
                # Handle KEY=VALUE and KEY="VALUE" formats
                if "=" not in line:
                    continue
                key, _, raw_value = line.partition("=")
                key = key.strip()
                # Strip inline comments (# after value)
                raw_value = raw_value.split("#")[0].strip()
                # Strip surrounding quotes
                if (raw_value.startswith('"') and raw_value.endswith('"')) or \
                   (raw_value.startswith("'") and raw_value.endswith("'")):
                    raw_value = raw_value[1:-1]
                if key and key not in os.environ:
                    os.environ[key] = raw_value
    except OSError:
        pass


_load_dotenv_file()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _env(key: str, default: str = "") -> str:
    return os.getenv(key, default).strip()


def _env_int(key: str, default: int) -> int:
    try:
        return int(os.getenv(key, str(default)).strip())
    except (ValueError, TypeError):
        return default


def _env_float(key: str, default: float) -> float:
    try:
        return float(os.getenv(key, str(default)).strip())
    except (ValueError, TypeError):
        return default


def _env_bool(key: str, default: bool) -> bool:
    raw = os.getenv(key, str(int(default))).strip().lower()
    return raw in {"1", "true", "yes", "on"}


def _env_list(key: str, default: str = "") -> List[str]:
    raw = os.getenv(key, default).strip()
    return [v.strip() for v in raw.split(",") if v.strip()] if raw else []


# ---------------------------------------------------------------------------
# Sub-settings
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class ServiceSettings:
    env: str = field(default_factory=lambda: _env("SECUREXI_ENV", "development"))
    version: str = field(default_factory=lambda: _env("SECUREXI_VERSION", "2.0.0"))
    tenant_default: str = field(default_factory=lambda: _env("TENANT_DEFAULT", "TENANT_DEFAULT"))


@dataclass(frozen=True)
class ApiSettings:
    host: str = field(default_factory=lambda: _env("API_HOST", "0.0.0.0"))
    port: int = field(default_factory=lambda: _env_int("API_PORT", 8004))
    cors_origins: List[str] = field(default_factory=lambda: _env_list("CORS_ORIGINS", "*"))
    allowed_file_dirs: List[str] = field(
        default_factory=lambda: _env_list("ALLOWED_FILE_DIRS", str(Path.cwd()))
    )
    gateway_api_key: str = field(default_factory=lambda: _env("GATEWAY_API_KEY"))
    jwt_secret: str = field(default_factory=lambda: _env("JWT_SECRET"))
    jwt_algorithm: str = "HS256"
    rate_limit_default: str = field(
        default_factory=lambda: _env("RATE_LIMIT_DEFAULT", "60/minute")
    )
    rate_limit_scan: str = field(
        default_factory=lambda: _env("RATE_LIMIT_SCAN", "10/minute")
    )


@dataclass(frozen=True)
class LlmSettings:
    provider: str = field(default_factory=lambda: _env("LLM_PROVIDER", "none"))
    model: str = field(default_factory=lambda: _env("LLM_MODEL"))
    api_key: str = field(default_factory=lambda: _env("LLM_API_KEY"))
    base_url: str = field(default_factory=lambda: _env("LLM_BASE_URL"))
    timeout_seconds: int = field(
        default_factory=lambda: _env_int("LLM_TIMEOUT_SECONDS", 45)
    )
    max_retries: int = field(default_factory=lambda: _env_int("LLM_MAX_RETRIES", 4))
    retry_backoff_seconds: float = field(
        default_factory=lambda: _env_float("LLM_RETRY_BACKOFF_SECONDS", 1.0)
    )
    retry_max_backoff_seconds: float = field(
        default_factory=lambda: _env_float("LLM_RETRY_MAX_BACKOFF_SECONDS", 20.0)
    )
    agent_mode: str = field(
        default_factory=lambda: _env("LLM_AGENT_MODE", "supplement")
    )
    agent_throttle_seconds: str = field(
        default_factory=lambda: _env("LLM_AGENT_THROTTLE_SECONDS", "")
    )
    throttle_jitter_seconds: float = field(
        default_factory=lambda: _env_float("LLM_THROTTLE_JITTER_SECONDS", 0.25)
    )
    reasoning_backend: str = field(
        default_factory=lambda: _env("REASONING_BACKEND", "simulated")
    )


@dataclass(frozen=True)
class OrchestratorSettings:
    continue_on_agent_error: bool = field(
        default_factory=lambda: _env_bool("ORCH_CONTINUE_ON_AGENT_ERROR", True)
    )
    max_agent_retries: int = field(
        default_factory=lambda: _env_int("ORCH_MAX_AGENT_RETRIES", 1)
    )
    agent_retry_backoff_seconds: float = field(
        default_factory=lambda: _env_float("ORCH_AGENT_RETRY_BACKOFF_SECONDS", 1.0)
    )
    max_agents_per_run: int = field(
        default_factory=lambda: _env_int("ORCH_MAX_AGENTS_PER_RUN", 17)
    )
    circuit_breaker_threshold: float = field(
        default_factory=lambda: _env_float("ORCH_CIRCUIT_BREAKER_THRESHOLD", 0.5)
    )


@dataclass(frozen=True)
class GateSettings:
    max_critical: int = field(
        default_factory=lambda: _env_int("GATE_MAX_CRITICAL", 0)
    )
    max_high: int = field(
        default_factory=lambda: _env_int("GATE_MAX_HIGH", 2)
    )
    max_medium: int = field(
        default_factory=lambda: _env_int("GATE_MAX_MEDIUM", 10)
    )
    fail_on_scan_error: bool = field(
        default_factory=lambda: _env_bool("GATE_FAIL_ON_SCAN_ERROR", True)
    )
    v2_critical_threshold: int = field(
        default_factory=lambda: _env_int("V2_GATE_CRITICAL_THRESHOLD", 1)
    )
    v2_high_threshold: int = field(
        default_factory=lambda: _env_int("V2_GATE_HIGH_THRESHOLD", 2)
    )


@dataclass(frozen=True)
class ObservabilitySettings:
    log_level: str = field(
        default_factory=lambda: _env("SECURITY_LOG_LEVEL", "INFO").upper()
    )
    app_log_enabled: bool = field(
        default_factory=lambda: _env_bool("SECURITY_APP_LOG_ENABLED", True)
    )
    trace_enabled: bool = field(
        default_factory=lambda: _env_bool("SECURITY_TRACE_ENABLED", True)
    )
    trace_dir: str = field(
        default_factory=lambda: _env("SECURITY_TRACE_DIR", "internal_logs")
    )
    log_format: str = field(
        default_factory=lambda: _env("LOG_FORMAT", "json")
    )
    siem_endpoint: str = field(
        default_factory=lambda: _env("SIEM_ENDPOINT", _env("SECURITY_SIEM_WEBHOOK_URL"))
    )
    siem_token: str = field(
        default_factory=lambda: _env("SIEM_TOKEN", _env("SECURITY_SIEM_TOKEN"))
    )
    siem_min_severity: str = field(
        default_factory=lambda: _env("SIEM_MIN_SEVERITY", "high").lower()
    )
    siem_forwarding_enabled: bool = field(
        default_factory=lambda: _env_bool("ENABLE_SIEM_FORWARDING", False)
    )
    metrics_port: int = field(
        default_factory=lambda: _env_int("METRICS_PORT", 9090)
    )


@dataclass(frozen=True)
class ScanSettings:
    execution_enabled: bool = field(
        default_factory=lambda: _env_bool("SCAN_EXECUTION_ENABLED", False)
    )
    dry_run: bool = field(
        default_factory=lambda: _env_bool("SCAN_DRY_RUN", True)
    )
    zap_binary_path: str = field(
        default_factory=lambda: _env("ZAP_BINARY_PATH", _env("ZAP_API_URL", "/usr/local/bin/zap.sh"))
    )
    nuclei_binary_path: str = field(
        default_factory=lambda: _env("NUCLEI_BINARY_PATH", _env("NUCLEI_BINARY", "/usr/local/bin/nuclei"))
    )
    burp_enterprise_url: str = field(
        default_factory=lambda: _env("BURP_ENTERPRISE_URL", _env("BURP_ENTERPRISE_URL"))
    )


@dataclass(frozen=True)
class ReportingSettings:
    strategy_report_dir: str = field(
        default_factory=lambda: _env("STRATEGY_REPORT_DIR", "reports")
    )


@dataclass(frozen=True)
class FeatureFlags:
    v2_agents_enabled: bool = field(
        default_factory=lambda: _env_bool("ENABLE_V2_AGENTS", True)
    )
    jira_connector_enabled: bool = field(
        default_factory=lambda: _env_bool("ENABLE_JIRA_CONNECTOR", True)
    )


@dataclass(frozen=True)
class RiskSettings:
    """Severity thresholds used by the risk engine's score-to-severity mapping."""
    score_critical: float = field(
        default_factory=lambda: _env_float("RISK_SCORE_CRITICAL", 80.0)
    )
    score_high: float = field(
        default_factory=lambda: _env_float("RISK_SCORE_HIGH", 60.0)
    )
    score_medium: float = field(
        default_factory=lambda: _env_float("RISK_SCORE_MEDIUM", 35.0)
    )
    score_low: float = field(
        default_factory=lambda: _env_float("RISK_SCORE_LOW", 15.0)
    )


# ---------------------------------------------------------------------------
# Root Settings Object  (singleton-like, read at import time)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class Settings:
    service: ServiceSettings = field(default_factory=ServiceSettings)
    api: ApiSettings = field(default_factory=ApiSettings)
    llm: LlmSettings = field(default_factory=LlmSettings)
    orchestrator: OrchestratorSettings = field(default_factory=OrchestratorSettings)
    gate: GateSettings = field(default_factory=GateSettings)
    risk: RiskSettings = field(default_factory=RiskSettings)
    observability: ObservabilitySettings = field(default_factory=ObservabilitySettings)
    scan: ScanSettings = field(default_factory=ScanSettings)
    reporting: ReportingSettings = field(default_factory=ReportingSettings)
    features: FeatureFlags = field(default_factory=FeatureFlags)


# Module-level singleton — import and use directly
settings: Settings = Settings()
