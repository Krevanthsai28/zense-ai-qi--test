"""
OpenAPI → Synthetic BRD adapter for Perf-Xi.

Why: the greenfield pipeline expects a .docx / .pdf BRD. For Edge API mode the
input is an OpenAPI 3.x contract. Rather than building a parallel pipeline we
synthesise a .docx that *describes* the API in BRD-style prose so the existing
Layer 1-5 stack can process it unchanged.

The synthetic BRD includes:
    - Application title (info.title)
    - Functional overview (info.description + tags)
    - Per-endpoint sections (path, method, summary, request, responses, security)
    - Performance assumptions seed section (one row per documented operation)

This gives the workload engine a deterministic operation list to model.
"""

from __future__ import annotations

import io
import json
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import httpx
from docx import Document  # python-docx — already a perf-xi dependency

try:
    import yaml  # type: ignore[import-untyped]
    _HAVE_YAML = True
except ImportError:
    _HAVE_YAML = False


def load_openapi_spec(source: str, timeout: float = 15.0) -> Dict[str, Any]:
    parsed = urlparse(source)
    if parsed.scheme in ("http", "https"):
        resp = httpx.get(source, timeout=timeout, follow_redirects=True)
        resp.raise_for_status()
        text = resp.text
    elif Path(source).exists():
        text = Path(source).read_text(encoding="utf-8")
    else:
        text = source

    text = text.strip()
    if not text:
        raise ValueError("Empty OpenAPI spec")
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        if not _HAVE_YAML:
            raise ValueError("Spec is not JSON and PyYAML is not installed") from None
        return yaml.safe_load(text)


def openapi_to_brd_docx(spec: Dict[str, Any], output_path: str) -> str:
    """Render an OpenAPI spec as a BRD-style .docx and return the file path."""
    info = spec.get("info", {}) or {}
    paths = spec.get("paths", {}) or {}
    servers = spec.get("servers", []) or []
    components = spec.get("components", {}) or {}
    security_schemes = components.get("securitySchemes", {}) or {}

    app_name = info.get("title", "Edge API Service")
    description = info.get("description", "")
    version = info.get("version", "1.0")

    doc = Document()
    # Title acts as application_name detection target for the existing pipeline.
    doc.add_heading(app_name, level=0)
    doc.add_paragraph(f"Version: {version}")

    doc.add_heading("Business Context", level=1)
    doc.add_paragraph(
        description
        or f"{app_name} exposes a REST API surface that must be performance-tested "
        "for the documented operations."
    )

    if servers:
        doc.add_heading("Deployment Targets", level=1)
        for server in servers:
            url = server.get("url", "") if isinstance(server, dict) else ""
            env = server.get("description", "") if isinstance(server, dict) else ""
            doc.add_paragraph(f"{url}  —  {env}")

    if security_schemes:
        doc.add_heading("Authentication", level=1)
        for name, scheme in security_schemes.items():
            if not isinstance(scheme, dict):
                continue
            stype = scheme.get("type", "")
            sscheme = scheme.get("scheme", "")
            doc.add_paragraph(f"{name}: type={stype} scheme={sscheme}".strip())

    doc.add_heading("API Operations", level=1)
    doc.add_paragraph(
        "Each endpoint below is a discrete transaction for workload modelling. "
        "Treat documented success responses as the SLA target path."
    )
    operations = _flatten_operations(paths)
    for op in operations:
        doc.add_heading(f"{op['method']} {op['path']}", level=2)
        if op["summary"]:
            doc.add_paragraph(op["summary"])
        meta = (
            f"Tags: {', '.join(op['tags']) or '—'} | "
            f"Auth required: {'yes' if op['security'] else 'no'} | "
            f"Responses: {', '.join(op['responses']) or '—'}"
        )
        doc.add_paragraph(meta)
        if op["request_summary"]:
            doc.add_paragraph(f"Request: {op['request_summary']}")

    # Seed user-journey / transaction signals so Layer 2 picks them up.
    doc.add_heading("User Journeys", level=1)
    doc.add_paragraph(
        "Primary journey: consumers invoke the documented API operations from "
        "edge clients (web, mobile, partner system). Each operation is a peak "
        "concurrency candidate."
    )

    doc.add_heading("Transactions and Volumes", level=1)
    doc.add_paragraph(
        "Estimate per-operation volumes per the table below. Default assumption: "
        "evenly distributed load across operations unless otherwise stated."
    )
    table = doc.add_table(rows=1, cols=3)
    hdr = table.rows[0].cells
    hdr[0].text, hdr[1].text, hdr[2].text = "Transaction", "Method", "Target P95 (ms)"
    for op in operations:
        row = table.add_row().cells
        row[0].text = op["path"]
        row[1].text = op["method"]
        row[2].text = "500"  # default SLA seed — workload engine will refine

    doc.add_heading("Assumptions", level=1)
    doc.add_paragraph(
        "Workload model assumes internet-exposed REST endpoints, JSON payloads, "
        "and standard HTTP keep-alive. Override via the assumption register."
    )

    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(out))
    return str(out)


def _flatten_operations(paths: Dict[str, Any]) -> List[Dict[str, Any]]:
    ops: List[Dict[str, Any]] = []
    for path, item in paths.items():
        if not isinstance(item, dict):
            continue
        for method, op in item.items():
            if method.lower() not in {"get", "post", "put", "patch", "delete", "head", "options"}:
                continue
            if not isinstance(op, dict):
                continue
            body = op.get("requestBody") or {}
            content = body.get("content", {}) if isinstance(body, dict) else {}
            request_summary = ", ".join(sorted(content.keys())) if content else ""
            ops.append({
                "method":          method.upper(),
                "path":            path,
                "summary":         op.get("summary", ""),
                "tags":            op.get("tags", []) or [],
                "security":        op.get("security", []) or [],
                "responses":       sorted((op.get("responses") or {}).keys()),
                "request_summary": request_summary,
            })
    return ops
