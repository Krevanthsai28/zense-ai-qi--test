"""CaseGeni API routes — SSE-wrapped pipeline with staged progress events."""
from __future__ import annotations

import json
import os
import queue
import sys
import tempfile
import threading
import uuid
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

# Make src importable from the casegeni root
_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_ROOT))

from src.agents.a0_orchestrator import A0Orchestrator
from src.agents.a1_project_state import A1ProjectState
from src.agents.a2_domain_app import A2DomainApp
from src.agents.a3_requirements import A3Requirements
from src.agents.a4_scenario_derivation import A4ScenarioDerivation
from src.agents.a5_test_generation import A5TestGeneration
from src.agents.a6_prioritization import A6Prioritization
from src.agents.a7_optimization import A7Optimization
from src.agents.a8_traceability import A8Traceability
from src.agents.a9_reviewer import A9Reviewer
from src.agents.a10_dashboard import A10Dashboard
from src.schema_guardrail import apply_schema_guardrail_bulk

router = APIRouter()

# Active task cancel events
_active_tasks: dict[str, threading.Event] = {}


# ── Request / response models ──────────────────────────────────────

class GenerateRequest(BaseModel):
    text: str
    analysis_context: Optional[dict] = None
    execution_mode: str = "online"        # always online (LLM-powered)
    reviewer_mode: str = "online"
    layers: List[str] = ["UI", "API", "Database", "ETL"]
    # New 2-tier test type structure
    test_types: List[str] = ["Functional"]
    nf_subtypes: List[str] = ["Security", "Performance", "Compatibility"]
    execution_tags: List[str] = ["Smoke", "Regression"]
    max_test_count: int = 200
    max_per_ac: int = 10
    use_llm: bool = True
    # LLM config from frontend integrations (takes precedence over env vars)
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_temperature: Optional[float] = None
    llm_provider: Optional[str] = None
    llm_endpoint: Optional[str] = None
    # Embedding integration (injected by backend from tenant config)
    # Contains provider, API key, and model for KB embedding requests
    embedding_integration: Optional[dict] = None
    # Sector hint from frontend (e.g. 'bfsi', 'mcs', 'hls', 'tmt')
    sector_hint: Optional[str] = None
    # Knowledge Base settings
    kb_enabled: bool = True
    kb_project_ids: List[str] = ["global"]
    # External connector data-source IDs (e.g. Azure AI Search). Passed
    # separately so the frontend doesn't have to use the legacy
    # "connector::<uuid>" prefix convention inside kb_project_ids.
    kb_connector_ids: List[str] = []
    # Optional hint from a pipeline template (e.g. "Guidewire") so the
    # generator can inject domain-aware UI conventions into the prompt.
    required_kb_connector: Optional[str] = None
    # Optional region/jurisdiction hint for Guidewire (and any other region-aware
    # connectors). Values: 'US' | 'UK' | 'EU' | 'CA' | 'APAC' | 'MULTI'.
    # When set, drives the default 'state' value on emitted Guidewire metadata
    # (e.g. UK → 'United Kingdom', EU → 'Multi-Country (EU)', US → 'Multi-State').
    # When omitted, the agent infers a default from required_kb_connector and AC text.
    kb_region: Optional[str] = None
    # Jira source issue tracking (for linking back when pushing to test management)
    source_issue_keys: Optional[List[str]] = None
    # Lite mode: skip A6 (prioritization), A7 (optimization), A8 (traceability),
    # A9 (reviewer) and A10 (dashboard). Used by Payments Rail which only needs
    # test_cases[] and never surfaces the downstream enrichment data.
    lite_mode: bool = False


class ExcelAnalyzeRequest(BaseModel):
    headers: List[str]
    sample_rows: List[dict]
    all_rows: Optional[List[dict]] = None   # full data for LLM-formatted text output
    sheet_name: Optional[str] = None
    # LLM config forwarded from frontend
    llm_model: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_provider: Optional[str] = None
    llm_endpoint: Optional[str] = None


@router.post("/excel/analyze")
async def analyze_excel_structure(req: ExcelAnalyzeRequest):
    """Use LLM to identify Excel columns AND optionally format all rows into structured test input text."""
    from src.llm.client import LLMClient

    # Build LLM client
    provider = (req.llm_provider or os.getenv("LLM_PROVIDER", "google")).lower().replace("-", "_")
    api_key = (req.llm_api_key or "").strip() or os.getenv("GOOGLE_API_KEY", "") or os.getenv("AZURE_OPENAI_API_KEY", "")
    model = (req.llm_model or "").strip() or os.getenv("LLM_MODEL", "gemini-2.0-flash")
    endpoint = (req.llm_endpoint or "").strip() or os.getenv("AZURE_OPENAI_ENDPOINT", "")
    if provider == "azure_foundry":
        base_url = endpoint
    elif provider == "google":
        base_url = "https://generativelanguage.googleapis.com/v1beta"
    else:
        base_url = endpoint or "https://generativelanguage.googleapis.com/v1beta"

    # --- If full rows are provided, ask LLM to format them directly ---
    if req.all_rows:
        system_prompt = (
            "You are a senior QA analyst. Read the Excel data provided and produce clear, well-structured "
            "requirements with acceptance criteria, exactly as you would write them for a QA engineer who needs "
            "to generate test cases. Use your judgment about the best way to present the information — "
            "you do not need to follow any template. "
            "Return JSON only — no markdown fences, no explanation outside the JSON."
        )
        user_prompt = (
            f"Here is the data from an Excel sheet called '{req.sheet_name or 'Sheet'}'.\n\n"
            f"Columns: {req.headers}\n\n"
            f"Data:\n{json.dumps(req.all_rows, indent=2)}\n\n"
            "Understand this data and write it out as structured requirements with acceptance criteria, "
            "ready to be fed into a test case generation tool. "
            "Group related rows under their requirement. Preserve all original text — do not paraphrase or omit anything. "
            "Return JSON: {\"formatted_text\": \"<your output>\", \"story_count\": <N>, \"ac_count\": <N>}"
        )
        try:
            llm = LLMClient(model=model, api_key=api_key, base_url=base_url, temperature=0.0, max_tokens=8192)
            result = llm.generate_json(system_prompt, user_prompt)
            formatted = result.get("formatted_text", "").strip()
            if formatted:
                return {
                    "formatted_text": formatted,
                    "story_count": result.get("story_count"),
                    "ac_count": result.get("ac_count"),
                    "use_sheet": True,
                    "group_col": None, "title_col": None, "ac_col": None, "ac_cols": [],
                    "reasoning": "LLM-formatted full text",
                }
        except Exception:
            pass  # fall through to column-detection mode

    # --- Column detection mode (sample rows only) ---
    system_prompt = (
        "You are a data analyst. Given Excel column headers and sample rows, "
        "identify the role of each column for test case generation. "
        "Return JSON only — no explanation."
    )
    user_prompt = (
        f"Column headers: {req.headers}\n\n"
        f"Sample rows (up to 5):\n{json.dumps(req.sample_rows[:5], indent=2)}\n\n"
        "Identify:\n"
        "- use_sheet: true if this sheet contains test-relevant data (requirements, user stories, acceptance criteria, validation rules, scenarios). false if it is a summary, config, index, or metadata sheet.\n"
        "- group_col: the column whose values REPEAT across rows, grouping related rows under one requirement (e.g. Screen, Module, Feature, Requirement ID). null if no such column.\n"
        "- title_col: the column that best describes each row (field name, element, scenario title, validation name). null if unclear.\n"
        "- ac_col: the primary column containing acceptance criteria / expected behavior / validation rules. null if no such column.\n"
        "- ac_cols: list of columns that together form the full acceptance criterion (e.g. [\"Given\", \"When\", \"Then\"] for GWT format, or just [\"ac_col\"] for single-column). Always a list, never null.\n\n"
        "If a column doesn't exist or is unclear, return null for that field.\n"
        "Return: {\"use_sheet\": true, \"group_col\": \"...\", \"title_col\": \"...\", \"ac_col\": \"...\", \"ac_cols\": [\"...\"], \"reasoning\": \"...\"}"
    )

    try:
        llm = LLMClient(model=model, api_key=api_key, base_url=base_url, temperature=0.0, max_tokens=512)
        result = llm.generate_json(system_prompt, user_prompt)
        ac_col = result.get("ac_col")
        ac_cols = result.get("ac_cols")
        if not ac_cols:
            ac_cols = [ac_col] if ac_col else []
        return {
            "use_sheet": result.get("use_sheet", True),
            "group_col": result.get("group_col"),
            "title_col": result.get("title_col"),
            "ac_col": ac_col,
            "ac_cols": ac_cols,
            "formatted_text": None,
            "reasoning": result.get("reasoning", ""),
        }
    except Exception as exc:
        return {"use_sheet": True, "group_col": None, "title_col": None, "ac_col": None, "ac_cols": [], "formatted_text": None, "reasoning": str(exc)}


def _normalize_layers(layers: List[str]) -> List[str]:
    """Normalize legacy layer names to new names.
    Handles frontend sending 'ETL Integration' or 'E2E' during transition."""
    _MAP = {"ETL Integration": "ETL", "E2E": "API"}
    seen = []
    for layer in layers:
        normalized = _MAP.get(layer, layer)
        if normalized not in seen:
            seen.append(normalized)
    return seen


def _build_effective_test_types(req: GenerateRequest) -> List[str]:
    """Combine test_types and nf_subtypes into a single list for A4/A5.
    A4's NF sweep checks if 'Security'/'Performance'/'Compatibility' are in selected_test_types.
    Also handles legacy flat test_types format (e.g. ['Functional', 'Smoke', 'Security']).
    """
    combined = list(req.test_types)
    # If 'Non-Functional' is selected, add the nf_subtypes so A4 generates NF blueprints
    if "Non-Functional" in combined:
        for sub in req.nf_subtypes:
            if sub not in combined:
                combined.append(sub)

    # Legacy flat format: frontend may still send old-style types like 'Smoke', 'Sanity',
    # 'Regression', 'Accessibility', 'Compatibility'. Keep them passthrough so A4 handles them.
    return combined


def _normalize_model_name(name: str) -> str:
    """Normalize display-friendly model names to API model IDs."""
    _MODEL_MAP = {
        # Gemini display names → API IDs
        "gemini 2.5 flash": "gemini-2.5-flash",
        "gemini 2.5 pro": "gemini-2.5-pro",
        "gemini 2.5 flash lite": "gemini-2.5-flash-lite",
        "gemini 2.0 flash": "gemini-2.0-flash",
        "gemini 2.0 flash lite": "gemini-2.0-flash-lite",
        "gemini 1.5 pro": "gemini-1.5-pro",
        "gemini 1.5 flash": "gemini-1.5-flash",
        # OpenAI
        "gpt-4o": "gpt-4o",
        "gpt-4 turbo": "gpt-4-turbo",
        "gpt-3.5 turbo": "gpt-3.5-turbo",
    }
    key = name.strip().lower()
    return _MODEL_MAP.get(key, name.strip())


def _build_llm_config(req: GenerateRequest) -> dict:
    """Return LLM config dict.

    Priority:
      1. Frontend-provided Azure config (llm_provider=azure)
      2. Backend .env Azure config (LLM_PROVIDER=azure)
      3. Frontend-provided API key with Google Gemini
      4. Backend .env Google API key
    Raises ValueError if no LLM API key is available."""
    llm_provider = os.getenv("LLM_PROVIDER", "google").lower().replace("-", "_")

    # ── Azure AI Foundry (services.ai.azure.com) — routes by model family ──
    effective_azure_provider = (req.llm_provider or "").lower().replace("-", "_") or (llm_provider if llm_provider in ("azure", "azure_foundry") else None)
    if effective_azure_provider == "azure_foundry":
        endpoint = (req.llm_endpoint or "").strip() or os.getenv("AZURE_OPENAI_ENDPOINT", "")
        api_key = (req.llm_api_key or "").strip() or os.getenv("AZURE_OPENAI_API_KEY", "")
        model = _normalize_model_name(
            (req.llm_model or "").strip() or os.getenv("AZURE_OPENAI_MODEL", "gpt-4o")
        )

        if not endpoint or not api_key:
            raise ValueError(
                "Azure AI Foundry config incomplete. Provide endpoint and API key "
                "via the Integrations page or set AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_API_KEY in .env."
            )

        base = endpoint.split("?")[0].rstrip("/")
        for suffix in (
            "/anthropic/v1/messages",
            "/models/chat/completions",
            "/openai/responses",
            "/openai/v1/chat/completions",
            "/openai/v1",
            "/openai/deployments",
        ):
            if base.endswith(suffix):
                base = base[: -len(suffix)].rstrip("/")

        print(f"[CaseGeni] Using Azure AI Foundry: base={base}, model={model}")
        return {
            "provider": "azure_foundry",
            "model": model,
            "api_key": api_key,
            "base_url": base,
            "temperature": req.llm_temperature if req.llm_temperature is not None else 1.0,
            "max_tokens": 16384,
            "use_json_format": True,
        }

    # ── Azure OpenAI (openai.azure.com/openai/v1/) — OpenAI-compatible ──
    if effective_azure_provider == "azure":
        endpoint = (req.llm_endpoint or "").strip() or os.getenv("AZURE_OPENAI_ENDPOINT", "")
        api_key = (req.llm_api_key or "").strip() or os.getenv("AZURE_OPENAI_API_KEY", "")
        model = _normalize_model_name(
            (req.llm_model or "").strip() or os.getenv("AZURE_OPENAI_MODEL", "gpt-4o")
        )
        deployment = model

        if not endpoint or not api_key:
            raise ValueError(
                "Azure config incomplete. Provide endpoint and API key "
                "via the Integrations page or set AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_API_KEY in .env."
            )

        is_serverless = "/openai/v1" in endpoint
        base = endpoint.rstrip("/")
        for suffix in ("/chat/completions", "/models"):
            if base.endswith(suffix):
                base = base[: -len(suffix)]

        if is_serverless:
            base_url = base
            auth_header = "Authorization"
            auth_value = f"Bearer {api_key}"
            token_key = "max_tokens"
        else:
            base_url = f"{base}/openai/deployments/{deployment}"
            auth_header = "api-key"
            auth_value = api_key
            token_key = "max_tokens"

        print(f"[CaseGeni] Using Azure OpenAI: endpoint={base_url}, model={model}, serverless={is_serverless}")
        return {
            "provider": "azure",
            "model": model,
            "api_key": api_key,
            "base_url": base_url,
            "deployment": deployment,
            "is_serverless": is_serverless,
            "auth_header": auth_header,
            "auth_value": auth_value,
            "token_key": token_key,
            "temperature": req.llm_temperature if req.llm_temperature is not None else 1.0,
            "max_tokens": 16384,
            "use_json_format": True,
        }

    # ── OpenAI (api.openai.com) ──
    if req.llm_provider == "openai":
        api_key = (req.llm_api_key or "").strip() or os.getenv("OPENAI_API_KEY", "")
        if not api_key:
            raise ValueError(
                "OpenAI API key not configured. Please add an API key in the "
                "Integrations page (OpenAI provider) or set OPENAI_API_KEY in agents/.env."
            )
        model = _normalize_model_name((req.llm_model or "").strip() or "gpt-4o")
        model_lower = model.lower()
        is_reasoning = any(x in model_lower for x in ("o1", "o3", "o4-mini", "o1-mini", "o3-mini"))
        uses_completion_tokens = is_reasoning or "gpt-5." in model_lower
        token_key = "max_completion_tokens" if uses_completion_tokens else "max_tokens"
        temperature = req.llm_temperature if req.llm_temperature is not None else 1.0
        print(f"[CaseGeni] Using OpenAI: model={model}, token_key={token_key}")
        return {
            "provider": "openai",
            "model": model,
            "api_key": api_key,
            "base_url": "https://api.openai.com/v1",
            "temperature": temperature,
            "max_tokens": 16384,
            "token_key": token_key,
            "use_json_format": True,
            "auth_header": "Authorization",
            "auth_value": f"Bearer {api_key}",
        }

    # ── Anthropic Claude (api.anthropic.com) ──
    if req.llm_provider in ("claude", "anthropic"):
        api_key = (req.llm_api_key or "").strip() or os.getenv("ANTHROPIC_API_KEY", "") or os.getenv("CLAUDE_API_KEY", "")
        if not api_key:
            raise ValueError(
                "Anthropic API key not configured. Please add an API key in the "
                "Integrations page (Claude provider) or set ANTHROPIC_API_KEY in agents/.env."
            )
        model = (req.llm_model or "").strip() or "claude-sonnet-4-20250514"
        temperature = req.llm_temperature if req.llm_temperature is not None else 1.0
        print(f"[CaseGeni] Using Anthropic Claude: model={model}")
        return {
            "provider": "claude",
            "model": model,
            "api_key": api_key,
            "base_url": "https://api.anthropic.com/v1",
            "temperature": temperature,
            "max_tokens": 16384,
            "use_json_format": True,
        }

    # ── Google Gemini — from frontend or .env ──
    api_key = (req.llm_api_key or "").strip() or os.getenv("GOOGLE_API_KEY", "")
    if not api_key:
        raise ValueError(
            "No LLM API key configured. Please add an API key in the "
            "Integrations page or set the GOOGLE_API_KEY environment variable."
        )

    model = _normalize_model_name(
        (req.llm_model or "").strip() or os.getenv("GOOGLE_MODEL", "gemini-2.5-flash")
    )
    temperature = req.llm_temperature if req.llm_temperature is not None else 1.0

    return {
        "provider": "google",
        "model": model,
        "api_key": api_key,
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
        "temperature": temperature,
        "max_tokens": 16384,
        "use_json_format": True,
    }


_GEMINI_FALLBACK_CHAIN: dict[str, str] = {
    "gemini-2.5-pro":        "gemini-2.5-flash",
    "gemini-2.5-flash":      "gemini-2.0-flash",
    "gemini-2.0-flash":      "gemini-1.5-flash",
    "gemini-2.5-flash-lite": "gemini-2.0-flash",
}


def _build_fallback_llm_config(llm_config: dict) -> dict | None:
    """Return a config with the next model in the fallback chain, or None.

    Only applies to Google Gemini — Azure/OpenAI configs return None because
    fallback models require different credentials/endpoints.
    """
    if llm_config.get("provider") != "google":
        return None
    fallback_model = _GEMINI_FALLBACK_CHAIN.get(llm_config.get("model", ""))
    if not fallback_model:
        return None
    print(f"[CaseGeni] Model fallback: {llm_config['model']} → {fallback_model}")
    return {**llm_config, "model": fallback_model}


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event)}\n\n"


# ── PII scrubber ───────────────────────────────────────────────────

def _scrub_pii(text: str) -> str:
    """Replace emails and inline passwords in requirements text before LLM submission.

    Prevents Azure Foundry content-filter false positives triggered by credential-like
    strings embedded in user requirements (e.g. sample data, example payloads).
    """
    import re
    # Email addresses → <email>
    text = re.sub(
        r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}",
        "<email>",
        text,
    )
    # Inline password values — key=value and key: value forms (quoted or unquoted)
    # Matches: password="abc123", password: 'abc', pwd=Abc123!, passwd: secret
    text = re.sub(
        r'(?i)(password|passwd|pwd|pass|secret|api[_\-]?key|token)\s*[:=]\s*["\']?[^\s"\'<>,;]{3,}["\']?',
        r"\1=<redacted>",
        text,
    )
    return text


# ── Staged pipeline runner ─────────────────────────────────────────

def _run_staged(req: GenerateRequest, q: "queue.Queue[str]",
                cancel_event: threading.Event, output_dir: str) -> None:
    """Run the 10-agent pipeline stage-by-stage, pushing SSE events to q."""
    try:
        execution_mode = "online"  # always online — offline mode removed
        reviewer_mode  = "online"
        llm_config     = _build_llm_config(req)

        # Scrub emails and inline credentials before any agent sees the text
        req.text = _scrub_pii(req.text)

        # Keep the base CR text clean for requirement/scenario extraction stages.
        base_text = req.text

        # Optional enriched analysis context from Impact Analyzer.
        # Keep backward compatibility by appending to text as additional context.
        effective_text = base_text
        if isinstance(req.analysis_context, dict) and req.analysis_context:
            try:
                context_blob = json.dumps(req.analysis_context, ensure_ascii=False)
                # Keep prompt size bounded for downstream LLM stages.
                if len(context_blob) > 16000:
                    context_blob = context_blob[:16000]
                effective_text = (
                    f"{base_text}\n\n"
                    "## Impact Analyzer Context\n"
                    "Use this as source-of-truth context to avoid duplicate tests and target uncovered scenarios.\n"
                    "Before returning final tests, perform intent-level duplicate analysis: preserve one best test for duplicate intent, or merge overlapping tests into one stronger case.\n"
                    "Prioritize CR-explicit scenarios first in output ordering.\n"
                    "Do not turn policy/configuration constraints (allowed layers, exclusions, generation controls) into test cases.\n"
                    f"{context_blob}"
                )
            except Exception:
                effective_text = base_text

        # Normalize layers: handle legacy 'ETL Integration' and 'E2E' from older frontends
        req.layers = _normalize_layers(req.layers)

        # Build effective test types: combines test_types + nf_subtypes for A4/A5
        effective_test_types = _build_effective_test_types(req)

        print(f"[CaseGeni] Received config - llm_provider: {llm_config.get('provider', 'N/A')}, "
              f"llm_model: {llm_config.get('model', 'N/A')}, layers: {req.layers}, "
              f"test_types: {req.test_types}, nf_subtypes: {req.nf_subtypes}, "
              f"execution_tags: {req.execution_tags}, max_per_ac: {req.max_per_ac}")
        
        embedding_status = "✓ present" if req.embedding_integration else "✗ MISSING"
        print(f"[CaseGeni] KB config: enabled={req.kb_enabled}, project_ids={list(req.kb_project_ids or ['global'])}, embedding_integration={embedding_status}")

        stages = [
            ("Classifying project state…",                  10),
            ("Detecting domain & application…",             20),
            ("Parsing requirements & acceptance criteria…", 30),
            ("Deriving test scenarios…",                    42),
            ("Generating test cases…",                      58),
            ("Prioritising test cases…",                    67),
            ("Optimising test suite…",                      73),
            ("Building traceability matrix…",               82),
            ("Reviewing quality…",                          91),
            ("Building dashboard…",                         97),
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

        base_dir = _ROOT

        # A0
        a0 = A0Orchestrator()
        state = a0.execute(base_text, output_dir, execution_mode, reviewer_mode,
                           req.layers, effective_test_types, llm_config, req.max_test_count)
        emit(*stages[0])
        if check_cancel(): return

        # A1 — returns Greenfield/Brownfield (new terminology)
        a1 = A1ProjectState()
        state.update(a1.execute(base_text))
        emit(*stages[1])
        if check_cancel(): return

        # A2 — pass project_state into domain_context so A4 can access it
        a2 = A2DomainApp(base_dir)
        domain_analysis = a2.execute(
            base_text, state["project_state"], state["state_driven_focus"],
            sector_hint=req.sector_hint or "",
            llm_config=llm_config)
        state["domain_analysis"] = {
            **domain_analysis,
            "project_state": state["project_state"],  # A4 new code reads this
        }
        emit(*stages[2])
        if check_cancel(): return

        # A3
        a3 = A3Requirements(base_dir)
        req_result = a3.execute(base_text)
        state.update(req_result)
        emit(*stages[3])
        if check_cancel(): return

        # A4 — now supports online LLM mode; pass execution_mode and llm_config
        _a4_last_pct = [42]

        def _a4_progress(current: int, total: int, detail: str = "") -> None:
            if cancel_event.is_set() or total == 0:
                return
            new_pct = 42 + round(15 * current / total)
            if new_pct > _a4_last_pct[0] or current == total:
                _a4_last_pct[0] = new_pct
                q.put(_sse({
                    "event": "progress",
                    "stage": "Deriving test scenarios…",
                    "percent": min(new_pct, 57),
                    "detail": detail or f"Deriving scenarios {current} of {total}",
                }))

        a4 = A4ScenarioDerivation(base_dir)
        try:
            scn = a4.execute(
                req_result["requirements"],
                state["domain_analysis"],
                req.layers,
                effective_test_types,
                execution_mode=execution_mode,
                llm_config=llm_config,
                progress_callback=_a4_progress,
            )
        except (RuntimeError, ValueError) as a4_exc:
            # Primary model failed — try fallback model before raising.
            fallback_llm = _build_fallback_llm_config(llm_config)
            if fallback_llm:
                print(f"[CaseGeni] A4 primary LLM failed, retrying with fallback model {fallback_llm['model']}...")
                _a4_last_pct[0] = 42  # reset for fallback run
                try:
                    scn = a4.execute(
                        req_result["requirements"],
                        state["domain_analysis"],
                        req.layers,
                        effective_test_types,
                        execution_mode=execution_mode,
                        llm_config=fallback_llm,
                        progress_callback=_a4_progress,
                    )
                except (RuntimeError, ValueError) as fallback_exc:
                    raise RuntimeError(
                        f"LLM failed for scenario derivation (A4). "
                        f"Primary: {a4_exc} | Fallback: {fallback_exc}"
                    ) from fallback_exc
            else:
                raise RuntimeError(
                    f"LLM failed for scenario derivation (A4): {a4_exc}"
                ) from a4_exc
        state.update(scn)
        emit(*stages[4])
        if check_cancel(): return

        # Guard: if A4 produced no blueprints, fail early with a clear error
        total_blueprints = len(scn.get("scenario_blueprints", []))
        if total_blueprints == 0:
            raise RuntimeError(
                f"No scenario blueprints were derived from the input (model={llm_config.get('model', 'unknown')}). "
                f"The LLM may have failed to parse the requirements. "
                f"Try a different model or check that the input contains valid user stories/acceptance criteria."
            )
        _a5_last_pct = [58]

        def _a5_progress(current: int, total: int, detail: str = "") -> None:
            if cancel_event.is_set() or total == 0:
                return
            new_pct = 58 + round(7 * current / total)
            if new_pct > _a5_last_pct[0] or current == total:
                _a5_last_pct[0] = new_pct
                q.put(_sse({
                    "event": "progress",
                    "stage": "Generating test cases…",
                    "percent": min(new_pct, 65),
                    "detail": detail or f"Generating test case {current} of {total}",
                }))

        # ─── KB Context Retrieval (before A5) ────────────────────────────────
        kb_context = ""
        # Merge connector IDs from the explicit field and from any legacy
        # "connector::<uuid>" entries inside kb_project_ids. Pass them through
        # the same prefix convention the client already understands so Step 3
        # of retrieve_knowledge_context (Azure AI Search) actually runs.
        merged_project_ids = list(req.kb_project_ids or [])
        for cid in (req.kb_connector_ids or []):
            tagged = cid if cid.startswith("connector::") else f"connector::{cid}"
            if tagged not in merged_project_ids:
                merged_project_ids.append(tagged)

        print(
            f"[CaseGeni] KB config: enabled={req.kb_enabled}, project_ids={merged_project_ids}, "
            f"connector_ids={req.kb_connector_ids or []}, required_kb_connector={req.required_kb_connector}"
        )

        if req.kb_enabled and merged_project_ids:
            try:
                from src.rag.knowledge_client import retrieve_knowledge_context
                domain = state.get("domain_analysis", {}).get("primary_domain", "")
                test_types = effective_test_types
                kb_context = retrieve_knowledge_context(
                    domain=domain,
                    test_types=test_types,
                    project_ids=merged_project_ids,
                    query=effective_text[:500],  # Use first 500 chars as query
                    enabled=req.kb_enabled,
                    embedding_integration=req.embedding_integration,
                )
                if kb_context:
                    print(
                        f"[CaseGeni] KB context retrieved: {len(kb_context)} chars "
                        f"from {len(merged_project_ids)} sources "
                        f"(connectors={len(req.kb_connector_ids or [])})"
                    )
                else:
                    print(f"[CaseGeni] KB retrieval returned empty context from {len(merged_project_ids)} sources")
            except Exception as kb_err:
                print(f"[CaseGeni] KB context retrieval failed: {kb_err}")
                kb_context = ""
        else:
            print(
                f"[CaseGeni] KB context retrieval skipped: enabled={req.kb_enabled}, "
                f"has_ids={bool(merged_project_ids)}"
            )

        a5 = A5TestGeneration(base_dir)
        try:
            gen = a5.execute(
                scn["scenario_blueprints"], effective_text, execution_mode, llm_config,
                selected_exec_tags=req.execution_tags or [],
                selected_test_types=effective_test_types,
                progress_callback=_a5_progress if total_blueprints > 0 else None,
                kb_context=kb_context,
                required_kb_connector=req.required_kb_connector,
                kb_connector_ids=list(req.kb_connector_ids or []),
                kb_region=req.kb_region,
            )
        except (RuntimeError, ValueError) as a5_exc:
            # Primary model failed — try fallback model before raising.
            fallback_llm = _build_fallback_llm_config(llm_config)
            if fallback_llm:
                print(f"[CaseGeni] A5 primary LLM failed, retrying with fallback model {fallback_llm['model']}...")
                try:
                    gen = a5.execute(
                        scn["scenario_blueprints"], effective_text, execution_mode, fallback_llm,
                        selected_exec_tags=req.execution_tags or [],
                        selected_test_types=effective_test_types,
                        progress_callback=_a5_progress if total_blueprints > 0 else None,
                        kb_context=kb_context,
                        required_kb_connector=req.required_kb_connector,
                        kb_connector_ids=list(req.kb_connector_ids or []),
                        kb_region=req.kb_region,
                    )
                except (RuntimeError, ValueError) as fallback_exc:
                    raise RuntimeError(
                        f"LLM failed for test generation (A5). "
                        f"Primary: {a5_exc} | Fallback: {fallback_exc}"
                    ) from fallback_exc
            else:
                raise RuntimeError(
                    f"LLM failed for test generation (A5): {a5_exc}"
                ) from a5_exc
        gen["test_cases"] = apply_schema_guardrail_bulk(gen["test_cases"])

        # Apply selected execution_tags to every test case as a baseline —
        # the LLM may not set these; the guardrail adds a 'Regression' default,
        # but we honour what the user actually selected.
        _selected_tags = set(req.execution_tags or ["Regression"])
        for tc in gen["test_cases"]:
            existing_tags = set(tc.get("execution_tags") or [])
            # Keep LLM-assigned tags that are in the valid set, plus always
            # ensure at least one selected tag is present.
            merged = existing_tags | (_selected_tags if not existing_tags else set())
            tc["execution_tags"] = sorted(merged)

        state["llm_meta"] = gen.get("llm_meta", {})
        tc_count = len(gen["test_cases"])
        if tc_count == 0:
            llm_meta = gen.get("llm_meta", {})
            source = llm_meta.get("generator_source", "unknown")
            model = llm_meta.get("model", llm_config.get("model", "unknown"))
            raise RuntimeError(
                f"No test cases were generated (source={source}, model={model}). "
                f"The LLM may have returned an unparseable response or the input "
                f"produced no scenario blueprints. Try a different model or simplify your input."
            )
        emit(stages[5][0], stages[5][1], detail=f"{tc_count} test cases generated")
        if check_cancel(): return

        # Lite mode: skip A6-A10 entirely — return A5 test cases directly.
        # Used by Payments Rail which only consumes test_cases[] and never
        # surfaces prioritization, traceability, review, or dashboard data.
        if req.lite_mode:
            print(f"[CaseGeni] lite_mode=True — skipping A6-A10, returning {tc_count} test cases directly")
            result = {
                "manifest": {
                    "project_state": state["project_state"],
                    "state_driven_focus": state["state_driven_focus"],
                    "domain_analysis": state["domain_analysis"],
                    "requirements_summary": req_result["summary"],
                    "run_config": {"lite_mode": True},
                },
                "test_cases": gen["test_cases"],
                "traceability": {"matrix": [], "summary": {}, "readable": []},
                "review_summary": {},
                "dashboard": {},
                "rag_context": kb_context or None,
            }
            if req.source_issue_keys:
                result["source_issue_keys"] = req.source_issue_keys
            q.put(_sse({"event": "complete", "result": result}))
            return

        # A6 — 8-dimension scoring model, outputs P0-P3 priorities
        a6 = A6Prioritization(base_dir)
        prior = a6.execute(gen["test_cases"], state["project_state"])
        state["test_cases_generated"] = apply_schema_guardrail_bulk(prior["test_cases"])
        emit(*stages[6])
        if check_cancel(): return

        # A7 — per-AC capping + removal tracking; outputs removed_by_ac
        a7 = A7Optimization(base_dir)
        opt = a7.execute(
            state["test_cases_generated"],
            req.max_test_count,
            req.max_per_ac,
        )
        opt["test_cases_after_optimization"] = apply_schema_guardrail_bulk(
            opt["test_cases_after_optimization"])
        state["removed_by_ac"] = opt.get("removed_by_ac", {})
        final_count = len(opt["test_cases_after_optimization"])
        emit(stages[7][0], stages[7][1], detail=f"{final_count} test cases after optimisation")
        if check_cancel(): return

        # A8 — traceability matrix; now receives removed_by_ac for enrichment
        a8 = A8Traceability(base_dir)
        trace = a8.execute(
            req_result["requirements"],
            opt["test_cases_after_optimization"],
            state.get("removed_by_ac", {}),
        )
        state.update(trace)
        emit(*stages[8])
        if check_cancel(): return

        # A9
        a9 = A9Reviewer(base_dir)
        review = a9.execute(opt["test_cases_after_optimization"], reviewer_mode,
                            llm_config, trace["traceability_summary"])
        state["test_cases"] = apply_schema_guardrail_bulk(review["reviewed_test_cases"])
        state["review_summary"] = review["review_summary"]
        emit(*stages[9])
        if check_cancel(): return

        # A10 — enhanced dashboard with optimization_impact inside dashboard dict
        a10 = A10Dashboard(base_dir)
        dashboard = a10.execute(
            test_cases_before_optimization=opt["test_cases_before_optimization"],
            test_cases_after_optimization=state["test_cases"],
            traceability_summary=trace["traceability_summary"],
            uncovered_items=trace["uncovered_items"],
            review_summary=state["review_summary"],
            optimization_summary=opt["optimization_summary"],
        )

        run_config = {
            "execution_mode": execution_mode,
            "reviewer_mode": reviewer_mode,
            "selected_layers": req.layers,
            "selected_test_types": req.test_types,
            "selected_nf_subtypes": req.nf_subtypes,
            "selected_execution_tags": req.execution_tags,
            "llm_used": bool(state.get("llm_meta", {}).get("used")),
            "max_test_count": req.max_test_count,
            "max_per_ac": req.max_per_ac,
        }

        result = {
            "manifest": {
                "project_state": state["project_state"],     # "Greenfield" or "Brownfield"
                "state_driven_focus": state["state_driven_focus"],
                "domain_analysis": state["domain_analysis"],
                "requirements_summary": req_result["summary"],
                "run_config": run_config,
            },
            "test_cases": state["test_cases"],
            "traceability": {
                "matrix":   trace["traceability_matrix"],    # includes removed_test_cases per row
                "summary":  trace["traceability_summary"],
                "readable": trace["traceability_readable"],  # includes testType, gapNotes
            },
            "review_summary": state["review_summary"],
            "dashboard": dashboard,                          # includes optimization_impact inside
            "rag_context": kb_context or None,
        }

        # Add Jira source issues for traceability (if provided)
        if req.source_issue_keys:
            result["source_issue_keys"] = req.source_issue_keys

        q.put(_sse({"event": "complete", "result": result}))

    except Exception as exc:
        import traceback
        traceback.print_exc()
        q.put(_sse({"event": "error", "detail": str(exc)}))
    finally:
        q.put(None)   # sentinel — stream is done


# ── Endpoints ──────────────────────────────────────────────────────

@router.get("/health")
def health():
    api_key_set = bool(os.getenv("GOOGLE_API_KEY", ""))
    return {
        "status": "ok",
        "provider": "google" if api_key_set else "offline",
        "google": "configured" if api_key_set else "not configured",
    }


@router.post("/generate/stream")
def generate_stream(req: GenerateRequest):
    """SSE endpoint — emits progress events then a final complete/error event."""
    task_id = str(uuid.uuid4())
    cancel_event = threading.Event()
    _active_tasks[task_id] = cancel_event

    q: queue.Queue[str | None] = queue.Queue()
    output_dir = tempfile.mkdtemp(prefix="casegeni_")

    def producer():
        _run_staged(req, q, cancel_event, output_dir)
        _active_tasks.pop(task_id, None)

    t = threading.Thread(target=producer, daemon=True)
    t.start()

    def stream():
        yield _sse({"event": "started", "task_id": task_id})
        # Heartbeat keeps the byte stream alive during long quiet phases
        # (A4/A5 LLM calls can take minutes). Without these comments, undici
        # / proxies kill the SSE connection on body-idle timeouts.
        HEARTBEAT_INTERVAL_S = 15
        MAX_IDLE_S = 30 * 60  # 30 min total inactivity → fail
        idle_s = 0
        while True:
            try:
                msg = q.get(timeout=HEARTBEAT_INTERVAL_S)
            except queue.Empty:
                idle_s += HEARTBEAT_INTERVAL_S
                if idle_s >= MAX_IDLE_S:
                    yield _sse({"event": "error", "detail": "Pipeline timed out"})
                    break
                # SSE comment line — browsers ignore it, but it keeps the
                # TCP stream alive so intermediaries don't time out.
                yield f": heartbeat {idle_s}s\n\n"
                continue
            idle_s = 0
            if msg is None:
                break
            yield msg

    return StreamingResponse(stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache",
                                      "X-Accel-Buffering": "no"})


@router.post("/generate/cancel")
def cancel_generate(task_id: str):
    event = _active_tasks.get(task_id)
    if event:
        event.set()
        return {"status": "cancelling", "task_id": task_id}
    return {"status": "not_found", "task_id": task_id}


@router.get("/config")
def get_config():
    """Return available layers, test types, execution tags, and default settings."""
    return {
        "layers": ["UI", "API", "Database", "ETL"],
        "test_types": ["Functional", "Non-Functional"],
        "nf_subtypes": ["Security", "Performance", "Compatibility"],
        "execution_tags": ["Smoke", "E2E", "Integration", "Regression", "UAT", "Parity", "Migration"],
        "execution_modes": ["online"],
        "defaults": {
            "execution_mode": "online",
            "reviewer_mode": "online",
            "max_test_count": 200,
            "max_per_ac": 10,
        },
        "google_configured": bool(os.getenv("GOOGLE_API_KEY", "")),
    }


# ═══════════════════════════════════════════════════════════════════
# Knowledge Base Integration
# ═══════════════════════════════════════════════════════════════════

@router.get("/health")
def health():
    """Quick health check — reports KB connectivity."""
    from src.rag.knowledge_client import get_knowledge_client
    
    result = {"status": "ok"}
    
    try:
        kb_client = get_knowledge_client()
        result["knowledge_base"] = "connected" if kb_client.health_check() else "unreachable"
    except Exception:
        result["knowledge_base"] = "unavailable"
    
    return result


@router.get("/kb/projects")
def list_kb_projects():
    """List available Knowledge Base projects for selection."""
    try:
        from src.rag.knowledge_client import get_knowledge_client
        import httpx
        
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


class KBProjectCreate(BaseModel):
    external_id: str
    name: str
    description: Optional[str] = None
    domain: Optional[str] = "other"


class KBBulkItem(BaseModel):
    title: str
    content: str
    content_type: str = "test_case"
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    metadata: Optional[dict] = None


class KBBulkSaveRequest(BaseModel):
    project_id: str
    agent_source: str = "casegeni"
    items: List[KBBulkItem]
    skip_duplicates: bool = True
    integration: Optional[dict] = None


@router.post("/kb/projects")
def create_kb_project(request: KBProjectCreate):
    """Create a new Knowledge Base project."""
    try:
        from src.rag.knowledge_client import get_knowledge_client
        import httpx
        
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


@router.post("/kb/items/bulk")
def bulk_save_kb_items(request: KBBulkSaveRequest):
    """Bulk save test cases to Knowledge Base."""
    try:
        from src.rag.knowledge_client import get_knowledge_client
        import httpx
        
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
        
        payload = {
                "project_id": request.project_id,
                "agent_source": request.agent_source,
                "items": items_data,
                "skip_duplicates": request.skip_duplicates,
            }
        if request.integration:
            payload["integration"] = request.integration
        response = httpx.post(
            f"{client.base_url}/api/projects/{request.project_id}/items/bulk",
            json=payload,
            timeout=300
        )
        
        if response.status_code == 404:
            return {"error": f"Project '{request.project_id}' not found"}
        
        response.raise_for_status()
        return response.json()
        
    except Exception as e:
        return {"error": str(e)}

