"""
Script Automation Engine — Perf-Xi
Implements the two-step pipeline:
  Step 1 (Agent 2): Parse journey input → full structured script logic JSON
  Step 2 (Agent 3): Approved logic + tool selection → executable script bundle
"""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import sys
import time
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT           = Path(__file__).resolve().parent
GREENFIELD_DIR = ROOT / "greenfield_workload"
WORKSPACE_DIR  = ROOT / "workspace" / "script_automation"
PROMPTS_DIR    = ROOT / "script_automation" / "agent_prompts"

# Allowed file extensions per input_kind (enforced both here and in api_server)
ALLOWED_EXTENSIONS: Dict[str, set] = {
    "webapp": {".json"},
    "api":    {".json", ".xml", ".xlsx", ".csv", ".yaml", ".yml"},
    "ui":     {".json"},
}


# ── LLM helper ───────────────────────────────────────────────────────────────

def _get_llm_client(llm_cfg: Dict[str, Any]):
    logging.info("    [engine] _get_llm_client: provider=%s  model=%s", llm_cfg.get("provider"), llm_cfg.get("model"))
    gf = str(GREENFIELD_DIR)
    if gf not in sys.path:
        sys.path.insert(0, gf)
    logging.info("    [engine] chdir → %s", GREENFIELD_DIR)
    os.chdir(str(GREENFIELD_DIR))
    logging.info("    [engine] importing LLMClient ...")
    from layer2.llm_client import LLMClient  # noqa: PLC0415  # type: ignore[import]
    logging.info("    [engine] LLMClient imported OK")
    kwargs: Dict[str, Any] = {}
    for k in ("provider", "api_key", "model", "api_version"):
        if llm_cfg.get(k):
            kwargs[k] = llm_cfg[k]
    # Pass base_url for non-Azure OpenAI-compatible providers (Ollama, GitHub Copilot, etc.)
    # For Azure the endpoint is handled inside LLMClient via AZURE_OPENAI_ENDPOINT env var.
    if llm_cfg.get("provider") != "azure_openai" and llm_cfg.get("base_url"):
        kwargs["base_url"] = llm_cfg["base_url"]
    elif llm_cfg.get("provider") == "azure_openai":
        # Pass the raw endpoint as base_url — LLMClient will detect .services.ai.azure.com
        # vs .openai.azure.com and pick the right client.
        ep = llm_cfg.get("endpoint") or llm_cfg.get("base_url", "")
        if ep:
            kwargs["base_url"] = ep
        # For Azure, deployment_name is the model identifier used in API calls
        if llm_cfg.get("deployment_name"):
            kwargs["model"] = llm_cfg["deployment_name"]
    logging.info("    [engine] LLMClient kwargs keys: %s", list(kwargs.keys()))
    return LLMClient(**kwargs)


def _strip_fence(raw: str) -> str:
    """Remove markdown code fences that LLMs sometimes wrap content in.

    Handles any language identifier: ```json, ```xml, ```javascript, ```python, etc.
    Also handles preamble text before the opening fence (e.g. "Here is the file:\n```xml").
    """
    raw = raw.strip()
    # Prefer a fenced JSON block specifically, so multi-output responses
    # (JSON + HTML) don't accidentally return the HTML block.
    json_fence = re.search(
        r"```(?:json)?\s*\n(\{.*?)\n\s*```",
        raw,
        re.DOTALL,
    )
    if json_fence:
        return json_fence.group(1).strip()
    # Fall back to the first code block of any language
    fence_match = re.search(
        r"```[a-zA-Z0-9_-]*\s*\n(.*?)\n\s*```",
        raw,
        re.DOTALL,
    )
    if fence_match:
        return fence_match.group(1).strip()
    # Fallback: strip simple leading/trailing fences if present
    raw = re.sub(r"^```[a-zA-Z0-9_-]*\s*", "", raw)
    raw = re.sub(r"\s*```\s*$", "", raw)
    return raw.strip()


def _extract_json_object(raw: str) -> str:
    """Extract the first complete top-level JSON object from an LLM response.

    Handles models that prefix with prose or append an HTML report after the JSON.
    Walk character-by-character tracking brace depth so nested objects are handled.
    """
    start = raw.find("{")
    if start == -1:
        return raw.strip()
    depth = 0
    in_string = False
    escape_next = False
    for i, ch in enumerate(raw[start:], start):
        if escape_next:
            escape_next = False
            continue
        if ch == "\\" and in_string:
            escape_next = True
            continue
        if ch == '"':
            in_string = not in_string
            continue
        if in_string:
            continue
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return raw[start : i + 1].strip()
    return raw[start:].strip()


def _convert_file_to_text(file_content: bytes, file_name: str) -> str:
    """Convert uploaded file bytes to a plain-text string the LLM can read."""
    suffix = Path(file_name).suffix.lower()
    if suffix == ".xlsx":
        try:
            import io
            import openpyxl
            wb = openpyxl.load_workbook(
                io.BytesIO(file_content), read_only=True, data_only=True
            )
            rows: List[str] = []
            for ws in wb.worksheets:
                rows.append(f"=== Sheet: {ws.title} ===")
                for row in ws.iter_rows(values_only=True):
                    rows.append(",".join(
                        str(cell) if cell is not None else "" for cell in row
                    ))
            return "\n".join(rows)
        except ImportError:
            pass  # fall through to raw utf-8 decode
    # All text-based formats (.json, .xml, .csv, .yaml, .yml)
    return file_content.decode("utf-8", errors="replace")


def _extract_api_endpoints(content_str: str) -> str:
    """Pre-parse Swagger/OpenAPI/Postman JSON to extract a manifest of all endpoints.

    Returns a human-readable summary like:
        Found 20 API operations:
        1. POST /pet/{petId}/uploadImage  (uploadFile)
        2. POST /pet  (addPet)
        ...
    Returns empty string if the format is not recognised.
    """
    try:
        data = json.loads(content_str)
    except Exception:
        return ""

    endpoints: List[str] = []

    # ── Swagger 2.0 / OpenAPI 3.x (paths object) ──────────────────────────
    paths = data.get("paths")
    if isinstance(paths, dict):
        http_methods = {"get", "post", "put", "patch", "delete", "head", "options"}
        idx = 0
        for path, methods in paths.items():
            if not isinstance(methods, dict):
                continue
            for method, detail in methods.items():
                if method.lower() not in http_methods:
                    continue
                idx += 1
                op_id = ""
                summary = ""
                if isinstance(detail, dict):
                    op_id = detail.get("operationId", "")
                    summary = detail.get("summary", "")
                label = op_id or summary or ""
                tag = f"  ({label})" if label else ""
                endpoints.append(f"  {idx}. {method.upper()} {path}{tag}")
        if endpoints:
            return (
                f"DETECTED {len(endpoints)} API OPERATIONS IN INPUT — "
                f"each one MUST become a step in the output:\n"
                + "\n".join(endpoints)
            )

    # ── Postman Collection v2.1 (item[] tree) ──────────────────────────────
    def _collect_postman(items, acc):
        for item in items:
            if "item" in item and isinstance(item["item"], list):
                _collect_postman(item["item"], acc)
            elif "request" in item:
                req = item["request"]
                method = req.get("method", "GET") if isinstance(req, dict) else "GET"
                url = req.get("url", "") if isinstance(req, dict) else str(req)
                if isinstance(url, dict):
                    url = url.get("raw", "")
                name = item.get("name", "")
                acc.append(f"  {len(acc)+1}. {method} {url}  ({name})")

    items = data.get("item")
    if isinstance(items, list):
        _collect_postman(items, endpoints)
        if endpoints:
            return (
                f"DETECTED {len(endpoints)} API REQUESTS IN INPUT — "
                f"each one MUST become a step in the output:\n"
                + "\n".join(endpoints)
            )

    return ""


def validate_file_extension(file_name: str, input_kind: str) -> None:
    """Raise ValueError if the file extension is not allowed for this input_kind."""
    suffix = Path(file_name).suffix.lower()
    allowed = ALLOWED_EXTENSIONS.get(input_kind, set())
    if allowed and suffix not in allowed:
        allowed_str = ", ".join(sorted(allowed))
        raise ValueError(
            f"File '{file_name}' is not supported for input_kind='{input_kind}'. "
            f"Accepted formats: {allowed_str}"
        )


# ── Step 1: Logic generation (Agent 2) ───────────────────────────────────────

def generate_logic(
    journey_id: str,
    input_kind: str,
    file_content: bytes,
    file_name: str,
    llm_cfg: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Agent 2 — Parse the uploaded journey file and produce the full script logic JSON.

    Returns a dict:
        journey_id     : str
        input_kind     : str
        step_count     : int
        logic          : full Agent 2 JSON (steps, correlation_points, dynamic_data, assumptions …)
        logic_json_url : relative download path for the saved JSON
    """
    logging.info("[engine] generate_logic START  journey_id=%s  input_kind=%s  file=%s", journey_id, input_kind, file_name)
    validate_file_extension(file_name, input_kind)

    logging.info("[engine] converting file to text ...")
    content_str = _convert_file_to_text(file_content, file_name)
    logging.info("[engine] file converted: %d chars  (sending first 60000 to LLM)", len(content_str))

    # Map input_kind to the appropriate Agent 2 system prompt
    prompt_map = {
        "api":    PROMPTS_DIR / "Agent2" / "Agent2_API_Script_Logic_Design.md",
        "webapp": PROMPTS_DIR / "Agent2" / "Agent2_WebApps_Script_Logic_Design.md",
        "ui":     PROMPTS_DIR / "Agent2" / "Agent2_UI_Script_Logic_Design.md",
    }
    prompt_file = prompt_map.get(input_kind, prompt_map["api"])
    logging.info("[engine] prompt file: %s  exists=%s", prompt_file, prompt_file.exists())
    system_prompt = (
        prompt_file.read_text(encoding="utf-8")
        if prompt_file.exists()
        else "You are a Senior Performance Automation Architect. Produce script logic JSON."
    )

    # Pre-parse to detect all endpoints and build an explicit manifest for the LLM
    endpoint_manifest = _extract_api_endpoints(content_str)
    if endpoint_manifest:
        logging.info("[engine] endpoint manifest:\n%s", endpoint_manifest)

    manifest_block = ""
    if endpoint_manifest:
        manifest_block = (
            "\n--- ENDPOINT MANIFEST ---\n"
            f"{endpoint_manifest}\n"
            "--- END MANIFEST ---\n\n"
            "CRITICAL: Your output MUST contain one step for EVERY operation listed above. "
            "Do NOT skip, merge, or omit any endpoint. "
            "The total number of steps MUST equal the number of operations detected.\n\n"
        )

    user_prompt = (
        f"Journey ID: {journey_id}\n"
        f"Input Kind: {input_kind}\n"
        f"Input File: {file_name}\n\n"
        "--- INPUT CONTENT START ---\n"
        f"{content_str[:60000]}\n"
        "--- INPUT CONTENT END ---\n\n"
        f"{manifest_block}"
        "Process the above input exactly as specified in your instructions.\n"
        "Return ONLY the valid JSON object — no markdown fences, no commentary outside the JSON.\n"
    )

    client = _get_llm_client(llm_cfg)
    logging.info("[engine] >>> LLM call START  provider=%s  model=%s  max_tokens=16000", llm_cfg.get("provider"), llm_cfg.get("model"))
    t0 = time.time()
    raw = client.call(system_prompt, user_prompt, max_tokens=50000)
    elapsed = time.time() - t0
    logging.info("[engine] <<< LLM call DONE  elapsed=%.1fs  raw_len=%d chars", elapsed, len(raw))
    logging.info("[engine] raw response (first 500 chars): %r", raw[:500])

    logging.info("[engine] parsing JSON response ...")
    stripped = _strip_fence(raw)
    logging.info("[engine] after strip_fence (first 200 chars): %r", stripped[:200])
    if not stripped:
        raise ValueError(
            f"LLM returned an empty response (raw={raw!r}). "
            "Check that the API key, model name, and provider are correctly configured."
        )
    # If strip_fence returned something that doesn't start with '{' (e.g. an HTML
    # block from a multi-output Claude response), fall back to brace-scanning.
    if not stripped.lstrip().startswith("{"):
        logging.info("[engine] strip_fence result is not JSON — falling back to brace-scan extractor")
        stripped = _extract_json_object(raw)
        logging.info("[engine] brace-scan result (first 200 chars): %r", stripped[:200])
    try:
        logic: Dict[str, Any] = json.loads(stripped, strict=False)
    except json.JSONDecodeError as exc:
        logging.warning("[engine] json.loads failed (%s) — attempting json_repair fallback", exc)
        try:
            from json_repair import repair_json  # type: ignore[import]
            repaired = repair_json(stripped, return_objects=True)
            if not isinstance(repaired, dict):
                raise ValueError(f"json_repair did not return a dict (got {type(repaired).__name__})")
            logic = repaired
            logging.info("[engine] json_repair succeeded  top-level keys: %s", list(logic.keys()))
        except Exception as repair_exc:
            logging.error("[engine] json_repair also failed: %s", repair_exc)
            raise ValueError(
                f"LLM returned malformed JSON that could not be repaired. "
                f"Original error: {exc}. "
                f"Raw response (first 500 chars): {raw[:500]!r}"
            ) from exc
    logging.info("[engine] JSON parsed OK  top-level keys: %s", list(logic.keys()))

    # Inject metadata the frontend needs
    logic.setdefault("journey_id", journey_id)
    logic.setdefault("input_kind", input_kind)

    # Persist to workspace so Agent 3 (and the download endpoint) can access it
    ws = WORKSPACE_DIR / journey_id
    ws.mkdir(parents=True, exist_ok=True)
    logic_path = ws / f"{journey_id}_script_logic.json"
    logic_path.write_text(json.dumps(logic, indent=2), encoding="utf-8")

    # Determine step count — handle both 'steps' (API/webapp) and 'ui_steps' (UI)
    steps: List[Any] = logic.get("steps") or logic.get("ui_steps") or []
    step_count: int = logic.get("step_count", len(steps))

    logging.info("[engine] generate_logic DONE  journey_id=%s  step_count=%d  saved to %s", journey_id, step_count, logic_path)
    return {
        "journey_id":     journey_id,
        "input_kind":     input_kind,
        "step_count":     step_count,
        "logic":          logic,
        "logic_json_url": f"/script-automation/download/{journey_id}/logic",
    }


# ── Step 2: Script bundle generation (Agent 3) ────────────────────────────────

def _get_file_manifest(
    client: Any,
    system_prompt: str,
    tool: str,
    input_kind: str,
    script_type: str,
    journey_name: str,
    project_name: str,
    base_url: str,
    logic_summary: str,
) -> List[Dict[str, str]]:
    """
    Small planning call: ask the LLM for just the list of files to generate
    (no content). Returns [{"filename": "...", "description": "..."}].
    """
    user_prompt = (
        f"Tool: {tool.upper()}\n"
        f"Script Type: {script_type}\n"
        f"Journey: {journey_name}\n"
        f"Project: {project_name}\n"
        f"Base URL: {base_url}\n\n"
        "Script Logic Summary:\n"
        f"{logic_summary}\n\n"
        f"List all files that should be generated for a complete {tool.upper()} "
        "performance test bundle. Do NOT include any file content.\n\n"
        "Return ONLY a JSON array (no markdown, no extra text):\n"
        '[{"filename": "<name.ext>", "description": "<one line>"}]'
    )
    logging.info("[engine] >>> manifest call START")
    t0 = time.time()
    raw = client.call(system_prompt, user_prompt, max_tokens=512)
    logging.info("[engine] <<< manifest call DONE  elapsed=%.1fs", time.time() - t0)
    stripped = _strip_fence(raw)
    try:
        manifest: List[Dict[str, str]] = json.loads(stripped, strict=False)
        logging.info("[engine] manifest: %s", [f["filename"] for f in manifest])
        return manifest
    except Exception as e:
        logging.warning("[engine] manifest parse failed (%s) — using fallback", e)
        return _default_manifest(tool, journey_name)


def _default_manifest(tool: str, journey_name: str) -> List[Dict[str, str]]:
    """Fallback manifest when the planning call fails."""
    safe = re.sub(r"[^\w\-]", "_", journey_name)[:40]
    tool_lower = tool.lower()
    if tool_lower == "jmeter":
        return [
            {"filename": f"{safe}.jmx",         "description": "JMeter test plan"},
            {"filename": "test_data.csv",        "description": "Parameterization data"},
            {"filename": "jmeter.properties",    "description": "JMeter configuration"},
        ]
    if tool_lower in ("k6", "k6-script"):
        return [
            {"filename": f"{safe}.js",           "description": "k6 test script"},
            {"filename": "test_data.csv",        "description": "Parameterization data"},
        ]
    if tool_lower == "gatling":
        return [
            {"filename": f"{safe}Simulation.scala", "description": "Gatling simulation"},
            {"filename": "test_data.csv",           "description": "Parameterization data"},
        ]
    if tool_lower == "locust":
        return [
            {"filename": "locustfile.py",        "description": "Locust test script"},
            {"filename": "test_data.csv",        "description": "Parameterization data"},
        ]
    return [
        {"filename": f"{safe}_script.txt",       "description": f"{tool} test script"},
        {"filename": "test_data.csv",            "description": "Parameterization data"},
    ]


def _generate_single_file(
    client: Any,
    system_prompt: str,
    tool: str,
    script_type: str,
    filename: str,
    description: str,
    journey_name: str,
    project_name: str,
    base_url: str,
    logic_summary: str,
) -> str:
    """
    Dedicated call to generate raw content for ONE file. Returns plain text —
    no JSON wrapping, so there is no JSON parsing overhead or escape issues.
    """
    user_prompt = (
        f"Tool: {tool.upper()}\n"
        f"Script Type: {script_type}\n"
        f"Journey: {journey_name}\n"
        f"Project: {project_name}\n"
        f"Base URL: {base_url}\n\n"
        "Script Logic:\n"
        f"{logic_summary}\n\n"
        f"Generate ONLY the content for the file: {filename}\n"
        f"File purpose: {description}\n\n"
        "Rules:\n"
        "- Output raw file content only — no markdown code fences, no commentary\n"
        "- First character of your response must be the first character of the file\n"
        "- Use parameterised base URL (never hardcode the hostname)\n"
        "- Each step in the logic becomes exactly one transaction/sampler/request\n"
        "- Include correlations, assertions, and data parameterisation where applicable\n"
    )
    logging.info("[engine] >>> file call START  filename=%s  logic_chars=%d", filename, len(logic_summary))
    t0 = time.time()
    raw = client.call(system_prompt, user_prompt, max_tokens=50000)
    elapsed = time.time() - t0
    logging.info("[engine] <<< file call DONE  filename=%s  elapsed=%.1fs  raw_len=%d", filename, elapsed, len(raw))

    # Debug: dump raw LLM output so we can diagnose empty-file issues
    logging.info("[engine] raw output for %s (first 300 chars): %r", filename, raw[:300] if raw else "<EMPTY>")

    if not raw or not raw.strip():
        logging.error("[engine] LLM returned EMPTY content for file=%s — check model, token limits, or content filters", filename)
        raise ValueError(
            f"LLM returned empty content for '{filename}'. "
            "This usually means the logic JSON was too large for the model's context, "
            "the output was content-filtered, or max_tokens was too low. "
            "Try a different model or reduce the number of steps."
        )
    # Strip any accidental code fences the model adds despite instructions
    stripped = _strip_fence(raw)
    logging.info("[engine] after strip_fence for %s: len=%d (first 200 chars): %r", filename, len(stripped), stripped[:200] if stripped else "<EMPTY>")

    if not stripped:
        logging.error("[engine] _strip_fence reduced content to EMPTY for file=%s — raw_len=%d. Writing raw content instead.", filename, len(raw))
        # Fallback: write raw content rather than an empty file
        stripped = raw.strip()

    return stripped


def generate_bundle(
    journey_id: str,
    tool: str,
    llm_cfg: Dict[str, Any],
    approved_logic: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Agent 3 — Generate tool-specific scripts from the approved script logic.

    Uses one LLM call per file (raw content, no JSON wrapping) to avoid
    token-limit truncation when generating large files such as JMX XML.
    """
    ws = WORKSPACE_DIR / journey_id
    logic_path = ws / f"{journey_id}_script_logic.json"

    if approved_logic is not None:
        ws.mkdir(parents=True, exist_ok=True)
        logic_path.write_text(json.dumps(approved_logic, indent=2), encoding="utf-8")
    elif not logic_path.exists():
        raise FileNotFoundError(
            f"Script logic not found for journey '{journey_id}'. "
            "Run the Logic step first and approve it before generating scripts."
        )

    logic: Dict[str, Any] = json.loads(logic_path.read_text(encoding="utf-8"))

    agent3_file = PROMPTS_DIR / "Agent3_Performance_Script_Generation.md"
    system_prompt = (
        agent3_file.read_text(encoding="utf-8")
        if agent3_file.exists()
        else "You are a Senior Performance Test Architect and multi-tool expert."
    )

    input_kind   = logic.get("input_kind", "api")
    journey_name = (
        logic.get("journey_name")
        or (logic.get("meta") or {}).get("scenario", "")
        or journey_id
    )
    project_name = (
        logic.get("project_name")
        or (logic.get("meta") or {}).get("scenario", "")
        or journey_id
    )
    base_url     = logic.get("base_url", "https://example.com")
    script_type  = "Web" if input_kind in ("webapp", "ui") else "API"
    logic_summary = json.dumps(logic, separators=(",", ":"))

    logging.info("[engine] generate_bundle START  journey_id=%s  tool=%s", journey_id, tool)

    client = _get_llm_client(llm_cfg)

    # ── Step A: plan which files to generate ──────────────────────────────────
    manifest = _get_file_manifest(
        client, system_prompt, tool, input_kind, script_type,
        journey_name, project_name, base_url, logic_summary,
    )

    # ── Step B: generate each file in its own focused call ────────────────────
    script_dir = ws / f"{tool}_scripts"
    # Clean stale files from any previous run so no 0-byte leftovers persist
    if script_dir.exists():
        shutil.rmtree(str(script_dir))
    script_dir.mkdir(parents=True, exist_ok=True)

    files_meta: List[Dict[str, Any]] = []
    generated_filenames: List[str] = []

    for idx, spec in enumerate(manifest):
        fname       = spec.get("filename", f"file_{idx}.txt")
        description = spec.get("description", "")
        logging.info("[engine] generating file %d/%d: %s", idx + 1, len(manifest), fname)

        content = _generate_single_file(
            client, system_prompt, tool, script_type,
            fname, description,
            journey_name, project_name, base_url, logic_summary,
        )

        fpath = script_dir / fname
        fpath.write_text(content, encoding="utf-8")
        generated_filenames.append(fname)
        files_meta.append({
            "filename":     fname,
            "size":         fpath.stat().st_size,
            "description":  description,
            "download_url": f"/script-automation/download/{journey_id}/{tool}/{fname}",
        })

    # ── Step C: zip all generated files ───────────────────────────────────────
    zip_name = f"{journey_id}_{tool}_scripts.zip"
    zip_path = ws / zip_name
    with zipfile.ZipFile(str(zip_path), "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for fname in generated_filenames:
            src = script_dir / fname
            if src.exists():
                zf.write(str(src), fname)

    logging.info("[engine] generate_bundle DONE  files=%d  zip=%s", len(files_meta), zip_name)
    return {
        "journey_id":     journey_id,
        "project_name":   project_name,
        "round":          "R1",
        "input_kind":     input_kind,
        "tool":           tool,
        "files":          files_meta,
        "zip_url":        f"/script-automation/download/{journey_id}/{zip_name}",
        "logic_json_url": f"/script-automation/download/{journey_id}/logic",
        "generated_at":   datetime.utcnow().isoformat(),
    }


# ── Deep-merge helper ─────────────────────────────────────────────────────────

def _deep_merge(base: Dict[str, Any], patch: Dict[str, Any]) -> Dict[str, Any]:
    """Recursively merge `patch` into `base`, returning a new dict. Lists are replaced."""
    result = dict(base)
    for key, val in patch.items():
        if key in result and isinstance(result[key], dict) and isinstance(val, dict):
            result[key] = _deep_merge(result[key], val)
        else:
            result[key] = val
    return result


# ── Step 3: Fix & Regenerate (Agent 4) ───────────────────────────────────────

def fix_and_regenerate(
    journey_id: str,
    tool: str,
    error_logs: str,
    llm_cfg: Dict[str, Any],
    env_config: str = "",
    approved_logic: Optional[Dict[str, Any]] = None,
    jmx_content: str = "",
) -> Dict[str, Any]:
    """
    Agent 4 — Analyse execution error logs, identify the root cause,
    apply fixes to the script logic JSON, and regenerate the script bundle.

    Returns a dict containing:
        root_cause          : str
        root_cause_severity : "ERROR" | "WARNING" | "INFO"
        fix_applied         : List[str]
        journey_id, tool, round, generated_at, files, zip_url, logic_json_url
    """
    logging.info("[engine] fix_and_regenerate START  journey_id=%s  tool=%s", journey_id, tool)

    ws = WORKSPACE_DIR / journey_id
    logic_path = ws / f"{journey_id}_script_logic.json"

    # ── Load base logic JSON ──────────────────────────────────────────────────
    if approved_logic is not None:
        base_logic: Dict[str, Any] = dict(approved_logic)
    elif logic_path.exists():
        base_logic = json.loads(logic_path.read_text(encoding="utf-8"))
    else:
        raise FileNotFoundError(
            f"No script logic found for journey '{journey_id}'. "
            "Run the Logic step first before attempting a fix."
        )

    # ── Load existing generated script content for additional context ─────────
    script_snippet = jmx_content
    if not script_snippet:
        script_dir = ws / f"{tool}_scripts"
        if script_dir.exists():
            ext_map = {"jmeter": ".jmx", "k6": ".js", "gatling": ".scala", "locust": ".py"}
            ext = ext_map.get(tool.lower(), "")
            for f in sorted(script_dir.iterdir()):
                if not ext or f.suffix == ext:
                    try:
                        script_snippet = f.read_text(encoding="utf-8")[:8000]
                        logging.info(
                            "[engine] loaded existing script for context: %s (%d chars)",
                            f.name, len(script_snippet),
                        )
                    except Exception:
                        pass
                    break

    # ── Build Agent 4 system prompt ───────────────────────────────────────────
    agent4_system = (
        "You are a Senior Performance Engineer and JMeter Expert with deep expertise in "
        "JMeter, k6, Gatling, and Locust scripting. Your responsibilities:\n"
        "1. Analyse execution error logs from performance test tools\n"
        "2. Identify the EXACT root cause of failures\n"
        "3. Explain the issue clearly so any developer can understand it\n"
        "4. Return a JSON patch to fix the script logic\n\n"
        "You MUST return ONLY valid JSON in this exact structure (no markdown fences, no extra text):\n"
        "{\n"
        '  "root_cause": "<precise explanation of what went wrong and why>",\n'
        '  "root_cause_severity": "<ERROR|WARNING|INFO>",\n'
        '  "fix_applied": ["<specific fix description 1>", "<specific fix description 2>"],\n'
        '  "corrected_logic": {\n'
        '    "<top-level key to change>": "<new value>",\n'
        '    "steps_patch": [{ "_index": 0, "<field>": "<new value>" }]\n'
        "  }\n"
        "}\n\n"
        "Rules for corrected_logic:\n"
        "- Include ONLY the top-level keys that need to change (e.g. base_url, auth, default_headers)\n"
        "- Do NOT repeat the entire steps array; use steps_patch for individual step changes\n"
        "- Each steps_patch item MUST have '_index' (0-based integer) plus only the fields being changed\n"
        "- Preserve all steps, correlation_points, dynamic_data, and assumptions that are NOT broken\n"
        "- If only the environment config is wrong (not the script logic), corrected_logic may be {}\n"
    )

    logic_summary = json.dumps(base_logic, separators=(",", ":"))[:15000]

    script_block = (
        "\n--- EXISTING GENERATED SCRIPT (first 8000 chars, for context) ---\n"
        f"{script_snippet}\n"
        "--- END SCRIPT ---\n\n"
    ) if script_snippet else ""

    env_block = (
        "--- ENVIRONMENT CONFIGURATION ---\n"
        f"{env_config.strip()}\n"
        "--- END ENVIRONMENT CONFIGURATION ---\n\n"
    ) if env_config and env_config.strip() else ""

    agent4_user = (
        f"Journey ID: {journey_id}\n"
        f"Performance Tool: {tool.upper()}\n\n"
        "--- SCRIPT LOGIC JSON ---\n"
        f"{logic_summary}\n"
        "--- END SCRIPT LOGIC JSON ---\n"
        f"{script_block}"
        f"{env_block}"
        "--- EXECUTION ERROR LOGS ---\n"
        f"{error_logs.strip()[:8000]}\n"
        "--- END ERROR LOGS ---\n\n"
        "Analyse the error logs and script logic above. Identify the root cause, explain it "
        "clearly, and return the JSON patch that fixes the script. "
        "Return ONLY valid JSON — no markdown fences, no extra commentary."
    )

    client = _get_llm_client(llm_cfg)
    logging.info("[engine] >>> Agent 4 LLM call START  journey_id=%s  tool=%s", journey_id, tool)
    t0 = time.time()
    raw = client.call(agent4_system, agent4_user, max_tokens=8000)
    elapsed = time.time() - t0
    logging.info("[engine] <<< Agent 4 LLM call DONE  elapsed=%.1fs  raw_len=%d", elapsed, len(raw))

    # ── Parse Agent 4 response ────────────────────────────────────────────────
    stripped = _strip_fence(raw)
    if not stripped.lstrip().startswith("{"):
        stripped = _extract_json_object(raw)

    fix_analysis: Dict[str, Any] = {}
    try:
        fix_analysis = json.loads(stripped, strict=False)
    except json.JSONDecodeError as exc:
        logging.warning("[engine] Agent 4 JSON parse failed (%s), attempting repair", exc)
        try:
            from json_repair import repair_json  # type: ignore[import]
            repaired = repair_json(stripped, return_objects=True)
            if isinstance(repaired, dict):
                fix_analysis = repaired
            else:
                raise ValueError("json_repair did not return a dict")
        except Exception:
            logging.error("[engine] Agent 4 JSON repair also failed — using raw text as root_cause")
            fix_analysis = {
                "root_cause": (raw.strip()[:2000] if raw else "LLM returned an unrecognised response."),
                "root_cause_severity": "WARNING",
                "fix_applied": ["LLM analysis returned a non-JSON response — manual review required."],
                "corrected_logic": {},
            }

    root_cause: str = str(fix_analysis.get("root_cause") or "No root cause identified.")
    severity: str = str(fix_analysis.get("root_cause_severity") or "ERROR").upper()
    if severity not in ("ERROR", "WARNING", "INFO"):
        severity = "ERROR"
    fix_applied: List[str] = fix_analysis.get("fix_applied") or []
    if not isinstance(fix_applied, list):
        fix_applied = [str(fix_applied)] if fix_applied else []
    corrected_logic: Dict[str, Any] = fix_analysis.get("corrected_logic") or {}
    if not isinstance(corrected_logic, dict):
        corrected_logic = {}

    # ── Apply step-level patches ──────────────────────────────────────────────
    steps_patch: List[Dict[str, Any]] = corrected_logic.pop("steps_patch", None) or []
    fixed_logic = _deep_merge(base_logic, corrected_logic)

    if steps_patch:
        steps_key = "ui_steps" if "ui_steps" in fixed_logic else "steps"
        steps: List[Any] = list(fixed_logic.get(steps_key) or [])
        for patch_step in steps_patch:
            patch_step = dict(patch_step)
            idx = patch_step.pop("_index", None)
            if idx is not None and 0 <= int(idx) < len(steps):
                orig = steps[int(idx)] if isinstance(steps[int(idx)], dict) else {}
                steps[int(idx)] = _deep_merge(orig, patch_step)
            else:
                steps.append(patch_step)
        fixed_logic[steps_key] = steps

    logging.info(
        "[engine] fix analysis: severity=%s  fix_items=%d  patch_keys=%s",
        severity, len(fix_applied), list(corrected_logic.keys()),
    )

    # ── Persist fixed logic (overwrites the previous logic.json) ─────────────
    ws.mkdir(parents=True, exist_ok=True)
    logic_path.write_text(json.dumps(fixed_logic, indent=2), encoding="utf-8")
    logging.info("[engine] fixed logic saved: %s", logic_path)

    # ── Determine fix round number (R2, R3, …) ────────────────────────────────
    existing_fix_zips = len(list(ws.glob(f"{journey_id}_{tool}_scripts_fix*.zip")))
    fix_num = existing_fix_zips + 1
    round_label = f"R{fix_num + 1}"

    # ── Generate the corrected script bundle ──────────────────────────────────
    bundle = generate_bundle(journey_id, tool, llm_cfg, approved_logic=fixed_logic)

    # Rename the generated zip so it doesn't overwrite the original R1 bundle
    original_zip_path = ws / f"{journey_id}_{tool}_scripts.zip"
    fix_zip_name = f"{journey_id}_{tool}_scripts_fix{fix_num}.zip"
    fix_zip_path = ws / fix_zip_name
    if original_zip_path.exists():
        if fix_zip_path.exists():
            fix_zip_path.unlink()
        original_zip_path.rename(fix_zip_path)
    bundle["zip_url"] = f"/script-automation/download/{journey_id}/{fix_zip_name}"
    bundle["round"] = round_label

    return {
        "root_cause":          root_cause,
        "root_cause_severity": severity,
        "fix_applied":         fix_applied,
        "journey_id":          journey_id,
        "tool":                tool,
        "round":               round_label,
        "files":               bundle["files"],
        "zip_url":             bundle["zip_url"],
        "logic_json_url":      bundle.get("logic_json_url"),
        "generated_at":        bundle.get("generated_at", datetime.utcnow().isoformat()),
    }
