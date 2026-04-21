"""
Knowledge Base Client for Perf-Xi

This module provides integration with the centralized Knowledge Base service
for retrieving performance testing standards, benchmarks, and best practices
to augment performance analysis with domain-specific knowledge.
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

    def get_performance_standards(self, domain: str = "global") -> List[dict]:
        """Get performance standards for a specific domain."""
        return self.search(
            query=f"performance testing standards benchmarks SLA {domain}",
            content_types=["performance_standard", "benchmark", "requirement"],
            limit=15,
        )

    def get_load_patterns(self, workload_type: str = "") -> List[dict]:
        """Get load patterns and workload profiles."""
        query = "load testing patterns workload profiles performance"
        if workload_type:
            query = f"{workload_type} {query}"
        return self.search(
            query=query,
            content_types=["load_pattern", "workload_profile", "test_scenario"],
            limit=15,
        )

    def get_performance_metrics(self, system_type: str = "") -> List[dict]:
        """Get performance metrics and thresholds."""
        query = "performance metrics response time throughput latency"
        if system_type:
            query = f"{system_type} {query}"
        return self.search(
            query=query,
            content_types=["metric", "threshold", "sla_requirement"],
            limit=10,
        )


def get_knowledge_client(base_url: Optional[str] = None) -> KnowledgeBaseClient:
    """Get the singleton Knowledge Base client instance."""
    return KnowledgeBaseClient.get_instance(base_url)


def retrieve_knowledge_context(
    domain: str,
    workload_type: str = "",
    project_ids: List[str] = None,
    query: Optional[str] = None,
    enabled: bool = True,
) -> str:
    """
    Retrieve knowledge context for performance analysis.

    Args:
        domain: Industry domain (e.g., 'bfsi', 'ecommerce', 'healthcare')
        workload_type: Type of workload (e.g., 'api', 'web', 'batch')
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
    project_ids = project_ids or ["global"]

    # 1. Get performance standards for the domain
    standards = client.get_performance_standards(domain)
    if standards:
        context_parts.append("## Performance Standards")
        for item in standards[:8]:
            title = item.get("title", "")
            content = item.get("content", "")[:400]
            if title or content:
                context_parts.append(f"- **{title}**: {content}")

    # 2. Get load patterns for the workload type
    if workload_type:
        patterns = client.get_load_patterns(workload_type)
        if patterns:
            context_parts.append(f"\n## {workload_type.title()} Load Patterns")
            for item in patterns[:8]:
                title = item.get("title", "")
                content = item.get("content", "")[:300]
                if title or content:
                    context_parts.append(f"- **{title}**: {content}")

    # 3. Get performance metrics
    metrics = client.get_performance_metrics()
    if metrics:
        context_parts.append("\n## Performance Metrics & Thresholds")
        for item in metrics[:5]:
            title = item.get("title", "")
            content = item.get("content", "")[:300]
            if title or content:
                context_parts.append(f"- **{title}**: {content}")

    # 4. Query-specific search for additional context
    if query:
        query_results = client.search(
            query=f"performance {query}",
            project_ids=project_ids if project_ids != ["global"] else None,
            limit=5,
        )
        if query_results:
            context_parts.append("\n## Additional Context")
            for item in query_results[:5]:
                title = item.get("title", "")
                content = item.get("content", "")[:300]
                if title or content:
                    context_parts.append(f"- **{title}**: {content}")

    return "\n".join(context_parts) if context_parts else ""
