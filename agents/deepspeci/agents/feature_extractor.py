from __future__ import annotations

import json
import re
from typing import Optional, List

from llm.model_adapter import generate_response, parse_json_response

# BRDs longer than this are chunked before extraction
_CHUNK_THRESHOLD = 3000
_CHUNK_SIZE = 2500
_CHUNK_OVERLAP = 300


# ── Structural pre-parser ─────────────────────────────────────────

_HEADING_RE = re.compile(
    r"^(?:"
    r"#{1,4}\s+.+"                     # Markdown headings
    r"|[A-Z0-9][A-Z0-9 .\-/]{2,80}$"  # ALL-CAPS section titles
    r"|\d+\.\s+[A-Z].+"               # Numbered sections  1. Title
    r"|\d+\.\d+\s+.+"                 # Sub-sections 1.1 Title
    r")",
    re.MULTILINE,
)

_BULLET_RE = re.compile(
    r"^[ \t]*(?:[-•*]|\d+[\.\)]) +.+",
    re.MULTILINE,
)

_TABLE_ROW_RE = re.compile(
    r"^\|.+\|$",
    re.MULTILINE,
)


def _pre_parse_structure(text: str) -> List[str]:
    """Extract structural hints from BRD text.

    Returns a flat list of distinct requirement candidates found via
    headings, bullet points, numbered items, and table rows.
    These hints are fed to the LLM so it doesn't collapse everything
    into a single feature.
    """
    hints: List[str] = []

    for m in _HEADING_RE.finditer(text):
        line = m.group().strip().lstrip("#").strip()
        if len(line) > 3:
            hints.append(f"[Section] {line}")

    for m in _BULLET_RE.finditer(text):
        line = m.group().strip().lstrip("-•* ").lstrip("0123456789.)").strip()
        if len(line) > 10:
            hints.append(f"[Requirement] {line}")

    for m in _TABLE_ROW_RE.finditer(text):
        cells = [c.strip() for c in m.group().strip("|").split("|") if c.strip() and c.strip() != "---"]
        if cells and not all(c == "---" or set(c) <= {"-", " "} for c in cells):
            hints.append(f"[Table Row] {' | '.join(cells)}")

    # Deduplicate while preserving order
    seen = set()
    unique: List[str] = []
    for h in hints:
        key = h.lower()
        if key not in seen:
            seen.add(key)
            unique.append(h)
    return unique


def _extract_features_from_chunk(chunk: str, domain: str, structural_hints: Optional[List[str]] = None) -> list:
    """Extract features from a single text chunk."""
    hints_block = ""
    if structural_hints:
        hints_block = "\n\nSTRUCTURAL HINTS (each line may represent a separate feature or requirement):\n" + "\n".join(structural_hints[:40])

    prompt = f"""Analyze this section of a BRD document in the '{domain}' domain and extract ALL distinct features/requirements.

IMPORTANT DECOMPOSITION RULES:
- Each distinct requirement, feature, or capability MUST become a separate item
- Headings, bullet points, numbered items, and table rows often represent separate features
- Do NOT collapse multiple requirements into one feature
- Do NOT summarize — preserve the specific intent of each requirement
- Extract at least one feature per distinct section or bullet point
- A feature = a specific functional need (e.g. "User authentication via SSO", NOT just "Authentication")
{hints_block}

Return ONLY a JSON object:
{{"features": ["Feature 1: brief description", "Feature 2: brief description", ...]}}

Document Section:
{chunk}
"""
    # Retry logic for transient LLM failures
    for attempt in range(2):
        try:
            response_text = generate_response(prompt, model_config={"temperature": 0.1, "task": "feature_extraction", "json_mode": True})
            data = parse_json_response(response_text)
            return data.get("features", [])
        except Exception as e:
            exc_type = type(e).__name__
            if attempt == 0 and "InvalidArgument" in exc_type:
                print(f"   [RETRY] Feature extraction failed with {exc_type}: {e} — retrying (attempt 2/2)")
                continue
            print(f"Feature extraction error ({exc_type}): {e}")
            return []
    return []


def _deduplicate_features(features: list) -> list:
    """Remove near-duplicate features by lowercased comparison."""
    seen = set()
    unique = []
    for f in features:
        key = f.strip().lower()
        if key and key not in seen:
            seen.add(key)
            unique.append(f.strip())
    return unique


def extract_features(text: str, domain: str) -> list:
    """Extracts a feature list from a BRD document.

    Uses structural pre-parsing to identify headings, bullets, numbered items,
    and table rows as separate requirement candidates.
    For long documents, splits into chunks, extracts features from each,
    and deduplicates the merged results.
    """
    text = text.strip()
    if not text:
        return []

    # Structural pre-parse to feed hints to the LLM
    structural_hints = _pre_parse_structure(text)
    if structural_hints:
        print(f"   Structural pre-parse found {len(structural_hints)} requirement candidates")

    if len(text) <= _CHUNK_THRESHOLD:
        feats = _extract_features_from_chunk(text[:_CHUNK_SIZE], domain, structural_hints)
        # If only 1 feature but structural hints suggest more, retry with explicit hints
        if len(feats) <= 1 and len(structural_hints) > 2:
            print("   Re-extracting: too few features vs structural hints")
            feats = _extract_features_from_chunk(text[:_CHUNK_SIZE], domain, structural_hints)
        return feats

    # Chunk the BRD and extract from each chunk in parallel
    from tools.document_processing import chunk_text
    import concurrent.futures
    from llm.model_adapter import (
        get_azure_config, set_azure_config, get_active_provider,
        get_frontend_model, get_frontend_temperature, set_frontend_model,
        set_openai_config,
    )
    from llm.openai_client import _effective_api_key as _get_openai_key

    # Capture thread-local LLM config from the calling thread
    _azure_cfg = get_azure_config()
    _active_provider = get_active_provider()
    _openai_key = _get_openai_key() if _active_provider == "openai" else ""
    _fe_model = get_frontend_model()
    _fe_temp = get_frontend_temperature()

    chunks = chunk_text(text, chunk_size=_CHUNK_SIZE, chunk_overlap=_CHUNK_OVERLAP)
    # Cap to avoid excessive LLM calls on very large docs
    if len(chunks) > 6:
        chunks = chunks[:6]
    print(f"   BRD chunked into {len(chunks)} segments for parallel feature extraction")

    # Distribute structural hints to relevant chunks
    def _hints_for_chunk(chunk_text: str) -> List[str]:
        relevant = []
        chunk_lower = chunk_text.lower()
        for h in structural_hints:
            # Check if the hint content appears in this chunk
            content = h.split("] ", 1)[-1].lower() if "] " in h else h.lower()
            if content[:40] in chunk_lower:
                relevant.append(h)
        return relevant

    def _with_llm_config(fn, *args):
        if _azure_cfg.get("endpoint"):
            set_azure_config(endpoint=_azure_cfg["endpoint"], api_key=_azure_cfg.get("api_key"), provider="azure_foundry")
        elif _active_provider == "openai" and _openai_key:
            set_openai_config(_openai_key)
        if _fe_model:
            set_frontend_model(_fe_model, temperature=_fe_temp)
        return fn(*args)

    all_features = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(len(chunks), 3)) as executor:
        futures = {
            executor.submit(_with_llm_config, _extract_features_from_chunk, c, domain, _hints_for_chunk(c)): i
            for i, c in enumerate(chunks)
        }
        for future in concurrent.futures.as_completed(futures):
            idx = futures[future]
            try:
                feats = future.result(timeout=60)
                print(f"   Chunk {idx+1}/{len(chunks)}: extracted {len(feats)} features")
                all_features.extend(feats)
            except concurrent.futures.TimeoutError:
                print(f"   Chunk {idx+1}/{len(chunks)} TIMEOUT (60s) — skipping this chunk")
            except concurrent.futures.CancelledError as e:
                print(f"   Chunk {idx+1}/{len(chunks)} cancelled: {e}")
            except Exception as e:
                # Log the exception type for debugging gRPC errors
                exc_type = type(e).__name__
                exc_msg = str(e)
                print(f"   Chunk {idx+1}/{len(chunks)} failed [{exc_type}]: {exc_msg}")
                # If it's a gRPC error, log debug info but continue
                if "InvalidArgument" in exc_type or "grpc" in exc_msg.lower():
                    import traceback
                    print(f"   [DEBUG] Full traceback for chunk {idx+1}:")
                    traceback.print_exc()

    deduped = _deduplicate_features(all_features)
    print(f"   Total unique features after merge: {len(deduped)}")
    return deduped
