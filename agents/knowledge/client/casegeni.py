"""
ZenseAI.QI Knowledge Client - CaseGeni Integration

Integration module for CaseGeni to interact with the Knowledge Base.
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


class CaseGeniKnowledgeAdapter:
    """
    Adapter for CaseGeni agent to interact with Knowledge Base.
    
    Provides:
    - Story retrieval for test generation
    - Test case ingestion
    - Coverage analysis
    - Test pattern retrieval
    """

    def __init__(self, project_id: str):
        """
        Initialize the adapter.
        
        Args:
            project_id: Project identifier for knowledge isolation.
        """
        self.project_id = project_id
        self._client: Optional[KnowledgeClient] = None

    async def __aenter__(self) -> "CaseGeniKnowledgeAdapter":
        """Async context manager entry."""
        self._client = KnowledgeClient()
        await self._client.__aenter__()
        return self

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        """Async context manager exit."""
        if self._client:
            await self._client.__aexit__(exc_type, exc_val, exc_tb)

    async def get_stories_for_test_generation(
        self,
        story_ids: Optional[List[str]] = None,
        limit: int = 50,
    ) -> List[KnowledgeItem]:
        """
        Retrieve user stories for test generation.
        
        Args:
            story_ids: Specific story IDs to retrieve. If None, retrieves all.
            limit: Maximum stories to retrieve.
            
        Returns:
            List of user story knowledge items.
        """
        if not self._client:
            raise RuntimeError("Adapter not initialized. Use async context manager.")

        filters = RetrieveFilters(
            content_type=[ContentType.USER_STORY],
            agent_source=[AgentSource.DEEPSPECI],
        )

        if story_ids:
            # Retrieve specific stories
            items = []
            for story_id in story_ids:
                results = await self._client.retrieve(
                    project_id=self.project_id,
                    query=story_id,
                    limit=1,
                    filters=RetrieveFilters(external_id=story_id),
                )
                items.extend(results)
            return items
        else:
            # Retrieve recent stories
            return await self._client.search(
                query="user story",
                project_id=self.project_id,
                content_type=[ContentType.USER_STORY],
                limit=limit,
            )

    async def get_existing_test_cases(
        self,
        story_id: str,
    ) -> List[KnowledgeItem]:
        """
        Get existing test cases for a story.
        
        Args:
            story_id: Story ID to find tests for.
            
        Returns:
            List of test case knowledge items.
        """
        if not self._client:
            raise RuntimeError("Adapter not initialized. Use async context manager.")

        # Search for test cases related to this story
        return await self._client.search(
            query=f"test case {story_id}",
            project_id=self.project_id,
            content_type=[ContentType.TEST_CASE],
            limit=20,
        )

    async def get_test_patterns(
        self,
        story_content: str,
        limit: int = 5,
    ) -> List[KnowledgeItem]:
        """
        Retrieve relevant test patterns for a story.
        
        Args:
            story_content: Story content to find patterns for.
            limit: Maximum patterns to retrieve.
            
        Returns:
            List of similar test cases as patterns.
        """
        if not self._client:
            raise RuntimeError("Adapter not initialized. Use async context manager.")

        filters = RetrieveFilters(
            content_type=[ContentType.TEST_CASE],
            min_score=0.6,
        )

        return await self._client.retrieve(
            project_id=self.project_id,
            query=story_content,
            limit=limit,
            filters=filters,
            include_global=True,  # Include global test patterns
        )

    async def ingest_test_cases(
        self,
        test_cases: List[Dict[str, Any]],
        story_id: str,
    ) -> Dict[str, Any]:
        """
        Ingest generated test cases into knowledge base.
        
        Args:
            test_cases: List of test cases from CaseGeni.
                Each should have: test_id, title, steps, expected_result
            story_id: Story ID these tests cover.
            
        Returns:
            Ingest result with statistics.
        """
        if not self._client:
            raise RuntimeError("Adapter not initialized. Use async context manager.")

        items = []
        relationships = []

        for tc in test_cases:
            test_id = tc.get("test_id", tc.get("id", ""))
            title = tc.get("title", tc.get("name", ""))
            steps = tc.get("steps", [])
            expected = tc.get("expected_result", tc.get("expected", ""))
            priority = tc.get("priority", "medium")
            test_type = tc.get("type", "functional")

            # Build content
            if isinstance(steps, list):
                steps_text = "\n".join(f"{i+1}. {step}" for i, step in enumerate(steps))
            else:
                steps_text = str(steps)

            content = f"""Test Case: {title}
Priority: {priority}
Type: {test_type}

Steps:
{steps_text}

Expected Result:
{expected}"""

            items.append(IngestItem(
                title=f"[{test_id}] {title}",
                content=content,
                content_type=ContentType.TEST_CASE,
                external_id=test_id,
                metadata={
                    "priority": priority,
                    "test_type": test_type,
                    "steps_count": len(steps) if isinstance(steps, list) else 1,
                    "story_id": story_id,
                },
            ))

            # Link test to story
            relationships.append(Relationship(
                source_id=test_id,
                target_id=story_id,
                relationship_type="tests",
                confidence_score=1.0,
            ))

        return await self._client.ingest(
            project_id=self.project_id,
            items=items,
            agent_source=AgentSource.CASEGENI,
            relationships=relationships,
        )

    async def get_coverage_analysis(
        self,
        story_ids: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """
        Analyze test coverage for stories.
        
        Args:
            story_ids: Stories to analyze. If None, analyzes all.
            
        Returns:
            Coverage analysis report.
        """
        if not self._client:
            raise RuntimeError("Adapter not initialized. Use async context manager.")

        # Get all stories
        stories = await self.get_stories_for_test_generation(story_ids)

        coverage = {
            "total_stories": len(stories),
            "covered_stories": 0,
            "uncovered_stories": [],
            "coverage_details": [],
        }

        for story in stories:
            external_id = story.external_id or story.title.split("]")[0].replace("[", "")
            tests = await self.get_existing_test_cases(external_id)

            detail = {
                "story_id": external_id,
                "story_title": story.title,
                "test_count": len(tests),
                "covered": len(tests) > 0,
            }
            coverage["coverage_details"].append(detail)

            if tests:
                coverage["covered_stories"] += 1
            else:
                coverage["uncovered_stories"].append(external_id)

        coverage["coverage_percentage"] = (
            (coverage["covered_stories"] / coverage["total_stories"] * 100)
            if coverage["total_stories"] > 0 else 0
        )

        return coverage


def format_stories_for_test_generation(items: List[KnowledgeItem]) -> str:
    """
    Format user stories for test generation prompt.
    
    Args:
        items: List of user story knowledge items.
        
    Returns:
        Formatted string for LLM prompt.
    """
    if not items:
        return ""

    parts = ["## User Stories for Test Generation\n"]

    for item in items:
        parts.append(f"### {item.title}")
        parts.append(item.content)
        parts.append("")

    return "\n".join(parts)
