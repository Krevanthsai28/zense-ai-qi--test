"""
DocuProof — PDF Validation & Comparison Agent
FastAPI backend — port 8014 (launched via dev.sh; 8012 is Payments Rail QE)
"""
import asyncio
import json
import logging
import re
import difflib
from io import BytesIO
from typing import Any, AsyncGenerator, Optional
import httpx

import pdfplumber
from fastapi import FastAPI, File, Form, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(
    title="DocuProof — PDF Validator Agent",
    version="1.0.0",
    description="AI-powered PDF comparison with smart exclusion rules and LLM narration.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Built-in exclusion patterns ───────────────────────────────────────────────

PRESET_PATTERNS: dict[str, str] = {
    "dates":      r"\b\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}\b"
                  r"|\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|"
                  r"Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|"
                  r"Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{4}\b"
                  r"|\b\d{4}-\d{2}-\d{2}\b",
    "prices":     r"[£$€¥₹]\s?[\d,]+(?:\.\d{1,2})?"
                  r"|\b[\d,]+(?:\.\d{1,2})?\s?(?:GBP|USD|EUR|INR)\b",
    "ids":        r"\b[A-Z]{2,6}-\d{3,10}\b"          # INV-2025-001, DEF-102, etc.
                  r"|\b\d{6,20}\b",                     # long numeric IDs
    "emails":     r"[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+",
    "phones":     r"\+?\d[\d\s\-\(\)]{7,}\d",
    "percentages":r"\b\d+(?:\.\d+)?\s?%",
    "page_numbers":r"\bPage\s+\d+\s+of\s+\d+\b|\b\d+\s*/\s*\d+\b",
}


def apply_exclusions(text: str, active_presets: list[str], custom_rules: Optional[list[str]] = None) -> str:
    """Mask all matches of active preset patterns and custom regex rules with <<<EXCLUDED>>>."""
    for key in active_presets:
        pattern = PRESET_PATTERNS.get(key)
        if pattern:
            text = re.sub(pattern, "<<<EXCLUDED>>>", text, flags=re.IGNORECASE)
    for rule in (custom_rules or []):
        try:
            text = re.sub(rule, "<<<EXCLUDED>>>", text)
        except re.error:
            pass  # skip invalid regex
    return text


# ── PDF extraction ────────────────────────────────────────────────────────────

def extract_pdf(data: bytes) -> dict[str, Any]:
    """
    Extract text and table structures from PDF bytes using pdfplumber.
    Returns: {pages: [{num, text, tables: [{headers, row_count}]}], full_text, page_count}
    """
    pages = []
    full_text_parts = []

    with pdfplumber.open(BytesIO(data)) as pdf:
        for i, page in enumerate(pdf.pages, 1):
            page_text = page.extract_text() or ""
            full_text_parts.append(page_text)

            # Extract table structures (headers + row count only — not cell values)
            tables = []
            for tbl in page.extract_tables() or []:
                if not tbl:
                    continue
                headers = [str(c).strip() if c else "" for c in (tbl[0] or [])]
                row_count = len(tbl) - 1  # minus header row
                tables.append({"headers": headers, "col_count": len(headers), "row_count": row_count})

            pages.append({"num": i, "text": page_text, "tables": tables})

    return {
        "pages": pages,
        "full_text": "\n\n".join(full_text_parts),
        "page_count": len(pages),
    }


# ── Text diff ─────────────────────────────────────────────────────────────────

def compute_text_diff(baseline_text: str, candidate_text: str) -> dict[str, Any]:
    """Unified diff between baseline and candidate text (line level)."""
    base_lines = baseline_text.splitlines(keepends=True)
    cand_lines = candidate_text.splitlines(keepends=True)

    diff = list(difflib.unified_diff(base_lines, cand_lines,
                                     fromfile="baseline", tofile="candidate", n=2))
    added   = sum(1 for l in diff if l.startswith("+") and not l.startswith("+++"))
    removed = sum(1 for l in diff if l.startswith("-") and not l.startswith("---"))
    changed_lines = [l.rstrip("\n") for l in diff[:200]]  # cap output size

    return {
        "added_lines":   added,
        "removed_lines": removed,
        "diff_lines":    changed_lines,
        "has_diff":      added > 0 or removed > 0,
    }


# ── Table structure comparison ────────────────────────────────────────────────

def compare_tables(base_pages: list, cand_pages: list) -> dict[str, Any]:
    """Compare table structures page by page — structure only, not values."""
    issues: list[dict[str, Any]] = []
    base_tables = [(p["num"], t) for p in base_pages for t in p["tables"]]
    cand_tables = [(p["num"], t) for p in cand_pages for t in p["tables"]]

    if len(base_tables) != len(cand_tables):
        issues.append({"page": 0, "issue": f"Table count changed: {len(base_tables)} → {len(cand_tables)}"})

    for i, (base_entry, cand_entry) in enumerate(zip(base_tables, cand_tables), 1):
        base_page, base_tbl = base_entry
        cand_page, cand_tbl = cand_entry
        if base_tbl["col_count"] != cand_tbl["col_count"]:
            issues.append({
                "page": base_page,
                "issue": f"Table {i}: column count changed {base_tbl['col_count']} → {cand_tbl['col_count']}",
            })
        # Check headers
        for j, (bh, ch) in enumerate(zip(base_tbl["headers"], cand_tbl["headers"]), 1):
            if bh.lower() != ch.lower():
                issues.append({"page": base_page, "issue": f"Table {i} col {j}: header '{bh}' → '{ch}'"})

    return {"table_issues": issues, "has_issues": len(issues) > 0}


# ── LLM narration ─────────────────────────────────────────────────────────────

async def llm_narrate(
    baseline_text: str,
    candidate_text: str,
    diff_summary: str,
    llm_provider: str,
    llm_model: str,
    llm_api_key: str,
    llm_endpoint: Optional[str] = None,
) -> str:
    """Call the configured LLM to produce a plain-language diff summary."""
    prompt = (
        "You are a document comparison analyst. Compare the following two PDF document extracts "
        "(after dynamic-field exclusions have been applied). Provide a concise, plain-language summary "
        "of the MEANINGFUL differences — structural changes, added/removed sections, changed headings, "
        "new/removed items. Ignore any <<<EXCLUDED>>> markers.\n\n"
        f"DIFF STATISTICS: {diff_summary}\n\n"
        "BASELINE EXTRACT (first 2000 chars):\n"
        f"{baseline_text[:2000]}\n\n"
        "CANDIDATE EXTRACT (first 2000 chars):\n"
        f"{candidate_text[:2000]}\n\n"
        "Provide a 3-5 sentence summary of what changed meaningfully."
    )

    try:
        if llm_provider in ("openai", "azure-foundry", "azure_foundry"):
            # Strip query string and known path suffixes to get a clean base URL
            raw_base = (llm_endpoint or "https://api.openai.com/v1").split("?")[0].rstrip("/")
            for suffix in ("/models/chat/completions", "/openai/v1/chat/completions",
                           "/openai/v1", "/chat/completions", "/openai/deployments"):
                if raw_base.endswith(suffix):
                    raw_base = raw_base[: -len(suffix)].rstrip("/")
            base = raw_base

            # Route by endpoint hostname — mirrors CaseGeni LLMClient logic
            if "cognitiveservices.azure.com" in base:
                # Standard Azure OpenAI — deployment-based path, api-key header
                url = f"{base}/openai/deployments/{llm_model}/chat/completions?api-version=2025-04-01-preview"
                auth_headers: dict = {"api-key": llm_api_key}
            elif "services.ai.azure.com" in base:
                # Azure AI Foundry serverless — /models/ path, Bearer header
                url = f"{base}/models/chat/completions"
                auth_headers = {"Authorization": f"Bearer {llm_api_key}"}
            else:
                # OpenAI or any other OpenAI-compatible endpoint
                url = f"{base}/chat/completions"
                auth_headers = {"Authorization": f"Bearer {llm_api_key}"}

            async with httpx.AsyncClient(timeout=60) as client:
                logger.info("[pdf-validator] LLM call provider=%s url=%s model=%s", llm_provider, url, llm_model)
                model_lower = llm_model.lower()
                token_key = "max_completion_tokens" if any(x in model_lower for x in ("gpt-4o", "gpt-5", "o1-", "o3-")) else "max_tokens"
                resp = await client.post(
                    url,
                    headers=auth_headers,
                    json={"model": llm_model, "messages": [{"role": "user", "content": prompt}], token_key: 500},
                )
                resp.raise_for_status()
                return resp.json()["choices"][0]["message"]["content"].strip()

        elif llm_provider == "anthropic":
            async with httpx.AsyncClient(timeout=60) as client:
                resp = await client.post(
                    "https://api.anthropic.com/v1/messages",
                    headers={"x-api-key": llm_api_key, "anthropic-version": "2023-06-01"},
                    json={"model": llm_model, "max_tokens": 500,
                          "messages": [{"role": "user", "content": prompt}]},
                )
                resp.raise_for_status()
                return resp.json()["content"][0]["text"].strip()

        elif llm_provider == "google":
            endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{llm_model}:generateContent?key={llm_api_key}"
            async with httpx.AsyncClient(timeout=60) as client:
                resp = await client.post(
                    endpoint,
                    json={"contents": [{"parts": [{"text": prompt}]}]},
                )
                resp.raise_for_status()
                return resp.json()["candidates"][0]["content"]["parts"][0]["text"].strip()

        else:
            return "LLM provider not supported for narration in this agent version."

    except Exception as e:
        logger.warning("LLM narration failed: %s", e)
        return f"AI narration unavailable: {e}"


# ── SSE helpers ───────────────────────────────────────────────────────────────

def sse_event(event: str, data: Any) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


async def run_comparison(
    baseline_bytes: bytes,
    candidate_bytes: bytes,
    active_presets: list[str],
    match_level: str,
    llm_provider: str,
    llm_model: str,
    llm_api_key: str,
    llm_endpoint: Optional[str],
    custom_rules: Optional[list[str]] = None,
) -> AsyncGenerator[str, None]:

    try:
        # Step 1: extract
        yield sse_event("progress", {"stage": "Extracting text", "percent": 10})
        await asyncio.sleep(0)
        base_data = extract_pdf(baseline_bytes)
        cand_data = extract_pdf(candidate_bytes)

        yield sse_event("progress", {"stage": "Applying exclusion rules", "percent": 25})
        await asyncio.sleep(0)
        base_text = apply_exclusions(base_data["full_text"], active_presets, custom_rules)
        cand_text = apply_exclusions(cand_data["full_text"], active_presets, custom_rules)

        yield sse_event("progress", {"stage": "Computing text diff", "percent": 45})
        await asyncio.sleep(0)
        text_diff = compute_text_diff(base_text, cand_text)

        yield sse_event("progress", {"stage": "Comparing table structures", "percent": 60})
        await asyncio.sleep(0)
        table_result = compare_tables(base_data["pages"], cand_data["pages"])

        yield sse_event("progress", {"stage": "Running AI analysis", "percent": 75})
        await asyncio.sleep(0)

        ai_summary = ""
        if llm_api_key and match_level in ("content", "dynamic"):
            diff_stats = (f"{text_diff['added_lines']} lines added, "
                          f"{text_diff['removed_lines']} lines removed")
            ai_summary = await llm_narrate(
                base_text, cand_text, diff_stats,
                llm_provider, llm_model, llm_api_key, llm_endpoint,
            )

        yield sse_event("progress", {"stage": "Assembling report", "percent": 90})
        await asyncio.sleep(0)

        # Determine overall result
        has_meaningful_diff = (
            text_diff["has_diff"] or table_result["has_issues"]
        )
        result_status = "DIFF_FOUND" if has_meaningful_diff else "IDENTICAL"

        base_line_count = len(base_data["full_text"].splitlines())
        unchanged = max(0, base_line_count - text_diff["removed_lines"])

        payload = {
            "status": result_status,
            "match_level": match_level,
            "page_count": max(base_data["page_count"], cand_data["page_count"]),
            "text_diff": {
                "added":      text_diff["added_lines"],
                "removed":    text_diff["removed_lines"],
                "unchanged":  unchanged,
                "diff_lines": text_diff["diff_lines"],
            },
            "table_issues":   table_result["table_issues"],
            "ai_summary":     ai_summary,
            "exclusions_applied": active_presets,
        }

        yield sse_event("progress", {"stage": "Complete", "percent": 100})
        yield sse_event("result", payload)
        yield sse_event("done", {})

    except Exception as e:
        logger.exception("Comparison failed")
        yield sse_event("error", {"message": str(e)})


# ── Routes ────────────────────────────────────────────────────────────────────

@app.get("/health")
async def health():
    return {"status": "ok", "agent": "pdf-validator"}


@app.post("/compare/stream")
async def compare_stream(
    baseline:      UploadFile = File(...),
    candidate:     UploadFile = File(...),
    match_level:   str = Form("layout"),
    active_presets: str = Form('["dates","prices","ids","page_numbers"]'),
    custom_rules:   str = Form("[]"),
    llm_provider:  str = Form(""),
    llm_model:     str = Form(""),
    llm_api_key:   str = Form(""),
    llm_endpoint:  str = Form(""),
):
    """SSE streaming endpoint — accepts two PDFs and comparison config."""
    if not baseline.filename.lower().endswith(".pdf"):
        raise HTTPException(400, "Baseline must be a PDF")
    if not candidate.filename.lower().endswith(".pdf"):
        raise HTTPException(400, "Candidate must be a PDF")

    baseline_bytes  = await baseline.read()
    candidate_bytes = await candidate.read()

    try:
        presets = json.loads(active_presets)
    except Exception:
        presets = ["dates", "prices", "ids", "page_numbers"]

    try:
        rules = json.loads(custom_rules)
        if not isinstance(rules, list):
            rules = []
    except Exception:
        rules = []

    return StreamingResponse(
        run_comparison(
            baseline_bytes, candidate_bytes,
            presets, match_level,
            llm_provider, llm_model, llm_api_key,
            llm_endpoint or None,
            rules or None,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
