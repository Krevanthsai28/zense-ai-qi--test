"""Knowledge Base client for Defect Intelligence.

Retrieves known defect patterns, root causes, and recommended fixes
from the ZenseAI Knowledge Base service so the failure clusterer (A2)
can bias its categorisation toward established patterns.
"""

from __future__ import annotations

import os
from typing import Any

import httpx

KB_BASE_URL = os.getenv("KB_BASE_URL", "http://localhost:8009")

# Queries we issue against each KB project to surface relevant defect patterns.
# The KB is populated by Defect Intelligence's autoIngestToKB on each run, plus
# anything global the user has added (standards, taxonomies, postmortems).
_DEFECT_QUERIES = [
    "defect pattern root cause recommended fix",
    "test failure category script issue application bug environment data",
    "recurring error signature systemic weakness",
]


class _Client:
    def __init__(self, base_url: str = KB_BASE_URL, timeout: float = 8.0):
        self.base_url = base_url
        self._http = httpx.Client(timeout=timeout)

    def health_check(self) -> bool:
        try:
            r = self._http.get(f"{self.base_url}/api/health")
            return r.status_code == 200
        except Exception:
            return False

    def search(self, query: str, project_id: str, limit: int = 5) -> list[dict[str, Any]]:
        # Try smart-retrieve first (dynamic RAG)
        try:
            r = self._http.post(
                f"{self.base_url}/api/smart-retrieve",
                json={
                    "query": query,
                    "project_id": project_id,
                    "limit": limit,
                    "page_context": "defect_intelligence",
                    "rag_mode": "balanced",
                    "include_global": project_id != "global",
                },
            )
            if r.status_code == 200:
                data = r.json()
                sources = data.get("sources") or []
                if sources:
                    return [
                        {
                            "title": s.get("title", ""),
                            "content": s.get("content", ""),
                            "score": s.get("relevance_score", s.get("similarity_score", 0)),
                        }
                        for s in sources
                    ]
        except Exception:
            pass

        # Fallback to /api/search
        try:
            r = self._http.post(
                f"{self.base_url}/api/search",
                json={
                    "query": query,
                    "project_id": project_id,
                    "limit": limit,
                    "search_mode": "hybrid",
                    "min_score": 0.3,
                },
            )
            if r.status_code == 200:
                items = r.json().get("items") or []
                return [
                    {
                        "title": i.get("title", ""),
                        "content": i.get("content", ""),
                        "score": i.get("similarity_score", 0),
                    }
                    for i in items
                ]
        except Exception:
            pass

        return []


def retrieve_defect_kb_context(
    project_ids: list[str] | None,
    enabled: bool,
    file_summary: str = "",
    max_items: int = 8,
    max_chars: int = 6000,
) -> str:
    """Build a `<known_defect_patterns>` block from the selected KB projects.

    Returns "" if disabled, no projects, KB unreachable, or no hits — the
    caller (A2 clusterer) treats empty string as "no KB context".
    """
    if not enabled or not project_ids:
        return ""

    # Normalise legacy single-string input
    if isinstance(project_ids, str):
        project_ids = [project_ids]

    client = _Client()
    if not client.health_check():
        print("[DefectIntel KB] Service unreachable, skipping KB context.")
        return ""

    # Use file_summary as a hint to find pattern hits relevant to *this* report
    queries = list(_DEFECT_QUERIES)
    if file_summary:
        queries.insert(0, file_summary[:300])

    seen_titles: set[str] = set()
    hits: list[dict[str, Any]] = []
    for pid in project_ids:
        for q in queries:
            if len(hits) >= max_items:
                break
            for item in client.search(q, project_id=pid, limit=3):
                title = (item.get("title") or "").strip()
                if not title or title in seen_titles:
                    continue
                seen_titles.add(title)
                hits.append({**item, "project_id": pid})
                if len(hits) >= max_items:
                    break
        if len(hits) >= max_items:
            break

    if not hits:
        print(f"[DefectIntel KB] No relevant context found in projects {project_ids}.")
        return ""

    parts: list[str] = ["<known_defect_patterns>"]
    parts.append(
        "The following defect patterns from prior runs and curated standards are "
        "known to recur in this codebase / domain. Use them to bias your category "
        "assignment, root-cause phrasing, and recommended-fix suggestions toward "
        "consistency with established patterns. Do NOT invent matches — only align "
        "when the pattern genuinely fits the failure."
    )
    used = 0
    for h in hits:
        block = (
            f"\n— [{h['project_id']}] {h['title']}\n"
            f"  {(h.get('content') or '')[:600].strip()}"
        )
        if used + len(block) > max_chars:
            break
        parts.append(block)
        used += len(block)
    parts.append("\n</known_defect_patterns>")

    out = "\n".join(parts)
    print(f"[DefectIntel KB] Built KB context: {len(out)} chars from {len(hits)} hits across {project_ids}.")
    return out
