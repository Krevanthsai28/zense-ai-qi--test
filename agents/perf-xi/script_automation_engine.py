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


# Pseudo-headers and noisy browser headers to strip from HAR output
_HAR_SKIP_HEADERS = {
    ":authority", ":method", ":path", ":scheme",
    "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site",
    "sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform",
    "priority",
}


def _parse_har_to_manifest(har_content: bytes) -> str:
    """Parse a .har file and return a human-readable HAR REQUEST MANIFEST string.

    The manifest is injected into Agent 2's user prompt so the LLM can
    accurately populate request.headers and request.body_params for each step
    without guessing.

    Each entry in the manifest has the form:
        --- Entry N ---
        URL: https://app.example.com/path/to/endpoint
        Method: POST
        Headers:
          content-type: application/x-www-form-urlencoded;charset=UTF-8
          origin: https://app.example.com
          ...
        Body Params:
          csrfToken = ${C01_csrfToken}   [DYNAMIC — correlate]
          username = ${username}
          password = ${password}
          eventSource = Login-LoginScreen-LoginDV-submit_act
    """
    try:
        har = json.loads(har_content.decode("utf-8", errors="replace"))
    except Exception as exc:
        logging.warning("[engine] HAR parse failed: %s — skipping HAR manifest", exc)
        return ""

    entries = []
    try:
        entries = har["log"]["entries"]
    except (KeyError, TypeError):
        logging.warning("[engine] HAR structure unexpected — no log.entries found")
        return ""

    if not entries:
        return ""

    # Patterns that indicate a value is dynamic/session-scoped
    _DYNAMIC_NAME_RE = re.compile(
        r"(token|csrf|session|nonce|auth|ticket|key|secret|sid)", re.IGNORECASE
    )
    _DYNAMIC_VALUE_RE = re.compile(r"^[A-Za-z0-9+/=_\-]{16,}$")

    def _is_dynamic(name: str, value: str) -> bool:
        return bool(_DYNAMIC_NAME_RE.search(name)) or bool(_DYNAMIC_VALUE_RE.match(value))

    lines: List[str] = []
    for idx, entry in enumerate(entries, start=1):
        req = entry.get("request", {})
        url: str = req.get("url", "")
        method: str = req.get("method", "GET").upper()

        # Skip non-HTTP or static asset requests
        if not url.startswith("http"):
            continue

        lines.append(f"--- Entry {idx} ---")
        lines.append(f"URL: {url}")
        lines.append(f"Method: {method}")

        # ── Headers ────────────────────────────────────────────────────────
        raw_headers: List[Dict[str, str]] = req.get("headers", [])
        kept_headers = [
            h for h in raw_headers
            if h.get("name", "").lower() not in _HAR_SKIP_HEADERS
        ]
        if kept_headers:
            lines.append("Headers:")
            for h in kept_headers:
                lines.append(f"  {h.get('name', '')}: {h.get('value', '')}")
        else:
            lines.append("Headers: (none)")

        # ── Body Params ────────────────────────────────────────────────────
        post_data: Dict[str, Any] = req.get("postData", {}) or {}
        params: List[Dict[str, str]] = post_data.get("params", [])
        if not params:
            # Try to parse raw text (form-encoded)
            raw_text: str = post_data.get("text", "")
            if raw_text:
                from urllib.parse import parse_qsl, unquote_plus
                try:
                    params = [
                        {"name": k, "value": v}
                        for k, v in parse_qsl(raw_text, keep_blank_values=True)
                    ]
                except Exception:
                    pass

        if params:
            lines.append("Body Params:")
            for p in params:
                name = p.get("name", "")
                value = p.get("value", "")
                if _is_dynamic(name, value):
                    display_value = f"${{{name}}}   [DYNAMIC — correlate]"
                else:
                    display_value = value if value else "(empty)"
                lines.append(f"  {name} = {display_value}")
        elif method in ("POST", "PUT", "PATCH"):
            lines.append("Body Params: (none found in HAR — verify source recording)")

        lines.append("")  # blank line between entries

    if not lines:
        return ""

    header = (
        f"HAR SOURCE: {len(entries)} total entries recorded\n"
        "Use the entries below to populate request.headers and request.body_params for matching steps.\n"
        "Match by URL path (suffix) + HTTP method. For DYNAMIC params, use ${paramName} and add to extract[]/use[].\n\n"
    )
    return header + "\n".join(lines)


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
    har_content: Optional[bytes] = None,
    har_file_name: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Agent 2 — Parse the uploaded journey file and produce the full script logic JSON.

    For input_kind='webapp', an optional HAR file can be supplied (har_content / har_file_name).
    When present, a HAR REQUEST MANIFEST is pre-parsed and injected into the LLM user prompt so
    Agent 2 can accurately populate request.headers and request.body_params without hallucinating.

    Returns a dict:
        journey_id     : str
        input_kind     : str
        step_count     : int
        logic          : full Agent 2 JSON (steps, correlation_points, dynamic_data, assumptions …)
        logic_json_url : relative download path for the saved JSON
    """
    logging.info("[engine] generate_logic START  journey_id=%s  input_kind=%s  file=%s", journey_id, input_kind, file_name)
    validate_file_extension(file_name, input_kind)

    # ── Auto-load HAR captured via /capture-har endpoint (WebApp only) ─────
    # If the caller did not supply har_content but a captured HAR already exists
    # in the journey workspace (from a prior /capture-har call), load it silently.
    if input_kind == "webapp" and not har_content:
        auto_har = WORKSPACE_DIR / journey_id / f"{journey_id}_crawl.har"
        if auto_har.exists():
            har_content = auto_har.read_bytes()
            har_file_name = auto_har.name
            logging.info("[engine] auto-loaded workspace HAR: %s  (%d bytes)", auto_har, len(har_content))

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

    # ── HAR manifest (WebApp only) ─────────────────────────────────────────
    har_manifest_block = ""
    if input_kind == "webapp" and har_content:
        logging.info("[engine] parsing HAR file: %s  (%d bytes)", har_file_name or "<upload>", len(har_content))
        har_manifest = _parse_har_to_manifest(har_content)
        if har_manifest:
            har_manifest_block = (
                "\n--- HAR REQUEST MANIFEST ---\n"
                f"{har_manifest}\n"
                "--- END HAR REQUEST MANIFEST ---\n\n"
                "CRITICAL (WebApp): For EVERY journey step whose endpoint path and method match a HAR entry above, "
                "you MUST populate request.headers and request.body_params exactly from that HAR entry. "
                "Do NOT invent parameters that are not in the HAR. "
                "Mark DYNAMIC params (token/csrf/session names or long opaque values) as ${paramName} and add them to extract[]/use[] and correlation_points[].\n\n"
            )
            logging.info("[engine] HAR manifest injected: %d chars", len(har_manifest_block))
        else:
            logging.warning("[engine] HAR parsing produced no entries — proceeding without HAR manifest")
    elif input_kind == "webapp" and not har_content:
        logging.info("[engine] no HAR file provided for webapp — Agent 2 will note this in assumptions[]")

    user_prompt = (
        f"Journey ID: {journey_id}\n"
        f"Input Kind: {input_kind}\n"
        f"Input File: {file_name}\n\n"
        "--- INPUT CONTENT START ---\n"
        f"{content_str[:60000]}\n"
        "--- INPUT CONTENT END ---\n\n"
        f"{manifest_block}"
        f"{har_manifest_block}"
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


# ── Step 1.5: Crawl Enrichment (Agent 1.5) ───────────────────────────────────

# Common CSS locator candidates for login form fields
_LOGIN_USERNAME_SELECTORS = [
    "input[name='username']", "input[name='user']", "input[name='login']",
    "input[name='email']", "input[type='email']",
    "input[id='username']", "input[id='user']", "input[id='email']",
    "#Login-LoginScreen-LoginDV-username",
]
_LOGIN_PASSWORD_SELECTORS = [
    "input[name='password']", "input[name='pass']",
    "input[type='password']",
    "input[id='password']",
    "#Login-LoginScreen-LoginDV-password",
]
_LOGIN_SUBMIT_SELECTORS = [
    "button[type='submit']", "input[type='submit']",
    "button:has-text('Sign In')", "button:has-text('Login')",
    "button:has-text('Log In')", "button:has-text('Submit')",
    "#Login-LoginScreen-LoginDV-submit_act",
    "[value='Login']",
]


async def _capture_har_async(
    journey_id: str,
    app_url: str,
    username: str,
    password: str,
    timeout_ms: int = 30000,
) -> Dict[str, Any]:
    """Async implementation: launch headless Chromium, navigate app, record HAR."""
    from playwright.async_api import async_playwright  # type: ignore[import]

    # Normalize URL — ensure it has a protocol
    if app_url and not app_url.startswith(("http://", "https://")):
        app_url = "https://" + app_url
        logging.info("[engine] HAR capture: normalized URL to %s", app_url)

    ws = WORKSPACE_DIR / journey_id
    ws.mkdir(parents=True, exist_ok=True)
    har_path = ws / f"{journey_id}_crawl.har"

    logging.info("[engine] HAR capture START  journey_id=%s  app_url=%s", journey_id, app_url)

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=True,
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )
        context = await browser.new_context(
            record_har_path=str(har_path),
            record_har_omit_content=True,   # omit response bodies — headers + params only
            record_har_url_filter="**/*",    # capture all URLs
            ignore_https_errors=True,
        )
        page = await context.new_page()

        nav_ok = False
        try:
            # Use domcontentloaded — NOT networkidle.
            # Heavy enterprise apps (Guidewire, SAP, Salesforce) constantly poll
            # and never reach networkidle, causing a timeout before any traffic
            # is captured.  domcontentloaded fires as soon as the HTML is parsed.
            await page.goto(app_url, wait_until="domcontentloaded", timeout=timeout_ms)
            nav_ok = True
            logging.info("[engine] HAR capture: domcontentloaded  title=%r", await page.title())
            # Give the app time to fire initial XHR / fetch calls
            await page.wait_for_timeout(3000)
        except Exception as nav_exc:
            logging.warning("[engine] HAR capture navigation error (non-fatal): %s", nav_exc)

        # Attempt login if credentials supplied and page loaded
        if nav_ok and username:
            # Try username field
            username_filled = False
            for sel in _LOGIN_USERNAME_SELECTORS:
                try:
                    loc = page.locator(sel).first
                    if await loc.is_visible(timeout=5000):
                        await loc.fill(username)
                        username_filled = True
                        logging.info("[engine] HAR capture: filled username via %s", sel)
                        break
                except Exception:
                    continue

            # Try password field
            if password:
                for sel in _LOGIN_PASSWORD_SELECTORS:
                    try:
                        loc = page.locator(sel).first
                        if await loc.is_visible(timeout=5000):
                            await loc.fill(password)
                            logging.info("[engine] HAR capture: filled password via %s", sel)
                            break
                    except Exception:
                        continue

            # Submit
            if username_filled:
                for sel in _LOGIN_SUBMIT_SELECTORS:
                    try:
                        loc = page.locator(sel).first
                        if await loc.is_visible(timeout=5000):
                            await loc.click()
                            logging.info("[engine] HAR capture: submitted via %s", sel)
                            break
                    except Exception:
                        continue
                # Wait for post-login page to load (use load, not networkidle)
                try:
                    await page.wait_for_load_state("load", timeout=timeout_ms)
                except Exception:
                    pass
                # Extra settle time so post-login XHR gets captured
                await page.wait_for_timeout(4000)
                logging.info("[engine] HAR capture: post-login title=%r", await page.title())

        # Closing the context finalizes the HAR file on disk
        await context.close()
        await browser.close()

    # Count entries
    entry_count = 0
    if har_path.exists():
        file_size = har_path.stat().st_size
        logging.info("[engine] HAR file written: %s  size=%d bytes", har_path, file_size)
        try:
            har_data = json.loads(har_path.read_text(encoding="utf-8"))
            entries = har_data.get("log", {}).get("entries", [])
            entry_count = len(entries)
            # Log first few URLs for debugging
            for e in entries[:5]:
                url = e.get("request", {}).get("url", "")
                method = e.get("request", {}).get("method", "")
                logging.info("[engine] HAR entry: %s %s", method, url[:120])
        except Exception as parse_exc:
            logging.warning("[engine] HAR parse error: %s", parse_exc)
        logging.info("[engine] HAR capture DONE  file=%s  entries=%d", har_path, entry_count)
    else:
        logging.warning("[engine] HAR capture completed but file not found at %s", har_path)

    return {
        "journey_id":  journey_id,
        "app_url":     app_url,
        "entry_count": entry_count,
        "har_path":    str(har_path),
        "har_url":     f"/script-automation/download/{journey_id}/har",
    }


def capture_har(
    journey_id: str,
    app_url: str,
    username: str = "",
    password: str = "",
    timeout_ms: int = 30000,
) -> Dict[str, Any]:
    """
    Launch headless Chromium, navigate to app_url, perform login if credentials
    are supplied, and record a HAR file to the journey workspace.

    The saved HAR is automatically picked up by generate_logic() on the next
    /script-automation/logic call for this journey_id — no manual upload needed.

    Returns:
        journey_id   : str
        app_url      : str
        entry_count  : int  — number of captured HTTP entries
        har_url      : str  — relative download path
    """
    import asyncio
    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            # Running inside an async context (e.g. FastAPI event loop)
            import concurrent.futures
            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as executor:
                future = executor.submit(
                    asyncio.run,
                    _capture_har_async(journey_id, app_url, username, password, timeout_ms),
                )
                return future.result(timeout=(timeout_ms / 1000) + 15)
        else:
            return loop.run_until_complete(
                _capture_har_async(journey_id, app_url, username, password, timeout_ms)
            )
    except ImportError as exc:
        raise RuntimeError(
            "playwright is not installed in the active Python environment. "
            "Run: pip install playwright && python -m playwright install chromium"
        ) from exc


def run_crawl_enrichment(
    journey_id: str,
    app_url: str,
    username: str,
    password: str,
    llm_cfg: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Agent 1.5 — Navigate the live application following the approved script logic,
    intercept real HTTP traffic, capture DOM state, and produce crawl_enrichment.json.

    The enrichment is saved to the journey workspace so generate_bundle() can load
    it automatically. Credentials are used only in-process and never persisted.

    Returns:
        journey_id       : str
        steps_resolved   : int  — number of steps with confirmed real endpoints
        steps_unresolved : int  — steps the crawler could not match
        enrichment_url   : str  — relative download path for the saved JSON
    """
    logging.info("[engine] run_crawl_enrichment START  journey_id=%s  app_url=%s", journey_id, app_url)

    ws = WORKSPACE_DIR / journey_id
    logic_path = ws / f"{journey_id}_script_logic.json"
    if not logic_path.exists():
        raise FileNotFoundError(
            f"Script logic not found for journey '{journey_id}'. "
            "Run the Logic step first before crawling."
        )

    logic = json.loads(logic_path.read_text(encoding="utf-8"))
    steps: List[Any] = logic.get("steps") or logic.get("ui_steps") or []

    agent1_5_file = PROMPTS_DIR / "Agent1_5_Crawl_Enrichment.md"
    system_prompt = (
        agent1_5_file.read_text(encoding="utf-8")
        if agent1_5_file.exists()
        else (
            "You are Agent 1.5 — Crawl Enrichment Specialist. "
            "Given an approved script logic JSON and an application URL, "
            "analyse each step, infer the real HTTP endpoints and form locators, "
            "and produce a crawl_enrichment JSON that maps each step to its real "
            "endpoint, request method, and CSS locators."
        )
    )

    # Build a compact step manifest for the LLM to work from
    step_manifest = json.dumps(
        [
            {
                "step": s.get("number") or s.get("step_number"),
                "action": s.get("action") or s.get("transaction_name"),
                "method": (s.get("request") or {}).get("method", "NONE"),
                "endpoint": (s.get("request") or {}).get("endpoint") or s.get("page_url") or "",
                "form_interactions": s.get("form_interactions") or [],
            }
            for s in steps
        ],
        indent=2,
    )

    user_prompt = (
        f"Journey ID: {journey_id}\n"
        f"Application URL: {app_url}\n\n"
        "You are operating in INFERENCE mode (no live browser available via this API). "
        "Analyse the approved script logic steps below and, based on common web application "
        "patterns and the application URL, produce a `crawl_enrichment.json` that:\n"
        "1. Confirms or corrects the endpoint for each step (mark as 'inferred' if not live-crawled)\n"
        "2. Provides realistic CSS locators for all form_interactions fields\n"
        "3. Flags any steps that could not be resolved as unresolved_steps[]\n\n"
        "--- APPROVED SCRIPT LOGIC STEPS ---\n"
        f"{step_manifest}\n"
        "--- END ---\n\n"
        "Return ONLY valid JSON — no markdown fences, no commentary:\n"
        "{\n"
        '  "journey_id": "...",\n'
        '  "crawl_mode": "inference",\n'
        '  "app_url": "...",\n'
        '  "step_mappings": [\n'
        '    {\n'
        '      "step": 1,\n'
        '      "action": "...",\n'
        '      "transactions": [{"endpoint": "...", "method": "GET", "verification": "inferred"}],\n'
        '      "locators": [{"field": "...", "locator": "...", "verification": "inferred"}]\n'
        '    }\n'
        '  ],\n'
        '  "correlation_points": [],\n'
        '  "unresolved_steps": [],\n'
        '  "conflicts": []\n'
        "}"
    )

    client = _get_llm_client(llm_cfg)
    logging.info("[engine] >>> Agent 1.5 LLM call START  journey_id=%s", journey_id)
    t0 = time.time()
    raw = client.call(system_prompt, user_prompt, max_tokens=8000)
    elapsed = time.time() - t0
    logging.info("[engine] <<< Agent 1.5 LLM call DONE  elapsed=%.1fs", elapsed)

    stripped = _strip_fence(raw)
    if not stripped.lstrip().startswith("{"):
        stripped = _extract_json_object(raw)

    try:
        enrichment: Dict[str, Any] = json.loads(stripped, strict=False)
    except json.JSONDecodeError as exc:
        logging.warning("[engine] Agent 1.5 JSON parse failed (%s) — attempting repair", exc)
        try:
            from json_repair import repair_json  # type: ignore[import]
            enrichment = repair_json(stripped, return_objects=True)  # type: ignore[assignment]
        except Exception:
            enrichment = {
                "journey_id": journey_id,
                "crawl_mode": "inference",
                "app_url": app_url,
                "step_mappings": [],
                "unresolved_steps": list(range(1, len(steps) + 1)),
                "conflicts": [],
                "error": str(exc),
            }

    enrichment["journey_id"] = journey_id

    # Persist enrichment so generate_bundle picks it up automatically
    enrichment_path = ws / f"{journey_id}_crawl_enrichment.json"
    enrichment_path.write_text(json.dumps(enrichment, indent=2), encoding="utf-8")

    step_mappings = enrichment.get("step_mappings") or []
    resolved = sum(
        1 for sm in step_mappings
        if sm.get("transactions") and sm["transactions"][0].get("verification") != "unresolved"
    )
    unresolved_count = len(enrichment.get("unresolved_steps") or [])

    logging.info(
        "[engine] run_crawl_enrichment DONE  journey_id=%s  resolved=%d  unresolved=%d",
        journey_id, resolved, unresolved_count,
    )
    return {
        "journey_id":       journey_id,
        "steps_resolved":   resolved,
        "steps_unresolved": unresolved_count,
        "crawl_mode":       enrichment.get("crawl_mode", "inference"),
        "enrichment":       enrichment,
        "enrichment_url":   f"/script-automation/download/{journey_id}/enrichment",
    }


# ── Step 2: Script bundle generation (Agent 3) ────────────────────────────────

def _preprocess_steps_for_http_script(logic: Dict[str, Any]) -> Dict[str, Any]:
    """
    For webapp/api input_kind, transform the steps array so the LLM only sees
    real HTTP steps (GET/POST/PUT/DELETE/…). NONE steps are absorbed:

    - NONE + form_interactions  → dropped entirely (the POST step's ``use`` array
                                  already lists the CSV vars; no extra hint needed)
    - NONE + extract            → appended to ``post_extractors`` on the *preceding*
                                  HTTP step so the LLM adds Response Extractors there
    - NONE + validate           → appended to ``post_assertions`` on the *preceding*
                                  HTTP step so the LLM adds Response Assertions there
    - NONE + think_time=True    → sets ``think_time=True`` on the *preceding* HTTP
                                  step (adds a timer after that sampler)

    Returns a shallow copy of logic with only HTTP steps in ``steps``.
    This means the LLM never receives a NONE step and therefore cannot generate
    a TransactionController / TestAction / WebDriverSampler for one.
    """
    import copy as _copy
    logic = _copy.deepcopy(logic)
    raw_steps: List[Any] = logic.get("steps") or []

    http_steps: List[Dict[str, Any]] = []  # output — only real HTTP steps

    for step in raw_steps:
        method = ((step.get("request") or {}).get("method") or "NONE").upper()

        if method == "NONE":
            extract  = step.get("extract")  or []
            validate = step.get("validate") or []
            is_think = bool(step.get("think_time"))

            if http_steps:
                # Merge extract / validate onto the last HTTP step
                if extract:
                    http_steps[-1].setdefault("post_extractors", []).extend(extract)
                if validate:
                    http_steps[-1].setdefault("post_assertions", []).extend(validate)
                if is_think:
                    # Mark the last HTTP step so the LLM adds a timer after it
                    http_steps[-1]["think_time"] = True
                    think_ms = step.get("intProp[2]")
                    if think_ms:
                        http_steps[-1].setdefault("think_time_ms", think_ms)
            # form_interactions-only NONE steps are silently dropped;
            # the POST/PUT step that follows them already has the CSV var
            # names in its ``use`` array.
        else:
            http_steps.append(step)

    logic["steps"] = http_steps
    logging.info(
        "[engine] _preprocess_steps_for_http_script: %d raw steps → %d HTTP steps",
        len(raw_steps), len(http_steps),
    )
    return logic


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
    # Sanitize outside the f-string: replaces every non-word, non-hyphen char.
    # (The old inline r'[^\\w\\-]' kept only literal '\', 'w' and '-' — wrong —
    # and backslashes in f-string expressions need Python 3.12+.)
    safe_journey = re.sub(r"[^\w\-]", "_", journey_name)[:40]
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
        "Filename rules:\n"
        "- Do NOT append '_API', '_Web', '_webapp', '_api', or any script-type suffix to filenames\n"
        f"- Use the journey name as the base filename (e.g. '{safe_journey}.jmx')\n\n"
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
        # Post-process: remove "_API" / "_Web" / "_api" / "_web" suffixes that the
        # LLM sometimes appends when it sees Script Type = API in the user prompt.
        _type_suffix = re.compile(r"[_\-](api|web|webapp|API|Web|WebApp)(?=\.)", re.IGNORECASE)
        for item in manifest:
            item["filename"] = _type_suffix.sub("", item["filename"])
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
    input_kind: str,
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
    # Build the NONE-step rule that is passed in the user prompt so it does NOT
    # contradict the system prompt's data-entry rule (the old instruction
    # "each step becomes exactly one sampler" caused NONE steps to incorrectly
    # become HTTP Request samplers).
    if script_type == "Web":  # only explicit ui input_kind reaches here
        none_step_rule = (
            "- Steps with request.method == 'NONE' (or form_interactions present): "
            "these are DATA-ENTRY or state-capture steps. "
            "For JMeter Web/WebApp mode generate a WebDriver Sampler (WDS) "
            "with BeanShell code that locates the field using form_interactions[].locator "
            "and calls sendKeys / click / select as appropriate. "
            "Do NOT generate an HTTPSamplerProxy for these steps."
        )
    else:
        none_step_rule = (
            "- The steps array has been pre-processed and contains ONLY steps with real "
            "HTTP methods (GET, POST, PUT, DELETE, etc.). "
            "There are NO method=NONE steps in the input. "
            "Every step MUST produce exactly one HTTPSamplerProxy inside a TransactionController. "
            "Do NOT generate any TestAction, Flow Control Action, WebDriverSampler, "
            "BeanShell Sampler, or JSR223 Sampler.\n"
            "- Each step may carry extra sub-fields — use them as follows:\n"
            "    post_extractors[]: add as Response Extractor children in the sampler hashTree\n"
            "    post_assertions[]:  add as Response Assertion children in the sampler hashTree\n"
            "    think_time=true / think_time_ms: add a Constant Timer (default 1000 ms) "
            "after the sampler but still inside its TransactionController hashTree\n"
            "    form_data_hint[]:   field/CSV variable hints for the request body params"
        )

    # Thread group naming — use the journey name, not the script_type value.
    # This prevents JMeter from being named "API Thread Group" when input_kind=webapp.
    tg_name = journey_name or project_name or journey_id

    user_prompt = (
        f"Tool: {tool.upper()}\n"
        f"Script Type: {script_type}\n"
        f"Input Kind: {input_kind}\n"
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
        f"- Name the Thread Group / virtual user class / simulation: '{tg_name}' (NOT 'API Thread Group' or 'Web Thread Group')\n"
        "- Each step in the steps array becomes exactly one transaction/sampler/request\n"
        f"{none_step_rule}\n"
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
    crawl_enrichment: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Agent 3 — Generate tool-specific scripts from the approved script logic.

    If crawl_enrichment is supplied (either passed directly or found in the workspace),
    Agent 3 uses real endpoints and locators from the crawl instead of inventing them.
    Steps with method=NONE are treated as data-entry interactions (no HTTP sampler generated).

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

    # ── Load crawl enrichment — passed directly or auto-detected in workspace ──
    enrichment: Optional[Dict[str, Any]] = crawl_enrichment
    if enrichment is None:
        enrichment_path = ws / f"{journey_id}_crawl_enrichment.json"
        if enrichment_path.exists():
            try:
                enrichment = json.loads(enrichment_path.read_text(encoding="utf-8"))
                logging.info("[engine] loaded crawl enrichment from workspace (%d step_mappings)", len((enrichment or {}).get("step_mappings") or []))
            except Exception as e:
                logging.warning("[engine] could not load crawl enrichment: %s", e)
    else:
        logging.info("[engine] crawl enrichment provided by caller (%d step_mappings)", len(enrichment.get("step_mappings") or []))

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
    # "ui" = browser automation (WebDriver Sampler + ChromeDriver plugin required).
    # "webapp" = web application tested at HTTP protocol level (HTTP Request samplers,
    #            no plugin required). Map it to "API" script_type so Agent 3 generates
    #            standard HTTP samplers instead of a ChromeDriverConfig-based plan.
    script_type  = "Web" if input_kind == "ui" else "API"

    # ── Pre-process: remove NONE steps for HTTP-level script generation ──────
    # For webapp and api input_kinds the LLM must only see real HTTP steps.
    # Keeping NONE steps in the JSON causes the LLM to generate spurious
    # TransactionControllers (TestAction, WebDriverSampler, etc.) regardless
    # of how strongly the prompt instructs it not to.  The extract/validate/
    # think_time data from NONE steps is merged onto their adjacent HTTP steps
    # as post_extractors / post_assertions / think_time before removal.
    if input_kind in ("webapp", "api"):
        logic = _preprocess_steps_for_http_script(logic)

    logic_summary = json.dumps(logic, separators=(",", ":"))

    # Append crawl enrichment as a clearly labelled supplement so Agent 3
    # uses real endpoints instead of guessing. NONE-method steps in the
    # logic must not produce HTTP samplers — Agent 3's prompt enforces this.
    if enrichment:
        enrichment_block = json.dumps(enrichment, separators=(",", ":"))
        logic_summary = (
            logic_summary
            + "\n\n--- CRAWL ENRICHMENT (use these real endpoints and locators; "
            "do NOT invent endpoints for steps not present here) ---\n"
            + enrichment_block
            + "\n--- END CRAWL ENRICHMENT ---"
        )
        logging.info("[engine] crawl enrichment injected into logic_summary")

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
            client, system_prompt, tool, script_type, input_kind,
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
