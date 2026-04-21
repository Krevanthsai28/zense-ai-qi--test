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
        project_ids: Optional[List[str]] = None,
        content_types: Optional[List[str]] = None,
        limit: int = 10,
    ) -> List[dict]:
        """Search the Knowledge Base for relevant content."""
        if not self.health_check():
            return []

        try:
            params = {
                "query": query,
                "limit": limit,
            }
            if project_ids:
                params["project_ids"] = ",".join(project_ids)
            if content_types:
                params["content_types"] = ",".join(content_types)

            resp = self._client.get(f"{self.base_url}/api/search/", params=params)
            if resp.status_code == 200:
                data = resp.json()
                return data.get("results", [])
            return []
        except Exception as e:
            print(f"[KB] Search failed: {e}")
            return []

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

    # 4. Query-specific search for additional context
    if query:
        query_results = client.search(
            query=f"security {query}",
            project_ids=project_ids if project_ids != ["global"] else None,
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
