"""A1 — File Parser Agent

Reads uploaded test execution reports (Excel, HTML, CSV, PDF) and normalises
them into a unified text representation that downstream agents can consume.
"""
from __future__ import annotations

import base64
import io
import json
import re
from pathlib import Path
from typing import Any


def _decode_base64(content: str) -> bytes:
    """Strip data-URL prefix and decode base64."""
    if "," in content:
        content = content.split(",", 1)[1]
    return base64.b64decode(content)


def _parse_excel(raw: bytes) -> str:
    """Parse Excel file into a markdown table string with row counts."""
    import openpyxl
    wb = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    parts: list[str] = []
    for sheet_name in wb.sheetnames:
        ws = wb[sheet_name]
        rows = list(ws.iter_rows(values_only=True))
        if not rows:
            continue
        parts.append(f"## Sheet: {sheet_name}")
        headers = [str(c) if c is not None else "" for c in rows[0]]
        parts.append("| " + " | ".join(headers) + " |")
        parts.append("| " + " | ".join(["---"] * len(headers)) + " |")
        data_row_count = 0
        for row in rows[1:]:
            cells = [str(c).replace("\n", " ").replace("|", "/") if c is not None else "" for c in row]
            # Skip completely empty rows
            if all(c.strip() == "" for c in cells):
                continue
            parts.append("| " + " | ".join(cells) + " |")
            data_row_count += 1
        parts.append(f"\n<!-- EXACT_DATA_ROWS={data_row_count} -->")
    wb.close()
    return "\n".join(parts)


def _parse_pdf(raw: bytes) -> str:
    """Extract text from PDF."""
    try:
        import pdfplumber
        with pdfplumber.open(io.BytesIO(raw)) as pdf:
            pages = [p.extract_text() or "" for p in pdf.pages]
            return "\n\n".join(pages)
    except Exception:
        return "[PDF parsing failed — pdfplumber not available]"


def _extract_playwright_report(text: str) -> str | None:
    """Detect Playwright HTML report and extract structured test data.

    Playwright reports embed all data in a base64-encoded ZIP inside a
    <template id="playwrightReportBase64"> tag.  The ZIP contains JSON
    files including report.json with full test results.

    Returns a markdown-formatted test report, or None if not a Playwright report.
    """
    import zipfile

    # Quick check — Playwright reports always have this template tag
    marker = "playwrightReportBase64"
    if marker not in text:
        return None

    try:
        raw = text.encode("utf-8", errors="replace") if isinstance(text, str) else text

        # Find the ZIP base64 blob (starts with UEsDB = PK zip magic)
        zip_start = None
        for m in re.finditer(rb"base64,", raw):
            chunk = raw[m.end(): m.end() + 6]
            if chunk.startswith(b"UEsDB"):
                zip_start = m.end()
                break
        if zip_start is None:
            return None

        # Find end of base64 (next '<' tag)
        zip_end = raw.find(b"<", zip_start)
        if zip_end == -1:
            zip_end = len(raw)
        b64_data = raw[zip_start:zip_end].strip()
        zip_bytes = base64.b64decode(b64_data)
        zf = zipfile.ZipFile(io.BytesIO(zip_bytes))

        report = json.loads(zf.read("report.json"))
        files = report.get("files", [])

        # Build a structured markdown table from the test data
        parts: list[str] = []
        parts.append("## Playwright Test Execution Report\n")
        parts.append("| # | Test Name | File | Status | Duration (ms) | Error |")
        parts.append("|---|-----------|------|--------|---------------|-------|")

        total = passed = failed = skipped = 0
        idx = 0
        for f_entry in files:
            file_id = f_entry.get("fileId", "")
            file_name = f_entry.get("fileName", file_id)
            for t in f_entry.get("tests", []):
                idx += 1
                total += 1
                title = t.get("title", "Unknown")
                outcome = t.get("outcome", "unknown")

                # Map Playwright outcomes
                if outcome == "expected":
                    status = "PASSED"
                    passed += 1
                elif outcome == "unexpected":
                    status = "FAILED"
                    failed += 1
                elif outcome == "skipped":
                    status = "SKIPPED"
                    skipped += 1
                else:
                    status = outcome.upper()
                    skipped += 1

                # Get duration and error from results
                duration = 0
                error_msg = ""
                for r in t.get("results", []):
                    duration += r.get("duration", 0)
                    for e in r.get("errors", []):
                        msg = e.get("message", "")
                        # Clean up and truncate
                        msg = msg.replace("\n", " ").replace("|", "/")[:200]
                        if msg and not error_msg:
                            error_msg = msg

                # Truncate title for table readability
                title_clean = title.replace("|", "/")
                if len(title_clean) > 120:
                    title_clean = title_clean[:117] + "..."

                parts.append(
                    f"| {idx} | {title_clean} | {file_name} | {status} "
                    f"| {duration} | {error_msg} |"
                )

        parts.append(f"\n<!-- EXACT_DATA_ROWS={total} -->")
        parts.append(f"\n## Summary")
        parts.append(f"- Total: {total}")
        parts.append(f"- Passed: {passed}")
        parts.append(f"- Failed: {failed}")
        parts.append(f"- Skipped: {skipped}")

        print(f"[A1] Playwright report detected: {total} tests, "
              f"{passed} passed, {failed} failed, {skipped} skipped")
        return "\n".join(parts)

    except Exception as exc:
        print(f"[A1] Playwright report extraction failed: {exc}")
        return None


def _parse_html(text: str) -> str:
    """Extract text content from HTML, preserving table structure."""
    # Check for Playwright HTML report first
    pw = _extract_playwright_report(text)
    if pw is not None:
        return pw

    try:
        from bs4 import BeautifulSoup
        soup = BeautifulSoup(text, "html.parser")

        # Try to extract tables first (most structured data)
        tables = soup.find_all("table")
        if tables:
            parts: list[str] = []
            for table in tables:
                rows = table.find_all("tr")
                for tr in rows:
                    cells = [
                        td.get_text(strip=True).replace("|", "/")
                        for td in tr.find_all(["td", "th"])
                    ]
                    if cells:
                        parts.append("| " + " | ".join(cells) + " |")
            return "\n".join(parts)

        # No tables — extract all text
        return soup.get_text(separator="\n", strip=True)
    except Exception:
        pass

    # Fallback: return raw text (no truncation — chunking handles size)
    return text


def _parse_csv(text: str) -> str:
    """Convert CSV to markdown table."""
    lines = text.strip().split("\n")
    if not lines:
        return text
    import csv
    reader = csv.reader(io.StringIO(text))
    rows = list(reader)
    if not rows:
        return text
    headers = rows[0]
    parts = ["| " + " | ".join(headers) + " |"]
    parts.append("| " + " | ".join(["---"] * len(headers)) + " |")
    for row in rows[1:]:
        cells = [c.replace("|", "/") for c in row]
        # Pad if needed
        while len(cells) < len(headers):
            cells.append("")
        parts.append("| " + " | ".join(cells[:len(headers)]) + " |")
    parts.append(f"\n<!-- EXACT_DATA_ROWS={len(rows) - 1} -->")
    return "\n".join(parts)


def _count_test_statuses(text: str, llm_config: dict | None = None) -> dict:
    """Extract test execution counts from ANY report type.

    Strategy: Use the LLM to read and understand the report content.
    The LLM can handle any format — spaced-out text, HTML dashboards,
    custom layouts, PDFs, etc. — without brittle regex.

    Falls back to simple table column counting only when no LLM is available
    (e.g. during unit tests).

    Returns {passed: int, failed: int, other: int, total: int}.
    """

    # ── Primary: LLM reads and understands the report ───────────
    if llm_config:
        llm_counts = _count_via_llm(text, llm_config)
        if llm_counts and llm_counts["total"] > 0:
            print(f"[A1] Using LLM count extraction: {llm_counts}")
            return llm_counts

    # ── Fallback (no LLM): table column counting ────────────────
    table_counts = _count_from_table_status_column(text)
    if table_counts and table_counts["total"] > 0:
        print(f"[A1] Using table-column fallback: {table_counts}")
        return table_counts

    print("[A1] No reliable test counts found — deferring to A2/A3 LLM analysis")
    return {"total": 0, "passed": 0, "failed": 0, "other": 0}


def _count_via_llm(text: str, llm_config: dict) -> dict | None:
    """Ask the LLM to read the report content and extract test execution counts.

    Uses a small, cheap call with only the first portion of the file —
    summary/dashboard info is almost always at the top or bottom.
    """
    try:
        from backend.llm_client import LLMClient
        client = LLMClient(llm_config)

        # Send the first 6000 chars + last 3000 chars (summaries are usually
        # at the top or bottom of reports)
        sample = text[:6000]
        if len(text) > 9000:
            sample += "\n\n[... middle of file omitted ...]\n\n" + text[-3000:]

        system = (
            "You are a test report parser. Extract the test execution summary "
            "counts from the given report content. Return ONLY a JSON object "
            "with these exact keys: total, passed, failed, skipped. "
            "Use 0 for any count you cannot determine. Do not guess — only "
            "extract numbers that are explicitly stated in the report."
        )
        user = (
            "Extract the test execution summary from this report content:\n\n"
            f"{sample}\n\n"
            "Return ONLY valid JSON like: "
            '{"total": 487, "passed": 263, "failed": 222, "skipped": 2}'
        )

        resp = client.generate(
            system_prompt=system,
            user_prompt=user,
            temperature=0.0,
            max_tokens=200,
            json_mode=True,
        )
        parsed = client.extract_json(resp)
        if parsed and isinstance(parsed, dict):
            t = int(parsed.get("total", 0) or 0)
            p = int(parsed.get("passed", 0) or 0)
            f = int(parsed.get("failed", 0) or 0)
            o = int(parsed.get("skipped", 0) or parsed.get("blocked", 0) or
                    parsed.get("not_run", 0) or parsed.get("other", 0) or 0)
            # Sanity check
            if t > 0 and p <= t and f <= t:
                return {"total": t, "passed": p, "failed": f, "other": o}
            elif p + f + o > 0 and t == 0:
                return {"total": p + f + o, "passed": p, "failed": f, "other": o}
        print(f"[A1] LLM count extraction returned unusable data: {resp[:200]}")
    except Exception as e:
        print(f"[A1] LLM count extraction failed: {e}")
    return None


def _count_from_table_status_column(text: str) -> dict | None:
    """Find a status column in markdown/HTML tables and count values in it only."""
    passed = failed = other = 0

    # Split into lines, find markdown table rows (| col | col |)
    lines = text.split("\n")
    status_col_idx = -1
    header_found = False

    for i, line in enumerate(lines):
        stripped = line.strip()
        if not stripped.startswith("|"):
            continue
        cells = [c.strip() for c in stripped.split("|")]
        # Remove empty first/last from leading/trailing |
        if cells and cells[0] == "":
            cells = cells[1:]
        if cells and cells[-1] == "":
            cells = cells[:-1]
        if not cells:
            continue

        # Try to detect the header row with a "Status" or "Result" column
        if not header_found:
            for idx, cell in enumerate(cells):
                cl = cell.lower().strip()
                if cl in ("status", "result", "test status", "execution status",
                          "run status", "test result", "outcome", "state"):
                    status_col_idx = idx
                    header_found = True
                    break
            continue  # skip header/separator rows

        # Skip separator rows (| --- | --- |)
        if all(c.strip().replace("-", "") == "" for c in cells):
            continue

        # Count status values from the identified column
        if status_col_idx >= 0 and status_col_idx < len(cells):
            val = cells[status_col_idx].strip().lower()
            if val in ("pass", "passed", "success", "ok", "✓", "✅"):
                passed += 1
            elif val in ("fail", "failed", "failure", "error", "broken", "✗", "❌"):
                failed += 1
            elif val in ("skip", "skipped", "blocked", "not run", "not executed",
                         "n/a", "pending", "warning", "inconclusive"):
                other += 1
            # else: not a recognized status — skip (avoids counting garbage)

    total = passed + failed + other
    if total > 0:
        return {"total": total, "passed": passed, "failed": failed, "other": other}
    return None


# _count_from_summary_blocks removed — LLM handles all format understanding now


def extract_failed_test_names(text: str) -> list[dict]:
    """Extract individual failed test case names and errors from parsed report text.

    Scans markdown table rows for test cases with failed/error status and returns
    structured data: [{name, error, status}].

    This is used to identify which specific tests are "unclustered" when the
    clustering agent misses some failures.
    """
    failed_tests: list[dict] = []
    seen_names: set[str] = set()
    lines = text.split("\n")

    # --- Pass 1: Parse markdown tables (supports multiple tables) ---
    status_col_idx = -1
    name_col_idx = -1
    error_col_idx = -1
    header_found = False
    in_separator = False

    STATUS_HEADERS = {"status", "result", "test status", "execution status",
                      "run status", "test result", "outcome", "state",
                      "pass/fail", "pass / fail", "p/f"}
    NAME_HEADERS = {"test case", "test name", "name", "test case name",
                    "test case id", "tc name", "scenario", "title",
                    "test scenario", "test_case_name", "testcase",
                    "test id", "tc id", "test", "description", "tc",
                    "test case description", "test description"}
    ERROR_HEADERS = {"error", "error message", "failure reason", "reason",
                     "error_message", "defect", "remarks", "comment",
                     "failure", "failure message", "error details",
                     "root cause", "comments", "observation"}
    FAIL_VALUES = {"fail", "failed", "failure", "error", "broken",
                   "✗", "❌", "✘", "x", "not passed", "blocked",
                   "defect", "bug", "ko", "nok", "not ok"}

    total_data_rows = 0
    skipped_status_values: dict[str, int] = {}

    for line in lines:
        stripped = line.strip()
        if not stripped.startswith("|"):
            # Reset table context when we leave a table block
            if header_found and stripped and not stripped.startswith("<!--"):
                header_found = False
                status_col_idx = -1
                name_col_idx = -1
                error_col_idx = -1
            continue
        cells = [c.strip() for c in stripped.split("|")]
        if cells and cells[0] == "":
            cells = cells[1:]
        if cells and cells[-1] == "":
            cells = cells[:-1]
        if not cells:
            continue

        # Skip separator rows (|---|---|---|)
        if all(c.strip().replace("-", "").replace(":", "") == "" for c in cells):
            in_separator = True
            continue

        # Detect header row (re-detect for each new table)
        if not header_found:
            found_status = False
            for idx, cell in enumerate(cells):
                cl = cell.lower().strip()
                if cl in STATUS_HEADERS:
                    status_col_idx = idx
                    found_status = True
                elif cl in NAME_HEADERS:
                    name_col_idx = idx
                elif cl in ERROR_HEADERS:
                    error_col_idx = idx
            if found_status:
                header_found = True
            elif in_separator:
                # Previous row was separator, this might be data without explicit
                # status header — skip
                in_separator = False
            continue

        in_separator = False

        # Extract failed test cases
        if status_col_idx >= 0 and status_col_idx < len(cells):
            total_data_rows += 1
            val = cells[status_col_idx].strip().lower()
            if val in FAIL_VALUES:
                name = ""
                error = ""
                if name_col_idx >= 0 and name_col_idx < len(cells):
                    name = cells[name_col_idx].strip()
                elif len(cells) > 0 and status_col_idx != 0:
                    # Fallback: use first column as name
                    name = cells[0].strip()
                elif len(cells) > 1:
                    # Try second column if status is first
                    name = cells[1].strip() if status_col_idx == 0 else cells[0].strip()
                if error_col_idx >= 0 and error_col_idx < len(cells):
                    error = cells[error_col_idx].strip()
                if name and name.lower() not in seen_names:
                    seen_names.add(name.lower())
                    failed_tests.append({
                        "name": name,
                        "error": error,
                        "status": "Failed",
                    })
            elif val and val not in ("pass", "passed", "success", "ok", "✓", "✔",
                                      "skip", "skipped", "n/a", "not run", "not executed",
                                      "---", ""):
                skipped_status_values[val] = skipped_status_values.get(val, 0) + 1

    # --- Pass 2: Playwright-style lines: "  ✗ test name (duration)" ---
    pw_fail_re = re.compile(r'^\s*[✗❌✘]\s+(.+?)(?:\s+\(\d+[\.\d]*\s*[ms]+\))?\s*$')
    for line in lines:
        m = pw_fail_re.match(line)
        if m:
            name = m.group(1).strip()
            if name and name.lower() not in seen_names:
                seen_names.add(name.lower())
                failed_tests.append({"name": name, "error": "", "status": "Failed"})

    # --- Pass 3: Numbered list style "1. TC_Name - Failed" ---
    numbered_re = re.compile(r'^\s*\d+[\.\)]\s+(.+?)\s*[-–—:]\s*(fail|failed|error|broken|❌)', re.IGNORECASE)
    for line in lines:
        m = numbered_re.match(line)
        if m:
            name = m.group(1).strip()
            if name and name.lower() not in seen_names:
                seen_names.add(name.lower())
                failed_tests.append({"name": name, "error": "", "status": "Failed"})

    print(f"[A1] Extracted {len(failed_tests)} individual failed test names "
          f"(scanned {total_data_rows} data rows)")
    if skipped_status_values:
        print(f"[A1] Unrecognized status values: {dict(list(skipped_status_values.items())[:10])}")
    return failed_tests


class A1FileParser:
    """Parses uploaded files into normalised text content."""

    def execute(self, files: list[dict], llm_config: dict | None = None) -> dict:
        """
        Args:
            files: list of {name, content, type, size}
                   content is base64 data-URL for binary, plain text for text files
            llm_config: optional LLM config dict — when provided, enables
                        LLM-based count extraction as a fallback strategy
        Returns:
            {parsed_files: [{name, type, text, row_count}], total_rows: int,
             file_summary: str, test_counts: {total, passed, failed, other}}
        """
        parsed: list[dict] = []
        total_rows = 0

        for f in files:
            name = f.get("name", "unknown")
            ftype = f.get("type", "").lower()
            content = f.get("content", "")

            try:
                if ftype == "excel":
                    raw = _decode_base64(content)
                    text = _parse_excel(raw)
                elif ftype == "pdf":
                    raw = _decode_base64(content)
                    text = _parse_pdf(raw)
                elif ftype == "html":
                    text = _parse_html(content)
                elif ftype == "csv":
                    text = _parse_csv(content)
                else:
                    text = content[:100_000]

                # Extract row count from markers
                row_match = re.search(r"EXACT_DATA_ROWS=(\d+)", text)
                row_count = int(row_match.group(1)) if row_match else text.count("\n")
                total_rows += row_count

                parsed.append({
                    "name": name,
                    "type": ftype,
                    "text": text,
                    "row_count": row_count,
                })
            except Exception as exc:
                parsed.append({
                    "name": name,
                    "type": ftype,
                    "text": f"[Error parsing {name}: {exc}]",
                    "row_count": 0,
                })

        # Count pass/fail/other from FULL text before any truncation
        agg_counts = {"total": 0, "passed": 0, "failed": 0, "other": 0}
        for p in parsed:
            fc = _count_test_statuses(p["text"], llm_config=llm_config)
            p["test_counts"] = fc
            for k in agg_counts:
                agg_counts[k] += fc[k]
        # Only use total_rows as fallback if we also found pass/fail counts
        if agg_counts["total"] == 0 and total_rows > 0 and (agg_counts["passed"] > 0 or agg_counts["failed"] > 0):
            agg_counts["total"] = total_rows
        print(f"[A1] Programmatic counts: {agg_counts}")

        # Token budget check — if total text > 800K chars (~200K tokens), truncate
        total_chars = sum(len(p["text"]) for p in parsed)
        if total_chars > 800_000:
            per_file_budget = 800_000 // max(len(parsed), 1)
            for p in parsed:
                if len(p["text"]) > per_file_budget:
                    p["text"] = p["text"][:per_file_budget] + "\n\n[...truncated for token budget]"

        file_summary = ", ".join(
            f"{p['name']} ({p['type']}, {p['row_count']} rows)" for p in parsed
        )

        return {
            "parsed_files": parsed,
            "total_rows": total_rows,
            "file_summary": file_summary,
            "test_counts": agg_counts,
        }
