"""
Knowledge Base Client for DeepSpeci

Integrates with the ZenseAI Knowledge Base service to retrieve
relevant standards, templates, and best practices during requirement analysis.
"""

import os
import httpx
from typing import Optional, List, Dict, Any

# Default Knowledge Base URL (can be overridden via environment)
KB_BASE_URL = os.getenv("KB_BASE_URL", "http://localhost:8009")

# Projects with at most this many items get ALL their content included
# (no similarity ranking, so nothing can be dropped) instead of top-K search.
# Above this, top-K search is used since exhaustive inclusion would blow up
# prompt size for little added benefit.
SMALL_PROJECT_ITEM_THRESHOLD = 150

def get_embedding_integration_config() -> Optional[Dict[str, Any]]:
    """
    Load embedding integration config from environment variables.
    Used as a fallback when backend doesn't inject config (e.g., local development).
    
    In production, the backend ALWAYS injects embedding_integration in the state,
    so this fallback is rarely needed.
    """
    # Try to load Azure embedding config from env (e.g., for local testing without backend)
    azure_endpoint = os.getenv("AZURE_EMBEDDING_ENDPOINT")
    azure_key = os.getenv("AZURE_EMBEDDING_KEY")
    
    if azure_endpoint and azure_key:
        azure_model = os.getenv("AZURE_EMBEDDING_MODEL", "text-embedding-3-large-demo")
        return {
            "embedding_provider": "azure",
            "azure_endpoint": azure_endpoint,
            "azure_api_key": azure_key,
            "azure_model": azure_model,
        }
    
    # Try to load Google Gemini config (fallback to env)
    google_key = os.getenv("GOOGLE_API_KEY")
    if google_key and google_key != "enterkeyhere":  # Avoid placeholder key
        return {
            "embedding_provider": "google",
            "google_api_key": google_key,
        }
    
    # No valid config found in environment
    return None



class KnowledgeBaseClient:
    """Client for querying the ZenseAI Knowledge Base service."""

    def __init__(self, base_url: str = None, timeout: float = 30.0):
        self.base_url = base_url or KB_BASE_URL
        self.timeout = timeout
        self._client = None

    def _get_client(self) -> httpx.Client:
        if self._client is None:
            self._client = httpx.Client(timeout=self.timeout)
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
        min_score: float = 0.1,
        data_source_ids: Optional[List[str]] = None,
        integration: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Search the Knowledge Base for relevant content.

        Uses hybrid `/api/search` directly because the smart-retrieve
        rerank/intent stage was filtering project-scoped chunks down to
        zero in practice. Hybrid search reliably returns project chunks
        (matches what CaseGeni / payments-rail do).
        
        Args:
            integration: Optional embedding integration config (provider, keys, etc.)
                        to override KB default. If not provided, KB uses its default.
        """
        try:
            payload = {
                "query": query,
                "project_id": project_id,
                "limit": limit,
                "search_mode": search_mode,
                "filters": {"min_score": min_score},
            }
            if content_types:
                payload["content_types"] = content_types
            if data_source_ids:
                payload["filters"]["data_source_ids"] = data_source_ids
            if integration:
                payload["integration"] = integration

            response = self._get_client().post(
                f"{self.base_url}/api/search",
                json=payload,
            )
            response.raise_for_status()
            data = response.json() or {}
            # Normalize: /api/search may return 'items', 'results', or 'chunks'.
            items = data.get("items") or data.get("results") or data.get("chunks") or []
            # Map fields to the shape downstream callers expect.
            norm = [
                {
                    "title": it.get("title") or it.get("source") or it.get("document") or "",
                    "content": it.get("content") or it.get("text") or it.get("chunk") or "",
                    "agent_source": it.get("agent_source", ""),
                    "content_type": it.get("content_type", ""),
                    "similarity_score": it.get("score") or it.get("similarity_score") or 0,
                    "external_id": it.get("external_id", ""),
                    "external_url": it.get("external_url", ""),
                    "metadata": it.get("metadata", {}),
                }
                for it in items
                if isinstance(it, dict)
            ]
            print(
                f"[KnowledgeBaseClient] /api/search project={project_id!r} "
                f"query={query[:60]!r} returned {len(norm)} item(s)"
            )
            return {"items": norm}
        except Exception as e:
            print(f"[KnowledgeBaseClient] Search failed (project={project_id!r}): {e}")
            return {"items": [], "error": str(e)}

    def list_all_items(self, project_id: str, limit: int) -> Dict[str, Any]:
        """
        List up to `limit` items for a project with NO similarity ranking —
        used to fetch a project's entire content when it's small enough that
        exhaustive inclusion beats top-K search (top-K can drop a fact-bearing
        chunk that never scores highly enough against a generic query).

        Returns {"items": [...], "total_count": int}. total_count reflects the
        project's TRUE total regardless of `limit`, so callers can tell
        whether this call actually captured everything.
        """
        try:
            response = self._get_client().get(
                f"{self.base_url}/api/items/{project_id}",
                params={"limit": limit},
            )
            response.raise_for_status()
            data = response.json() or {}
            items = data.get("items") or data.get("results") or data.get("chunks") or []
            norm = [
                {
                    "title": it.get("title") or it.get("source") or it.get("document") or "",
                    "content": it.get("content") or it.get("text") or it.get("chunk") or "",
                    "agent_source": it.get("agent_source", ""),
                    "content_type": it.get("content_type", ""),
                    "similarity_score": it.get("score") or it.get("similarity_score") or None,
                    "external_id": it.get("external_id", ""),
                    "external_url": it.get("external_url", ""),
                    "metadata": it.get("metadata", {}),
                }
                for it in items
                if isinstance(it, dict)
            ]
            total_count = data.get("total_count", len(norm))
            print(
                f"[KnowledgeBaseClient] /api/items project={project_id!r} "
                f"returned {len(norm)}/{total_count} item(s)"
            )
            return {"items": norm, "total_count": total_count}
        except Exception as e:
            print(f"[KnowledgeBaseClient] list_all_items failed (project={project_id!r}): {e}")
            return {"items": [], "total_count": 0, "error": str(e)}

    def smart_search(
        self,
        query: str,
        project_id: str = "global",
        limit: int = 5,
        page_context: str = "deepspeci",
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
            response = self._get_client().post(
                f"{self.base_url}/api/smart-retrieve",
                json=payload,
            )
            if response.status_code == 200:
                data = response.json()
                # Map 'sources' to 'items' for backward compatibility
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

    def get_standards_for_domain(
        self,
        domain: str,
        limit: int = 5,
        integration: Optional[Dict[str, Any]] = None,
    ) -> List[Dict[str, Any]]:
        """
        Get relevant standards and regulations for a specific domain.

        Args:
            domain: Business domain (e.g., "healthcare", "financial", "ecommerce")
            limit: Maximum number of results
            integration: Optional embedding integration config (provider, keys, etc.)

        Returns:
            List of relevant standards/regulations from Knowledge Base
        """
        # Build domain-specific query
        domain_keywords = {
            "healthcare": "HIPAA HITECH FDA HL7 FHIR healthcare medical patient privacy",
            "financial": "PCI-DSS SOX GLBA Basel AML KYC financial banking compliance",
            "ecommerce": "PCI-DSS GDPR CCPA WCAG ecommerce retail payment accessibility",
            "general": "software requirements best practices INVEST user stories acceptance criteria",
        }
        
        query = domain_keywords.get(domain.lower(), domain_keywords["general"])
        result = self.search(
            query=query,
            project_id="global",
            limit=limit,
            content_types=["standard", "regulation", "best_practice"],
            integration=integration,
        )
        return result.get("items", [])

    def get_requirement_templates(
        self,
        doc_type: str = "brd",
        limit: int = 3,
        integration: Optional[Dict[str, Any]] = None,
    ) -> List[Dict[str, Any]]:
        """
        Get requirement templates based on document type.
        
        Args:
            doc_type: Document type (brd, technical_spec, user_story)
            limit: Maximum number of results
            integration: Optional embedding integration config (provider, keys, etc.)

        Returns:
            List of relevant templates from Knowledge Base
        """
        doc_queries = {
            "brd": "BRD business requirements document template format structure",
            "technical": "technical specification template API design system architecture",
            "user_story": "user story template INVEST acceptance criteria Given When Then",
        }
        
        query = doc_queries.get(doc_type.lower(), doc_queries["brd"])
        result = self.search(
            query=query,
            project_id="global",
            limit=limit,
            content_types=["template", "guideline"],
            integration=integration,
        )
        return result.get("items", [])

    def get_quality_guidelines(self, limit: int = 5, integration: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
        """
        Get quality guidelines for requirement analysis.

        Returns:
            List of quality guidelines from Knowledge Base
        """
        result = self.search(
            query="requirement quality 6Cs clarity completeness consistency testability INVEST",
            project_id="global",
            limit=limit,
            content_types=["best_practice", "guideline", "checklist"],
            integration=integration,
        )
        return result.get("items", [])

    def build_context_for_analysis(
        self,
        domain: str,
        doc_type: str,
        include_standards: bool = True,
        include_templates: bool = True,
        include_quality: bool = True,
    ) -> str:
        """
        Build a comprehensive context string from Knowledge Base for requirement analysis.

        Args:
            domain: Business domain
            doc_type: Document type being analyzed
            include_standards: Include domain standards/regulations
            include_templates: Include relevant templates
            include_quality: Include quality guidelines

        Returns:
            Formatted context string to augment LLM prompts
        """
        context_parts = []

        if include_standards:
            standards = self.get_standards_for_domain(domain, limit=3)
            if standards:
                context_parts.append("=== DOMAIN STANDARDS & REGULATIONS ===")
                for item in standards:
                    context_parts.append(f"\n📋 {item.get('title', 'Untitled')}")
                    content = item.get('content', '')[:500]
                    if content:
                        context_parts.append(content)

        if include_templates:
            templates = self.get_requirement_templates(doc_type, limit=2)
            if templates:
                context_parts.append("\n\n=== REQUIREMENT TEMPLATES ===")
                for item in templates:
                    context_parts.append(f"\n📝 {item.get('title', 'Untitled')}")
                    content = item.get('content', '')[:400]
                    if content:
                        context_parts.append(content)

        if include_quality:
            guidelines = self.get_quality_guidelines(limit=2)
            if guidelines:
                context_parts.append("\n\n=== QUALITY GUIDELINES ===")
                for item in guidelines:
                    context_parts.append(f"\n✅ {item.get('title', 'Untitled')}")
                    content = item.get('content', '')[:400]
                    if content:
                        context_parts.append(content)

        return "\n".join(context_parts) if context_parts else ""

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
    doc_type: str,
    project_ids: list[str] = None,
    query: Optional[str] = None,
    enabled: bool = True,
    integration: Optional[Dict[str, Any]] = None,
) -> str:
    """
    Convenience function to retrieve knowledge context for DeepSpeci.

    Args:
        domain: Business domain detected
        doc_type: Document type (brd, technical, user_story)
        project_ids: List of Knowledge Base projects to query (default: ["global"])
        query: Optional specific search query
        enabled: Whether to enable KB retrieval (default: True)
        integration: Optional embedding integration config (provider, keys, model, etc.)
                    to override KB default. If not provided, loads from environment.

    Returns:
        Context string from Knowledge Base
    """
    if not enabled:
        print("[Knowledge Base] KB retrieval disabled, skipping.")
        return ""
    
    # Log whether backend provided embedding config
    if integration:
        provider = integration.get("embedding_provider", "unknown")
        print(f"[Knowledge Base] Using backend-injected embedding config: provider={provider}", flush=True)
    else:
        print("[Knowledge Base] No embedding integration provided - KB will use agents/.env defaults", flush=True)
    
    # Default to global if no projects specified
    if not project_ids:
        project_ids = ["global"]
    
    # Handle legacy single project_id string
    if isinstance(project_ids, str):
        project_ids = [project_ids]

    # Separate connector IDs from project IDs
    connector_ids = [pid.replace("connector::", "") for pid in project_ids if pid.startswith("connector::")]
    project_ids = [pid for pid in project_ids if not pid.startswith("connector::")]
    
    client = get_knowledge_client()
    
    # Check if KB is available
    if not client.health_check():
        print("[Knowledge Base] Service not available, skipping KB context retrieval.", flush=True)
        return ""

    print(f"[Knowledge Base] Retrieving context for domain='{domain}', doc_type='{doc_type}', projects={project_ids}", flush=True)
    
    context_parts = []
    
    # ── Step 1: Get Global Knowledge if "global" is in projects ──
    if "global" in project_ids:
        # Get domain-specific standards from global
        global_standards = client.get_standards_for_domain(domain, limit=3, integration=integration)
        if global_standards:
            context_parts.append("=== GLOBAL STANDARDS & REGULATIONS ===")
            for item in global_standards:
                context_parts.append(f"\n📋 {item.get('title', 'Untitled')}")
                content = item.get('content', '')[:400]
                if content:
                    context_parts.append(content)
        
        # Get quality guidelines from global
        guidelines = client.get_quality_guidelines(limit=2, integration=integration)
        if guidelines:
            context_parts.append("\n\n=== QUALITY GUIDELINES (GLOBAL) ===")
            for item in guidelines:
                context_parts.append(f"\n✅ {item.get('title', 'Untitled')}")
                content = item.get('content', '')[:300]
                if content:
                    context_parts.append(content)
        
        # Get requirement templates from global
        templates = client.get_requirement_templates(doc_type, limit=2, integration=integration)
        if templates:
            context_parts.append("\n\n=== REQUIREMENT TEMPLATES (GLOBAL) ===")
            for item in templates:
                context_parts.append(f"\n📝 {item.get('title', 'Untitled')}")
                content = item.get('content', '')[:300]
                if content:
                    context_parts.append(content)
    
    # ── Step 2: Get Project-Specific Knowledge for each non-global project ──
    # Prefer the caller-supplied query (typically the source document text) so
    # search matches on actual content instead of generic domain/doc_type terms.
    project_query = query or f"{domain} {doc_type} requirements guidelines templates acceptance criteria"
    for project_id in project_ids:
        if project_id == "global":
            continue  # Already handled above

        # Small projects: include EVERYTHING, no similarity ranking — top-K
        # search can drop a fact-bearing chunk (e.g. one field's validation
        # rule) that never scores highly enough against a generic query.
        # Large projects: fall back to top-K search to bound prompt size.
        listing = client.list_all_items(project_id, limit=SMALL_PROJECT_ITEM_THRESHOLD + 1)
        total_count = listing.get("total_count", 0)
        if listing.get("items") and total_count <= SMALL_PROJECT_ITEM_THRESHOLD:
            print(
                f"[Knowledge Base] Project '{project_id}' has {total_count} items "
                f"(<= {SMALL_PROJECT_ITEM_THRESHOLD}) — including ALL of them, no ranking",
                flush=True,
            )
            context_parts.append(
                f"\n\n=== PROJECT KNOWLEDGE ({project_id.upper()}) — ALL {total_count} ITEMS ==="
            )
            for item in listing["items"]:
                context_parts.append(f"\n📁 {item.get('title', 'Untitled')}")
                content = item.get('content', '')[:2000]
                if content:
                    context_parts.append(content)
            continue

        result = client.search(
            query=project_query,
            project_id=project_id,
            limit=8,  # Wide enough that a multi-field story (e.g. first name +
                      # surname + phone) doesn't have one field's chunk squeezed
                      # out by others competing for a small top-N.
            min_score=0.1,  # Semantic similarity threshold (lower = more results)
            integration=integration,  # Pass embedding config for correct provider
        )
        if result.get("items"):
            context_parts.append(f"\n\n=== PROJECT KNOWLEDGE ({project_id.upper()}) ===")
            for item in result["items"]:
                context_parts.append(f"\n📁 {item.get('title', 'Untitled')}")
                content = item.get('content', '')[:400]
                if content:
                    context_parts.append(content)

    # ── Step 3: Get Connector-Specific Knowledge (e.g., Azure AI Search / Guidewire) ──
    # Also prefers the caller-supplied query for the same reason as Step 2.
    if connector_ids:
        connector_query = query or f"{domain} {doc_type} requirements guidelines acceptance criteria"
        print(f"[Knowledge Base] Querying connector data sources: {connector_ids}", flush=True)
        result = client.search(
            query=connector_query,
            project_id=None,
            limit=8,
            min_score=0.15,  # Lower threshold for external connector docs
            data_source_ids=connector_ids,
            integration=integration,  # Pass embedding config for correct provider
        )
        if result.get("items"):
            context_parts.append("\n\n=== CONNECTOR KNOWLEDGE (EXTERNAL DATA SOURCE) ===")
            for item in result["items"]:
                context_parts.append(f"\n🔗 {item.get('title', 'Untitled')}")
                content = item.get('content', '')[:500]
                if content:
                    context_parts.append(content)

    context = "\n".join(context_parts)
    
    if context:
        print(f"[Knowledge Base] Retrieved {len(context)} chars of context from projects {project_ids} + connectors {connector_ids}", flush=True)
    else:
        print("[Knowledge Base] No relevant context found", flush=True)

    return context
