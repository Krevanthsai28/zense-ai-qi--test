from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, ConfigDict, Field

from config import settings as _settings
from orchestrator import get_orchestrator
from security_framework.internal_logging import configure_app_logging, get_logger, log_event
from security_framework.jira import JiraConfig, JiraConnector
from security_framework.llm import LlmClient, LlmConfig
from security_framework.local_docs import load_payload_from_local_path
from security_framework.sources import load_openapi_spec, openapi_to_payload
from security_framework.observability.metrics import MetricsRegistry
from security_framework.prompts import AGENT_PROMPTS, GLOBAL_SYSTEM_PROMPT
from security_framework.response import ApiError, ApiResponse

# --- Rate Limiting ---
try:
    from slowapi import Limiter, _rate_limit_exceeded_handler
    from slowapi.errors import RateLimitExceeded
    from slowapi.util import get_remote_address

    _limiter = Limiter(key_func=get_remote_address, default_limits=["60/minute"])
    _SLOWAPI_AVAILABLE = True
except ImportError:
    _SLOWAPI_AVAILABLE = False
    _limiter = None  # type: ignore[assignment]

# --- JWT Support ---
try:
    from jose import JWTError, jwt as jose_jwt  # type: ignore[import-untyped]

    _JOSE_AVAILABLE = True
except ImportError:
    _JOSE_AVAILABLE = False


_GATEWAY_API_KEY = _settings.api.gateway_api_key
_JWT_SECRET = _settings.api.jwt_secret
_JWT_ALGORITHM = _settings.api.jwt_algorithm
_ALLOWED_FILE_DIRS = _settings.api.allowed_file_dirs or [str(Path.cwd())]


def _verify_auth(request: Request) -> str:
    # /health and /metrics are exempt
    if request.url.path in {"/health", "/metrics"}:
        return "anonymous"

    # If no auth is configured, allow all (backward compatibility)
    if not _GATEWAY_API_KEY and not _JWT_SECRET:
        return "anonymous"

    # Try X-API-Key header
    api_key = request.headers.get("X-API-Key", "").strip()
    if _GATEWAY_API_KEY and api_key:
        if api_key == _GATEWAY_API_KEY:
            return "api_key_user"
        raise HTTPException(status_code=401, detail="Invalid API key")

    # Try Bearer JWT token
    auth_header = request.headers.get("Authorization", "").strip()
    if auth_header.lower().startswith("bearer ") and _JWT_SECRET and _JOSE_AVAILABLE:
        token = auth_header[7:].strip()
        try:
            payload = jose_jwt.decode(token, _JWT_SECRET, algorithms=[_JWT_ALGORITHM])
            caller = payload.get("sub", "jwt_user")
            return str(caller)
        except JWTError:
            raise HTTPException(status_code=401, detail="Invalid or expired JWT token")

    if _GATEWAY_API_KEY or _JWT_SECRET:
        raise HTTPException(
            status_code=401,
            detail="Authentication required. Provide X-API-Key header or Authorization: Bearer <token>.",
        )
    return "anonymous"


def _validate_file_path(file_path: str) -> Path:
    resolved = Path(file_path).resolve()
    for allowed_dir in _ALLOWED_FILE_DIRS:
        allowed = Path(allowed_dir).resolve()
        try:
            resolved.relative_to(allowed)
            return resolved
        except ValueError:
            continue
    raise HTTPException(
        status_code=403,
        detail="File path not within allowed directories.",
    )


class LlmSettings(BaseModel):
    """Accepts the structured ``llm`` object from Common Backend.

    The backend sends camelCase keys (``apiKey``, ``endpoint``), so we use
    Pydantic aliases to map them to the snake_case names the rest of the
    secure-xi codebase expects.
    """

    model_config = ConfigDict(populate_by_name=True)

    provider: str = "none"
    model: str = ""
    api_key: str = Field(default="", alias="apiKey")
    base_url: str = Field(default="", alias="endpoint")
    timeout_seconds: int = 45


class _LlmFieldsMixin(BaseModel):
    """Flat snake_case LLM fields injected by Common Backend alongside the
    structured ``llm`` object.  Agents like deepspeci / casegeni / game-xi
    consume these directly; secure-xi uses them as a fallback when the
    structured object is absent or incomplete.
    """

    llm: Optional[LlmSettings] = None
    llm_provider: Optional[str] = None
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_endpoint: Optional[str] = None

    model_config = ConfigDict(extra="allow")


class RunRequest(_LlmFieldsMixin):
    tenant_id: str = "TENANT_DEFAULT"
    payload: Dict[str, Any] = Field(default_factory=dict)
    selected_agents: Optional[List[str]] = None


class JiraRunRequest(_LlmFieldsMixin):
    tenant_id: str = "TENANT_DEFAULT"
    issue_key: str
    jira_base_url: str
    jira_email: str = ""
    jira_api_token: str = ""
    jira_bearer_token: str = ""
    jira_verify_ssl: bool = True
    jira_acceptance_fields: List[str] = Field(default_factory=list)


class LocalFileRunRequest(_LlmFieldsMixin):
    tenant_id: str = "TENANT_DEFAULT"
    file_path: str


class OpenApiRunRequest(_LlmFieldsMixin):
    """Edge API mode — assess an OpenAPI 3.x contract directly.

    Provide *one* of ``openapi_url`` (fetched over HTTP), ``openapi_path``
    (local file under SECURE_XI_INPUT_DIR), or ``openapi_spec`` (inline JSON
    object). The spec is converted to the orchestrator payload shape and the
    standard security agents run unchanged.
    """

    tenant_id: str = "TENANT_DEFAULT"
    openapi_url: Optional[str] = None
    openapi_path: Optional[str] = None
    openapi_spec: Optional[Dict[str, Any]] = None
    application_name: Optional[str] = None
    deployment_env: str = "production"
    selected_agents: Optional[List[str]] = None


configure_app_logging()
LOGGER = get_logger(__name__)
app = FastAPI(title="Security Agent Mesh API", version="2.0.0")

# CORS middleware
_cors_origins = _settings.api.cors_origins or ["*"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Rate limiting
if _SLOWAPI_AVAILABLE and _limiter is not None:
    app.state.limiter = _limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)  # type: ignore[arg-type]

default_orchestrator = get_orchestrator()


def _resolve_llm_config(body: _LlmFieldsMixin) -> Optional[LlmConfig]:
    """Build an ``LlmConfig`` from the request, preferring the structured
    ``llm`` object when present and falling back to flat snake_case fields.

    The frontend may send a partial ``llm`` object (e.g. just model/temperature
    from the LLM picker) which overrides the backend-injected full credentials.
    Only trust a structured field when it holds a real value, not the Pydantic
    default.
    """
    llm = body.llm
    # A structured field is "real" only when it differs from the Pydantic default.
    llm_provider_real = llm.provider if llm and llm.provider not in ("none", "") else None
    llm_api_key_real = llm.api_key if llm and llm.api_key else None
    llm_base_url_real = llm.base_url if llm and llm.base_url else None
    llm_model_real = llm.model if llm and llm.model else None

    provider = llm_provider_real or body.llm_provider or ""
    model = llm_model_real or body.llm_model or ""
    api_key = llm_api_key_real or body.llm_api_key or ""
    base_url = llm_base_url_real or body.llm_endpoint or ""
    timeout = llm.timeout_seconds if llm else 45

    if not provider or provider == "none":
        log_event(
            LOGGER, "llm_config_resolved",
            source="none", reason="no provider in request body",
            had_llm_object=llm is not None,
            had_flat_fields=body.llm_provider is not None,
        )
        return None

    log_event(
        LOGGER, "llm_config_resolved",
        source="structured_llm" if (llm and llm.provider and llm.provider != "none") else "flat_fields",
        provider=provider, model=model,
        api_key_present=bool(api_key), base_url_present=bool(base_url),
    )
    return LlmConfig(
        provider=provider,
        model=model,
        api_key=api_key,
        base_url=base_url,
        timeout_seconds=timeout,
    )


def _build_orchestrator(body: _LlmFieldsMixin):
    cfg = _resolve_llm_config(body)
    if cfg is None:
        log_event(LOGGER, "orchestrator_init", llm_mode="deterministic", reason="no LLM config in request")
        return get_orchestrator()
    client = LlmClient(cfg)
    provider = cfg.normalized_provider
    if provider not in {"none", ""} and not client.is_enabled:
        raise ValueError(
            f"LLM provider `{provider}` is selected but not fully configured. "
            "Provide required model/key/base-url settings."
        )
    log_event(
        LOGGER, "orchestrator_init",
        llm_mode="llm_only", provider=provider, model=cfg.model,
        enabled=client.is_enabled,
    )
    return get_orchestrator(llm_client=client)


@app.get("/health")
def health() -> Dict[str, str]:
    log_event(LOGGER, "api_health_check")
    return {"status": "ok"}


@app.get("/metrics")
def metrics_endpoint() -> PlainTextResponse:
    return PlainTextResponse(MetricsRegistry.get().prometheus_text(), media_type="text/plain")


@app.get("/agents")
def list_agents(caller: str = Depends(_verify_auth)) -> Dict[str, Any]:
    data = {
        "agents": list(default_orchestrator.registry.list_agents().keys()),
        "prompt_registry": sorted(AGENT_PROMPTS.keys()),
    }
    return ApiResponse.ok(data).model_dump(mode="json")


@app.get("/prompts")
def get_prompts(caller: str = Depends(_verify_auth)) -> Dict[str, Any]:
    data = {"global_system_prompt": GLOBAL_SYSTEM_PROMPT, "agent_prompts": AGENT_PROMPTS}
    return ApiResponse.ok(data).model_dump(mode="json")


@app.get("/llm/config")
def llm_config(caller: str = Depends(_verify_auth)) -> Dict[str, Any]:
    data = LlmClient.from_env().config.safe_dict()
    return ApiResponse.ok(data).model_dump(mode="json")


@app.post("/run")
def run_pipeline(body: RunRequest, caller: str = Depends(_verify_auth)) -> Dict[str, Any]:
    log_event(LOGGER, "api_run_start", source_type="payload", tenant_id=body.tenant_id, caller=caller)
    orchestrator = _build_orchestrator(body)
    report = orchestrator.run(body.payload, tenant_id=body.tenant_id, selected_agents=body.selected_agents)
    result = report.model_dump(mode="json")
    log_event(
        LOGGER,
        "api_run_complete",
        run_id=result.get("run_id", ""),
        run_status=result.get("run_status", "unknown"),
        failed_agents=result.get("failed_agents", []),
        tenant_id=body.tenant_id,
    )
    envelope = ApiResponse.from_pipeline_report(
        result,
        trace_id=result.get("run_id"),
        failed_agents=result.get("failed_agents", []),
    )
    return envelope.model_dump(mode="json")


@app.post("/run/source/local-file")
def run_from_local_file(body: LocalFileRunRequest, caller: str = Depends(_verify_auth)) -> Dict[str, Any]:
    validated_path = _validate_file_path(body.file_path)
    log_event(LOGGER, "api_run_start", source_type="local_file", tenant_id=body.tenant_id, file_path=str(validated_path))
    payload = load_payload_from_local_path(str(validated_path))
    orchestrator = _build_orchestrator(body)
    report = orchestrator.run(payload, tenant_id=body.tenant_id)
    result = report.model_dump(mode="json")
    result["input_source"] = {"type": "local_file", "file_path": body.file_path}
    log_event(
        LOGGER,
        "api_run_complete",
        run_id=result.get("run_id", ""),
        run_status=result.get("run_status", "unknown"),
        failed_agents=result.get("failed_agents", []),
        tenant_id=body.tenant_id,
    )
    envelope = ApiResponse.from_pipeline_report(
        result,
        trace_id=result.get("run_id"),
        failed_agents=result.get("failed_agents", []),
    )
    return envelope.model_dump(mode="json")


@app.post("/run/source/jira")
def run_from_jira(body: JiraRunRequest, caller: str = Depends(_verify_auth)) -> Dict[str, Any]:
    log_event(
        LOGGER,
        "api_run_start",
        source_type="jira",
        tenant_id=body.tenant_id,
        issue_key=body.issue_key,
        jira_base_url=body.jira_base_url,
    )
    connector = JiraConnector(
        JiraConfig(
            base_url=body.jira_base_url,
            email=body.jira_email,
            api_token=body.jira_api_token,
            bearer_token=body.jira_bearer_token,
            verify_ssl=body.jira_verify_ssl,
            acceptance_fields=body.jira_acceptance_fields,
        )
    )
    payload = connector.load_issue_payload(body.issue_key)
    orchestrator = _build_orchestrator(body)
    report = orchestrator.run(payload, tenant_id=body.tenant_id)
    result = report.model_dump(mode="json")
    result["input_source"] = {
        "type": "jira",
        "issue_key": body.issue_key,
        "jira_base_url": body.jira_base_url,
    }
    log_event(
        LOGGER,
        "api_run_complete",
        run_id=result.get("run_id", ""),
        run_status=result.get("run_status", "unknown"),
        failed_agents=result.get("failed_agents", []),
        tenant_id=body.tenant_id,
        issue_key=body.issue_key,
    )
    envelope = ApiResponse.from_pipeline_report(
        result,
        trace_id=result.get("run_id"),
        failed_agents=result.get("failed_agents", []),
    )
    return envelope.model_dump(mode="json")


@app.post("/run/source/openapi")
def run_from_openapi(body: OpenApiRunRequest, caller: str = Depends(_verify_auth)) -> Dict[str, Any]:
    """Edge API mode — drive the security pipeline from an OpenAPI 3.x spec.

    The spec is fetched/parsed into a normalized payload (api_inventory +
    per-operation detail) so the existing agents (auth, injection, schema,
    etc.) get deterministic coverage of every documented operation.
    """
    if not (body.openapi_url or body.openapi_path or body.openapi_spec):
        raise HTTPException(
            status_code=400,
            detail="Provide one of: openapi_url, openapi_path, openapi_spec",
        )

    if body.openapi_spec is not None:
        spec = body.openapi_spec
        source_ref = "inline"
    else:
        source = body.openapi_url or body.openapi_path or ""
        if body.openapi_path:
            # Reuse the trusted-input dir guard from local-file mode.
            source = str(_validate_file_path(body.openapi_path))
        try:
            spec = load_openapi_spec(source)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Failed to load OpenAPI spec: {exc}") from exc
        source_ref = source

    log_event(
        LOGGER, "api_run_start",
        source_type="openapi", tenant_id=body.tenant_id,
        application_name=body.application_name, source_ref=source_ref,
    )

    try:
        payload = openapi_to_payload(
            spec,
            application_name=body.application_name,
            deployment_env=body.deployment_env,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid OpenAPI spec: {exc}") from exc

    orchestrator = _build_orchestrator(body)
    report = orchestrator.run(payload, tenant_id=body.tenant_id, selected_agents=body.selected_agents)
    result = report.model_dump(mode="json")
    result["input_source"] = {
        "type":             "openapi",
        "source_ref":       source_ref,
        "application_name": payload.get("application_name"),
        "operation_count":  len(payload.get("openapi_operations", [])),
    }
    log_event(
        LOGGER,
        "api_run_complete",
        run_id=result.get("run_id", ""),
        run_status=result.get("run_status", "unknown"),
        failed_agents=result.get("failed_agents", []),
        tenant_id=body.tenant_id,
        operation_count=result["input_source"]["operation_count"],
    )
    envelope = ApiResponse.from_pipeline_report(
        result,
        trace_id=result.get("run_id"),
        failed_agents=result.get("failed_agents", []),
    )
    return envelope.model_dump(mode="json")
