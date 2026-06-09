"""
OpenAPI Edge-API Loader for Secure-Xi.

Fetches an OpenAPI 3.x spec from a URL or local path and converts it into the
payload shape the security orchestrator already consumes (see sample_input.json:
`api_inventory`, `tech_stack`, `security_context`, …).

Designed for Guidewire Edge REST APIs but works with any OpenAPI 3.x document.

Why this exists:
    KB RAG returns prose. A spec drives *deterministic* coverage — every path
    operation becomes a candidate test item with its declared auth scheme,
    request schema, and known error envelope. This complements (does not
    replace) RAG-fetched domain context.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import httpx

try:
    import yaml  # type: ignore[import-untyped]
    _HAVE_YAML = True
except ImportError:
    _HAVE_YAML = False


def load_openapi_spec(source: str, timeout: float = 15.0) -> Dict[str, Any]:
    """Load a spec from a URL, file path, or inline JSON/YAML string."""
    text = _fetch_source(source, timeout=timeout)
    return _parse_spec(text)


def _fetch_source(source: str, timeout: float) -> str:
    parsed = urlparse(source)
    if parsed.scheme in ("http", "https"):
        resp = httpx.get(source, timeout=timeout, follow_redirects=True)
        resp.raise_for_status()
        return resp.text
    path = Path(source)
    if path.exists():
        return path.read_text(encoding="utf-8")
    # Treat as inline JSON/YAML string
    return source


def _parse_spec(text: str) -> Dict[str, Any]:
    text = text.strip()
    if not text:
        raise ValueError("Empty OpenAPI spec")
    # JSON-first; fall back to YAML when available
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        if not _HAVE_YAML:
            raise ValueError(
                "Spec is not JSON and PyYAML is not installed. "
                "Install PyYAML to parse YAML OpenAPI specs."
            ) from None
        return yaml.safe_load(text)


def openapi_to_payload(
    spec: Dict[str, Any],
    application_name: Optional[str] = None,
    deployment_env: str = "production",
) -> Dict[str, Any]:
    """Convert an OpenAPI 3.x spec into a Secure-Xi orchestrator payload.

    Resulting payload mirrors the structure of sample_input.json so the
    existing agent registry runs unchanged.
    """
    info = spec.get("info", {}) or {}
    paths = spec.get("paths", {}) or {}
    components = spec.get("components", {}) or {}
    security_schemes = components.get("securitySchemes", {}) or {}

    api_inventory: List[str] = []
    operations: List[Dict[str, Any]] = []
    for path, item in paths.items():
        if not isinstance(item, dict):
            continue
        for method, op in item.items():
            if method.lower() not in {"get", "post", "put", "patch", "delete", "head", "options"}:
                continue
            api_inventory.append(f"{method.upper()} {path}")
            if isinstance(op, dict):
                operations.append({
                    "operationId":  op.get("operationId") or f"{method}_{path}",
                    "method":       method.upper(),
                    "path":         path,
                    "summary":      op.get("summary", ""),
                    "tags":         op.get("tags", []),
                    "security":     op.get("security", spec.get("security", [])),
                    "requestBody":  _summarise_request_body(op.get("requestBody")),
                    "responses":    sorted((op.get("responses") or {}).keys()),
                })

    auth_methods = _detect_auth(security_schemes)
    servers = [s.get("url") for s in spec.get("servers", []) if isinstance(s, dict) and s.get("url")]

    app_name = application_name or info.get("title") or "OpenAPI Service"
    summary = info.get("title") or "OpenAPI service"
    description = info.get("description") or ""

    return {
        "source_type":         "openapi",
        "project":             "OPENAPI",
        "issue_key":           f"OPENAPI-{abs(hash(app_name)) % 10_000}",
        "summary":             f"Security assessment for {summary}",
        "description":         description or f"OpenAPI 3.x derived assessment for {app_name}.",
        "acceptance_criteria": _default_acceptance_criteria(auth_methods),
        "artifact_type":       "api",
        "application_name":    app_name,
        "services":            sorted({op.get("tags", ["default"])[0] if op.get("tags") else "default" for op in operations}),
        "api_inventory":       sorted(set(api_inventory)),
        "tech_stack": {
            "languages":  [],
            "frameworks": ["openapi-3"],
            "infra":      [],
            "auth":       auth_methods,
        },
        "security_context": {
            "data_classification":  "confidential",
            "internet_exposed":     True,
            "business_criticality": "high",
            "deployment_env":       deployment_env,
        },
        # Raw operations preserved so downstream agents that want per-operation
        # detail (schema, response codes) can use them.
        "openapi_operations": operations,
        "openapi_servers":    servers,
        "openapi_version":    spec.get("openapi", "3.0"),
    }


def _summarise_request_body(body: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(body, dict):
        return None
    content = body.get("content", {}) or {}
    media_types = sorted(content.keys())
    return {
        "required":    bool(body.get("required")),
        "mediaTypes":  media_types,
    }


def _detect_auth(security_schemes: Dict[str, Any]) -> List[str]:
    methods: set[str] = set()
    for scheme in security_schemes.values():
        if not isinstance(scheme, dict):
            continue
        scheme_type = (scheme.get("type") or "").lower()
        if scheme_type == "http":
            bearer_fmt = (scheme.get("bearerFormat") or "").lower()
            scheme_kind = (scheme.get("scheme") or "").lower()
            if "jwt" in bearer_fmt or scheme_kind == "bearer":
                methods.add("jwt")
            elif scheme_kind == "basic":
                methods.add("basic_auth")
            else:
                methods.add(scheme_kind or "http")
        elif scheme_type == "apikey":
            methods.add("api_key")
        elif scheme_type == "oauth2":
            methods.add("oauth2")
        elif scheme_type == "openidconnect":
            methods.add("oidc")
    return sorted(methods) or ["none"]


def _default_acceptance_criteria(auth_methods: List[str]) -> List[str]:
    crit = [
        "All endpoints must validate input per the declared schema",
        "All non-public endpoints must enforce the documented security scheme",
        "Error responses must not leak stack traces or internal identifiers",
    ]
    if "jwt" in auth_methods or "oauth2" in auth_methods or "oidc" in auth_methods:
        crit.append("Tokens must be validated for signature, issuer, audience, and expiry")
    if "api_key" in auth_methods:
        crit.append("API keys must be rotatable and scoped per consumer")
    return crit
