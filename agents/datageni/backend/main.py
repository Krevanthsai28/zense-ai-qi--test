"""DataGeni FastAPI app — schema-aware synthetic test data generator.

Phase 1 MVP scope:
    * Schema inference from CaseGeni test cases (or user-supplied schema/prose)
      via Azure Foundry / Google Gemini / Ollama — same provider router the
      other agents use.
    * Deterministic + Faker-driven row generation.
    * PII and PCI compliance packs (HIPAA / GDPR / SOX wired in later phases).
    * JSON / CSV / Excel export.
    * SSE streaming progress events that match the frontend ReviewerProgress
      stepper pattern.
"""
from __future__ import annotations

import json
import os
import queue
import sys
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Optional

# UTF-8 console (Windows safety, mirrors casegeni)
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

from dotenv import load_dotenv

# Load shared agents/.env (../.env relative to this file)
load_dotenv(Path(__file__).resolve().parent.parent.parent / ".env")

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

# Local modules
from .generator import generate_dataset, infer_schema_from_test_cases, GenerationConfig
from .compliance import COMPLIANCE_PACKS, run_compliance_validators
from .exporter import to_csv, to_json, to_excel


# ─── Models ──────────────────────────────────────────────────────────────────


class FieldSpec(BaseModel):
    name: str
    type: str = "string"            # string | int | decimal | bool | date | datetime | uuid
    format: Optional[str] = None     # email | phone | iban | ssn | pan | card | name | address | …
    pii: bool = False
    sensitivity: Optional[str] = None   # PII | PCI | PHI | None
    constraints: dict[str, Any] = Field(default_factory=dict)
    nullable_pct: float = 0.0
    enum: Optional[list[Any]] = None
    description: Optional[str] = None


class EntitySpec(BaseModel):
    name: str
    fields: list[FieldSpec]
    description: Optional[str] = None


class SchemaSpec(BaseModel):
    entities: list[EntitySpec]
    relationships: list[dict[str, str]] = Field(default_factory=list)


class TestCaseLite(BaseModel):
    """Minimal CaseGeni test case shape — only fields DataGeni inspects."""
    test_case_id: str
    title: Optional[str] = None
    test_data: list[str] = Field(default_factory=list)
    preconditions: list[str] = Field(default_factory=list)
    steps: list[str] = Field(default_factory=list)
    expected_result: Optional[str] = None
    test_case_layer: Optional[str] = None


class GenerateRequest(BaseModel):
    # Source — exactly one of these is expected
    test_cases: Optional[list[TestCaseLite]] = None
    schema_override: Optional[SchemaSpec] = None
    prose_description: Optional[str] = None

    # Generation knobs
    rows_per_entity: int = 50
    seed: Optional[int] = None
    output_formats: list[str] = Field(default_factory=lambda: ["json", "csv"])

    # Compliance
    compliance_packs: list[str] = Field(default_factory=list)  # ["pii", "pci", "hipaa", …]
    sector_hint: Optional[str] = None  # bfsi | hls | mcs | tmt — auto-applies packs

    # LLM config (per-request override of agents/.env)
    use_llm: bool = True
    llm_provider: Optional[str] = None
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_endpoint: Optional[str] = None
    llm_temperature: float = 0.4

    # Generation engine — "faker" (Python, deterministic, fast) or "llm"
    # (every row produced by the configured LLM, batched). LLM mode falls
    # back to Faker per-entity if the LLM call fails.
    engine: str = "faker"

    # Knowledge base project IDs selected in the workspace. Surfaced for the
    # generator so future iterations can pull schema hints from the shared KB.
    kb_project_ids: list[str] = Field(default_factory=list)


# ─── App ─────────────────────────────────────────────────────────────────────


def create_app() -> FastAPI:
    app = FastAPI(
        title="DataGeni API",
        description="Schema-aware synthetic test data generator with PII/PCI compliance",
        version="1.0.0",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health")
    def health():
        return {
            "status": "ok",
            "version": "1.0.0",
            "azure_configured": bool(os.getenv("AZURE_OPENAI_API_KEY")),
            "google_configured": bool(os.getenv("GOOGLE_API_KEY")),
            "compliance_packs": list(COMPLIANCE_PACKS.keys()),
        }

    @app.get("/config")
    def config():
        return {
            "compliance_packs": [
                {"id": pid, "name": pack["name"], "description": pack["description"], "auto_for_sectors": pack.get("auto_for_sectors", [])}
                for pid, pack in COMPLIANCE_PACKS.items()
            ],
            "output_formats": ["json", "csv", "excel"],
            "max_rows_per_entity": 10_000,
            "supported_field_formats": [
                "email", "phone", "name", "address", "city", "country", "postcode",
                "iban", "pan", "card", "cvv", "ssn", "date", "datetime",
                "url", "uuid", "company", "currency", "amount", "free_text",
            ],
        }

    @app.post("/generate/stream")
    def generate_stream(req: GenerateRequest):
        task_id = str(uuid.uuid4())
        cancel_event = threading.Event()
        _active_tasks[task_id] = cancel_event

        q: queue.Queue[str | None] = queue.Queue()

        def producer():
            try:
                _run_pipeline(req, q, cancel_event)
            finally:
                _active_tasks.pop(task_id, None)

        t = threading.Thread(target=producer, daemon=True)
        t.start()

        def stream():
            yield _sse({"event": "started", "task_id": task_id})
            # Hard ceiling kept below the Common Backend's 20-min SSE proxy
            # timeout so the user gets our error, not a severed connection.
            deadline = time.monotonic() + 15 * 60
            while True:
                try:
                    msg = q.get(timeout=20)
                except queue.Empty:
                    if time.monotonic() > deadline:
                        yield _sse({"event": "error",
                                    "detail": "DataGeni pipeline timed out after 15 minutes"})
                        cancel_event.set()
                        break
                    # SSE comment — ignored by parsers, keeps proxies from
                    # idling out while a slow LLM call is in flight.
                    yield ": keepalive\n\n"
                    continue
                if msg is None:
                    break
                yield msg

        return StreamingResponse(
            stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.post("/generate/cancel")
    def cancel(task_id: str):
        ev = _active_tasks.get(task_id)
        if ev:
            ev.set()
            return {"status": "cancelling", "task_id": task_id}
        return {"status": "not_found", "task_id": task_id}

    return app


# ─── Pipeline ────────────────────────────────────────────────────────────────


_active_tasks: dict[str, threading.Event] = {}


def _sse(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload)}\n\n"


def _emit(q: queue.Queue, stage: str, percent: float, detail: Optional[str] = None, **extra):
    q.put(_sse({"event": "progress", "stage": stage, "percent": round(percent, 1),
                "detail": detail, **extra}))


def _resolve_compliance_packs(req: GenerateRequest) -> list[str]:
    packs = list(req.compliance_packs)
    sector = (req.sector_hint or "").lower().strip()
    if sector:
        for pid, pack in COMPLIANCE_PACKS.items():
            if sector in (pack.get("auto_for_sectors") or []) and pid not in packs:
                packs.append(pid)
    # PII pack is always implicitly on
    if "pii" not in packs:
        packs.insert(0, "pii")
    return packs


def _run_pipeline(req: GenerateRequest, q: queue.Queue, cancel: threading.Event):
    try:
        _emit(q, "load", 5, "Validating input")

        if cancel.is_set():
            q.put(_sse({"event": "cancelled"})); q.put(None); return

        # 1. Schema inference / resolution
        _emit(q, "infer", 15, "Inferring data schema from test cases")

        if req.schema_override:
            schema = req.schema_override.model_dump()
            schema_source = "user_override"
        else:
            tcs = [tc.model_dump() for tc in (req.test_cases or [])]
            prose = req.prose_description or ""
            schema, schema_source = infer_schema_from_test_cases(
                test_cases=tcs,
                prose=prose,
                use_llm=req.use_llm,
                llm_provider=req.llm_provider,
                llm_model=req.llm_model,
                llm_api_key=req.llm_api_key,
                llm_endpoint=req.llm_endpoint,
                llm_temperature=req.llm_temperature,
                sector_hint=req.sector_hint,
            )

        if not schema.get("entities"):
            q.put(_sse({"event": "error",
                        "detail": "No entities could be inferred. Provide test cases, a prose description, or a schema override."}))
            q.put(None); return

        schema_detail = f"Schema ready: {len(schema['entities'])} entities"
        if schema_source == "heuristic":
            # The LLM call failed or returned garbage — the user should know the
            # schema is a generic fallback, not one derived from their input.
            schema_detail += " (⚠ LLM inference failed — generic fallback schema used; check LLM settings)"
        _emit(q, "infer", 35, schema_detail, schema=schema, source=schema_source)

        if cancel.is_set():
            q.put(_sse({"event": "cancelled"})); q.put(None); return

        # 2. Compliance pack resolution
        active_packs = _resolve_compliance_packs(req)
        _emit(q, "compliance", 45, f"Compliance packs: {', '.join(active_packs)}", active_packs=active_packs)

        # 3. Row generation. Engine = "faker" (default, deterministic, fast)
        #    or "llm" (every row produced by the LLM, batched).
        engine_label = "LLM" if req.engine == "llm" else "Faker"
        _emit(q, "generate", 55, f"Generating rows ({engine_label} engine)")
        config = GenerationConfig(
            rows_per_entity=min(req.rows_per_entity, 10_000),
            seed=req.seed,
            compliance_packs=active_packs,
            use_llm=req.use_llm,
            llm_provider=req.llm_provider,
            llm_model=req.llm_model,
            llm_api_key=req.llm_api_key,
            llm_endpoint=req.llm_endpoint,
            llm_temperature=req.llm_temperature,
            engine=req.engine,
        )

        records, test_case_to_data_map = generate_dataset(
            schema=schema,
            test_cases=[tc.model_dump() for tc in (req.test_cases or [])],
            config=config,
            # Per-entity/per-batch progress (55% → 78%) — LLM-engine runs over
            # multiple entities are slow, and a silent generate phase reads as
            # a hang in the UI.
            progress_cb=lambda frac, message: _emit(
                q, "generate", 55 + frac * 23, message
            ),
        )

        if cancel.is_set():
            q.put(_sse({"event": "cancelled"})); q.put(None); return

        # 4. Compliance validation pass (PII/PCI scrubber)
        _emit(q, "validate", 80, "Validating compliance")
        compliance_report = run_compliance_validators(records=records, packs=active_packs)

        # 5. Export bundles
        _emit(q, "export", 92, "Building exports")
        exports: dict[str, dict[str, str]] = {}  # format → {entity_name: payload}
        for fmt in req.output_formats:
            try:
                if fmt == "json":
                    exports["json"] = {ent: to_json(rows) for ent, rows in records.items()}
                elif fmt == "csv":
                    exports["csv"] = {ent: to_csv(rows) for ent, rows in records.items()}
                elif fmt == "excel":
                    exports["excel_b64"] = {"workbook": to_excel(records)}
                else:
                    pass
            except Exception as exc:  # noqa: BLE001
                exports[fmt] = {"_error": str(exc)}

        # 6. Final result
        total_rows = sum(len(rows) for rows in records.values())
        result = {
            "schema": schema,
            "schema_source": schema_source,
            "records": records,
            "test_case_to_data_map": test_case_to_data_map,
            "compliance_report": compliance_report,
            "exports": exports,
            "stats": {
                "total_rows": total_rows,
                "entities": len(records),
                "compliance_packs_applied": active_packs,
                "seed": config.seed,
            },
        }

        _emit(q, "complete", 100, "Done")
        q.put(_sse({"event": "complete", "result": result}))

    except Exception as exc:  # noqa: BLE001
        import traceback
        traceback.print_exc()
        q.put(_sse({"event": "error", "detail": f"{type(exc).__name__}: {exc}"}))
    finally:
        q.put(None)


app = create_app()
