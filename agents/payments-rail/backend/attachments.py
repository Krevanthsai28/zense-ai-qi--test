"""Attachment parser for Payments Rail QE (M6).

Accepts CSV / XLSX / JSON uploads of existing test cases or requirement
documents, normalises them into a uniform internal shape, and runs a simple
gap analysis vs. generated scenarios.

We deliberately keep the parser library-light:
  • CSV is handled with the stdlib `csv` module.
  • JSON is handled with the stdlib `json` module.
  • XLSX support is opt-in — if `openpyxl` isn't installed, XLSX uploads
    return an empty parse result with a friendly error message.
  • PDF support is intentionally out-of-scope for now (M6 phase 1).
"""
from __future__ import annotations

import csv
import io
import json
from dataclasses import dataclass, field
from typing import Any


@dataclass
class ExistingTestCase:
    """Normalised shape of one row parsed from an uploaded sheet."""
    external_id: str | None = None
    title: str = ""
    description: str = ""
    given: str = ""
    when: str = ""
    then: str = ""
    tags: list[str] = field(default_factory=list)
    source_row: int | None = None


@dataclass
class ParseResult:
    test_cases: list[ExistingTestCase] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    error: str | None = None


# Column synonyms — case-insensitive
_FIELD_SYNONYMS: dict[str, list[str]] = {
    "external_id":  ["id", "test_id", "tc_id", "case_id", "scenario_id", "ticket"],
    "title":        ["title", "name", "summary", "scenario", "test_case", "description"],
    "description":  ["description", "summary", "details", "notes"],
    "given":        ["given", "precondition", "preconditions", "setup", "context"],
    "when":         ["when", "step", "steps", "action", "actions", "trigger"],
    "then":         ["then", "expected", "expected_result", "outcome", "assertion"],
    "tags":         ["tags", "labels", "category", "type"],
}


def _normalise_header(h: str) -> str:
    return h.strip().lower().replace(" ", "_").replace("-", "_")


def _detect_field_map(headers: list[str]) -> dict[str, str]:
    """Map our normalised field names → actual column header in the upload."""
    mapping: dict[str, str] = {}
    norm_headers = {_normalise_header(h): h for h in headers}
    for field, synonyms in _FIELD_SYNONYMS.items():
        for syn in synonyms:
            if syn in norm_headers:
                mapping[field] = norm_headers[syn]
                break
    return mapping


def parse_csv(content: bytes | str) -> ParseResult:
    text = content.decode("utf-8", errors="replace") if isinstance(content, bytes) else content
    try:
        reader = csv.reader(io.StringIO(text))
        rows = list(reader)
    except csv.Error as exc:
        return ParseResult(error=f"CSV parse failed: {exc}")
    if not rows:
        return ParseResult(error="CSV is empty")

    headers = rows[0]
    field_map = _detect_field_map(headers)
    if "title" not in field_map and "given" not in field_map:
        return ParseResult(error="No recognisable test-case columns found (need at least title or given/when/then)")

    result = ParseResult()
    for idx, row in enumerate(rows[1:], start=2):
        if not any(cell.strip() for cell in row):
            continue
        record = dict(zip(headers, row))
        tags_value = record.get(field_map.get("tags", ""), "") or ""
        tc = ExistingTestCase(
            external_id=(record.get(field_map.get("external_id", "")) or "").strip() or None,
            title=(record.get(field_map.get("title", "")) or "").strip(),
            description=(record.get(field_map.get("description", "")) or "").strip(),
            given=(record.get(field_map.get("given", "")) or "").strip(),
            when=(record.get(field_map.get("when", "")) or "").strip(),
            then=(record.get(field_map.get("then", "")) or "").strip(),
            tags=[t.strip() for t in tags_value.replace(";", ",").split(",") if t.strip()],
            source_row=idx,
        )
        result.test_cases.append(tc)

    if not result.test_cases:
        result.warnings.append("No rows parsed beyond the header")
    return result


def parse_json(content: bytes | str) -> ParseResult:
    text = content.decode("utf-8", errors="replace") if isinstance(content, bytes) else content
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        return ParseResult(error=f"JSON parse failed: {exc}")

    if isinstance(data, dict):
        for key in ("test_cases", "scenarios", "tests", "cases", "items"):
            if key in data and isinstance(data[key], list):
                data = data[key]
                break
        else:
            data = [data]

    if not isinstance(data, list):
        return ParseResult(error="JSON root must be a list or an object containing a list")

    result = ParseResult()
    for idx, item in enumerate(data, start=1):
        if not isinstance(item, dict):
            continue
        tags = item.get("tags") or item.get("labels") or []
        if isinstance(tags, str):
            tags = [t.strip() for t in tags.replace(";", ",").split(",") if t.strip()]
        result.test_cases.append(ExistingTestCase(
            external_id=str(item.get("id") or item.get("test_id") or "").strip() or None,
            title=str(item.get("title") or item.get("name") or item.get("summary") or "").strip(),
            description=str(item.get("description") or "").strip(),
            given=str(item.get("given") or item.get("precondition") or "").strip(),
            when=str(item.get("when") or item.get("action") or "").strip(),
            then=str(item.get("then") or item.get("expected") or "").strip(),
            tags=list(tags) if isinstance(tags, list) else [],
            source_row=idx,
        ))
    return result


def parse_xlsx(content: bytes) -> ParseResult:
    try:
        from openpyxl import load_workbook  # type: ignore[import]
    except ImportError:
        return ParseResult(error="XLSX uploads require `openpyxl` (pip install openpyxl). Use CSV or JSON for now.")

    try:
        wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:  # pragma: no cover - defensive
        return ParseResult(error=f"XLSX parse failed: {exc}")

    ws = wb.active
    if ws is None:
        return ParseResult(error="Workbook has no active sheet")

    rows_iter = ws.iter_rows(values_only=True)
    try:
        headers_raw = next(rows_iter)
    except StopIteration:
        return ParseResult(error="XLSX is empty")
    headers = [str(h or "") for h in headers_raw]
    field_map = _detect_field_map(headers)

    result = ParseResult()
    for idx, row in enumerate(rows_iter, start=2):
        if all(cell is None for cell in row):
            continue
        record = {headers[i]: ("" if v is None else str(v)) for i, v in enumerate(row) if i < len(headers)}
        tags_value = record.get(field_map.get("tags", ""), "") or ""
        result.test_cases.append(ExistingTestCase(
            external_id=(record.get(field_map.get("external_id", "")) or "").strip() or None,
            title=(record.get(field_map.get("title", "")) or "").strip(),
            description=(record.get(field_map.get("description", "")) or "").strip(),
            given=(record.get(field_map.get("given", "")) or "").strip(),
            when=(record.get(field_map.get("when", "")) or "").strip(),
            then=(record.get(field_map.get("then", "")) or "").strip(),
            tags=[t.strip() for t in tags_value.replace(";", ",").split(",") if t.strip()],
            source_row=idx,
        ))
    return result


def parse_upload(filename: str, content: bytes) -> ParseResult:
    """Dispatch to the right parser based on filename extension."""
    name = (filename or "").lower()
    if name.endswith(".csv"):
        return parse_csv(content)
    if name.endswith(".json"):
        return parse_json(content)
    if name.endswith(".xlsx") or name.endswith(".xls"):
        return parse_xlsx(content)
    return ParseResult(error=f"Unsupported file type: {filename!r}. Use .csv, .json, or .xlsx")


# ─── Gap analysis ────────────────────────────────────────────────────────────


def _tokenize(text: str) -> set[str]:
    text = (text or "").lower()
    return {w for w in (text.replace(",", " ").replace(";", " ").split()) if len(w) >= 4}


def _similarity(a: ExistingTestCase, scenario: dict[str, Any]) -> float:
    """Jaccard similarity over title + GWT tokens. Cheap, no embeddings."""
    a_tokens = _tokenize(a.title) | _tokenize(a.given) | _tokenize(a.when) | _tokenize(a.then)
    b_tokens = (
        _tokenize(scenario.get("title", ""))
        | _tokenize(scenario.get("given", ""))
        | _tokenize(scenario.get("when", ""))
        | _tokenize(scenario.get("then", ""))
    )
    if not a_tokens or not b_tokens:
        return 0.0
    inter = a_tokens & b_tokens
    union = a_tokens | b_tokens
    return len(inter) / len(union)


def gap_analysis(
    existing: list[ExistingTestCase],
    generated: list[dict[str, Any]],
    *,
    duplicate_threshold: float = 0.35,
) -> dict[str, Any]:
    """Returns:
        - duplicates: generated scenarios that closely match an existing test case
        - new_coverage: generated scenarios with no matching existing case
        - uncovered_existing: existing test cases not represented in the generated set
    """
    duplicates: list[dict[str, Any]] = []
    new_coverage: list[dict[str, Any]] = []
    used_existing_indices: set[int] = set()

    for scenario in generated:
        best_idx = -1
        best_score = 0.0
        for i, existing_tc in enumerate(existing):
            score = _similarity(existing_tc, scenario)
            if score > best_score:
                best_score = score
                best_idx = i
        if best_score >= duplicate_threshold and best_idx >= 0:
            duplicates.append({
                "scenario_id": scenario["scenario_id"],
                "matched_existing": {
                    "external_id": existing[best_idx].external_id,
                    "title": existing[best_idx].title,
                    "source_row": existing[best_idx].source_row,
                },
                "similarity": round(best_score, 3),
            })
            used_existing_indices.add(best_idx)
        else:
            new_coverage.append({
                "scenario_id": scenario["scenario_id"],
                "title": scenario.get("title"),
                "category": scenario.get("category"),
            })

    uncovered = [
        {
            "external_id": existing[i].external_id,
            "title": existing[i].title,
            "source_row": existing[i].source_row,
        }
        for i in range(len(existing))
        if i not in used_existing_indices
    ]

    return {
        "duplicates": duplicates,
        "new_coverage": new_coverage,
        "uncovered_existing": uncovered,
        "stats": {
            "existing_count": len(existing),
            "generated_count": len(generated),
            "duplicate_count": len(duplicates),
            "new_coverage_count": len(new_coverage),
            "uncovered_count": len(uncovered),
        },
    }
