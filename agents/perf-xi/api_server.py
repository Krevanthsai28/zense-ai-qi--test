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
from typing import Any, Dict, List, Optional, cast

# Force UTF-8 output on Windows (avoids UnicodeEncodeError with cp1252/charmap)
import io
if hasattr(sys.stdout, "reconfigure"):
    cast(io.TextIOWrapper, sys.stdout).reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    cast(io.TextIOWrapper, sys.stderr).reconfigure(encoding="utf-8", errors="replace")

logging.basicConfig(
    level=logging.DEBUG,
    format="[perf-xi] %(asctime)s %(levelname)s %(message)s",
    datefmt="%H:%M:%S",
    force=True,
)

import httpx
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
    brd: Optional[UploadFile] = File(None),
    brd_path: Optional[str] = Form(None),
    reset_vector_store: str = Form("false"),
    llm_provider: Optional[str] = Form(None),
    llm_model: Optional[str] = Form(None),
    llm_api_key: Optional[str] = Form(None),
    llm_temperature: Optional[str] = Form(None),
    llm_endpoint: Optional[str] = Form(None),
    kb_enabled: str = Form("true"),
    kb_project_ids: str = Form("global"),
    # Optional supplementary input documents
    frd: Optional[UploadFile] = File(None),
    api_specs: Optional[UploadFile] = File(None),
    architecture: Optional[UploadFile] = File(None),
    user_stories: Optional[UploadFile] = File(None),
    screen_flows: Optional[UploadFile] = File(None),
    nfr_strategy: Optional[UploadFile] = File(None),
    additional_context: Optional[str] = Form(None),
    geography: Optional[str] = Form(None),
    project_name: Optional[str] = Form(None),
    specify_application: Optional[str] = Form(None),
):
    """Run the full greenfield pipeline (Layers 1-5) on an uploaded BRD."""
    _setup_greenfield_imports()

    # Validate that at least one BRD source is provided
    if not brd and not brd_path:
        raise HTTPException(status_code=422, detail="Either 'brd' (uploaded file) or 'brd_path' (server file path) is required")

    brd_filename = (brd.filename if brd else None) or (Path(brd_path).name if brd_path else "brd.pdf")

    # Log received config similar to DeepSpeci
    _supp_names = ", ".join(
        f.filename for f in [frd, api_specs, architecture, user_stories, screen_flows, nfr_strategy]
        if f is not None and f.filename
    )
    print(f"[Perf-Xi] Received config (greenfield) - llm_provider: {llm_provider or 'env'}, llm_model: {llm_model or 'env'}, brd_file: {brd_filename}, supplementary: [{_supp_names}]")

    # ── KB Retrieval (RAG) ──
    kb_context = ""
    kb_on = kb_enabled.lower() in ("true", "1", "yes")
    kb_pids = [p.strip() for p in kb_project_ids.split(",") if p.strip()] if kb_project_ids else ["global"]
    if kb_on and kb_pids:
        try:
            from knowledge_client import retrieve_knowledge_context
            kb_context = retrieve_knowledge_context(
                domain="other",
                project_ids=kb_pids,
                query=brd_filename or "performance testing BRD",
                enabled=True,
            )
            if kb_context:
                print(f"[Perf-Xi] KB context retrieved: {len(kb_context)} chars")
        except Exception as e:
            print(f"[Perf-Xi] KB retrieval failed (non-fatal): {e}")

    llm_cfg: Dict[str, Any] = _build_llm_cfg(
        llm_provider, llm_model, llm_api_key, llm_temperature, llm_endpoint,
    )

    # Set environment variables for LLM if provided
    if llm_cfg:
        _apply_llm_env(llm_cfg)

    # Resolve BRD content: either from uploaded file or from server-side path.
    suffix = Path(brd_filename).suffix or ".pdf"
    fd, tmp_path = tempfile.mkstemp(suffix=suffix)
    tmp_path = str(tmp_path)   # ensure plain str, not bytes
    try:
        if brd is not None:
            # Upload mode — save uploaded file to a temp location.
            # Use mkstemp + explicit os.write/os.close for reliable Windows behaviour —
            # NamedTemporaryFile can leave a kernel handle open that blocks python-docx.
            content = await brd.read()
            if not content:
                raise HTTPException(status_code=400, detail="Uploaded BRD file is empty")
            os.write(fd, content)
            os.close(fd)
        else:
            # File path mode — read from a trusted server-side path.
            os.close(fd)  # close the empty temp fd; we'll overwrite via shutil
            resolved = Path(brd_path).resolve()  # type: ignore[arg-type]
            if not resolved.exists():
                raise HTTPException(status_code=400, detail=f"BRD file path not found: {brd_path}")
            import shutil
            shutil.copy2(str(resolved), tmp_path)

        reset = reset_vector_store.lower() in ("true", "1", "yes")

        # Read optional supplementary files into memory
        supp_files: list[tuple[str, bytes]] = []
        for upload, label in [
            (frd, "frd"),
            (api_specs, "api_specs"),
            (architecture, "architecture"),
            (user_stories, "user_stories"),
            (screen_flows, "screen_flows"),
            (nfr_strategy, "nfr_strategy"),
        ]:
            if upload is not None and upload.filename:
                try:
                    data = await upload.read()
                    if data:
                        supp_files.append((upload.filename, data))
                        print(f"[Perf-Xi] Supplementary doc loaded: {upload.filename} ({len(data)} bytes)")
                except Exception as _e:
                    print(f"[Perf-Xi] Could not read supplementary file '{label}': {_e}")

        # Change working directory for greenfield imports
        prev_cwd = os.getcwd()
        os.chdir(str(GREENFIELD_DIR))

        try:
            result = _run_greenfield_pipeline(
                tmp_path, reset, llm_cfg,
                kb_context=kb_context,
                supplementary_files=supp_files,
                additional_context=additional_context or "",
                user_geography=geography or "",
                project_name=project_name or "",
                specify_application=specify_application or "",
            )
        finally:
            os.chdir(prev_cwd)

        return JSONResponse(content=result)

    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


def _run_greenfield_pipeline(
    filepath: str,
    reset: bool,
    llm_cfg: dict,
    kb_context: str = "",
    supplementary_files: Optional[List[Any]] = None,
    additional_context: str = "",
    user_geography: str = "",
    project_name: str = "",
    specify_application: str = "",
) -> dict:
    """Execute Layers 1-5 and return the combined JSON result."""
    # Store KB context for layer access
    if kb_context:
        os.environ["_PERFXI_KB_CONTEXT"] = kb_context
    else:
        os.environ.pop("_PERFXI_KB_CONTEXT", None)
    # These imports only work after _setup_greenfield_imports() and chdir
    from layer1.document_reader import read_document  # type: ignore[import]
    from layer1.chunker import chunk_sections  # type: ignore[import]
    from layer1.rag_store import RAGStore, detect_domain_from_sections, detect_domain, classify_document_type, DOC_TYPE_LABELS  # type: ignore[import]
    from layer2.llm_client import LLMClient  # type: ignore[import]
    from layer2.extractor import ExtractionEngine  # type: ignore[import]
    from layer2.gap_analyzer import analyze_gaps, save_gap_report  # type: ignore[import]
    from layer3.pattern_mapper import PatternMapper  # type: ignore[import]
    from layer3.assumption_engine import AssumptionEngine  # type: ignore[import]
    from layer4.workload_engine import WorkloadEngine  # type: ignore[import]
    from layer5.test_strategy import TestStrategyGenerator  # type: ignore[import]
    from layer5.explainability import ExplainabilityEngine  # type: ignore[import]
    from config.settings import EXTRACTION_CATEGORIES  # type: ignore[import]

    # ── Per-run output folder ───────────────────────────────────────────────
    run_timestamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    run_output_dir = str(GREENFIELD_DIR / "output" / run_timestamp)
    os.makedirs(run_output_dir, exist_ok=True)
    print(f"[Perf-Xi] Run output folder: {run_output_dir}")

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

    # Inject specify_application context so the LLM extracts roles/journeys
    # specific to that application, falling back to its own knowledge if
    # the uploaded document does not contain them.
    if specify_application and specify_application.strip():
        from layer1.document_reader import DocumentSection  # type: ignore[import]
        _app_ctx_content = (
            f"Application Context: {specify_application.strip()}\n\n"
            f"This project relates to '{specify_application.strip()}'. "
            f"When extracting user roles and key business journeys, first look for them "
            f"in the uploaded documents. If they are not explicitly stated, derive them "
            f"from your knowledge of '{specify_application.strip()}' and its typical usage "
            f"patterns (e.g. the standard personas, lifecycle flows, and transaction types "
            f"associated with that platform)."
        )
        sections.insert(0, DocumentSection(
            heading=f"Application Context — {specify_application.strip()}",
            content=_app_ctx_content,
            page_number=0,
            section_number=0,
            document_id="specify_application",
            document_name="application_context.txt",
        ))
        print(f"[Perf-Xi] Injected specify_application context: '{specify_application.strip()}'")

    # Merge supplementary document sections (FRD, API specs, architecture, etc.)
    for supp_filename, supp_bytes in (supplementary_files or []):
        try:
            supp_sections = read_document(supp_filename, file_bytes=supp_bytes)
            print(f"[Perf-Xi] Merged {len(supp_sections)} sections from '{supp_filename}'")
            sections.extend(supp_sections)
        except Exception as _e:
            print(f"[Perf-Xi] Could not parse supplementary doc '{supp_filename}' (non-fatal): {_e}")

    # Inject additional_context as a synthetic section so it is indexed and extracted
    if additional_context and additional_context.strip():
        from layer1.document_reader import DocumentSection  # type: ignore[import]
        sections.append(DocumentSection(
            heading="Additional Context & Notes",
            content=additional_context.strip(),
            page_number=1,
            section_number=len(sections) + 1,
            document_id="additional_context",
            document_name="additional_context.txt",
        ))
        print(f"[Perf-Xi] Injected additional_context ({len(additional_context)} chars) as synthetic section")

    # Detect domain from full document text before chunking
    active_domain = detect_domain_from_sections(sections)
    print(f"[Perf-Xi] Layer 1 domain detection: '{active_domain}'")

    # Classify document TYPE (BRD vs NFR Strategy vs Architecture etc.)
    doc_type = classify_document_type(sections)
    doc_type_label = DOC_TYPE_LABELS.get(doc_type, "General Document")
    print(f"[Perf-Xi] Document type classified as: '{doc_type}' ({doc_type_label})")

    chunks = chunk_sections(sections, domain=active_domain)
    rag = RAGStore(reset=reset, domain=active_domain)
    indexed = rag.index_chunks(chunks)

    # ── Layer 0: BRD Pre-flight Domain & Geography Classifier ───────────────
    domain_classification: dict = {}
    try:
        from layer0.domain_classifier import classify_brd  # type: ignore[import]
        domain_classification = classify_brd(sections, llm_client=llm_client, domain=active_domain)
        print(f"[Perf-Xi] Layer 0: portal_type={domain_classification.get('portal_type')}, "
              f"geography={domain_classification.get('geography')}, "
              f"india_api_ceiling={domain_classification.get('india_api_ceiling')}")

        # ── User geography override ────────────────────────────────────────
        if user_geography and user_geography.strip():
            _geo_input = user_geography.strip().lower()
            try:
                from layer0.domain_classifier import _GEOGRAPHY_SIGNALS  # type: ignore[import]
                _geo_match = None
                for _geo in _GEOGRAPHY_SIGNALS:
                    if _geo_input == _geo["key"] or _geo_input in [k.lower() for k in _geo["keywords"]]:
                        _geo_match = _geo
                        break
                if _geo_match:
                    domain_classification["geography"]         = _geo_match["key"]
                    domain_classification["geography_tz"]      = _geo_match["tz"]
                    domain_classification["geography_display"] = _geo_match["display"]
                else:
                    domain_classification["geography"]         = _geo_input.replace(" ", "_")
                    domain_classification["geography_tz"]      = user_geography.strip()
                    domain_classification["geography_display"] = user_geography.strip()
                print(f"[Perf-Xi] Geography overridden by user to: '{domain_classification['geography']}' ({domain_classification.get('geography_display')})")
            except Exception as _ge:
                print(f"[Perf-Xi] Geography override failed (non-fatal): {_ge}")
    except Exception as _l0e:
        print(f"[Perf-Xi] Layer 0 classification failed (non-fatal): {_l0e}")

    # ── Layer 2: Extraction + Gap Analysis ──────────────────────────────────
    engine = ExtractionEngine(
        rag, llm_client=llm_client, output_dir=run_output_dir,
        specify_application=specify_application,
    )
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
    save_gap_report(gap_report, output_dir=run_output_dir)

    # ── Domain refinement: if Layer 1 returned 'generic', re-check using
    #    the richer LLM-extracted content (roles, journeys, transactions).
    if active_domain == "generic":
        _extr_parts: list = []
        for _cat in ("user_roles", "journeys", "transactions", "dependencies", "assumptions"):
            for _item in (results.get(_cat, {}).get("data") or [])[:15]:
                if isinstance(_item, dict):
                    _extr_parts.append(" ".join(str(v) for v in _item.values()))
        _extr_sample = " ".join(_extr_parts)[:20000]
        if _extr_sample.strip():
            _refined = detect_domain(_extr_sample)
            if _refined != "generic":
                active_domain = _refined
                rag._domain = _refined
                print(f"[Perf-Xi] Domain refined from extracted content: '{active_domain}'")

    # ── Layer 3: Pattern Mapping + Assumptions ──────────────────────────────
    mapper = PatternMapper(results, output_dir=run_output_dir)
    pattern_report = mapper.run()
    mapper.save_report(pattern_report)

    # Enrich pattern_report with domain and application name for explainability
    pattern_report["domain"]         = active_domain
    pattern_report["doc_type"]       = doc_type
    pattern_report["doc_type_label"] = doc_type_label
    # Extract application name: prefer headings that look like a document title
    # (no leading section numbers like "1.", "2.1", etc.)
    import re as _re
    _SKIP_WORDS = {"introduction", "overview", "purpose", "scope", "background",
                   "context", "contents", "table of contents", "revision history"}
    _SECTION_NUM = _re.compile(r'^\d+[\.\d]*\s+')
    _app_name = ""
    for _sec in sections[:10]:
        _heading = (getattr(_sec, "heading", "") or "").strip()
        if not _heading:
            continue
        # skip numbered section headings
        if _SECTION_NUM.match(_heading):
            continue
        # skip generic document structure headings
        if any(w in _heading.lower() for w in _SKIP_WORDS):
            continue
        _app_name = _heading
        break
    pattern_report["application_name"] = _app_name

    # User-provided project name overrides the auto-extracted application name
    if project_name and project_name.strip():
        pattern_report["application_name"] = project_name.strip()
        print(f"[Perf-Xi] Application name overridden by user: '{project_name.strip()}'")

    assumption_engine = AssumptionEngine(results, gap_report, output_dir=run_output_dir, domain=active_domain)
    assumption_register = assumption_engine.run()
    assumption_engine.save_register(assumption_register)

    # ── User-provided visitor volume override ────────────────────────────────
    # The frontend injects a structured block into additional_context:
    #   "Monthly Active Users (MAU) = 5,000,000"  or  "Daily Active Users (DAU) = 166,667"
    # Parse it here and, when the BRD did NOT provide MAU/DAU explicitly,
    # override the assumption register and force PATH B (Little's Law) routing.
    import re as _re_vis
    _user_mau: int = 0
    # PATH B (Little's Law) is ALWAYS the only calculation path — PATH A is never used.
    _force_path_b: bool = True
    if additional_context and additional_context.strip():
        # Match: "Monthly Active Users (MAU) = 800,000"
        #    or: "Monthly Active Users (MAU) [Platform Range — Category] = 800,000"
        _mv = _re_vis.search(r"Monthly Active Users \(MAU\)[^=\n]* = ([\d,]+)", additional_context)
        _dv = _re_vis.search(r"Daily Active Users \(DAU\)[^=\n]* = ([\d,]+)", additional_context)
        try:
            if _mv:
                _user_mau = int(_mv.group(1).replace(",", ""))
            elif _dv:
                _user_mau = int(_dv.group(1).replace(",", "")) * 30
        except Exception as _pe:
            print(f"[Perf-Xi] Could not parse visitor count from additional_context: {_pe}")

    if _user_mau > 0:
        _assumptions = assumption_register.get("assumptions", [])
        _mau_assumption = None
        _mau_prov = ""
        for _a in _assumptions:
            _aname = (_a.get("name") or "").lower()
            if "monthly" in _aname and ("visitor" in _aname or "user" in _aname or "active" in _aname):
                _mau_assumption = _a
                _mau_prov = (_a.get("provenance") or "").upper()
                break

        # BRD values (high-confidence LLM extraction) take priority over user input
        _brd_provided = bool(_mau_assumption) and _mau_prov in ("BRD", "EXTRACTED", "LLM_EXTRACTED")
        if not _brd_provided:
            if _mau_assumption:
                _mau_assumption["value"]            = str(_user_mau)
                _mau_assumption["override_value"]   = str(_user_mau)
                _mau_assumption["override_applied"] = True
                _mau_assumption["provenance"]       = "ARCHITECT_OVERRIDE"
                _mau_assumption["source"]           = "User-provided visitor volume (input panel)"
                _mau_assumption["confidence"]       = "HIGH"
            else:
                # No monthly-visitors assumption exists yet — inject one at the front
                _assumptions.insert(0, {
                    "assumption_id": "VOL-001-USER",
                    "category": "volumetrics",
                    "name": "Monthly Unique Visitors",
                    "value": str(_user_mau),
                    "override_value": str(_user_mau),
                    "default_value": str(_user_mau),
                    "unit": "visitors/month",
                    "source": "User-provided visitor volume (input panel)",
                    "provenance": "ARCHITECT_OVERRIDE",
                    "override_applied": True,
                    "confidence": "HIGH",
                    "requires_review": False,
                })
            print(f"[Perf-Xi] Visitor override applied: MAU={_user_mau:,} — PATH B forced")
        else:
            print(f"[Perf-Xi] BRD has MAU (provenance={_mau_prov}); user input ignored (BRD priority)")

    # ── Layer 4: Workload Model ─────────────────────────────────────────────
    wl_engine = WorkloadEngine(
        assumption_register, pattern_report,
        output_dir=run_output_dir,
        extraction_results=results,
        domain=active_domain,
        portal_type=domain_classification.get("portal_type", "generic"),
        geography=domain_classification.get("geography", "generic"),
        operational_users=domain_classification.get("operational_users", []),
        india_api_ceiling=domain_classification.get("india_api_ceiling", False),
        domain_classification=domain_classification,
        force_path_b=_force_path_b,
        visitor_override_mau=_user_mau,
    )
    workload_model = wl_engine.run()
    wl_engine.save_model(workload_model)

    # ── Layer 5a: Test Strategy ─────────────────────────────────────────────
    strategy_gen = TestStrategyGenerator(workload_model, pattern_report, extraction_results=results, output_dir=run_output_dir)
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
            output_dir=run_output_dir,
        )
        expl_report = expl_engine.run()
        expl_engine.save_report(expl_report)
    except Exception:
        traceback.print_exc()
        expl_report = {}


    # ── Build frontend-compatible response ──────────────────────────────────
    summary = gap_report.get("summary", {})
    flagged = assumption_engine.get_flagged_for_review() if hasattr(assumption_engine, "get_flagged_for_review") else []

    # ── Journey funnel (always exposed, regardless of doc_type) ─────────────
    _journeys   = (results.get("journeys",     {}).get("data") or [])
    _tx_mix     = workload_model.get("transaction_mix", {}).get("transactions", {})
    _sys_tps    = workload_model.get("tps_bands", {}).get("system_tps", {})
    _sess       = workload_model.get("concurrency_model", {}).get("concurrent_sessions", {})
    _conc_m     = workload_model.get("concurrency_model", {})
    _def_sess   = _conc_m.get("session_duration_minutes", 0)
    _total_cu   = int(_sess.get("high", 0)) or 1
    _P1 = {"payment","checkout","submit","auth","login","critical","order","purchase",
           "transfer","clinical","prescription","lab","registration","kyc","otp"}
    _P2 = {"booking","appointment","billing","invoice","profile","search","catalogue",
           "inventory","upload","document","notification","confirmation","pharmacy","insurance"}
    def _sla(n):
        nl = n.lower()
        if any(k in nl for k in _P1): return "P1"
        if any(k in nl for k in _P2): return "P2"
        return "P3"
    _funnel: list = []
    _src_list = _journeys if _journeys else list(_tx_mix.items())
    if _journeys:
        n_j = len(_journeys) or 1
        for _j in _journeys[:20]:
            _nm   = _j.get("name", "")
            _best = next((td for tn, td in _tx_mix.items()
                          if any(w.lower() in tn.lower() for w in _nm.split()[:3] if len(w) > 3)), None)
            _sh   = _best.get("share_pct", round(100.0 / n_j, 1)) if _best else round(100.0 / n_j, 1)
            _funnel.append({
                "journey":  _nm,
                "share_pct": _sh,
                "cu":       int(round(_total_cu * _sh / 100)),
                "sess_min": _j.get("session_duration_minutes") or _j.get("avg_session_min") or _def_sess,
                "tps_peak": round(_sys_tps.get("peak", 0) * _sh / 100, 3),
                "sla":      _j.get("sla_tier") or _sla(_nm),
                "source":   "BRD" if _j.get("source") in ("BRD","EXTRACTED","RAG_EXTRACTED") else "DERIVED",
            })
    elif _tx_mix:
        for _nm, _td in sorted(_tx_mix.items(), key=lambda x: x[1].get("share_pct", 0), reverse=True)[:15]:
            _sh = _td.get("share_pct", 0)
            _funnel.append({
                "journey":  _nm, "share_pct": _sh,
                "cu":       int(round(_total_cu * _sh / 100)),
                "sess_min": _def_sess,
                "tps_peak": _td.get("tps_peak", round(_sys_tps.get("peak", 0) * _sh / 100, 3)),
                "sla":      _sla(_nm), "source": "DERIVED",
            })
    if _funnel:
        _total_sh = sum(r["share_pct"] for r in _funnel)
        if _total_sh > 0 and abs(_total_sh - 100.0) > 0.5:
            for _r in _funnel:
                _ns = round(_r["share_pct"] / _total_sh * 100, 1)
                _r["share_pct"] = _ns
                _r["cu"]       = int(round(_total_cu * _ns / 100))
                _r["tps_peak"] = round(_sys_tps.get("peak", 0) * _ns / 100, 3)

    return {
        "application_type": project_name.strip() if (project_name and project_name.strip()) else pattern_report.get("application_type"),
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
            "parameter_confidence": expl_report.get("parameter_confidence"),
            "model_metadata": expl_report.get("model_metadata"),
            "journey_funnel": _funnel,
        },
        "pipeline_summary": {
            "sections_read": len(sections),
            "chunks_indexed": indexed,
            "extraction_categories": len(EXTRACTION_CATEGORIES),
            "total_assumptions": assumption_register.get("summary", {}).get("total_assumptions", 0),
            "flagged_for_review": len(flagged),
            "output_folder": run_output_dir,
        },
        "flagged_assumptions": flagged,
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
    persona_mode: str = Form("auto"),
    journeys: Optional[str] = Form(None),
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
        from wmt.ingestion.parsers.file_parsers import auto_parse  # type: ignore[import]
        from wmt.analysis.transaction_engine import TransactionEngine  # type: ignore[import]
        from wmt.analysis.persona_engine import PersonaEngine  # type: ignore[import]

        if source_type == "file":
            if not file:
                raise HTTPException(status_code=400, detail="File is required for source_type=file")
            suffix = Path(file.filename or "data.csv").suffix
            fd, tmp_path = tempfile.mkstemp(suffix=suffix)
            content = await file.read()
            os.write(fd, content)
            os.close(fd)
            try:
                records = auto_parse(tmp_path, idle_timeout=idle_timeout)
            finally:
                try:
                    os.unlink(tmp_path)
                except OSError:
                    pass
        elif source_type == "apm":
            apm_cfg = json.loads(apm) if apm else {}
            tool = apm_cfg.get("tool", "elastic")
            if tool == "elastic":
                from wmt.ingestion.elastic_connector import ElasticConnector  # type: ignore[import]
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
        journey_defs = None
        if persona_mode == "manual" and journeys:
            from wmt.analysis.persona_engine import JourneyDef  # type: ignore[import]
            raw_journeys = json.loads(journeys)
            journey_defs = [
                JourneyDef(
                    persona=j.get("persona", f"Journey {idx+1}"),
                    steps=j.get("steps", []),
                    think_time_ms=j.get("think_time_ms", 3000),
                )
                for idx, j in enumerate(raw_journeys)
            ]
        persona_model = pe.run(records, mode=persona_mode, journeys=journey_defs)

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
                        "concurrency_vu": p.get("concurrency_vu", 0),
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
# BROWNFIELD  —  POST /brownfield/load-profile
# ─────────────────────────────────────────────────────────────────────────────

class LoadProfileRequest(BaseModel):
    mode: str = "manual"                   # "auto" | "manual"
    target_vu: Optional[int] = None
    observed_tps: float = 0.0
    ramp_up_min: float = 10.0
    steady_state_min: float = 45.0
    ramp_down_min: float = 5.0
    think_sigma_factor: float = 0.0        # Gaussian timer σ factor (0 = mean only)
    think_override_min_ms: Optional[float] = None   # custom think time range lower bound
    think_override_max_ms: Optional[float] = None   # custom think time range upper bound
    persona_model: Dict[str, Any] = {}
    endpoints: list = []


@app.post("/brownfield/load-profile")
async def brownfield_load_profile(req: LoadProfileRequest):
    """Compute VU distribution, pacing and ramp schedule from a PersonaModel."""
    _setup_brownfield_imports()

    prev_cwd = os.getcwd()
    os.chdir(str(BROWNFIELD_DIR))
    try:
        from wmt.analysis.load_profile_engine import LoadProfileEngine  # type: ignore[import]
        from wmt.analysis.persona_engine import PersonaModel, PersonaJourney  # type: ignore[import]

        # Re-hydrate the PersonaModel from the JSON payload.
        raw_pm = req.persona_model
        personas = []
        for p in raw_pm.get("personas") or []:
            personas.append(PersonaJourney(
                name=p.get("name", ""),
                cluster_id=p.get("cluster_id", 0),
                session_count=p.get("sessions", 0),
                traffic_share=p.get("share", 0.0),
                dominant_path=p.get("dominant_path", []),
                entry_endpoint=p.get("entry", ""),
                exit_endpoint=p.get("exit", ""),
                avg_session_len=p.get("avg_steps", 0.0),
                think_times=p.get("think_times", {}),
                transitions=p.get("transitions", {}),
                concurrency_vu=p.get("concurrency_vu", 1),
            ))
        pm = PersonaModel(
            personas=personas,
            total_sessions=raw_pm.get("total_sessions", 0),
            signal_used=raw_pm.get("signal", ""),
            session_coverage=raw_pm.get("coverage", 0.0),
            available=raw_pm.get("available", True),
        )

        engine = LoadProfileEngine()
        profile = engine.run(
            persona_model=pm,
            endpoint_stats=req.endpoints,
            mode=req.mode,
            target_vu=req.target_vu,
            observed_tps=req.observed_tps,
            ramp_up_min=req.ramp_up_min,
            steady_state_min=req.steady_state_min,
            ramp_down_min=req.ramp_down_min,
            think_sigma_factor=req.think_sigma_factor,
            think_override_min_ms=req.think_override_min_ms,
            think_override_max_ms=req.think_override_max_ms,
        )

        from dataclasses import asdict as _asdict
        return JSONResponse(content=_asdict(profile))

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
    crawl_enrichment: Optional[Dict[str, Any]] = None
    llm_provider: Optional[str] = None
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_temperature: Optional[float] = None
    llm_endpoint: Optional[str] = None


class ScriptCrawlRequest(BaseModel):
    journey_id: str
    app_url: str
    username: Optional[str] = None
    password: Optional[str] = None
    llm_provider: Optional[str] = None
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_temperature: Optional[float] = None
    llm_endpoint: Optional[str] = None


class HarCaptureRequest(BaseModel):
    journey_id: str
    app_url: str
    username: Optional[str] = None
    password: Optional[str] = None
    timeout_ms: Optional[int] = 60000


@app.post("/script-automation/capture-har")
async def capture_har_endpoint(req: HarCaptureRequest):
    """
    Launch headless Chromium, navigate to app_url, optionally perform a login,
    and record a HAR file into the journey workspace.

    The saved HAR is automatically loaded by Agent 2 on the next
    POST /script-automation/logic call for this journey_id — no manual upload needed.
    """
    logging.info(
        ">>> /script-automation/capture-har HIT  journey_id=%s  app_url=%s",
        req.journey_id, req.app_url,
    )
    from script_automation_engine import capture_har  # noqa: PLC0415
    try:
        result = capture_har(
            journey_id=req.journey_id,
            app_url=req.app_url,
            username=req.username or "",
            password=req.password or "",
            timeout_ms=req.timeout_ms or 30000,
        )
        logging.info("    capture_har done  entries=%s", result.get("entry_count"))
        return JSONResponse(content=result)
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/script-automation/crawl")
async def script_crawl(req: ScriptCrawlRequest):
    """
    Agent 1.5: Crawl the live application following the approved script logic
    and produce crawl_enrichment.json with real endpoints and locators.
    The enrichment is stored in the journey workspace and automatically loaded
    by Agent 3 when /script-automation/generate is called next.
    """
    logging.info(">>> /script-automation/crawl HIT  journey_id=%s  app_url=%s", req.journey_id, req.app_url)

    from script_automation_engine import run_crawl_enrichment  # noqa: PLC0415

    llm_cfg = _build_llm_cfg(
        req.llm_provider, req.llm_model, req.llm_api_key,
        str(req.llm_temperature) if req.llm_temperature is not None else None,
        req.llm_endpoint,
    )
    if llm_cfg:
        _apply_llm_env(llm_cfg)

    try:
        prev_cwd = os.getcwd()
        result = run_crawl_enrichment(
            journey_id=req.journey_id,
            app_url=req.app_url,
            username=req.username or "",
            password=req.password or "",
            llm_cfg=llm_cfg,
        )
        os.chdir(prev_cwd)
        logging.info("    crawl done  steps_resolved=%s", result.get("steps_resolved"))
        return JSONResponse(content=result)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/script-automation/logic")
async def script_logic(
    journey_id: str = Form(...),
    input_kind: str = Form("api"),
    file: Optional[UploadFile] = File(None),
    file_path: Optional[str] = Form(None),
    har_file: Optional[UploadFile] = File(None),
    llm_provider: Optional[str] = Form(None),
    llm_model: Optional[str] = Form(None),
    llm_api_key: Optional[str] = Form(None),
    llm_temperature: Optional[str] = Form(None),
    llm_endpoint: Optional[str] = Form(None),
):
    """Agent 2: Parse uploaded journey file (or server-side file path) and produce the full script logic JSON.

    For input_kind='webapp', an optional har_file (.har) can be uploaded alongside the journey JSON.
    The HAR is pre-parsed into a structured request manifest and injected into the Agent 2 prompt so
    body parameters and headers are grounded in real recorded traffic rather than inferred.
    """
    logging.info(">>> /script-automation/logic HIT  journey_id=%s  input_kind=%s", journey_id, input_kind)

    from script_automation_engine import generate_logic, validate_file_extension  # noqa: PLC0415

    # ── Resolve file content from upload or server path ────────────────────
    if file is not None and file.filename:
        file_name = file.filename
        logging.info("    mode=upload  file_name=%s  llm_provider=%s  llm_model=%s", file_name, llm_provider, llm_model)
        try:
            validate_file_extension(file_name, input_kind)
            logging.info("    file extension OK")
        except ValueError as e:
            logging.warning("    file extension REJECTED: %s", e)
            raise HTTPException(status_code=422, detail=str(e))
        logging.info("    reading file bytes ...")
        file_content = await file.read()
        logging.info("    file bytes read: %d bytes", len(file_content))
    elif file_path:
        fp = Path(file_path)
        logging.info("    mode=path  file_path=%s  llm_provider=%s  llm_model=%s", file_path, llm_provider, llm_model)
        if not fp.exists():
            raise HTTPException(status_code=422, detail=f"File not found on server: {file_path}")
        file_name = fp.name
        try:
            validate_file_extension(file_name, input_kind)
            logging.info("    file extension OK")
        except ValueError as e:
            logging.warning("    file extension REJECTED: %s", e)
            raise HTTPException(status_code=422, detail=str(e))
        file_content = fp.read_bytes()
        logging.info("    file bytes read: %d bytes", len(file_content))
    else:
        raise HTTPException(status_code=422, detail="Either a file upload or file_path is required")

    # ── Optional HAR file (WebApp only) ────────────────────────────────────
    har_content: Optional[bytes] = None
    har_file_name: Optional[str] = None
    if har_file is not None and har_file.filename:
        if input_kind != "webapp":
            logging.warning("    har_file supplied but input_kind=%s (not webapp) — ignoring HAR", input_kind)
        else:
            har_file_name = har_file.filename
            har_content = await har_file.read()
            logging.info("    HAR file received: %s  (%d bytes)", har_file_name, len(har_content))

    llm_cfg = _build_llm_cfg(
        llm_provider, llm_model, llm_api_key, llm_temperature, llm_endpoint,
    )
    logging.info("    llm_cfg keys: %s", list(llm_cfg.keys()))
    if llm_cfg:
        _apply_llm_env(llm_cfg)

    try:
        prev_cwd = os.getcwd()
        logging.info("    calling generate_logic() ...")
        result = generate_logic(
            journey_id, input_kind, file_content, file_name, llm_cfg,
            har_content=har_content, har_file_name=har_file_name,
        )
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
        result = generate_bundle(req.journey_id, req.tool, llm_cfg, req.approved_logic, req.crawl_enrichment)
        os.chdir(prev_cwd)
        logging.info("    generate_bundle() returned OK  files=%d", len(result.get("files", [])))
        return JSONResponse(content=result)
    except FileNotFoundError as e:
        logging.error("    generate_bundle() FileNotFoundError: %s", e)
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


# ─────────────────────────────────────────────────────────────────────────────
# SCRIPT AUTOMATION  —  POST /script-automation/fix
# ─────────────────────────────────────────────────────────────────────────────

class ScriptFixRequest(BaseModel):
    journey_id: str
    tool: str
    error_logs: str
    env_config: Optional[str] = None
    approved_logic: Optional[Dict[str, Any]] = None
    jmx_content: Optional[str] = None
    llm_provider: Optional[str] = None
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_temperature: Optional[float] = None
    llm_endpoint: Optional[str] = None


@app.post("/script-automation/fix")
async def script_fix(req: ScriptFixRequest):
    """Agent 4: Analyse execution errors, identify root cause, fix logic, regenerate bundle."""
    logging.info(
        ">>> /script-automation/fix HIT  journey_id=%s  tool=%s",
        req.journey_id, req.tool,
    )

    from script_automation_engine import fix_and_regenerate  # noqa: PLC0415

    llm_cfg = _build_llm_cfg(
        req.llm_provider, req.llm_model, req.llm_api_key,
        str(req.llm_temperature) if req.llm_temperature is not None else None,
        req.llm_endpoint,
    )
    if llm_cfg:
        _apply_llm_env(llm_cfg)

    try:
        prev_cwd = os.getcwd()
        result = fix_and_regenerate(
            journey_id=req.journey_id,
            tool=req.tool,
            error_logs=req.error_logs,
            llm_cfg=llm_cfg,
            env_config=req.env_config or "",
            approved_logic=req.approved_logic,
            jmx_content=req.jmx_content or "",
        )
        os.chdir(prev_cwd)
        logging.info(
            "    fix_and_regenerate OK  severity=%s  round=%s",
            result.get("root_cause_severity"), result.get("round"),
        )
        return JSONResponse(content=result)
    except FileNotFoundError as e:
        logging.error("    FileNotFoundError: %s", e)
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


@app.get("/script-automation/download/{journey_id}/har")
async def download_captured_har(journey_id: str):
    """Download the Playwright-captured HAR file for a given journey."""
    path = ROOT / "workspace" / "script_automation" / journey_id / f"{journey_id}_crawl.har"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Captured HAR not found — run /capture-har first")
    return FileResponse(
        path=str(path),
        media_type="application/json",
        filename=f"{journey_id}_crawl.har",
    )


@app.get("/script-automation/download/{journey_id}/enrichment")
async def download_enrichment_json(journey_id: str):
    """Download the Agent 1.5 crawl enrichment JSON for a given journey."""
    path = ROOT / "workspace" / "script_automation" / journey_id / f"{journey_id}_crawl_enrichment.json"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Crawl enrichment JSON not found")
    return FileResponse(
        path=str(path),
        media_type="application/json",
        filename=f"{journey_id}_crawl_enrichment.json",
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


# ─────────────────────────────────────────────────────────────
# Knowledge Base proxy endpoints (used by SharedSaveToKBPanel)
# ─────────────────────────────────────────────────────────────

KB_SERVICE_URL = os.getenv("KNOWLEDGE_SERVICE_URL", "http://localhost:8009")


class _KBProjectCreate(BaseModel):
    external_id: str
    name: str
    description: Optional[str] = None
    domain: Optional[str] = "other"


class _KBBulkItem(BaseModel):
    title: str
    content: str
    content_type: str = "performance_script"
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    metadata: Optional[Dict[str, Any]] = None


class _KBBulkSaveRequest(BaseModel):
    project_id: str
    agent_source: str = "perf-xi"
    items: list[_KBBulkItem]
    skip_duplicates: bool = True
    integration: Optional[Dict[str, Any]] = None


@app.get("/kb/projects")
def list_kb_projects():
    """List available Knowledge Base projects for selection."""
    try:
        resp = httpx.get(f"{KB_SERVICE_URL}/api/projects/", timeout=10)
        resp.raise_for_status()
        data = resp.json()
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
def create_kb_project(request: _KBProjectCreate):
    """Create a new Knowledge Base project."""
    try:
        resp = httpx.post(
            f"{KB_SERVICE_URL}/api/projects/",
            json={
                "external_id": request.external_id,
                "name": request.name,
                "description": request.description,
                "domain": request.domain,
            },
            timeout=10,
        )
        if resp.status_code == 409:
            return {"error": f"Project '{request.external_id}' already exists"}
        resp.raise_for_status()
        data = resp.json()
        return {
            "success": True,
            "project": {
                "id": data.get("external_id"),
                "name": data.get("name"),
                "description": data.get("description"),
                "domain": data.get("domain"),
            },
        }
    except Exception as e:
        return {"error": str(e)}


@app.post("/kb/items/bulk")
def bulk_save_kb_items(request: _KBBulkSaveRequest):
    """Bulk save performance scripts / results to Knowledge Base."""
    try:
        payload: Dict[str, Any] = {
            "project_id": request.project_id,
            "agent_source": request.agent_source,
            "items": [
                {
                    "title": item.title,
                    "content": item.content,
                    "content_type": item.content_type,
                    "external_id": item.external_id,
                    "external_url": item.external_url,
                    "metadata": item.metadata or {},
                }
                for item in request.items
            ],
            "skip_duplicates": request.skip_duplicates,
        }
        if request.integration:
            payload["integration"] = request.integration
        resp = httpx.post(
            f"{KB_SERVICE_URL}/api/projects/{request.project_id}/items/bulk",
            json=payload,
            timeout=300,
        )
        if resp.status_code == 404:
            return {"error": f"Project '{request.project_id}' not found"}
        resp.raise_for_status()
        return resp.json()
    except Exception as e:
        return {"error": str(e)}


# ─────────────────────────────────────────────────────────────────────────────
# EDGE API  —  POST /edge-api/run
# Drives the greenfield pipeline from an OpenAPI 3.x contract by synthesising
# a BRD-shaped .docx and feeding it through the existing Layer 1-5 flow.
# ─────────────────────────────────────────────────────────────────────────────

class EdgeApiRunRequest(BaseModel):
    openapi_url: Optional[str] = None
    openapi_path: Optional[str] = None
    openapi_spec: Optional[Dict[str, Any]] = None
    application_name: Optional[str] = None
    reset_vector_store: bool = False
    llm_provider: Optional[str] = None
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_temperature: Optional[str] = None
    llm_endpoint: Optional[str] = None
    kb_enabled: bool = True
    kb_project_ids: str = "global"


@app.post("/edge-api/run")
async def edge_api_run(body: EdgeApiRunRequest):
    """Edge API mode — synthesise a BRD from an OpenAPI spec and run greenfield."""
    from edge_api_loader import load_openapi_spec, openapi_to_brd_docx

    if not (body.openapi_url or body.openapi_path or body.openapi_spec):
        raise HTTPException(
            status_code=400,
            detail="Provide one of: openapi_url, openapi_path, openapi_spec",
        )

    _setup_greenfield_imports()

    try:
        if body.openapi_spec is not None:
            spec = body.openapi_spec
        else:
            spec = load_openapi_spec(body.openapi_url or body.openapi_path or "")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to load OpenAPI spec: {e}")

    # Override the spec title when an explicit application_name is supplied
    # so the existing app-name detector in _run_greenfield_pipeline picks it up.
    if body.application_name:
        spec.setdefault("info", {})["title"] = body.application_name

    fd, tmp_path = tempfile.mkstemp(suffix=".docx")
    os.close(fd)
    try:
        openapi_to_brd_docx(spec, tmp_path)

        # ── KB Retrieval (same pattern as /greenfield/run) ──
        kb_context = ""
        kb_pids = [p.strip() for p in body.kb_project_ids.split(",") if p.strip()] if body.kb_project_ids else ["global"]
        if body.kb_enabled and kb_pids:
            try:
                from knowledge_client import retrieve_knowledge_context
                kb_context = retrieve_knowledge_context(
                    domain="other",
                    project_ids=kb_pids,
                    query=spec.get("info", {}).get("title", "edge api performance"),
                    enabled=True,
                )
            except Exception as e:
                print(f"[Perf-Xi] KB retrieval failed (non-fatal): {e}")

        llm_cfg = _build_llm_cfg(
            body.llm_provider, body.llm_model, body.llm_api_key,
            body.llm_temperature, body.llm_endpoint,
        )
        if llm_cfg:
            _apply_llm_env(llm_cfg)

        prev_cwd = os.getcwd()
        os.chdir(str(GREENFIELD_DIR))
        try:
            result = _run_greenfield_pipeline(
                tmp_path, body.reset_vector_store, llm_cfg, kb_context=kb_context,
            )
        finally:
            os.chdir(prev_cwd)

        result["input_source"] = {
            "type":             "openapi",
            "application_name": spec.get("info", {}).get("title", ""),
            "operation_count":  sum(
                1
                for _path, item in (spec.get("paths") or {}).items()
                if isinstance(item, dict)
                for method in item
                if method.lower() in {"get", "post", "put", "patch", "delete", "head", "options"}
            ),
        }
        return JSONResponse(content=result)
    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "api_server:app",
        host="0.0.0.0",
        port=8008,
        reload=True,
        reload_includes=["*.py"],
    )
