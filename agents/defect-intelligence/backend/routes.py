"""Defect Intelligence API routes — SSE-wrapped pipeline with staged progress events.

Architecture mirrors CaseGeni: background thread runs the 6-agent pipeline,
pushes SSE events through a queue, StreamingResponse yields them to the client.
"""
from __future__ import annotations

import json
import os
import queue
import sys
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

# Make backend importable
_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_ROOT))

from backend.agents.a1_file_parser import A1FileParser
from backend.agents.a2_failure_clusterer import A2FailureClusterer
from backend.agents.a3_root_cause_analyzer import A3RootCauseAnalyzer
from backend.agents.a4_pattern_detector import A4PatternDetector
from backend.agents.a5_remediation_engine import A5RemediationEngine
from backend.agents.a6_report_generator import A6ReportGenerator

router = APIRouter()

# Active task cancel events
_active_tasks: dict[str, threading.Event] = {}


# ── Request / response models ──────────────────────────────────────

class FileInput(BaseModel):
    name: str
    content: str          # base64 data-URL for binary, plain text for text
    type: str             # excel | html | csv | pdf
    size: int = 0

class AnalyzeRequest(BaseModel):
    files: List[FileInput]
    # LLM config from frontend integrations
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_temperature: Optional[float] = None
    llm_provider: Optional[str] = None
    llm_endpoint: Optional[str] = None
    # Evaluation model (LLM-as-a-Judge for severity scoring)
    eval_llm_model: Optional[str] = None
    eval_llm_api_key: Optional[str] = None
    eval_llm_provider: Optional[str] = None
    eval_llm_endpoint: Optional[str] = None
    # Knowledge Base context (optional)
    kb_enabled: bool = False
    kb_project_ids: Optional[List[str]] = None


# ── LLM config builder (matches CaseGeni pattern) ─────────────────

def _normalize_model_name(name: str) -> str:
    _MODEL_MAP = {
        "gemini 2.5 flash": "gemini-2.5-flash",
        "gemini 2.5 pro": "gemini-2.5-pro",
        "gemini 2.5 flash lite": "gemini-2.5-flash-lite",
        "gemini 2.0 flash": "gemini-2.0-flash",
        "gemini 2.0 flash lite": "gemini-2.0-flash-lite",
        "gemini 1.5 pro": "gemini-1.5-pro",
        "gemini 1.5 flash": "gemini-1.5-flash",
        "gpt-4o": "gpt-4o",
        "gpt-4 turbo": "gpt-4-turbo",
        "gpt-3.5 turbo": "gpt-3.5-turbo",
        "gemini flash": "gemini-2.5-flash",
        "gpt-4": "gpt-4o",
    }
    key = name.strip().lower()
    return _MODEL_MAP.get(key, name.strip())


def _build_llm_config(req: AnalyzeRequest) -> dict:
    """Build LLM config dict from request + env vars.

    Priority: Azure Foundry → Azure OpenAI → OpenAI → Google Gemini
    Mirrors CaseGeni's _build_llm_config exactly.
    """
    print(f"[DefectIntel] Request: provider={req.llm_provider}, model={req.llm_model}, has_key={bool(req.llm_api_key)}")
    llm_provider = os.getenv("LLM_PROVIDER", "google").lower().replace("-", "_")

    # ── Azure AI Foundry ──
    effective_azure = (req.llm_provider or "").lower().replace("-", "_") or (llm_provider if llm_provider in ("azure", "azure_foundry") else None)
    if effective_azure == "azure_foundry":
        endpoint = (req.llm_endpoint or "").strip() or os.getenv("AZURE_OPENAI_ENDPOINT", "")
        api_key = (req.llm_api_key or "").strip() or os.getenv("AZURE_OPENAI_API_KEY", "")
        model = _normalize_model_name((req.llm_model or "").strip() or os.getenv("AZURE_OPENAI_MODEL", "gpt-4o"))
        if not endpoint or not api_key:
            raise ValueError("Azure AI Foundry config incomplete. Provide endpoint and API key via Integrations or .env.")
        base = endpoint.split("?")[0].rstrip("/")
        for suffix in ("/anthropic/v1/messages", "/models/chat/completions", "/openai/responses",
                        "/openai/v1/chat/completions", "/openai/v1", "/openai/deployments"):
            if base.endswith(suffix):
                base = base[:-len(suffix)].rstrip("/")
        model_lower = model.lower()
        _uses_ct = "gpt-5." in model_lower or any(x in model_lower for x in ("o1", "o3", "o4-mini", "gpt-4o"))
        tk = "max_completion_tokens" if _uses_ct else "max_tokens"
        print(f"[DefectIntel] Using Azure AI Foundry: base={base}, model={model}, token_key={tk}")
        return {
            "provider": "azure_foundry", "model": model, "api_key": api_key, "base_url": base,
            "temperature": req.llm_temperature if req.llm_temperature is not None else 0.3,
            "max_tokens": 16384, "token_key": tk, "use_json_format": False,
        }

    # ── Azure OpenAI ──
    if effective_azure == "azure":
        endpoint = (req.llm_endpoint or "").strip() or os.getenv("AZURE_OPENAI_ENDPOINT", "")
        api_key = (req.llm_api_key or "").strip() or os.getenv("AZURE_OPENAI_API_KEY", "")
        model = _normalize_model_name((req.llm_model or "").strip() or os.getenv("AZURE_OPENAI_MODEL", "gpt-4o"))
        if not endpoint or not api_key:
            raise ValueError("Azure config incomplete. Provide endpoint and API key via Integrations or .env.")
        is_serverless = "/openai/v1" in endpoint
        base = endpoint.rstrip("/")
        for suffix in ("/chat/completions", "/models"):
            if base.endswith(suffix):
                base = base[:-len(suffix)]
        if is_serverless:
            base_url = base
            auth_header, auth_value = "Authorization", f"Bearer {api_key}"
        else:
            base_url = f"{base}/openai/deployments/{model}"
            auth_header, auth_value = "api-key", api_key
        model_lower = model.lower()
        _uses_ct = "gpt-5." in model_lower or any(x in model_lower for x in ("o1", "o3", "o4-mini", "gpt-4o"))
        tk = "max_completion_tokens" if _uses_ct else "max_tokens"
        print(f"[DefectIntel] Using Azure OpenAI: endpoint={base_url}, model={model}, token_key={tk}")
        return {
            "provider": "azure", "model": model, "api_key": api_key, "base_url": base_url,
            "deployment": model, "is_serverless": is_serverless,
            "auth_header": auth_header, "auth_value": auth_value, "token_key": tk,
            "temperature": req.llm_temperature if req.llm_temperature is not None else 0.3,
            "max_tokens": 16384, "use_json_format": False,
        }

    # ── OpenAI ──
    if req.llm_provider == "openai":
        api_key = (req.llm_api_key or "").strip() or os.getenv("OPENAI_API_KEY", "")
        if not api_key:
            raise ValueError("OpenAI API key not configured. Add it via Integrations or set OPENAI_API_KEY in .env.")
        model = _normalize_model_name((req.llm_model or "").strip() or "gpt-4o")
        model_lower = model.lower()
        _uses_ct = "gpt-5." in model_lower or any(x in model_lower for x in ("o1", "o3", "o4-mini", "gpt-4o"))
        token_key = "max_completion_tokens" if _uses_ct else "max_tokens"
        print(f"[DefectIntel] Using OpenAI: model={model}")
        return {
            "provider": "openai", "model": model, "api_key": api_key,
            "base_url": "https://api.openai.com/v1",
            "temperature": req.llm_temperature if req.llm_temperature is not None else 0.3,
            "max_tokens": 16384, "token_key": token_key, "use_json_format": False,
            "auth_header": "Authorization", "auth_value": f"Bearer {api_key}",
        }

    # ── Anthropic Claude ──
    if req.llm_provider == "anthropic":
        api_key = (req.llm_api_key or "").strip() or os.getenv("ANTHROPIC_API_KEY", "")
        if not api_key:
            raise ValueError("Anthropic API key not configured.")
        model = (req.llm_model or "").strip() or "claude-sonnet-4-20250514"
        print(f"[DefectIntel] Using Anthropic: model={model}")
        return {
            "provider": "anthropic", "model": model, "api_key": api_key,
            "temperature": req.llm_temperature if req.llm_temperature is not None else 0.3,
            "max_tokens": 16384,
        }

    # ── Google Gemini (default) ──
    api_key = (req.llm_api_key or "").strip() or os.getenv("GOOGLE_API_KEY", "")
    if not api_key:
        raise ValueError("No LLM API key configured. Add one via Integrations or set GOOGLE_API_KEY in .env.")
    model = _normalize_model_name((req.llm_model or "").strip() or os.getenv("GOOGLE_MODEL", "gemini-2.5-flash"))
    print(f"[DefectIntel] Using Google Gemini: model={model}")
    return {
        "provider": "google", "model": model, "api_key": api_key,
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
        "temperature": req.llm_temperature if req.llm_temperature is not None else 0.3,
        "max_tokens": 16384, "use_json_format": False,
    }


_GEMINI_FALLBACK_CHAIN = {
    "gemini-2.5-pro": "gemini-2.5-flash",
    "gemini-2.5-flash": "gemini-2.0-flash",
    "gemini-2.0-flash": "gemini-1.5-flash",
    "gemini-2.5-flash-lite": "gemini-2.0-flash",
}

def _build_fallback_llm_config(config: dict) -> dict | None:
    if config.get("provider") != "google":
        return None
    fb = _GEMINI_FALLBACK_CHAIN.get(config.get("model", ""))
    if not fb:
        return None
    print(f"[DefectIntel] Model fallback: {config['model']} → {fb}")
    return {**config, "model": fb}


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event)}\n\n"


def _reconcile_gap_via_llm(
    structured: dict, parsed: dict, gap: int,
    known_failed: int, llm_config: dict,
) -> None:
    """Use LLM to identify and cluster failures that the initial analysis missed.

    Instead of injecting a fake 'Unclustered' bucket with Python, we ask the LLM
    to look at the data again and find the missing test cases, then merge them
    into existing clusters or create new ones.
    """
    try:
        from backend.llm_client import LLMClient
        client = LLMClient(llm_config)

        # Build a summary of existing clusters for context
        existing = "\n".join(
            f"- {c['name']} ({c['affected_count']} tests): {c['root_cause'][:100]}"
            for c in structured["clusters"]
        )
        clustered_total = sum(c.get("affected_count", 0) for c in structured["clusters"])

        # Send a portion of the test data for the LLM to find the missing ones
        test_data = "\n".join(p["text"][:8000] for p in parsed.get("parsed_files", []))
        if len(test_data) > 20000:
            test_data = test_data[:20000]

        system = (
            "You are a test failure analyst. The initial analysis clustered "
            f"{clustered_total} failures but the report contains {known_failed} total failures. "
            f"{gap} failures are missing from the clusters.\n\n"
            "Your job: Find the missing failures and either assign them to existing "
            "clusters or create new clusters for them.\n\n"
            "Return ONLY valid JSON with this structure:\n"
            '{"new_clusters": [{"name": "...", "root_cause": "...", "category": "Script Issue|Application Bug|Data Issue|Environment Issue|Other", '
            '"severity": "Critical|High|Medium|Low", "affected_count": N, '
            '"affected_test_cases": [{"name": "...", "status": "Failed", "error": "..."}], '
            '"recommended_fix": "..."}], '
            '"add_to_existing": [{"cluster_name": "...", "additional_count": N, '
            '"test_cases": [{"name": "...", "error": "..."}]}]}'
        )
        user = (
            f"EXISTING CLUSTERS:\n{existing}\n\n"
            f"TEST EXECUTION DATA (find the {gap} missing failures):\n"
            f"{test_data}\n\n"
            f"Find the {gap} failed tests not covered by the existing clusters. "
            "Return JSON with new_clusters and/or add_to_existing."
        )

        resp = client.generate(
            system_prompt=system,
            user_prompt=user,
            temperature=0.1,
            max_tokens=4096,
            json_mode=True,
        )
        result = client.extract_json(resp)
        if not result or not isinstance(result, dict):
            print(f"[Pipeline] LLM gap reconciliation returned unusable data")
            _add_fallback_gap_cluster(structured, gap, known_failed)
            return

        # Merge add_to_existing
        for addition in result.get("add_to_existing", []):
            target_name = addition.get("cluster_name", "")
            extra = int(addition.get("additional_count", 0))
            extra_tcs = addition.get("test_cases", [])
            for c in structured["clusters"]:
                if c["name"].lower() == target_name.lower() or target_name.lower() in c["name"].lower():
                    c["affected_count"] += extra
                    for tc in extra_tcs:
                        c["affected_test_cases"].append({
                            "name": tc.get("name", "Unknown"),
                            "status": "Failed",
                            "error": tc.get("error", ""),
                            "scenario": "",
                        })
                    break

        # Add new clusters
        for nc in result.get("new_clusters", []):
            tcs = [
                {"name": tc.get("name", "Unknown"), "status": "Failed",
                 "error": tc.get("error", ""), "scenario": ""}
                for tc in nc.get("affected_test_cases", [])
            ]
            structured["clusters"].append({
                "name": nc.get("name", "Additional Failures"),
                "root_cause": nc.get("root_cause", "Identified during gap reconciliation"),
                "category": nc.get("category", "Other"),
                "severity": nc.get("severity", "Medium"),
                "affected_count": int(nc.get("affected_count", len(tcs))),
                "affected_test_cases": tcs,
                "recommended_fix": nc.get("recommended_fix", ""),
                "needs_review": nc.get("category", "Other").lower() == "other",
            })

        # Verify we closed the gap
        new_total = sum(c.get("affected_count", 0) for c in structured["clusters"])
        remaining_gap = known_failed - new_total
        if remaining_gap > 0:
            print(f"[Pipeline] LLM closed {gap - remaining_gap} of {gap} gap, "
                  f"{remaining_gap} still missing — adding remainder cluster")
            _add_fallback_gap_cluster(structured, remaining_gap, known_failed)
        else:
            print(f"[Pipeline] LLM successfully reconciled all {gap} missing failures")

    except Exception as e:
        print(f"[Pipeline] LLM gap reconciliation failed: {e}")
        _add_fallback_gap_cluster(structured, gap, known_failed)


def _add_fallback_gap_cluster(structured: dict, gap: int, known_failed: int,
                              unclustered_tests: list | None = None) -> None:
    """Last-resort fallback: add an unclustered bucket if LLM reconciliation fails.
    
    When unclustered_tests is provided, includes individual test case details
    so the frontend can render an expandable list with search/filter.
    """
    # Limit to actual gap count
    test_cases = []
    if unclustered_tests:
        test_cases = unclustered_tests[:gap]  # Cap at gap count
    
    structured["clusters"].append({
        "name": "Unclustered / Unanalysed Failures",
        "root_cause": f"{gap} failed test(s) could not be automatically clustered. "
                      "These may have unique failure patterns.",
        "category": "Other",
        "severity": "Medium",
        "affected_count": gap,
        "affected_test_cases": test_cases,
        "recommended_fix": "Review these failures manually to identify root causes. "
                           "Use the test list below to assign tests to existing clusters or create new ones.",
        "needs_review": True,
        "is_unclustered": True,
        "percent_of_failures": round(gap / known_failed * 100, 1) if known_failed else 0,
        "percent_of_total": round(gap / structured["summary"].get("total", 1) * 100, 1),
    })


# ── Staged pipeline runner ─────────────────────────────────────────

def _run_staged(req: AnalyzeRequest, q: "queue.Queue[str | None]",
                cancel_event: threading.Event) -> None:
    """Run the 6-agent pipeline, pushing SSE events to q."""
    try:
        llm_config = _build_llm_config(req)
        # Build eval LLM config for scoring/grading (falls back to main config)
        eval_llm_config = llm_config
        if req.eval_llm_provider and req.eval_llm_api_key:
            try:
                eval_req = AnalyzeRequest(
                    files=[],
                    llm_model=req.eval_llm_model,
                    llm_api_key=req.eval_llm_api_key,
                    llm_provider=req.eval_llm_provider,
                    llm_endpoint=req.eval_llm_endpoint,
                    llm_temperature=0.1,  # low temp for scoring
                )
                eval_llm_config = _build_llm_config(eval_req)
                print(f"[Pipeline] Using separate eval LLM: provider={req.eval_llm_provider}, model={req.eval_llm_model}")
            except Exception as e:
                print(f"[Pipeline] Eval LLM config failed ({e}), using main LLM for scoring")
        files = [f.model_dump() for f in req.files]

        stages = [
            ("Parsing uploaded files…",              15),
            ("Clustering failures…",                 35),
            ("Analysing root causes…",               55),
            ("Detecting patterns & hotspots…",       70),
            ("Generating remediation plan…",         85),
            ("Building reports…",                    100),
        ]

        def emit(stage_label: str, percent: int, detail: str = ""):
            if not cancel_event.is_set():
                evt: dict = {"event": "progress", "stage": stage_label, "percent": percent}
                if detail:
                    evt["detail"] = detail
                q.put(_sse(evt))

        def check_cancel():
            if cancel_event.is_set():
                q.put(_sse({"event": "cancelled"}))
                return True
            return False

        # A1 — File parsing (+ optional LLM for count extraction)
        a1 = A1FileParser()
        parsed = a1.execute(files, llm_config=llm_config)
        emit(*stages[0], detail=f"{len(parsed['parsed_files'])} files, {parsed['total_rows']} rows")
        if check_cancel(): return

        # ── Knowledge Base context (optional) ──
        kb_context = ""
        if req.kb_enabled and req.kb_project_ids:
            try:
                from backend.tools.knowledge_client import retrieve_defect_kb_context
                kb_context = retrieve_defect_kb_context(
                    project_ids=req.kb_project_ids,
                    enabled=req.kb_enabled,
                    file_summary=parsed.get("file_summary", ""),
                )
            except Exception as e:
                print(f"[DefectIntel] KB context retrieval failed (non-fatal): {e}")
                kb_context = ""

        # A2 — Failure clustering (LLM — uses eval model for scoring)
        a2 = A2FailureClusterer()
        def _a2_progress(detail: str):
            emit("Clustering failures…", 25, detail=detail)
        try:
            clustered = a2.execute(
                parsed["parsed_files"], parsed["file_summary"],
                parsed["total_rows"], eval_llm_config,
                on_progress=_a2_progress,
                kb_context=kb_context,
            )
        except RuntimeError:
            fallback = _build_fallback_llm_config(eval_llm_config)
            if fallback:
                clustered = a2.execute(
                    parsed["parsed_files"], parsed["file_summary"],
                    parsed["total_rows"], fallback,
                    on_progress=_a2_progress,
                    kb_context=kb_context,
                )
            else:
                raise
        emit(*stages[1], detail=f"{clustered['cluster_count']} clusters identified")
        if check_cancel(): return

        # A3 — Root cause analysis (regex + optional LLM)
        a3 = A3RootCauseAnalyzer()
        structured = a3.execute(clustered["raw_analysis"], eval_llm_config)

        # Override LLM-derived summary with A1's authoritative counts
        # Only override when A1 found meaningful data (pass OR fail > 0),
        # not just a total from row counting.
        a1_counts = parsed.get("test_counts", {})
        if a1_counts.get("total", 0) > 0 and (a1_counts.get("passed", 0) > 0 or a1_counts.get("failed", 0) > 0):
            s = structured["summary"]
            s["total"] = a1_counts["total"]
            s["passed"] = a1_counts["passed"]
            s["failed"] = a1_counts["failed"]
            s["blocked"] = a1_counts.get("other", 0)
            s["pass_rate"] = round(s["passed"] / s["total"] * 100, 1) if s["total"] else 0
            print(f"[Pipeline] Using A1 counts: total={s['total']}, passed={s['passed']}, "
                  f"failed={s['failed']}, rate={s['pass_rate']}%")
        else:
            print(f"[Pipeline] A1 counts not reliable ({a1_counts}), using LLM summary")

        # ── Reconcile cluster counts with known failed count ────
        # Use fast math-only fallback (no extra LLM call) to avoid adding
        # 15-30 s to every run. The LLM gap reconciliation was replaced with
        # a proportional scale + optional remainder cluster — same accuracy,
        # zero network round-trips.
        known_failed = structured["summary"].get("failed", 0)
        clustered_total = sum(c.get("affected_count", 0) for c in structured["clusters"])
        gap = known_failed - clustered_total
        if gap > 0 and known_failed > 0:
            # Extract individual failed test names to populate unclustered bucket
            from backend.agents.a1_file_parser import extract_failed_test_names
            all_failed_names = []
            for pf in parsed.get("parsed_files", []):
                all_failed_names.extend(extract_failed_test_names(pf.get("text", "")))

            # Compute which tests are already clustered
            clustered_names = set()
            for c in structured["clusters"]:
                for tc in c.get("affected_test_cases", []):
                    if isinstance(tc, dict):
                        clustered_names.add(tc.get("name", "").lower().strip())
                    elif isinstance(tc, str):
                        clustered_names.add(tc.lower().strip())

            # Filter to unclustered only
            unclustered_tests = [
                t for t in all_failed_names
                if t.get("name", "").lower().strip() not in clustered_names
            ]

            print(f"[Pipeline] Cluster gap: {clustered_total} clustered vs {known_failed} failed "
                  f"({gap} unclustered) — {len(unclustered_tests)} named tests identified")
            _add_fallback_gap_cluster(structured, gap, known_failed, unclustered_tests)
        elif gap < 0 and known_failed > 0:
            # LLM over-counted — adjust proportionally (math, not understanding)
            print(f"[Pipeline] Clusters over-counted: {clustered_total} > {known_failed}, "
                  "scaling down to match")
            scale = known_failed / clustered_total if clustered_total > 0 else 1
            for c in structured["clusters"]:
                c["affected_count"] = max(1, round(c["affected_count"] * scale))

        # Final enforcement: ensure cluster totals == known_failed
        final_total = sum(c.get("affected_count", 0) for c in structured["clusters"])
        if final_total != known_failed and known_failed > 0 and final_total > 0:
            print(f"[Pipeline] Final cluster total {final_total} != known_failed {known_failed}, scaling")
            scale = known_failed / final_total
            remainder = known_failed
            for i, c in enumerate(structured["clusters"]):
                if i == len(structured["clusters"]) - 1:
                    c["affected_count"] = remainder        # last cluster absorbs rounding
                else:
                    adj = max(1, round(c["affected_count"] * scale))
                    c["affected_count"] = adj
                    remainder -= adj
            if remainder < 1:
                # rounding overflow — trim from largest
                structured["clusters"][0]["affected_count"] += remainder

        # Recompute category table from final clusters (math only)
        cat_map: dict[str, int] = {}
        for c in structured["clusters"]:
            cat = c.get("category", "Other")
            cat_map[cat] = cat_map.get(cat, 0) + c.get("affected_count", 0)
        total_in_cats = sum(cat_map.values()) or 1
        structured["categories"] = [
            {
                "category": cat,
                "count": cnt,
                "percentage": round(cnt / total_in_cats * 100, 1),
                "description": "",
            }
            for cat, cnt in sorted(cat_map.items(), key=lambda x: -x[1])
        ]

        # Recompute error_patterns from clusters so counts stay consistent
        # with Issue Categories (both derive from the same cluster data).
        pattern_map: dict[str, int] = {}
        for c in structured["clusters"]:
            # Use root_cause as the pattern key (more specific than category)
            key = c.get("root_cause", c.get("name", "Unknown"))
            # Truncate to a reasonable label
            if len(key) > 120:
                key = key[:117] + "..."
            pattern_map[key] = pattern_map.get(key, 0) + c.get("affected_count", 0)
        structured["error_patterns"] = [
            {"pattern": pat, "occurrences": cnt, "impact": ""}
            for pat, cnt in sorted(pattern_map.items(), key=lambda x: -x[1])
        ]

        emit(*stages[2], detail=f"{len(structured['clusters'])} clusters, {len(structured['categories'])} categories")
        if check_cancel(): return

        # A4 + A5 — run in parallel (both only need cluster summaries, independent)
        emit("Analysing patterns & remediation…", 62)
        a4 = A4PatternDetector()
        a5 = A5RemediationEngine()

        # Capture structured values needed by A5 before threading
        _summary    = structured["summary"]
        _clusters   = structured["clusters"]
        _hotspots   = structured["module_hotspots"]
        _err_pats   = structured["error_patterns"]

        with ThreadPoolExecutor(max_workers=2) as _pool:
            _f4 = _pool.submit(a4.execute, _clusters, _err_pats, _hotspots, llm_config)
            # A5 needs pattern output for systemic_weaknesses; pass empty placeholder
            # — it degrades gracefully (uses cluster data directly)
            _f5 = _pool.submit(
                a5.execute,
                _summary, _clusters,
                {"recurring_signatures": [], "systemic_weaknesses": [],
                 "module_correlations": [], "environmental_factors": [], "risk_heat_map": []},
                _hotspots, llm_config,
            )
            patterns    = _f4.result()
            remediation = _f5.result()

        # Merge A5 recommendations into structured data
        structured["recommendations"] = {
            "quick_wins": remediation["quick_wins"],
            "sprint_focus": remediation["sprint_focus"],
            "medium_term": remediation["medium_term"],
        }
        structured["priority_matrix"] = remediation["priority_matrix"]

        emit(*stages[3])
        emit(*stages[4])
        if check_cancel(): return

        # A6 — Report generation (no LLM)
        a6 = A6ReportGenerator()
        reports = a6.execute(
            structured["summary"], structured["categories"],
            structured["clusters"], structured["error_patterns"],
            structured["takeaways"], structured["recommendations"],
            structured["priority_matrix"], clustered["raw_analysis"],
        )
        emit(*stages[5])

        # Build final result
        result = {
            "summary": structured["summary"],
            "categories": structured["categories"],
            "clusters": structured["clusters"],
            "error_patterns": structured["error_patterns"],
            "module_hotspots": structured["module_hotspots"],
            "takeaways": structured["takeaways"],
            "recommendations": structured["recommendations"],
            "priority_matrix": structured["priority_matrix"],
            "pattern_analysis": {
                "recurring_signatures": patterns["recurring_signatures"],
                "systemic_weaknesses": patterns["systemic_weaknesses"],
                "module_correlations": patterns["module_correlations"],
                "environmental_factors": patterns["environmental_factors"],
                "risk_heat_map": patterns["risk_heat_map"],
            },
            "reports": {
                "html": reports["html_report"],
                "markdown": reports["markdown_report"],
            },
            "raw_analysis": clustered["raw_analysis"],
            "ai_metadata": {
                "model": llm_config.get("model", "unknown"),
                "provider": llm_config.get("provider", "unknown"),
                "eval_model": eval_llm_config.get("model", "unknown") if eval_llm_config is not llm_config else None,
                "eval_provider": eval_llm_config.get("provider", "unknown") if eval_llm_config is not llm_config else None,
                "agents_used": [
                    "A1 — File Parser",
                    "A2 — Failure Clusterer (LLM)",
                    "A3 — Root Cause Analyzer",
                    "A4 — Pattern Detector (LLM)",
                    "A5 — Remediation Engine (LLM)",
                    "A6 — Report Generator",
                ],
            },
        }

        q.put(_sse({"event": "complete", "result": result}))

    except ValueError as exc:
        # Config / validation errors — already user-friendly
        import traceback
        traceback.print_exc()
        q.put(_sse({"event": "error", "detail": str(exc)}))
    except Exception as exc:
        import traceback
        traceback.print_exc()
        raw = str(exc)
        # Map common internal errors to user-friendly messages
        if "API key" in raw or "401" in raw or "403" in raw:
            msg = "LLM authentication failed. Please check your API key in Integrations settings."
        elif "429" in raw or "rate" in raw.lower():
            msg = "LLM rate limit exceeded. Please wait a moment and try again."
        elif "timeout" in raw.lower() or "timed out" in raw.lower():
            msg = "The LLM request timed out. Try again or use a smaller input file."
        elif "context_length" in raw.lower() or "token" in raw.lower() and "exceed" in raw.lower():
            msg = "The uploaded file is too large for the AI model's context window. Try uploading a shorter report or splitting it into smaller files."
        elif "connection" in raw.lower() or "unreachable" in raw.lower():
            msg = "Could not connect to the LLM service. Check your network and endpoint configuration."
        elif "parse" in raw.lower() or "json" in raw.lower():
            msg = "Failed to parse the LLM response. The model may have returned an unexpected format — please retry."
        else:
            msg = f"Analysis failed due to an internal error. Please retry or contact support. (Details: {raw[:150]})"
        q.put(_sse({"event": "error", "detail": msg}))
    finally:
        q.put(None)  # sentinel


# ── Endpoints ──────────────────────────────────────────────────────

@router.get("/health")
def health():
    google_key = bool(os.getenv("GOOGLE_API_KEY", ""))
    azure_key = bool(os.getenv("AZURE_OPENAI_API_KEY", ""))
    return {
        "status": "ok",
        "service": "defect-intelligence",
        "google": "configured" if google_key else "not configured",
        "azure": "configured" if azure_key else "not configured",
    }


@router.post("/analyze/stream")
def analyze_stream(req: AnalyzeRequest):
    """SSE endpoint — emits progress events then a final complete/error event."""
    task_id = str(uuid.uuid4())
    cancel_event = threading.Event()
    _active_tasks[task_id] = cancel_event

    q: queue.Queue[str | None] = queue.Queue()

    def producer():
        _run_staged(req, q, cancel_event)
        _active_tasks.pop(task_id, None)

    t = threading.Thread(target=producer, daemon=True)
    t.start()

    def stream():
        yield _sse({"event": "started", "task_id": task_id})
        while True:
            try:
                msg = q.get(timeout=600)
            except queue.Empty:
                yield _sse({"event": "error", "detail": "Pipeline timed out"})
                break
            if msg is None:
                break
            yield msg

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/analyze/cancel")
def cancel_analyze(task_id: str):
    event = _active_tasks.get(task_id)
    if event:
        event.set()
        return {"status": "cancelling", "task_id": task_id}
    return {"status": "not_found", "task_id": task_id}
