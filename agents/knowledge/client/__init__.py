"""
ZenseAI.QI Knowledge Client SDK

A Python client for agents to interact with the Knowledge Service.
This SDK provides a simple interface for ingesting, retrieving, and
searching knowledge across the shared knowledge base.

Usage:
    from knowledge.client import KnowledgeClient
    
    async with KnowledgeClient() as kb:
        # Ingest content
        await kb.ingest(
            project_id="my-project",
            items=[
                {"title": "User Story 1", "content": "...", "content_type": "user_story"},
            ],
            agent_source="deepspeci",
        )
        
        # Retrieve relevant content
        results = await kb.retrieve(
            project_id="my-project",
            query="user authentication",
            limit=10,
        )
        
        # Search with filters
        results = await kb.search(
            query="login feature",
            agent_source=["casegeni"],
            content_type=["test_case"],
        )
"""

import os
from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional, Union
from urllib.parse import urljoin

import httpx


class AgentSource(str, Enum):
    """Supported agent sources."""
    DEEPSPECI = "deepspeci"
    CASEGENI = "casegeni"
    SECURE_XI = "secure_xi"
    PERF_XI = "perf_xi"
    GAME_XI = "game_xi"
    AUTO_PLAYPILOT = "auto_playpilot"
    ACCESSIBILITY = "accessibility"
    EXTERNAL = "external"


class ContentType(str, Enum):
    """Supported content types."""
    REQUIREMENT = "requirement"
    USER_STORY = "user_story"
    TEST_CASE = "test_case"
    BUG = "bug"
    DOCUMENTATION = "documentation"
    CODE = "code"
    SECURITY_FINDING = "security_finding"
    PERFORMANCE_METRIC = "performance_metric"
    ACCESSIBILITY_ISSUE = "accessibility_issue"


@dataclass
class KnowledgeItem:
    """A knowledge item returned from retrieval/search."""
    id: str
    title: str
    content: str
    content_type: ContentType
    agent_source: AgentSource
    similarity_score: float = 0.0
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass
class IngestItem:
    """An item to ingest into the knowledge base."""
    title: str
    content: str
    content_type: Union[ContentType, str]
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        """Convert to dictionary for API request."""
        return {
            "title": self.title,
            "content": self.content,
            "content_type": self.content_type.value if isinstance(self.content_type, ContentType) else self.content_type,
            "external_id": self.external_id,
            "external_url": self.external_url,
            "metadata": self.metadata,
        }


@dataclass
class Relationship:
    """A relationship between knowledge items."""
    source_id: str
    target_id: str
    relationship_type: str  # "traces_to", "tests", "implements", "related_to"
    confidence_score: float = 1.0

    def to_dict(self) -> Dict[str, Any]:
        """Convert to dictionary for API request."""
        return {
            "source_id": self.source_id,
            "target_id": self.target_id,
            "relationship_type": self.relationship_type,
            "confidence_score": self.confidence_score,
        }


@dataclass
class RetrieveFilters:
    """Filters for retrieval requests."""
    agent_source: Optional[List[AgentSource]] = None
    content_type: Optional[List[ContentType]] = None
    external_id: Optional[str] = None
    min_score: float = 0.0

    def to_dict(self) -> Dict[str, Any]:
        """Convert to dictionary for API request."""
        return {
            "agent_source": [a.value for a in self.agent_source] if self.agent_source else None,
            "content_type": [c.value for c in self.content_type] if self.content_type else None,
            "external_id": self.external_id,
            "min_score": self.min_score,
        }


class KnowledgeClient:
    """
    Client for interacting with the Knowledge Service.
    
    Environment Variables:
        KB_SERVICE_URL: Knowledge service URL (default: http://localhost:8009)
        KB_API_TIMEOUT: Request timeout in seconds (default: 30)
    """

    def __init__(
        self,
        base_url: Optional[str] = None,
        timeout: float = 30.0,
    ):
        """
        Initialize the Knowledge Client.
        
        Args:
            base_url: Knowledge service URL. Defaults to KB_SERVICE_URL env var.
            timeout: Request timeout in seconds.
        """
        self.base_url = base_url or os.environ.get("KB_SERVICE_URL", "http://localhost:8009")
        self.timeout = float(os.environ.get("KB_API_TIMEOUT", timeout))
        self._client: Optional[httpx.AsyncClient] = None

    async def __aenter__(self) -> "KnowledgeClient":
        """Async context manager entry."""
        verify_ssl = os.environ.get("KB_SSL_VERIFY", "false").lower() in ("true", "1", "yes")
        self._client = httpx.AsyncClient(
            base_url=self.base_url,
            timeout=self.timeout,
            headers={"Content-Type": "application/json"},
            verify=verify_ssl,
        )
        return self

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        """Async context manager exit."""
        if self._client:
            await self._client.aclose()
            self._client = None

    async def _ensure_client(self):
        """Ensure HTTP client is initialized."""
        if not self._client:
            verify_ssl = os.environ.get("KB_SSL_VERIFY", "false").lower() in ("true", "1", "yes")
            self._client = httpx.AsyncClient(
                base_url=self.base_url,
                timeout=self.timeout,
                headers={"Content-Type": "application/json"},
                verify=verify_ssl,
            )

    async def close(self):
        """Close the client connection."""
        if self._client:
            await self._client.aclose()
            self._client = None

    # ── Health Check ───────────────────────────────────────────────

    async def health(self) -> Dict[str, Any]:
        """Check service health."""
        await self._ensure_client()
        response = await self._client.get("/api/health")
        response.raise_for_status()
        return response.json()

    # ── Ingest ─────────────────────────────────────────────────────

    async def ingest(
        self,
        project_id: str,
        items: List[Union[IngestItem, Dict[str, Any]]],
        agent_source: Union[AgentSource, str],
        relationships: Optional[List[Union[Relationship, Dict[str, Any]]]] = None,
        create_project_if_missing: bool = True,
    ) -> Dict[str, Any]:
        """
        Ingest content into the knowledge base.
        
        Args:
            project_id: Project identifier.
            items: List of items to ingest.
            agent_source: Source agent (e.g., "deepspeci", "casegeni").
            relationships: Optional relationships between items.
            create_project_if_missing: Create project if it doesn't exist.
            
        Returns:
            Ingest result with statistics.
        """
        await self._ensure_client()

        # Normalize items
        normalized_items = []
        for item in items:
            if isinstance(item, IngestItem):
                normalized_items.append(item.to_dict())
            elif isinstance(item, dict):
                normalized_items.append(item)
            else:
                raise ValueError(f"Invalid item type: {type(item)}")

        # Normalize relationships
        normalized_rels = []
        if relationships:
            for rel in relationships:
                if isinstance(rel, Relationship):
                    normalized_rels.append(rel.to_dict())
                elif isinstance(rel, dict):
                    normalized_rels.append(rel)

        # Build request
        request_data = {
            "project_id": project_id,
            "agent_source": agent_source.value if isinstance(agent_source, AgentSource) else agent_source,
            "items": normalized_items,
            "relationships": normalized_rels,
            "create_project_if_missing": create_project_if_missing,
        }

        response = await self._client.post("/api/ingest", json=request_data)
        response.raise_for_status()
        return response.json()

    async def ingest_story(
        self,
        project_id: str,
        story_id: str,
        title: str,
        description: str,
        acceptance_criteria: Optional[List[str]] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Convenience method to ingest a user story.
        
        Args:
            project_id: Project identifier.
            story_id: Story ID (e.g., "US-001").
            title: Story title.
            description: Story description.
            acceptance_criteria: List of acceptance criteria.
            metadata: Additional metadata.
            
        Returns:
            Ingest result.
        """
        content = description
        if acceptance_criteria:
            ac_text = "\n".join(f"- {ac}" for ac in acceptance_criteria)
            content = f"{description}\n\nAcceptance Criteria:\n{ac_text}"

        item = IngestItem(
            title=f"[{story_id}] {title}",
            content=content,
            content_type=ContentType.USER_STORY,
            external_id=story_id,
            metadata=metadata or {},
        )

        return await self.ingest(
            project_id=project_id,
            items=[item],
            agent_source=AgentSource.DEEPSPECI,
        )

    async def ingest_test_case(
        self,
        project_id: str,
        test_id: str,
        title: str,
        steps: List[str],
        expected_result: str,
        story_id: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Convenience method to ingest a test case.
        
        Args:
            project_id: Project identifier.
            test_id: Test case ID (e.g., "TC-001").
            title: Test case title.
            steps: Test steps.
            expected_result: Expected result.
            story_id: Related story ID (for traceability).
            metadata: Additional metadata.
            
        Returns:
            Ingest result.
        """
        steps_text = "\n".join(f"{i+1}. {step}" for i, step in enumerate(steps))
        content = f"{title}\n\nSteps:\n{steps_text}\n\nExpected Result:\n{expected_result}"

        item = IngestItem(
            title=f"[{test_id}] {title}",
            content=content,
            content_type=ContentType.TEST_CASE,
            external_id=test_id,
            metadata=metadata or {},
        )

        relationships = []
        if story_id:
            relationships.append(Relationship(
                source_id=test_id,
                target_id=story_id,
                relationship_type="tests",
            ))

        return await self.ingest(
            project_id=project_id,
            items=[item],
            agent_source=AgentSource.CASEGENI,
            relationships=relationships if relationships else None,
        )

    # ── Retrieve ───────────────────────────────────────────────────

    async def retrieve(
        self,
        project_id: str,
        query: str,
        limit: int = 10,
        filters: Optional[RetrieveFilters] = None,
        include_global: bool = False,
    ) -> List[KnowledgeItem]:
        """
        Retrieve relevant content using vector similarity search.
        
        Args:
            project_id: Project identifier.
            query: Search query text.
            limit: Maximum results to return.
            filters: Optional filters.
            include_global: Include global knowledge base.
            
        Returns:
            List of matching knowledge items.
        """
        await self._ensure_client()

        request_data = {
            "project_id": project_id,
            "query": query,
            "limit": limit,
            "include_global": include_global,
            "filters": filters.to_dict() if filters else {},
        }

        response = await self._client.post("/api/retrieve", json=request_data)
        response.raise_for_status()
        data = response.json()

        return [
            KnowledgeItem(
                id=item["id"],
                title=item["title"],
                content=item["content"],
                content_type=ContentType(item["content_type"]),
                agent_source=AgentSource(item["agent_source"]),
                similarity_score=item.get("similarity_score", 0.0),
                external_id=item.get("external_id"),
                external_url=item.get("external_url"),
                metadata=item.get("metadata", {}),
            )
            for item in data.get("items", [])
        ]

    async def retrieve_for_story(
        self,
        project_id: str,
        story_description: str,
        limit: int = 5,
    ) -> List[KnowledgeItem]:
        """
        Retrieve related requirements and documentation for a story.
        
        Args:
            project_id: Project identifier.
            story_description: Story description to find context for.
            limit: Maximum results.
            
        Returns:
            Related knowledge items.
        """
        filters = RetrieveFilters(
            content_type=[ContentType.REQUIREMENT, ContentType.DOCUMENTATION],
        )
        return await self.retrieve(
            project_id=project_id,
            query=story_description,
            limit=limit,
            filters=filters,
        )

    async def retrieve_for_test_generation(
        self,
        project_id: str,
        story_content: str,
        limit: int = 10,
    ) -> List[KnowledgeItem]:
        """
        Retrieve context for test case generation.
        
        Args:
            project_id: Project identifier.
            story_content: Story content to generate tests for.
            limit: Maximum results.
            
        Returns:
            Related user stories and existing test cases.
        """
        filters = RetrieveFilters(
            content_type=[ContentType.USER_STORY, ContentType.TEST_CASE],
        )
        return await self.retrieve(
            project_id=project_id,
            query=story_content,
            limit=limit,
            filters=filters,
            include_global=True,
        )

    # ── Search ─────────────────────────────────────────────────────

    async def search(
        self,
        query: str,
        project_id: Optional[str] = None,
        agent_source: Optional[List[Union[AgentSource, str]]] = None,
        content_type: Optional[List[Union[ContentType, str]]] = None,
        search_mode: str = "hybrid",  # "vector", "keyword", "hybrid"
        limit: int = 20,
    ) -> List[KnowledgeItem]:
        """
        Search the knowledge base with hybrid search.
        
        Args:
            query: Search query.
            project_id: Optional project filter.
            agent_source: Filter by agent sources.
            content_type: Filter by content types.
            search_mode: Search mode ("vector", "keyword", "hybrid").
            limit: Maximum results.
            
        Returns:
            Matching knowledge items.
        """
        await self._ensure_client()

        # Normalize filters
        sources = None
        if agent_source:
            sources = [s.value if isinstance(s, AgentSource) else s for s in agent_source]

        types = None
        if content_type:
            types = [t.value if isinstance(t, ContentType) else t for t in content_type]

        request_data = {
            "query": query,
            "project_id": project_id,
            "search_mode": search_mode,
            "limit": limit,
            "filters": {
                "agent_source": sources,
                "content_type": types,
            },
        }

        response = await self._client.post("/api/search", json=request_data)
        response.raise_for_status()
        data = response.json()

        return [
            KnowledgeItem(
                id=item["id"],
                title=item["title"],
                content=item["content"],
                content_type=ContentType(item["content_type"]),
                agent_source=AgentSource(item["agent_source"]),
                similarity_score=item.get("similarity_score", 0.0),
                external_id=item.get("external_id"),
                external_url=item.get("external_url"),
                metadata=item.get("metadata", {}),
            )
            for item in data.get("items", [])
        ]

    # ── Traceability ───────────────────────────────────────────────

    async def get_related_items(
        self,
        project_id: str,
        external_id: str,
        relationship_types: Optional[List[str]] = None,
    ) -> List[KnowledgeItem]:
        """
        Get items related to a specific item.
        
        Args:
            project_id: Project identifier.
            external_id: External ID of the item.
            relationship_types: Filter by relationship types.
            
        Returns:
            Related knowledge items.
        """
        await self._ensure_client()

        params = {"external_id": external_id}
        if relationship_types:
            params["relationship_types"] = ",".join(relationship_types)

        response = await self._client.get(
            f"/api/projects/{project_id}/items/{external_id}/related",
            params=params,
        )
        response.raise_for_status()
        data = response.json()

        return [
            KnowledgeItem(
                id=item["id"],
                title=item["title"],
                content=item["content"],
                content_type=ContentType(item["content_type"]),
                agent_source=AgentSource(item["agent_source"]),
                external_id=item.get("external_id"),
                metadata=item.get("metadata", {}),
            )
            for item in data.get("items", [])
        ]


# ── Convenience Functions ──────────────────────────────────────────

async def get_knowledge_context(
    project_id: str,
    query: str,
    agent_source: Optional[AgentSource] = None,
    limit: int = 5,
) -> str:
    """
    Get knowledge context as a formatted string for LLM prompts.
    
    Args:
        project_id: Project identifier.
        query: Query to find relevant context.
        agent_source: Filter by agent source.
        limit: Maximum items to include.
        
    Returns:
        Formatted context string.
    """
    async with KnowledgeClient() as kb:
        filters = None
        if agent_source:
            filters = RetrieveFilters(agent_source=[agent_source])

        items = await kb.retrieve(
            project_id=project_id,
            query=query,
            limit=limit,
            filters=filters,
        )

        if not items:
            return ""

        context_parts = ["### Relevant Knowledge Context\n"]
        for item in items:
            context_parts.append(f"**{item.title}** ({item.content_type.value})")
            context_parts.append(f"{item.content[:500]}...")
            context_parts.append("")

        return "\n".join(context_parts)
