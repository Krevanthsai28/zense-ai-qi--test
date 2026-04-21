"""
ZenseAI.QI Knowledge Client - DeepSpeci Integration

Integration module for DeepSpeci to interact with the Knowledge Base.
"""

from typing import Any, Dict, List, Optional

from . import (
    KnowledgeClient,
    KnowledgeItem,
    IngestItem,
    Relationship,
    RetrieveFilters,
    AgentSource,
    ContentType,
)


class DeepSpeciKnowledgeAdapter:
    """
    Adapter for DeepSpeci agent to interact with Knowledge Base.
    
    Provides:
    - Context retrieval for story generation
    - Story ingestion after refinement
    - Traceability to requirements
    """

    def __init__(self, project_id: str):
        """
        Initialize the adapter.
        
        Args:
            project_id: Project identifier for knowledge isolation.
        """
        self.project_id = project_id
        self._client: Optional[KnowledgeClient] = None

    async def __aenter__(self) -> "DeepSpeciKnowledgeAdapter":
        """Async context manager entry."""
        self._client = KnowledgeClient()
        await self._client.__aenter__()
        return self

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        """Async context manager exit."""
        if self._client:
            await self._client.__aexit__(exc_type, exc_val, exc_tb)

    async def get_context_for_story_generation(
        self,
        raw_requirements: str,
        domain: Optional[str] = None,
        limit: int = 10,
    ) -> List[KnowledgeItem]:
        """
        Retrieve context for story generation.
        
        Args:
            raw_requirements: Raw requirements text.
            domain: Optional domain hint (e.g., "banking", "healthcare").
            limit: Maximum context items.
            
        Returns:
            List of relevant knowledge items.
        """
        if not self._client:
            raise RuntimeError("Adapter not initialized. Use async context manager.")

        # Build query combining requirements and domain
        query = raw_requirements
        if domain:
            query = f"[{domain}] {query}"

        # Retrieve relevant requirements, stories, and docs
        filters = RetrieveFilters(
            content_type=[
                ContentType.REQUIREMENT,
                ContentType.USER_STORY,
                ContentType.DOCUMENTATION,
            ],
        )

        return await self._client.retrieve(
            project_id=self.project_id,
            query=query,
            limit=limit,
            filters=filters,
            include_global=True,  # Include global patterns
        )

    async def ingest_refined_stories(
        self,
        stories: List[Dict[str, Any]],
        source_requirement_ids: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """
        Ingest refined user stories into knowledge base.
        
        Args:
            stories: List of refined stories from DeepSpeci.
                Each story should have: story_id, title, description, acceptance_criteria
            source_requirement_ids: IDs of source requirements for traceability.
            
        Returns:
            Ingest result with statistics.
        """
        if not self._client:
            raise RuntimeError("Adapter not initialized. Use async context manager.")

        items = []
        relationships = []

        for story in stories:
            story_id = story.get("story_id", "")
            title = story.get("title", "")
            description = story.get("description", "")
            acs = story.get("acceptance_criteria", [])

            # Build content
            content = description
            if acs:
                ac_text = "\n".join(f"- {ac}" for ac in acs)
                content = f"{description}\n\nAcceptance Criteria:\n{ac_text}"

            items.append(IngestItem(
                title=f"[{story_id}] {title}",
                content=content,
                content_type=ContentType.USER_STORY,
                external_id=story_id,
                metadata={
                    "acceptance_criteria_count": len(acs),
                    "quality_score": story.get("quality_score"),
                    "domain": story.get("domain"),
                },
            ))

            # Create traceability relationships
            if source_requirement_ids:
                for req_id in source_requirement_ids:
                    relationships.append(Relationship(
                        source_id=story_id,
                        target_id=req_id,
                        relationship_type="traces_to",
                        confidence_score=0.9,
                    ))

        return await self._client.ingest(
            project_id=self.project_id,
            items=items,
            agent_source=AgentSource.DEEPSPECI,
            relationships=relationships if relationships else None,
        )

    async def check_for_similar_stories(
        self,
        story_content: str,
        threshold: float = 0.85,
    ) -> List[KnowledgeItem]:
        """
        Check if similar stories already exist (for duplicate detection).
        
        Args:
            story_content: Story content to check.
            threshold: Similarity threshold.
            
        Returns:
            List of similar existing stories.
        """
        if not self._client:
            raise RuntimeError("Adapter not initialized. Use async context manager.")

        filters = RetrieveFilters(
            content_type=[ContentType.USER_STORY],
            min_score=threshold,
        )

        return await self._client.retrieve(
            project_id=self.project_id,
            query=story_content,
            limit=5,
            filters=filters,
        )

    async def get_domain_patterns(
        self,
        domain: str,
        limit: int = 5,
    ) -> List[KnowledgeItem]:
        """
        Retrieve domain-specific patterns and best practices.
        
        Args:
            domain: Domain name (e.g., "banking", "healthcare").
            limit: Maximum patterns to retrieve.
            
        Returns:
            List of domain-specific knowledge items.
        """
        if not self._client:
            raise RuntimeError("Adapter not initialized. Use async context manager.")

        # Search in global knowledge base for domain patterns
        return await self._client.search(
            query=f"{domain} user story patterns best practices",
            project_id="global",
            content_type=[ContentType.DOCUMENTATION, ContentType.USER_STORY],
            limit=limit,
        )


def format_context_for_prompt(items: List[KnowledgeItem]) -> str:
    """
    Format knowledge items as context for LLM prompts.
    
    Args:
        items: List of knowledge items.
        
    Returns:
        Formatted context string.
    """
    if not items:
        return ""

    parts = ["<knowledge_context>"]
    
    for item in items:
        parts.append(f"<item type=\"{item.content_type.value}\" source=\"{item.agent_source.value}\">")
        parts.append(f"<title>{item.title}</title>")
        parts.append(f"<content>{item.content[:1000]}</content>")
        parts.append("</item>")
    
    parts.append("</knowledge_context>")
    return "\n".join(parts)
