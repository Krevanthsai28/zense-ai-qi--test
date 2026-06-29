"""
Knowledge Base Client for CaseGeni

Integrates with the ZenseAI Knowledge Base service to retrieve
relevant test case patterns, scenarios, and testing standards.

SECURITY POLICY: This client is READ-ONLY. It must never write, index,
update, or delete documents in Azure AI Search or any connected data source.
Only GET and search (POST /api/search, POST /api/smart-retrieve) calls are
permitted. Any write-like HTTP method (PUT, DELETE, PATCH) against an Azure
Search endpoint will raise a RuntimeError before the request is sent.
"""

import os
import httpx
from typing import Optional, List, Dict, Any

# Default Knowledge Base URL (can be overridden via environment)
KB_BASE_URL = os.getenv("KB_BASE_URL", "http://localhost:8009")

# ── Read-only guard ──────────────────────────────────────────────────────────
_AZURE_SEARCH_WRITE_METHODS = frozenset({"PUT", "DELETE", "PATCH"})
_AZURE_SEARCH_URL_PATTERNS = ("search.windows.net", "azure.search", "azure-cognitive-search")


def _assert_read_only(method: str, url: str) -> None:
    """Raise RuntimeError if a write HTTP method targets an Azure AI Search endpoint."""
    if method.upper() in _AZURE_SEARCH_WRITE_METHODS:
        if any(p in url.lower() for p in _AZURE_SEARCH_URL_PATTERNS):
            raise RuntimeError(
                f"[SECURITY] Blocked {method.upper()} to Azure AI Search: '{url}'. "
                "This client is READ-ONLY. Indexing is managed by the dedicated "
                "offline ingestion pipeline only."
            )


class KnowledgeBaseClient:
    """Client for querying the ZenseAI Knowledge Base service."""

    def __init__(self, base_url: str = None, timeout: float = 30.0, embedding_integration: dict = None, llm_config: dict = None):
        self.base_url = base_url or KB_BASE_URL
        self.timeout = timeout
        self._client = None
        # Prefer embedding_integration (from backend) over llm_config (legacy frontend-built)
        self._embedding_integration = embedding_integration
        self._llm_config = llm_config or {}

    # Keys that are known .env placeholders — never pass these to KB
    _PLACEHOLDER_KEYS = frozenset({
        "enterkeyhere", "enterapikeyhere", "your-api-key", "your_api_key",
        "api-key-here", "apikey", "changeme", "placeholder",
    })

    def _build_integration(self) -> Optional[dict]:
        """Return KB embedding integration block.

        Priority:
        1. Pre-built embedding_integration from backend (preferred)
        2. Build from llm_config if available (legacy/fallback)
        
        The backend-injected version is preferred because raw API keys
        never leave the server in that approach.
        """
        # If embedding_integration was pre-built by the backend, use it directly
        if self._embedding_integration:
            return self._embedding_integration
        
        # Fall back to building from llm_config (legacy)
        cfg = self._llm_config
        provider = cfg.get("provider", "")
        api_key = cfg.get("api_key", "").strip()
        if not api_key or api_key.lower() in self._PLACEHOLDER_KEYS:
            return None
        if provider == "google":
            return {
                "embedding_provider": "google",
                "google_api_key": api_key,
                "google_model": cfg.get("embedding_model") or "models/gemini-embedding-001",
            }
        if provider in ("azure", "azure-foundry", "azure_foundry"):
            embedding_model = cfg.get("embedding_model", "")
            if not embedding_model:
                return None  # Azure requires explicit deployment name
            return {
                "embedding_provider": "azure",
                "azure_api_key": api_key,
                "azure_endpoint": cfg.get("embedding_endpoint") or cfg.get("endpoint", ""),
                "azure_model": embedding_model,
            }
        return None

    def _get_client(self) -> httpx.Client:
        if self._client is None:
            # Wrap the client's request method to enforce the read-only policy
            # before any byte is sent over the wire.
            base_client = httpx.Client(timeout=self.timeout)
            _original_request = base_client.request

            def _guarded_request(method: str, url, **kwargs):
                _assert_read_only(method, str(url))
                return _original_request(method, url, **kwargs)

            base_client.request = _guarded_request  # type: ignore[method-assign]
            self._client = base_client
        return self._client

    def health_check(self) -> bool:
        """Check if Knowledge Base service is available."""
        try:
            response = self._get_client().get(f"{self.base_url}/api/health")
            return response.status_code == 200
        except Exception:
            return False

    def search(
        self,
        query: str,
        project_id: str = "global",
        limit: int = 5,
        search_mode: str = "hybrid",
        content_types: Optional[List[str]] = None,
        min_score: float = 0.3,
    ) -> Dict[str, Any]:
        """
        Search the Knowledge Base for relevant content.
        Tries dynamic RAG (/api/smart-retrieve) first, falls back to /api/search.
        """
        # Try smart-retrieve first (dynamic RAG)
        smart_result = self.smart_search(
            query=query, project_id=project_id, limit=limit,
            page_context="casegeni",
        )
        if smart_result.get("items"):
            return smart_result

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
            integration = self._build_integration()
            if integration:
                payload["integration"] = integration

            response = self._get_client().post(
                f"{self.base_url}/api/search",
                json=payload,
            )
            response.raise_for_status()
            return response.json()
        except Exception as e:
            print(f"[KnowledgeBaseClient] Search failed: {e}")
            return {"items": [], "error": str(e)}

    def smart_search(
        self,
        query: str,
        project_id: str = "global",
        limit: int = 5,
        page_context: str = "casegeni",
        rag_mode: str = "balanced",
    ) -> Dict[str, Any]:
        """
        Dynamic RAG search via /api/smart-retrieve.
        Returns result with 'items' key mapped from 'sources' for backward compatibility.
        """
        try:
            payload = {
                "query": query,
                "project_id": project_id,
                "limit": limit,
                "page_context": page_context,
                "rag_mode": rag_mode,
                "include_global": True,
            }
            integration = self._build_integration()
            if integration:
                payload["integration"] = integration
            response = self._get_client().post(
                f"{self.base_url}/api/smart-retrieve",
                json=payload,
            )
            if response.status_code == 200:
                data = response.json()
                items = [
                    {
                        "title": s.get("title", ""),
                        "content": s.get("content", ""),
                        "agent_source": s.get("agent_source", ""),
                        "content_type": s.get("content_type", ""),
                        "similarity_score": s.get("relevance_score", s.get("similarity_score", 0)),
                        "external_id": s.get("external_id", ""),
                        "external_url": s.get("external_url", ""),
                        "metadata": s.get("metadata", {}),
                    }
                    for s in data.get("sources", [])
                ]
                return {
                    "items": items,
                    "intent": data.get("intent", ""),
                    "rewritten_query": data.get("rewritten_query"),
                    "pipeline_ms": data.get("pipeline_ms", 0),
                }
            return {"items": []}
        except Exception:
            return {"items": []}

    def get_test_patterns(
        self,
        domain: str,
        test_type: str = "functional",
        limit: int = 5,
    ) -> List[Dict[str, Any]]:
        """
        Get relevant test patterns and scenarios for a domain.

        Args:
            domain: Business domain (e.g., "healthcare", "financial", "ecommerce")
            test_type: Type of tests (functional, security, performance)
            limit: Maximum number of results

        Returns:
            List of relevant test patterns from Knowledge Base
        """
        domain_keywords = {
            "healthcare": "healthcare medical HIPAA patient test scenarios",
            "financial": "financial banking PCI-DSS transaction test scenarios",
            "ecommerce": "ecommerce retail checkout payment test scenarios",
            "general": "test case patterns scenarios acceptance criteria Given When Then",
        }
        
        test_keywords = {
            "functional": "functional test cases positive negative boundary edge cases",
            "security": "security testing OWASP injection authentication authorization",
            "performance": "performance load stress scalability response time",
            "compatibility": "cross-browser mobile responsive compatibility testing",
        }
        
        query = f"{domain_keywords.get(domain.lower(), domain_keywords['general'])} {test_keywords.get(test_type.lower(), '')}"
        result = self.search(
            query=query,
            project_id="global",
            limit=limit,
            content_types=["test_case", "test_scenario", "best_practice"],
        )
        return result.get("items", [])

    def get_testing_standards(self, limit: int = 5) -> List[Dict[str, Any]]:
        """
        Get testing standards and best practices.

        Returns:
            List of testing standards from Knowledge Base
        """
        result = self.search(
            query="testing standards best practices test coverage criteria ISTQB IEEE",
            project_id="global",
            limit=limit,
            content_types=["standard", "guideline", "best_practice"],
        )
        return result.get("items", [])

    def close(self):
        """Close the HTTP client."""
        if self._client:
            self._client.close()
            self._client = None


# Singleton instance for reuse
_kb_client: Optional[KnowledgeBaseClient] = None


def get_knowledge_client() -> KnowledgeBaseClient:
    """Get or create the Knowledge Base client singleton."""
    global _kb_client
    if _kb_client is None:
        _kb_client = KnowledgeBaseClient()
    return _kb_client


def retrieve_knowledge_context(
    domain: str,
    test_types: List[str] = None,
    project_ids: List[str] = None,
    query: Optional[str] = None,
    enabled: bool = True,
    embedding_integration: Optional[dict] = None,
) -> str:
    """
    Retrieve knowledge context for CaseGeni test case generation.

    Args:
        domain: Business domain detected
        test_types: Types of tests to generate (functional, security, performance)
        project_ids: List of Knowledge Base projects to query (default: ["global"])
        query: Optional specific search query
        enabled: Whether to enable KB retrieval (default: True)
        embedding_integration: Embedding provider config from backend (Azure or Google)

    Returns:
        Context string from Knowledge Base
    """
    if not enabled:
        print("[Knowledge Base] KB retrieval disabled, skipping.")
        return ""
    
    # Default to global if no projects specified
    if not project_ids:
        project_ids = ["global"]
    
    # Handle legacy single project_id string
    if isinstance(project_ids, str):
        project_ids = [project_ids]

    # Separate connector IDs (e.g. "connector::uuid") from project IDs.
    # Each source type is independent — selecting a connector queries ONLY that
    # connector (e.g. Guidewire via Azure AI Search). "global" and project KBs
    # are only queried when the user explicitly selects them. No auto-merging.
    connector_ids = [pid.replace("connector::", "") for pid in project_ids if pid.startswith("connector::")]
    project_ids = [pid for pid in project_ids if not pid.startswith("connector::")]

    if not test_types:
        test_types = ["functional"]
    
    # Build a per-request client that carries the backend-injected embedding
    # integration so the KB agent uses the same embedding provider/key for 
    # vector search instead of falling back to its own agents/.env placeholder.
    if embedding_integration:
        client = KnowledgeBaseClient(embedding_integration=embedding_integration)
    else:
        client = get_knowledge_client()
    
    # Check if KB is available
    if not client.health_check():
        print("[Knowledge Base] Service not available, skipping KB context retrieval.")
        return ""

    print(f"[Knowledge Base] Retrieving context for domain='{domain}', test_types={test_types}, projects={project_ids}")
    
    context_parts = []
    
    # ── Step 1: Get Global Knowledge if "global" is in projects ──
    if "global" in project_ids:
        # Get testing standards from global
        standards = client.get_testing_standards(limit=3)
        if standards:
            context_parts.append("=== TESTING STANDARDS & BEST PRACTICES ===")
            for item in standards:
                context_parts.append(f"\n📋 {item.get('title', 'Untitled')}")
                content = item.get('content', '')[:400]
                if content:
                    context_parts.append(content)
        
        # Get test patterns for each test type
        for test_type in test_types[:2]:  # Limit to avoid too much context
            patterns = client.get_test_patterns(domain, test_type, limit=2)
            if patterns:
                context_parts.append(f"\n\n=== {test_type.upper()} TEST PATTERNS ===")
                for item in patterns:
                    context_parts.append(f"\n🧪 {item.get('title', 'Untitled')}")
                    content = item.get('content', '')[:300]
                    if content:
                        context_parts.append(content)
    
    # ── Step 2: Get Project-Specific Knowledge for each non-global project ──
    for project_id in project_ids:
        if project_id == "global":
            continue
            
        result = client.search(
            query=f"{domain} test cases scenarios acceptance criteria {' '.join(test_types)}",
            project_id=project_id,
            limit=5,
        )
        if result.get("items"):
            context_parts.append(f"\n\n=== PROJECT KNOWLEDGE ({project_id.upper()}) ===")
            for item in result["items"]:
                context_parts.append(f"\n📁 {item.get('title', 'Untitled')}")
                content = item.get('content', '')[:400]
                if content:
                    context_parts.append(content)

    # ── Step 3: Get Connector-Specific Knowledge (e.g., Azure AI Search) ──
    if connector_ids:
        # Use the AC-derived `query` when provided (more specific than the
        # generic domain phrase) so connector ranking actually surfaces
        # product screen / field / dropdown content for this run.
        connector_query = query or f"{domain} test cases scenarios acceptance criteria {' '.join(test_types)}"
        print(f"[Knowledge Base] Querying connector data sources: {connector_ids} with query='{connector_query[:120]}'")
        payload = {
            "query": connector_query,
            "limit": 8,
            "search_mode": "hybrid",
            "filters": {"data_source_ids": connector_ids, "min_score": 0.15},
        }
        _conn_integration = client._build_integration()
        if _conn_integration:
            payload["integration"] = _conn_integration
        try:
            response = client._get_client().post(f"{client.base_url}/api/search", json=payload)
            if response.status_code == 200:
                items = response.json().get("items") or []
                if items:
                    context_parts.append("\n\n=== CONNECTOR KNOWLEDGE (EXTERNAL DATA SOURCE) ===")
                    for item in items:
                        context_parts.append(f"\n🔗 {item.get('title', 'Untitled')}")
                        # Bumped 500 → 2000 chars: short snippets often truncate
                        # navigation paths and dropdown option lists mid-sentence,
                        # leaving the model unable to use exact values.
                        content = item.get('content', '')[:2000]
                        if content:
                            context_parts.append(content)
        except Exception as e:
            print(f"[Knowledge Base] Connector search failed: {e}")

    # ── Step 4: Handle specific query if provided ──
    if query:
        for pid in project_ids:
            specific_results = client.search(query=query, project_id=pid, limit=2)
            if specific_results.get("items"):
                context_parts.append(f"\n\n=== SEARCH RESULTS ({pid.upper()}) ===")
                for item in specific_results["items"]:
                    context_parts.append(f"\n🔍 {item.get('title', 'Untitled')}")
                    content = item.get('content', '')[:300]
                    if content:
                        context_parts.append(content)
        # Also search connectors with specific query
        if connector_ids:
            _qconn_payload: dict = {"query": query, "limit": 3, "search_mode": "hybrid", "filters": {"data_source_ids": connector_ids, "min_score": 0.15}}
            _qconn_integration = client._build_integration()
            if _qconn_integration:
                _qconn_payload["integration"] = _qconn_integration
            try:
                response = client._get_client().post(f"{client.base_url}/api/search", json=_qconn_payload)
                if response.status_code == 200:
                    items = response.json().get("items") or []
                    if items:
                        context_parts.append("\n\n=== CONNECTOR SEARCH RESULTS ===")
                        for item in items:
                            context_parts.append(f"\n🔍 {item.get('title', 'Untitled')}")
                            content = item.get('content', '')[:300]
                            if content:
                                context_parts.append(content)
            except Exception:
                pass

    context = "\n".join(context_parts)
    
    if context:
        print(f"[Knowledge Base] Retrieved {len(context)} chars of context from projects {project_ids} + connectors {connector_ids}")
    else:
        print("[Knowledge Base] No relevant context found")

    return context
