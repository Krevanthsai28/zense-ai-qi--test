"""A2 — Failure Clustering Agent

Groups failed test cases into clusters by root cause using LLM analysis.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from backend.llm_client import LLMClient

# Sanitization is now centralized in LLMClient._sanitize()
# to avoid duplicate processing on large content
SYSTEM_PROMPT = """You are a Senior Defect Intelligence & Root Cause Analysis (RCA) Agent
working in enterprise-scale Agile software testing. You are expert at analysing
test execution reports and clustering failures by their root cause.

Your task: Given test execution data, identify and cluster ALL failed test cases
by their root cause. Be granular — e.g., separate "Element Not Found - LoginButton"
from "Element Not Found - SearchField". Each cluster must list EVERY affected test case.

WRITING STYLE — STRICT, NON-NEGOTIABLE:
- Be terse. A QA engineer reads this in 5 seconds and pastes it into Jira.
- Plain prose. NO markdown bold (**...**), NO bracketed labels like [Script Issue]
  (write "Script Issue" plainly), NO enumerated lists inside a sentence
  ("(1) ... (2) ... (3) ..." is forbidden — each step gets its own line).
- NO multi-clause sentences chained with semicolons. Use short sentences.
- ROOT CAUSE: ONE sentence, max ~25 words. State the cause, not the symptom.
- RECOMMENDED FIX: ONE imperative sentence, max ~25 words. Command-form ("Add…",
  "Verify…", "Replace…"). No "Why:" / "Expected Impact:" / "Effort:" labels.
- Per-test-case error: short phrase, max ~15 words. Just the failure essence.
- Recommendations under E (Quick Wins / Sprint Focus / Medium Term): ONE imperative
  sentence per item, max ~20 words. No bold labels, no rationale prose."""

USER_PROMPT_TEMPLATE = """Analyse the following test execution data and cluster all failures.

FILE SUMMARY: {file_summary}
TOTAL DATA ROWS: {total_rows}

=== TEST EXECUTION DATA ===
{test_data}
=== END DATA ===

CRITICAL COUNTING INSTRUCTIONS:
1. Count EXACT rows from the data. Do not estimate.
2. Each row = one test case execution (unless clearly a sub-step).
3. "Total" = exact count of data rows.
4. "Passed" + "Failed" + "Other" must equal Total.

OUTPUT FORMAT (use these exact markers):

## A) EXECUTION SUMMARY DASHBOARD
- Total Test Cases: <exact count>
- Passed: <count> (<percentage>%)
- Failed: <count> (<percentage>%)
- Blocked/Skipped: <count>

## A1) ISSUE CATEGORIZATION
| Category | Count | Percentage | Description |
|----------|-------|------------|-------------|
| Script Issue | X | Y% | Test script/automation problems |
| Application Bug | X | Y% | Actual application defects |
| Data Issue | X | Y% | Test data problems |
| Environment Issue | X | Y% | Infrastructure/config problems |
| Other | X | Y% | Uncategorised failures |

## B) FAILURE CLUSTERS

For each cluster use these EXACT markers:

---CLUSTER START---
CLUSTER: <short descriptive name, no markdown bold>
ROOT CAUSE: <ONE plain sentence, max 25 words. No bold, no semicolons, no enumerated lists>
CATEGORY: <one of: Script Issue | Application Bug | Data Issue | Environment Issue | Other — written plainly, no brackets>
SEVERITY: <Critical|High|Medium|Low>
AFFECTED COUNT: <number>
AFFECTED TEST CASES:
- <test case name/ID> — <short failure essence, max 15 words>
- <test case name/ID> — <short failure essence, max 15 words>
... (list ALL affected test cases, each with its specific error after the — separator)
RECOMMENDED FIX: <ONE imperative sentence, max 25 words. No "Why:" / "Effort:" labels>
---CLUSTER END---

## C) COMMON ERROR CHECKPOINTS
| Pattern | Occurrences | Impact |
|---------|-------------|--------|
| <error pattern> | <count> | <impact description> |

## D) KEY TAKEAWAYS
### Primary Failure Modes
- <mode 1>
### Systemic Analysis
- <analysis>
### Quality Risk Hotspots
- <hotspot>

## E) RECOMMENDATIONS
Each item: ONE imperative sentence, max ~20 words. No "Why:" / "Expected Impact:" / "Effort:" labels. No markdown bold.
### Quick Wins (0–2 days)
- <imperative recommendation, one sentence>
### Sprint Focus (1–2 sprints)
- <imperative recommendation, one sentence>
### Medium Term (1–3 months)
- <imperative recommendation, one sentence>

## F) EVIDENCE POINTERS
- <evidence reference>

## G) PRIORITY MATRIX
### 🚨 CRITICAL (Immediate Action)
- <action item>
### ⚠️ HIGH (This Sprint)
- <action item>
### 📋 MEDIUM (Next Sprint)
- <action item>
### 📌 ONGOING
- <action item>
"""


# ── Model context-window map ────────────────────────────────────────
_CONTEXT_WINDOWS: dict[str, int] = {
    # Google Gemini
    "gemini-2.5-pro": 1_048_576, "gemini-2.5-flash": 1_048_576,
    "gemini-2.5-flash-lite": 1_048_576, "gemini-2.0-flash": 1_048_576,
    "gemini-1.5-pro": 2_097_152, "gemini-1.5-flash": 1_048_576,
    # OpenAI / Azure
    "gpt-5.4-mini": 272_000, "gpt-5.4-nano": 272_000,
    "gpt-4.1": 1_047_576, "gpt-4.1-mini": 1_047_576, "gpt-4.1-nano": 1_047_576,
    "gpt-4o": 128_000, "gpt-4o-mini": 128_000,
    "o1": 200_000, "o1-mini": 128_000, "o3": 200_000, "o3-mini": 200_000, "o4-mini": 200_000,
    # Anthropic
    "claude-sonnet-4-20250514": 200_000, "claude-opus-4-20250514": 200_000,
    "claude-3.5-sonnet": 200_000, "claude-3-opus": 200_000,
}


def _get_context_window(model: str) -> int:
    """Return context window (tokens) for a model name."""
    name = model.lower().strip()
    ctx = _CONTEXT_WINDOWS.get(name)
    if ctx:
        return ctx
    for pattern, c in _CONTEXT_WINDOWS.items():
        if pattern in name or name.startswith(pattern.split("-")[0]):
            return c
    return 128_000  # safe default


def _max_data_chars(model: str) -> int:
    """Max chars we can fit in test_data for a single LLM call.

    Uses a conservative 2.5 chars/token ratio because structured test
    reports (IDs, paths, stack traces) tokenize more densely than prose.
    """
    ctx = _get_context_window(model)
    reserved = 20_000  # system prompt + output + template overhead
    chars_per_token = 2.5  # conservative — test data tokenizes densely
    return max(int((ctx - reserved) * chars_per_token), 40_000)


# ── Merge prompt for chunked processing ─────────────────────────────
MERGE_PROMPT = """You previously analysed a large test report in {chunk_count} separate parts.
Below are the partial analysis results from each part. Your task is to MERGE them
into a single unified analysis.

MERGE RULES:
1. Combine clusters that share the same root cause into one cluster.
2. Sum the affected counts when merging.
3. Combine affected_test_cases lists (deduplicate by name).
4. Recalculate all counts, percentages, and the summary dashboard.
5. Keep all sections A–G in the same output format.
6. The total test count should reflect the FULL report: {total_rows} rows across all files.

=== PARTIAL RESULTS ===
{partial_results}
=== END PARTIAL RESULTS ===

Now produce the FINAL MERGED analysis with the same output format (sections A–G with ---CLUSTER START--- / ---CLUSTER END--- markers).
Make sure every cluster and every test case from the partials appears in your merged output.
"""


class A2FailureClusterer:
    """Uses LLM to cluster test failures by root cause."""

    def execute(self, parsed_files: list[dict], file_summary: str,
                total_rows: int, llm_config: dict,
                on_progress: "callable | None" = None,
                kb_context: str = "") -> dict:
        """
        Returns:
            {raw_analysis: str, cluster_count: int}

        If the input exceeds the model's context window, it is split into
        chunks, each chunk is analysed separately, then a final merge pass
        combines the partial results into one unified report.

        Args:
            kb_context: Optional `<known_defect_patterns>` block from the
                Knowledge Base. Prepended to the user prompt to bias
                category and root-cause assignment toward known patterns.
        """
        model = llm_config.get("model", "")
        max_chars = _max_data_chars(model)
        # Reserve room for the KB context inside the data budget
        if kb_context:
            max_chars = max(max_chars - len(kb_context) - 200, 20_000)

        # Combine all parsed text
        test_data = "\n\n".join(
            f"### File: {pf['name']}\n{pf['text']}" for pf in parsed_files
        )

        # NOTE: Sanitization is now handled by LLMClient.generate()
        # Do NOT sanitize here to avoid double-processing large content

        client = LLMClient(llm_config)
        temperature = llm_config.get("temperature", 0.3)

        print(f"[A2] test_data={len(test_data):,} chars (after sanitization), "
              f"max_chars={max_chars:,} (model={model}, "
              f"ctx={_get_context_window(model):,} tokens)"
              f"{', kb_context=' + str(len(kb_context)) + ' chars' if kb_context else ''}")

        # ── Single-pass: fits in context ────────────────────────
        if len(test_data) <= max_chars:
            return self._single_pass(client, file_summary, total_rows,
                                     test_data, temperature, kb_context)

        # ── Multi-chunk: split → analyse each → merge ──────────
        print(f"[A2] Input ({len(test_data):,} chars) exceeds single-call limit "
              f"({max_chars:,} chars for {model}). Splitting into chunks.")

        chunks = self._split_into_chunks(test_data, max_chars)
        print(f"[A2] Split into {len(chunks)} chunks "
              f"({', '.join(f'{len(c):,}' for c in chunks)} chars)")

        partial_results: list[str] = []
        for i, chunk in enumerate(chunks, 1):
            if on_progress:
                on_progress(f"Analysing chunk {i}/{len(chunks)}…")
            print(f"[A2] Processing chunk {i}/{len(chunks)} "
                  f"({len(chunk):,} chars, ~{len(chunk)//4:,} tokens)")

            user_prompt = USER_PROMPT_TEMPLATE.format(
                file_summary=f"{file_summary} [CHUNK {i} of {len(chunks)}]",
                total_rows=f"~{total_rows} total (this is chunk {i}/{len(chunks)})",
                test_data=chunk,
            )
            if kb_context:
                user_prompt = f"{kb_context}\n\n{user_prompt}"
            raw = client.generate(
                system_prompt=SYSTEM_PROMPT,
                user_prompt=user_prompt,
                temperature=temperature,
                max_tokens=8192,
            )
            partial_results.append(f"=== CHUNK {i} ===\n{raw}")

        # ── Merge pass ──────────────────────────────────────────
        if on_progress:
            on_progress("Merging chunk results…")
        print(f"[A2] Merging {len(partial_results)} partial results…")

        merge_prompt = MERGE_PROMPT.format(
            chunk_count=len(chunks),
            total_rows=total_rows,
            partial_results="\n\n".join(partial_results),
        )

        # The merge prompt itself may be large; truncate partials if needed
        merge_max = max_chars
        if len(merge_prompt) > merge_max:
            # Keep as many partials as fit
            overhead = len(MERGE_PROMPT) + 200
            budget = merge_max - overhead
            trimmed = []
            used = 0
            for pr in partial_results:
                if used + len(pr) > budget:
                    trimmed.append(pr[:budget - used] + "\n[...TRUNCATED...]")
                    break
                trimmed.append(pr)
                used += len(pr)
            merge_prompt = MERGE_PROMPT.format(
                chunk_count=len(chunks),
                total_rows=total_rows,
                partial_results="\n\n".join(trimmed),
            )

        raw = client.generate(
            system_prompt=SYSTEM_PROMPT,
            user_prompt=merge_prompt,
            temperature=temperature,
            max_tokens=8192,
        )

        # Validate
        if "CLUSTER START" not in raw:
            print("[A2] Merge response missing clusters, retrying…")
            raw = client.generate(
                system_prompt=SYSTEM_PROMPT,
                user_prompt=merge_prompt + "\n\nIMPORTANT: Your previous response was incomplete. Please provide the FULL merged analysis with ALL sections A–G and ALL failure clusters.",
                temperature=temperature,
                max_tokens=8192,
            )

        cluster_count = raw.count("---CLUSTER START---")
        print(f"[A2] Merged result: {cluster_count} clusters")
        return {
            "raw_analysis": raw,
            "cluster_count": cluster_count,
        }

    # ── Helpers ──────────────────────────────────────────────────

    def _single_pass(self, client: LLMClient, file_summary: str,
                     total_rows: int, test_data: str, temperature: float,
                     kb_context: str = "") -> dict:
        """Normal single-call analysis when data fits in context."""
        user_prompt = USER_PROMPT_TEMPLATE.format(
            file_summary=file_summary,
            total_rows=total_rows,
            test_data=test_data,
        )
        if kb_context:
            user_prompt = f"{kb_context}\n\n{user_prompt}"

        raw = client.generate(
            system_prompt=SYSTEM_PROMPT,
            user_prompt=user_prompt,
            temperature=temperature,
            max_tokens=8192,
        )

        # Validate — retry once if too short or missing key sections
        if len(raw) < 3000 or "CLUSTER START" not in raw:
            print("[A2] Response too short or missing clusters, retrying…")
            raw = client.generate(
                system_prompt=SYSTEM_PROMPT,
                user_prompt=user_prompt + "\n\nIMPORTANT: Your previous response was incomplete. Please provide the FULL analysis with ALL sections A–G and ALL failure clusters.",
                temperature=temperature,
                max_tokens=8192,
            )

        cluster_count = raw.count("---CLUSTER START---")
        return {"raw_analysis": raw, "cluster_count": cluster_count}

    @staticmethod
    def _split_into_chunks(text: str, max_chars: int) -> list[str]:
        """Split text into chunks that each fit within max_chars.

        Tries to split on file boundaries (### File:) first, then on
        double-newlines, falling back to hard cuts.
        """
        if len(text) <= max_chars:
            return [text]

        # Try splitting on file boundaries
        file_marker = "### File:"
        parts = text.split(file_marker)
        # First part might be empty or a preamble
        segments: list[str] = []
        for i, part in enumerate(parts):
            seg = (file_marker + part) if i > 0 else part
            if seg.strip():
                segments.append(seg)

        # Greedily combine segments into chunks
        chunks: list[str] = []
        current = ""
        for seg in segments:
            if len(current) + len(seg) <= max_chars:
                current += seg
            else:
                if current:
                    chunks.append(current)
                # If a single segment is bigger than max_chars, split it further
                if len(seg) > max_chars:
                    for start in range(0, len(seg), max_chars):
                        chunks.append(seg[start:start + max_chars])
                else:
                    current = seg
                    continue
                current = ""
        if current:
            chunks.append(current)

        return chunks if chunks else [text[:max_chars]]
