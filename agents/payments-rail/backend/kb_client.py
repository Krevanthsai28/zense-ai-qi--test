"""Knowledge Base client for Payments Rail QE (M7 — Dynamic RAG).

Pulls tenant-specific payment-product context from the shared Knowledge Base
service (port 8009) for the configured `kb_project_ids`. The retrieved
snippets are added to the LLM enrichment prompt so the model can ground
scenarios in client-specific configs (fee schedules, custom rails, internal
SLAs, scheme participation maps, etc.).

If KB is offline or no project IDs are provided, returns an empty list — the
agent always degrades gracefully.
"""
from __future__ import annotations

import os
from typing import Any

import httpx

_KB_BASE_URL = os.getenv("KNOWLEDGE_BASE_URL", "http://localhost:8009").rstrip("/")


def fetch_kb_context(
    *,
    kb_project_ids: list[str],
    query: str,
    top_k: int = 5,
    timeout: float = 10.0,
) -> list[dict[str, Any]]:
    """Retrieve up to `top_k` chunks per project. Returns a flat list of
    {project_id, chunk, source, score?} dicts.
    """
    if not kb_project_ids or not query.strip():
        return []

    chunks: list[dict[str, Any]] = []
    for project_id in kb_project_ids:
        per_project = 0
        try:
            with httpx.Client(timeout=timeout) as client:
                # Knowledge Base exposes hybrid search at POST /api/search with
                # project_id supplied in the request body (mirrors perf-xi /
                # game-xi clients). The previous /projects/{id}/search path
                # does not exist and returned 404.
                r = client.post(
                    f"{_KB_BASE_URL}/api/search",
                    json={
                        "query": query,
                        "project_id": project_id,
                        "limit": top_k,
                        "search_mode": "hybrid",
                    },
                )
                if r.status_code != 200:
                    continue
                data = r.json() or {}
                results = data.get("items") or data.get("results") or data.get("chunks") or []
                for item in results:
                    if not isinstance(item, dict):
                        continue
                    chunks.append({
                        "project_id": project_id,
                        "chunk": item.get("text") or item.get("content") or item.get("chunk", ""),
                        "source": item.get("source") or item.get("document") or item.get("title"),
                        "score": item.get("score"),
                    })
                    per_project += 1
        except (httpx.HTTPError, ValueError) as exc:
            # KB offline or malformed response — skip this project, keep going.
            print(f"[payments-rail kb_client] project={project_id!r} ERROR: {exc}")
            continue
        print(f"[payments-rail kb_client] project={project_id!r} returned {per_project} chunk(s)")
    return chunks


def kb_context_to_prompt_section(chunks: list[dict[str, Any]]) -> str:
    """Format retrieved chunks as a compact prompt section for the LLM."""
    if not chunks:
        return ""
    lines = ["TENANT KNOWLEDGE BASE EXCERPTS (use these to ground scenarios in client-specific configs):"]
    for i, c in enumerate(chunks, start=1):
        source = c.get("source") or c.get("project_id")
        text = (c.get("chunk") or "").strip()
        if not text:
            continue
        if len(text) > 800:
            text = text[:800] + "…"
        lines.append(f"\n[{i}] source={source}\n{text}")
    return "\n".join(lines)
