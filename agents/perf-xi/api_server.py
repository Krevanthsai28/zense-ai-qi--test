"""
Perf-Xi — Unified REST API
Wraps the three perf-xi flows (Greenfield, Brownfield, Script Automation)
so the Next.js frontend can call them via HTTP.

Start:
    uvicorn api_server:app --host 0.0.0.0 --port 8008 --reload
"""

from __future__ import annotations

import json
import logging
import os
import shutil
import sys
import tempfile
import traceback
from dataclasses import asdict
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, Optional

logging.basicConfig(
    level=logging.DEBUG,
    format="[perf-xi] %(asctime)s %(levelname)s %(message)s",
    datefmt="%H:%M:%S",
    force=True,
)

from fastapi import FastAPI, File, Form, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

app = FastAPI(title="Perf-Xi API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── Resolve absolute paths for the sub-projects ────────────────────────────
ROOT = Path(__file__).resolve().parent
GREENFIELD_DIR = ROOT / "greenfield_workload"
BROWNFIELD_DIR = ROOT / "brownfield_workload"


# ─────────────────────────────────────────────────────────────────────────────
# HEALTH
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/health")
async def health():
    return {"status": "ok", "service": "perf-xi", "timestamp": datetime.utcnow().isoformat()}


# ─────────────────────────────────────────────────────────────────────────────
# GREENFIELD  —  POST /greenfield/run
# ─────────────────────────────────────────────────────────────────────────────

def _setup_greenfield_imports():
    """Add greenfield_workload/ to sys.path so its internal imports resolve."""
    gf = str(GREENFIELD_DIR)
    if gf not in sys.path:
        sys.path.insert(0, gf)


@app.post("/greenfield/run")
async def greenfield_run(
    brd: UploadFile = File(...),
    reset_vector_store: str = Form("false"),
    llm_provider: Optional[str] = Form(None),
    llm_model: Optional[str] = Form(None),
    llm_api_key: Optional[str] = Form(None),
    llm_temperature: Optional[str] = Form(None),
    llm_endpoint: Optional[str] = Form(None),
):
    """Run the full greenfield pipeline (Layers 1-5) on an uploaded BRD."""
    _setup_greenfield_imports()

    # Log received config similar to DeepSpeci
    print(f"[Perf-Xi] Received config (greenfield) - llm_provider: {llm_provider or 'env'}, llm_model: {llm_model or 'env'}, brd_file: {brd.filename}")

    llm_cfg: Dict[str, Any] = _build_llm_cfg(
        llm_provider, llm_model, llm_api_key, llm_temperature, llm_endpoint,
    )

    # Set environment variables for LLM if provided
    if llm_cfg:
        _apply_llm_env(llm_cfg)

    # Save uploaded file to a temp location
    suffix = Path(brd.filename or "brd.pdf").suffix
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
    try:
        content = await brd.read()
        tmp.write(content)
        tmp.flush()
        tmp.close()

        reset = reset_vector_store.lower() in ("true", "1", "yes")

        # Change working directory for greenfield imports
        prev_cwd = os.getcwd()
        os.chdir(str(GREENFIELD_DIR))

        try:
            result = _run_greenfield_pipeline(tmp.name, reset, llm_cfg)
        finally:
            os.chdir(prev_cwd)

        return JSONResponse(content=result)

    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        os.unlink(tmp.name)


def _run_greenfield_pipeline(filepath: str, reset: bool, llm_cfg: dict) -> dict:
    """Execute Layers 1-5 and return the combined JSON result."""
    # These imports only work after _setup_greenfield_imports() and chdir
    from layer1.document_reader import read_document
    from layer1.chunker import chunk_sections
    from layer1.rag_store import RAGStore
    from layer2.llm_client import LLMClient
    from layer2.extractor import ExtractionEngine
    from layer2.gap_analyzer import analyze_gaps
    from layer3.pattern_mapper import PatternMapper
    from layer3.assumption_engine import AssumptionEngine
    from layer4.workload_engine import WorkloadEngine
    from layer5.test_strategy import TestStrategyGenerator
    from layer5.explainability import ExplainabilityEngine
    from config.settings import EXTRACTION_CATEGORIES

    # ── Build LLM client ────────────────────────────────────────────────────
    llm_kwargs: dict = {}
    if llm_cfg.get("provider"):
        llm_kwargs["provider"] = llm_cfg["provider"]
    if llm_cfg.get("api_key"):
        llm_kwargs["api_key"] = llm_cfg["api_key"]
    if llm_cfg.get("model"):
        llm_kwargs["model"] = llm_cfg["model"]
    if llm_cfg.get("api_version"):
        llm_kwargs["api_version"] = llm_cfg["api_version"]
    if llm_cfg.get("provider") == "azure_openai":
        # Pass endpoint as base_url — LLMClient detects .services.ai.azure.com vs .openai.azure.com
        ep = llm_cfg.get("endpoint") or llm_cfg.get("base_url", "")
        if ep:
            llm_kwargs["base_url"] = ep
        # For Azure, deployment_name is the model identifier used in API calls
        if llm_cfg.get("deployment_name"):
            llm_kwargs["model"] = llm_cfg["deployment_name"]
    elif llm_cfg.get("base_url"):
        llm_kwargs["base_url"] = llm_cfg["base_url"]
    llm_client = LLMClient(**llm_kwargs)

    # ── Layer 1: Ingest + RAG ───────────────────────────────────────────────
    sections = read_document(filepath)
    chunks = chunk_sections(sections)
    rag = RAGStore(reset=reset)
    indexed = rag.index_chunks(chunks)

    # ── Layer 2: Extraction + Gap Analysis ──────────────────────────────────
    engine = ExtractionEngine(rag, llm_client=llm_client)
    results: dict = {}
    for category in EXTRACTION_CATEGORIES:
        try:
            results[category] = engine.extract_category(category)
        except Exception as e:
            results[category] = {
                "category": category,
                "status": "ERROR",
                "data": [],
                "chunks_retrieved": 0,
                "source_sections": [],
                "error": str(e),
            }
    engine.save_results(results)
    gap_report = analyze_gaps(results)

    # ── Layer 3: Pattern Mapping + Assumptions ──────────────────────────────
    mapper = PatternMapper(results)
    pattern_report = mapper.run()
    mapper.save_report(pattern_report)

    assumption_engine = AssumptionEngine(results, gap_report)
    assumption_register = assumption_engine.run()
    assumption_engine.save_register(assumption_register)

    # ── Layer 4: Workload Model ─────────────────────────────────────────────
    wl_engine = WorkloadEngine(assumption_register, pattern_report)
    workload_model = wl_engine.run()
    wl_engine.save_model(workload_model)

    # ── Layer 5a: Test Strategy ─────────────────────────────────────────────
    strategy_gen = TestStrategyGenerator(workload_model, pattern_report)
    test_strategy = strategy_gen.run()
    strategy_gen.save_strategy(test_strategy)

    # ── Layer 5b: Explainability ────────────────────────────────────────────
    try:
        expl_engine = ExplainabilityEngine(
            extraction_results=results,
            gap_report=gap_report,
            pattern_report=pattern_report,
            assumption_register=assumption_register,
            workload_model=workload_model,
            test_strategy=test_strategy,
            rag_store=rag,
            llm_client=llm_client,
        )
        expl_report = expl_engine.run()
        expl_engine.save_report(expl_report)
    except Exception:
        traceback.print_exc()
        expl_report = {}

    # ── Build frontend-compatible response ──────────────────────────────────
    summary = gap_report.get("summary", {})
    flagged = assumption_engine.get_flagged_for_review() if hasattr(assumption_engine, "get_flagged_for_review") else []

    return {
        "application_type": pattern_report.get("application_type"),
        "primary_pattern": pattern_report.get("summary", {}).get("primary_pattern_name"),
        "workload_model": workload_model,
        "test_scenarios": test_strategy.get("scenarios", []),
        "test_strategy_summary": test_strategy.get("summary"),
        "gap_analysis": {
            "summary": summary,
            "categories": gap_report.get("categories", {}),
        },
        "explainability": {
            "executive_summary": expl_report.get("executive_summary"),
            "justification_narrative": expl_report.get("justification_narrative"),
            "llm_narrative": expl_report.get("llm_narrative"),
            "llm_assumptions_review": expl_report.get("llm_assumptions_review"),
            "confidence_section": expl_report.get("confidence_section"),
            "benchmark_rationale": expl_report.get("benchmark_rationale"),
            "confidence_scores": expl_report.get("confidence_scores"),
            "model_metadata": expl_report.get("model_metadata"),
        },
        "pipeline_summary": {
            "sections_read": len(sections),
            "chunks_indexed": indexed,
            "extraction_categories": len(EXTRACTION_CATEGORIES),
            "total_assumptions": assumption_register.get("summary", {}).get("total_assumptions", 0),
            "flagged_for_review": len(flagged),
        },
    }


# ─────────────────────────────────────────────────────────────────────────────
# BROWNFIELD  —  POST /brownfield/analyze
# ─────────────────────────────────────────────────────────────────────────────

def _setup_brownfield_imports():
    bf = str(BROWNFIELD_DIR)
    if bf not in sys.path:
        sys.path.insert(0, bf)


@app.post("/brownfield/analyze")
async def brownfield_analyze(
    source_type: str = Form(...),
    settings: str = Form("{}"),
    file: Optional[UploadFile] = File(None),
    apm: Optional[str] = Form(None),
    llm_provider: Optional[str] = Form(None),
    llm_model: Optional[str] = Form(None),
    llm_api_key: Optional[str] = Form(None),
    llm_temperature: Optional[str] = Form(None),
    llm_endpoint: Optional[str] = Form(None),
):
    """Analyse traffic from a file upload or APM connection."""
    _setup_brownfield_imports()

    llm_cfg = _build_llm_cfg(
        llm_provider, llm_model, llm_api_key, llm_temperature, llm_endpoint,
    )
    if llm_cfg:
        _apply_llm_env(llm_cfg)

    prev_cwd = os.getcwd()
    os.chdir(str(BROWNFIELD_DIR))

    try:
        cfg = json.loads(settings)
        idle_timeout = cfg.get("idle_timeout", 30)
        bot_filter = cfg.get("bot_filter", True)
        min_session = cfg.get("min_session", 2)
        persona_max_k = cfg.get("persona_max_k", 6)

        # ── Ingest records ──────────────────────────────────────────────────
        from wmt.ingestion.parsers.file_parsers import auto_parse
        from wmt.analysis.transaction_engine import TransactionEngine
        from wmt.analysis.persona_engine import PersonaEngine

        if source_type == "file":
            if not file:
                raise HTTPException(status_code=400, detail="File is required for source_type=file")
            suffix = Path(file.filename or "data.csv").suffix
            tmp = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
            content = await file.read()
            tmp.write(content)
            tmp.flush()
            tmp.close()
            try:
                records = auto_parse(tmp.name, idle_timeout=idle_timeout)
            finally:
                os.unlink(tmp.name)
        elif source_type == "apm":
            apm_cfg = json.loads(apm) if apm else {}
            tool = apm_cfg.get("tool", "elastic")
            if tool == "elastic":
                from wmt.ingestion.elastic_connector import ElasticConnector
                conn = ElasticConnector(
                    host=apm_cfg.get("host", ""),
                    api_key=apm_cfg.get("api_key", ""),
                    index_pattern=apm_cfg.get("index_pattern", "apm-*-transaction"),
                    idle_timeout=idle_timeout,
                )
                records = conn.fetch(
                    start_time=apm_cfg.get("start_time"),
                    end_time=apm_cfg.get("end_time"),
                )
            else:
                raise HTTPException(status_code=400, detail=f"APM tool '{tool}' not yet supported via API")
        else:
            raise HTTPException(status_code=400, detail=f"Unknown source_type: {source_type}")

        if not records:
            raise HTTPException(status_code=400, detail="No valid records found in the provided data")

        # ── Transaction engine ──────────────────────────────────────────────
        tx_engine = TransactionEngine(bot_filter=bot_filter)
        tx_model = tx_engine.run(records)

        # ── Persona engine ──────────────────────────────────────────────────
        pe = PersonaEngine(min_session_len=min_session, max_k=persona_max_k)
        persona_model = pe.run(records)

        # ── Build response ──────────────────────────────────────────────────
        # Convert dataclass → dict safely
        tx_dict = asdict(tx_model)
        persona_dict = asdict(persona_model)

        # Reshape to match frontend BrownfieldResult type
        peak_day_stat = {}
        for d in tx_dict.get("daily_stats", []):
            if d["date"] == max((s["date"] for s in tx_dict["daily_stats"]), default=""):
                peak_day_stat = d
                break

        result = {
            "transaction_model": {
                "total": tx_dict["total_records"],
                "filtered": tx_dict["total_records"] - tx_dict["bot_records"],
                "bot_count": tx_dict["bot_records"],
                "error_count": tx_dict["error_records"],
                "obs_days": tx_dict["observation_days"],
                "peak_tps_1h": tx_dict["overall_tps_peak"],
                "peak_hour_label": f"{tx_dict['peak_hour']}:00",
                "peak_hour": tx_dict["peak_hour"],
                "idle_hour": tx_dict["idle_hour"],
                "load_shape": tx_dict["load_shape"],
                "hourly_tps": {str(k): v for k, v in tx_dict["hourly_tps"].items()},
                "daily_stats": tx_dict["daily_stats"],
                "peak_day": peak_day_stat,
                "endpoints": [
                    {
                        "endpoint": ep["endpoint"],
                        "count": ep["count"],
                        "error_count": ep["error_count"],
                        "error_rate": ep["error_rate"],
                        "mean_ms": ep["mean_ms"],
                        "p50_ms": ep["p50_ms"],
                        "p90_ms": ep["p90_ms"],
                        "p99_ms": ep["p99_ms"],
                        "tps_mean": ep["tps_mean"],
                        "tps_peak_1h": ep["tps_peak"],
                    }
                    for ep in tx_dict.get("endpoints", [])
                ],
            },
            "persona_model": {
                "available": persona_dict.get("available", False),
                "reason": persona_dict.get("unavailable_reason") or None,
                "total_sessions": persona_dict.get("total_sessions", 0),
                "signal": persona_dict.get("signal_used", ""),
                "coverage": persona_dict.get("session_coverage", 0),
                "detected_k": len(persona_dict.get("personas", [])),
                "max_k_searched": persona_max_k,
                "personas": [
                    {
                        "name": p.get("name", ""),
                        "sessions": p.get("session_count", 0),
                        "share": p.get("traffic_share", 0),
                        "dominant_path": p.get("dominant_path", []),
                        "entry": p.get("entry_endpoint", ""),
                        "exit": p.get("exit_endpoint", ""),
                        "avg_steps": p.get("avg_session_len", 0),
                        "think_times": p.get("think_times", {}),
                    }
                    for p in persona_dict.get("personas", [])
                ],
            },
            "source_type": source_type,
            "generated_at": datetime.utcnow().isoformat(),
        }

        return JSONResponse(content=result)

    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        os.chdir(prev_cwd)


# ─────────────────────────────────────────────────────────────────────────────
# SCRIPT AUTOMATION
# ─────────────────────────────────────────────────────────────────────────────

class ScriptGenerateRequest(BaseModel):
    journey_id: str
    tool: str
    approved_logic: Optional[Dict[str, Any]] = None
    llm_provider: Optional[str] = None
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_temperature: Optional[float] = None
    llm_endpoint: Optional[str] = None


@app.post("/script-automation/logic")
async def script_logic(
    journey_id: str = Form(...),
    input_kind: str = Form("api"),
    file: UploadFile = File(...),
    llm_provider: Optional[str] = Form(None),
    llm_model: Optional[str] = Form(None),
    llm_api_key: Optional[str] = Form(None),
    llm_temperature: Optional[str] = Form(None),
    llm_endpoint: Optional[str] = Form(None),
):
    """Agent 2: Parse uploaded journey file and produce the full script logic JSON."""
    logging.info(">>> /script-automation/logic HIT  journey_id=%s  input_kind=%s", journey_id, input_kind)

    from script_automation_engine import generate_logic, validate_file_extension  # noqa: PLC0415

    file_name = file.filename or "journey.json"
    logging.info("    file_name=%s  llm_provider=%s  llm_model=%s", file_name, llm_provider, llm_model)

    # Validate file extension before consuming the body
    try:
        validate_file_extension(file_name, input_kind)
        logging.info("    file extension OK")
    except ValueError as e:
        logging.warning("    file extension REJECTED: %s", e)
        raise HTTPException(status_code=422, detail=str(e))

    llm_cfg = _build_llm_cfg(
        llm_provider, llm_model, llm_api_key, llm_temperature, llm_endpoint,
    )
    logging.info("    llm_cfg keys: %s", list(llm_cfg.keys()))
    if llm_cfg:
        _apply_llm_env(llm_cfg)

    logging.info("    reading file bytes ...")
    file_content = await file.read()
    logging.info("    file bytes read: %d bytes", len(file_content))

    try:
        prev_cwd = os.getcwd()
        logging.info("    calling generate_logic() ...")
        result = generate_logic(journey_id, input_kind, file_content, file_name, llm_cfg)
        os.chdir(prev_cwd)
        logging.info("    generate_logic() returned OK  step_count=%s", result.get("step_count"))
        return JSONResponse(content=result)
    except ValueError as e:
        logging.error("    generate_logic() raised ValueError: %s", e)
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        logging.error("    generate_logic() raised Exception: %s", e)
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/script-automation/generate")
async def script_generate(req: ScriptGenerateRequest):
    """Agent 3: Generate tool-specific script bundle from approved (possibly edited) logic."""
    logging.info(">>> /script-automation/generate HIT  journey_id=%s  tool=%s", req.journey_id, req.tool)

    from script_automation_engine import generate_bundle  # noqa: PLC0415

    llm_cfg = _build_llm_cfg(
        req.llm_provider, req.llm_model, req.llm_api_key,
        str(req.llm_temperature) if req.llm_temperature is not None else None,
        req.llm_endpoint,
    )
    logging.info("    llm_cfg keys: %s  approved_logic_provided=%s", list(llm_cfg.keys()), req.approved_logic is not None)
    if llm_cfg:
        _apply_llm_env(llm_cfg)

    try:
        prev_cwd = os.getcwd()
        logging.info("    calling generate_bundle() ...")
        result = generate_bundle(req.journey_id, req.tool, llm_cfg, req.approved_logic)
        os.chdir(prev_cwd)
        logging.info("    generate_bundle() returned OK  files=%d", len(result.get("files", [])))
        return JSONResponse(content=result)
    except FileNotFoundError as e:
        logging.error("    generate_bundle() FileNotFoundError: %s", e)
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/script-automation/download/{journey_id}/logic")
async def download_logic_json(journey_id: str):
    """Download the Agent 2 script logic JSON for a given journey."""
    path = ROOT / "workspace" / "script_automation" / journey_id / f"{journey_id}_script_logic.json"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Script logic JSON not found")
    return FileResponse(
        path=str(path),
        media_type="application/json",
        filename=f"{journey_id}_script_logic.json",
    )


@app.get("/script-automation/download/{journey_id}/{zip_name}")
async def download_zip(journey_id: str, zip_name: str):
    """Download a generated ZIP bundle."""
    path = ROOT / "workspace" / "script_automation" / journey_id / zip_name
    if not path.exists() or path.suffix != ".zip":
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(
        path=str(path),
        media_type="application/zip",
        filename=zip_name,
    )


@app.get("/script-automation/download/{journey_id}/{tool}/{filename}")
async def download_script_file(journey_id: str, tool: str, filename: str):
    """Download an individual generated script file."""
    path = ROOT / "workspace" / "script_automation" / journey_id / f"{tool}_scripts" / filename
    if not path.exists():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(path=str(path), filename=filename)


# ─────────────────────────────────────────────────────────────────────────────
# HELPERS
# ─────────────────────────────────────────────────────────────────────────────

def _build_llm_cfg(
    provider: Optional[str],
    model: Optional[str],
    api_key: Optional[str],
    temperature: Optional[str],
    endpoint: Optional[str],
) -> Dict[str, Any]:
    """Build a normalised LLM config dict from individual form fields."""
    cfg: Dict[str, Any] = {}
    if provider:
        cfg["provider"] = provider
    if model:
        cfg["model"] = model
    if api_key:
        cfg["api_key"] = api_key
    if temperature:
        try:
            cfg["temperature"] = float(temperature)
        except ValueError:
            pass
    if endpoint:
        cfg["endpoint"] = endpoint
        cfg["base_url"] = endpoint
    return cfg


def _apply_llm_env(cfg: dict):
    """Push LLM override values into environment so settings.py picks them up."""
    provider = cfg.get("provider", "")
    api_key = cfg.get("api_key", "")
    model = cfg.get("model", "")

    if provider == "anthropic" and api_key:
        os.environ["ANTHROPIC_API_KEY"] = api_key
    if provider == "google" and api_key:
        os.environ["GOOGLE_API_KEY"] = api_key
    if provider in ("openai", "ollama", "azure_openai", "azure_foundry") and api_key:
        os.environ["OPENAI_API_KEY"] = api_key
    if provider in ("azure_openai", "azure_foundry"):
        azure_ep = cfg.get("endpoint") or cfg.get("base_url", "")
        if azure_ep:
            os.environ["AZURE_OPENAI_ENDPOINT"] = azure_ep
        if api_key:
            os.environ["AZURE_OPENAI_API_KEY"] = api_key
        # For Claude models on Azure Foundry, also set Anthropic key
        if model and model.lower().startswith("claude-") and api_key:
            os.environ["ANTHROPIC_API_KEY"] = api_key
    if model:
        os.environ["LLM_MODEL"] = model
    if provider:
        os.environ["LLM_PROVIDER"] = provider


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("api_server:app", host="0.0.0.0", port=8008, reload=True)


# ═══════════════════════════════════════════════════════════════════
# Knowledge Base Integration
# ═══════════════════════════════════════════════════════════════════

from typing import List
import httpx


class KBProjectCreate(BaseModel):
    external_id: str
    name: str
    description: Optional[str] = None
    domain: Optional[str] = "other"


class KBBulkItem(BaseModel):
    title: str
    content: str
    content_type: str = "performance_metric"
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    metadata: Optional[Dict[str, Any]] = None


class KBBulkSaveRequest(BaseModel):
    project_id: str
    agent_source: str = "perf-xi"
    items: List[KBBulkItem]
    skip_duplicates: bool = True


@app.get("/kb/projects")
async def list_kb_projects():
    """List available Knowledge Base projects for selection."""
    try:
        from knowledge_client import get_knowledge_client
        
        client = get_knowledge_client()
        if not client.health_check():
            return {"error": "Knowledge Base service unavailable", "projects": []}
        
        response = httpx.get(f"{client.base_url}/api/projects/", timeout=10)
        response.raise_for_status()
        data = response.json()
        
        return {
            "projects": [
                {
                    "id": p.get("external_id"),
                    "name": p.get("name"),
                    "description": p.get("description", ""),
                    "domain": p.get("domain", "other"),
                    "document_count": p.get("items_count", 0),
                }
                for p in data.get("projects", [])
            ],
            "total": data.get("total", 0),
        }
    except Exception as e:
        return {"error": str(e), "projects": []}


@app.post("/kb/projects")
async def create_kb_project(request: KBProjectCreate):
    """Create a new Knowledge Base project."""
    try:
        from knowledge_client import get_knowledge_client
        
        client = get_knowledge_client()
        if not client.health_check():
            return {"error": "Knowledge Base service unavailable"}
        
        response = httpx.post(
            f"{client.base_url}/api/projects/",
            json={
                "external_id": request.external_id,
                "name": request.name,
                "description": request.description,
                "domain": request.domain,
            },
            timeout=10
        )
        
        if response.status_code == 409:
            return {"error": f"Project '{request.external_id}' already exists"}
        
        response.raise_for_status()
        data = response.json()
        
        return {
            "success": True,
            "project": {
                "id": data.get("external_id"),
                "name": data.get("name"),
                "description": data.get("description"),
                "domain": data.get("domain"),
            }
        }
    except Exception as e:
        return {"error": str(e)}


@app.post("/kb/items/bulk")
async def bulk_save_kb_items(request: KBBulkSaveRequest):
    """Bulk save performance findings to Knowledge Base."""
    try:
        from knowledge_client import get_knowledge_client
        
        client = get_knowledge_client()
        if not client.health_check():
            return {"error": "Knowledge Base service unavailable"}
        
        items_data = [
            {
                "title": item.title,
                "content": item.content,
                "content_type": item.content_type,
                "external_id": item.external_id,
                "external_url": item.external_url,
                "metadata": item.metadata or {},
            }
            for item in request.items
        ]
        
        response = httpx.post(
            f"{client.base_url}/api/projects/{request.project_id}/items/bulk",
            json={
                "project_id": request.project_id,
                "agent_source": request.agent_source,
                "items": items_data,
                "skip_duplicates": request.skip_duplicates,
            },
            timeout=30
        )
        
        if response.status_code == 404:
            return {"error": f"Project '{request.project_id}' not found"}
        
        response.raise_for_status()
        return response.json()
        
    except Exception as e:
        return {"error": str(e)}
