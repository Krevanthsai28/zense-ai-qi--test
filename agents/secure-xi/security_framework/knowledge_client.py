"""
Knowledge Base Client for Secure-Xi

This module provides integration with the centralized Knowledge Base service
for retrieving security standards, compliance guidelines, and security test patterns
to augment security analysis with domain-specific knowledge.
"""

from __future__ import annotations

import os
from typing import Optional, List

import httpx


# Default Knowledge Service URL (can be overridden by env var)
KB_SERVICE_URL = os.getenv("KNOWLEDGE_SERVICE_URL", "http://localhost:8009")


class KnowledgeBaseClient:
    """Client for interacting with the Knowledge Base service."""

    _instance: Optional["KnowledgeBaseClient"] = None

    def __init__(self, base_url: Optional[str] = None):
        self.base_url = (base_url or KB_SERVICE_URL).rstrip("/")
        self._client = httpx.Client(timeout=30.0)
        self._is_healthy: Optional[bool] = None

    @classmethod
    def get_instance(cls, base_url: Optional[str] = None) -> "KnowledgeBaseClient":
        """Get singleton instance of the client."""
        if cls._instance is None:
            cls._instance = cls(base_url)
        return cls._instance

    def health_check(self) -> bool:
        """Check if the Knowledge Base service is available."""
        try:
            resp = self._client.get(f"{self.base_url}/health", timeout=5.0)
            self._is_healthy = resp.status_code == 200
            return self._is_healthy
        except Exception:
            self._is_healthy = False
            return False

    def search(
        self,
        query: str,
        project_id: str = "global",
        content_types: Optional[List[str]] = None,
        limit: int = 10,
        search_mode: str = "hybrid",
        min_score: float = 0.3,
    ) -> List[dict]:
        """Search the Knowledge Base. Tries smart-retrieve first, falls back to /api/search."""
        # Try dynamic RAG first
        smart = self.smart_search(query=query, project_id=project_id, limit=limit, page_context="secure-xi")
        if smart:
            return smart

        # Fallback to legacy /api/search
        try:
            payload = {
                "query": query,
                "project_id": project_id,
                "limit": limit,
                "search_mode": search_mode,
                "min_score": min_score,
            }
            if content_types:
                payload["content_types"] = content_types

            resp = self._client.post(f"{self.base_url}/api/search", json=payload)
            if resp.status_code == 200:
                data = resp.json()
                return data.get("items", data.get("results", []))
            return []
        except Exception as e:
            print(f"[KB] Search failed: {e}")
            return []

    def smart_search(
        self,
        query: str,
        project_id: str = "global",
        limit: int = 10,
        page_context: str = "secure-xi",
        rag_mode: str = "balanced",
    ) -> List[dict]:
        """Dynamic RAG search via /api/smart-retrieve with backward-compatible output."""
        try:
            payload = {
                "query": query,
                "project_id": project_id,
                "limit": limit,
                "page_context": page_context,
                "rag_mode": rag_mode,
                "include_global": True,
            }
            resp = self._client.post(f"{self.base_url}/api/smart-retrieve", json=payload)
            if resp.status_code == 200:
                data = resp.json()
                return [
                    {
                        "title": s.get("title", ""),
                        "content": s.get("content", ""),
                        "agent_source": s.get("agent_source", ""),
                        "content_type": s.get("content_type", ""),
                        "similarity_score": s.get("relevance_score", s.get("similarity_score", 0)),
                        "metadata": s.get("metadata", {}),
                    }
                    for s in data.get("sources", [])
                ]
            return []
        except Exception:
            return []

    def search_multi_project(
        self,
        query: str,
        project_ids: List[str],
        limit: int = 5,
        content_types: Optional[List[str]] = None,
    ) -> List[dict]:
        """Search across multiple KB projects and merge results."""
        all_items = []
        for pid in project_ids:
            items = self.search(query=query, project_id=pid, limit=limit, content_types=content_types)
            all_items.extend(items)
        # Deduplicate by title and sort by similarity score
        seen = set()
        unique = []
        for item in all_items:
            key = item.get("title", "") + item.get("content", "")[:100]
            if key not in seen:
                seen.add(key)
                unique.append(item)
        unique.sort(key=lambda x: x.get("similarity_score", 0), reverse=True)
        return unique[:limit]

    def get_security_standards(self, domain: str = "global") -> List[dict]:
        """Get security standards for a specific domain."""
        return self.search(
            query=f"security standards compliance requirements {domain}",
            content_types=["security_standard", "compliance_guideline", "requirement"],
            limit=15,
        )

    def get_vulnerability_patterns(self, category: str = "") -> List[dict]:
        """Get known vulnerability patterns and test cases."""
        query = "vulnerability security testing patterns OWASP"
        if category:
            query = f"{category} {query}"
        return self.search(
            query=query,
            content_types=["vulnerability_pattern", "security_test", "test_case"],
            limit=15,
        )

    def get_compliance_requirements(self, standard: str = "") -> List[dict]:
        """Get compliance requirements for specific standards (OWASP, PCI-DSS, etc.)."""
        query = "compliance security requirements controls"
        if standard:
            query = f"{standard} {query}"
        return self.search(
            query=query,
            content_types=["compliance_requirement", "security_control", "requirement"],
            limit=15,
        )


def get_knowledge_client(base_url: Optional[str] = None) -> KnowledgeBaseClient:
    """Get the singleton Knowledge Base client instance."""
    return KnowledgeBaseClient.get_instance(base_url)


def retrieve_knowledge_context(
    domain: str,
    security_categories: List[str] = None,
    project_ids: List[str] = None,
    query: Optional[str] = None,
    enabled: bool = True,
) -> str:
    """
    Retrieve knowledge context for security analysis.

    Args:
        domain: Industry domain (e.g., 'bfsi', 'healthcare', 'retail')
        security_categories: Security categories to focus on (e.g., ['authentication', 'encryption'])
        project_ids: Specific KB project IDs to query
        query: Additional query text for semantic search
        enabled: Whether KB retrieval is enabled

    Returns:
        Formatted context string for LLM augmentation, or empty string if disabled/unavailable
    """
    if not enabled:
        return ""

    client = get_knowledge_client()
    if not client.health_check():
        return ""

    context_parts = []
    security_categories = security_categories or []
    project_ids = project_ids or ["global"]

    # 1. Get security standards for the domain
    standards = client.get_security_standards(domain)
    if standards:
        context_parts.append("## Security Standards and Guidelines")
        for item in standards[:8]:
            title = item.get("title", "")
            content = item.get("content", "")[:400]
            if title or content:
                context_parts.append(f"- **{title}**: {content}")

    # 2. Get vulnerability patterns for each security category
    for category in security_categories[:5]:  # Limit categories
        patterns = client.get_vulnerability_patterns(category)
        if patterns:
            context_parts.append(f"\n## {category.title()} Security Patterns")
            for item in patterns[:5]:
                title = item.get("title", "")
                content = item.get("content", "")[:300]
                if title or content:
                    context_parts.append(f"- **{title}**: {content}")

    # 3. Get compliance requirements if domain-specific
    if domain and domain != "other":
        compliance = client.get_compliance_requirements(domain)
        if compliance:
            context_parts.append(f"\n## {domain.upper()} Compliance Requirements")
            for item in compliance[:5]:
                title = item.get("title", "")
                content = item.get("content", "")[:300]
                if title or content:
                    context_parts.append(f"- **{title}**: {content}")

    # 4. Query-specific search across selected projects
    if query:
        query_results = client.search_multi_project(
            query=f"security {query}",
            project_ids=project_ids,
            limit=5,
        )
        if query_results:
            context_parts.append("\n## Additional Security Context")
            for item in query_results[:5]:
                title = item.get("title", "")
                content = item.get("content", "")[:300]
                if title or content:
                    context_parts.append(f"- **{title}**: {content}")

    return "\n".join(context_parts) if context_parts else ""
