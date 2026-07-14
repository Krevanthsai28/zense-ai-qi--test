"""
ZenseAI.QI Knowledge Service - Traceability Engine

Provides traceability analysis and matrix generation.
"""

from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional, Set, Tuple
from uuid import UUID
import structlog

from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession

from db import KnowledgeItem, KnowledgeRelationship, Project, ContentType


logger = structlog.get_logger(__name__)


class RelationshipType(str, Enum):
    """Types of relationships between knowledge items."""
    TRACES_TO = "traces_to"      # Requirement → Story
    TESTS = "tests"              # Test Case → Story
    IMPLEMENTS = "implements"    # Code → Story/Requirement
    RELATED_TO = "related_to"    # Generic relationship
    DERIVED_FROM = "derived_from"  # Story → Requirement
    DEPENDS_ON = "depends_on"    # Dependency relationship
    COVERS = "covers"            # Test Coverage


@dataclass
class TraceLink:
    """A traceability link between two items."""
    source_id: str
    source_title: str
    source_type: str
    target_id: str
    target_title: str
    target_type: str
    relationship: str
    confidence: float = 1.0
    auto_inferred: bool = False
    metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass
class TraceabilityNode:
    """A node in the traceability graph."""
    id: str
    title: str
    content_type: str
    external_id: Optional[str] = None
    incoming_links: List[TraceLink] = field(default_factory=list)
    outgoing_links: List[TraceLink] = field(default_factory=list)


@dataclass
class CoverageMetrics:
    """Coverage metrics for traceability."""
    total_requirements: int = 0
    covered_requirements: int = 0
    total_stories: int = 0
    stories_with_tests: int = 0
    total_test_cases: int = 0
    requirements_coverage_pct: float = 0.0
    stories_coverage_pct: float = 0.0

    def calculate_percentages(self):
        """Calculate coverage percentages."""
        if self.total_requirements > 0:
            self.requirements_coverage_pct = (
                self.covered_requirements / self.total_requirements * 100
            )
        if self.total_stories > 0:
            self.stories_coverage_pct = (
                self.stories_with_tests / self.total_stories * 100
            )


@dataclass
class TraceabilityMatrix:
    """A traceability matrix showing relationships."""
    project_id: str
    generated_at: datetime = field(default_factory=datetime.utcnow)
    rows: List[str] = field(default_factory=list)  # Row headers (e.g., requirements)
    columns: List[str] = field(default_factory=list)  # Column headers (e.g., tests)
    cells: Dict[Tuple[str, str], str] = field(default_factory=dict)  # (row, col) → relationship
    metrics: CoverageMetrics = field(default_factory=CoverageMetrics)

    def to_dict(self) -> Dict[str, Any]:
        """Convert to dictionary for JSON serialization."""
        # Convert tuple keys to string keys
        cells_dict = {f"{r}:{c}": v for (r, c), v in self.cells.items()}
        
        return {
            "project_id": self.project_id,
            "generated_at": self.generated_at.isoformat(),
            "rows": self.rows,
            "columns": self.columns,
            "cells": cells_dict,
            "metrics": self.metrics.__dict__,
        }

    def to_html(self) -> str:
        """Generate HTML table representation."""
        html = ['<table class="traceability-matrix">']
        
        # Header row
        html.append('<tr><th></th>')
        for col in self.columns:
            html.append(f'<th>{col}</th>')
        html.append('</tr>')
        
        # Data rows
        for row in self.rows:
            html.append(f'<tr><th>{row}</th>')
            for col in self.columns:
                cell = self.cells.get((row, col), "")
                css_class = "covered" if cell else "uncovered"
                html.append(f'<td class="{css_class}">{cell}</td>')
            html.append('</tr>')
        
        html.append('</table>')
        return '\n'.join(html)


class TraceabilityEngine:
    """
    Engine for traceability analysis.
    
    Provides:
    - Relationship tracking between items
    - Coverage analysis
    - Matrix generation
    - Gap detection
    - Impact analysis
    """

    def __init__(self, db: AsyncSession):
        """
        Initialize the engine.
        
        Args:
            db: Database session.
        """
        self.db = db

    async def get_trace_links(
        self,
        project_id: str,
        source_type: Optional[ContentType] = None,
        target_type: Optional[ContentType] = None,
    ) -> List[TraceLink]:
        """
        Get all trace links for a project.
        
        Args:
            project_id: Project identifier.
            source_type: Filter by source content type.
            target_type: Filter by target content type.
            
        Returns:
            List of trace links.
        """
        # Get project
        project = await self.db.execute(
            select(Project).where(Project.external_id == project_id)
        )
        project = project.scalar_one_or_none()
        if not project:
            return []

        # Query relationships with item details
        query = (
            select(
                KnowledgeRelationship,
                KnowledgeItem,  # Source
            )
            .join(KnowledgeItem, KnowledgeRelationship.source_item_id == KnowledgeItem.id)
            .where(KnowledgeItem.project_id == project.id)
        )

        if source_type:
            query = query.where(KnowledgeItem.content_type == source_type)

        result = await self.db.execute(query)
        rows = result.all()

        links = []
        for rel, source in rows:
            # Get target item
            target = await self.db.get(KnowledgeItem, rel.target_item_id)
            if not target:
                continue

            if target_type and target.content_type != target_type:
                continue

            links.append(TraceLink(
                source_id=str(source.id),
                source_title=source.title,
                source_type=source.content_type.value,
                target_id=str(target.id),
                target_title=target.title,
                target_type=target.content_type.value,
                relationship=rel.relationship_type.value if hasattr(rel.relationship_type, "value") else str(rel.relationship_type),
                confidence=rel.confidence_score,
                auto_inferred=bool(getattr(rel, "auto_inferred", False)),
            ))

        return links

    async def generate_matrix(
        self,
        project_id: str,
        row_type: ContentType = ContentType.REQUIREMENT,
        column_type: ContentType = ContentType.TEST_CASE,
    ) -> TraceabilityMatrix:
        """
        Generate a traceability matrix.
        
        Args:
            project_id: Project identifier.
            row_type: Content type for rows (e.g., requirements).
            column_type: Content type for columns (e.g., test cases).
            
        Returns:
            Traceability matrix.
        """
        # Get project
        project = await self.db.execute(
            select(Project).where(Project.external_id == project_id)
        )
        project = project.scalar_one_or_none()
        if not project:
            return TraceabilityMatrix(project_id=project_id)

        # Get row items
        row_result = await self.db.execute(
            select(KnowledgeItem)
            .where(
                KnowledgeItem.project_id == project.id,
                KnowledgeItem.content_type == row_type,
            )
        )
        row_items = row_result.scalars().all()

        # Get column items
        col_result = await self.db.execute(
            select(KnowledgeItem)
            .where(
                KnowledgeItem.project_id == project.id,
                KnowledgeItem.content_type == column_type,
            )
        )
        col_items = col_result.scalars().all()

        # Build matrix
        matrix = TraceabilityMatrix(project_id=project_id)
        matrix.rows = [item.external_id or str(item.id) for item in row_items]
        matrix.columns = [item.external_id or str(item.id) for item in col_items]

        # Fill cells based on relationships
        for row_item in row_items:
            row_id = row_item.external_id or str(row_item.id)
            
            # Find relationships where this item is the target
            rel_result = await self.db.execute(
                select(KnowledgeRelationship)
                .where(KnowledgeRelationship.target_item_id == row_item.id)
            )
            relationships = rel_result.scalars().all()

            for rel in relationships:
                # Get source item
                source = await self.db.get(KnowledgeItem, rel.source_item_id)
                if source and source.content_type == column_type:
                    col_id = source.external_id or str(source.id)
                    matrix.cells[(row_id, col_id)] = rel.relationship_type

        # Calculate metrics
        matrix.metrics = await self.calculate_coverage(project_id)

        return matrix

    async def calculate_coverage(
        self,
        project_id: str,
    ) -> CoverageMetrics:
        """
        Calculate coverage metrics for a project.
        
        Args:
            project_id: Project identifier.
            
        Returns:
            Coverage metrics.
        """
        # Get project
        project = await self.db.execute(
            select(Project).where(Project.external_id == project_id)
        )
        project = project.scalar_one_or_none()
        if not project:
            return CoverageMetrics()

        metrics = CoverageMetrics()

        # Count requirements
        req_result = await self.db.execute(
            select(KnowledgeItem)
            .where(
                KnowledgeItem.project_id == project.id,
                KnowledgeItem.content_type == ContentType.REQUIREMENT,
            )
        )
        requirements = req_result.scalars().all()
        metrics.total_requirements = len(requirements)

        # Count stories
        story_result = await self.db.execute(
            select(KnowledgeItem)
            .where(
                KnowledgeItem.project_id == project.id,
                KnowledgeItem.content_type == ContentType.USER_STORY,
            )
        )
        stories = story_result.scalars().all()
        metrics.total_stories = len(stories)

        # Count test cases
        test_result = await self.db.execute(
            select(KnowledgeItem)
            .where(
                KnowledgeItem.project_id == project.id,
                KnowledgeItem.content_type == ContentType.TEST_CASE,
            )
        )
        test_cases = test_result.scalars().all()
        metrics.total_test_cases = len(test_cases)

        # Count covered requirements (have at least one story)
        for req in requirements:
            rel_result = await self.db.execute(
                select(KnowledgeRelationship)
                .where(KnowledgeRelationship.target_item_id == req.id)
            )
            if rel_result.scalars().first():
                metrics.covered_requirements += 1

        # Count stories with tests
        for story in stories:
            rel_result = await self.db.execute(
                select(KnowledgeRelationship)
                .where(
                    KnowledgeRelationship.target_item_id == story.id,
                    KnowledgeRelationship.relationship_type == "tests",
                )
            )
            if rel_result.scalars().first():
                metrics.stories_with_tests += 1

        metrics.calculate_percentages()
        return metrics

    async def find_gaps(
        self,
        project_id: str,
    ) -> Dict[str, List[str]]:
        """
        Find coverage gaps in the project.
        
        Args:
            project_id: Project identifier.
            
        Returns:
            Dictionary of gap types and item IDs.
        """
        # Get project
        project = await self.db.execute(
            select(Project).where(Project.external_id == project_id)
        )
        project = project.scalar_one_or_none()
        if not project:
            return {}

        gaps = {
            "requirements_without_stories": [],
            "stories_without_tests": [],
            "orphan_test_cases": [],
        }

        # Find requirements without stories
        req_result = await self.db.execute(
            select(KnowledgeItem)
            .where(
                KnowledgeItem.project_id == project.id,
                KnowledgeItem.content_type == ContentType.REQUIREMENT,
            )
        )
        for req in req_result.scalars():
            rel_result = await self.db.execute(
                select(KnowledgeRelationship)
                .where(KnowledgeRelationship.target_item_id == req.id)
            )
            if not rel_result.scalars().first():
                gaps["requirements_without_stories"].append(
                    req.external_id or str(req.id)
                )

        # Find stories without tests
        story_result = await self.db.execute(
            select(KnowledgeItem)
            .where(
                KnowledgeItem.project_id == project.id,
                KnowledgeItem.content_type == ContentType.USER_STORY,
            )
        )
        for story in story_result.scalars():
            rel_result = await self.db.execute(
                select(KnowledgeRelationship)
                .where(
                    KnowledgeRelationship.target_item_id == story.id,
                    KnowledgeRelationship.relationship_type == "tests",
                )
            )
            if not rel_result.scalars().first():
                gaps["stories_without_tests"].append(
                    story.external_id or str(story.id)
                )

        # Find orphan test cases (not linked to any story)
        test_result = await self.db.execute(
            select(KnowledgeItem)
            .where(
                KnowledgeItem.project_id == project.id,
                KnowledgeItem.content_type == ContentType.TEST_CASE,
            )
        )
        for test in test_result.scalars():
            rel_result = await self.db.execute(
                select(KnowledgeRelationship)
                .where(KnowledgeRelationship.source_item_id == test.id)
            )
            if not rel_result.scalars().first():
                gaps["orphan_test_cases"].append(
                    test.external_id or str(test.id)
                )

        return gaps

    async def impact_analysis(
        self,
        project_id: str,
        item_id: str,
    ) -> Dict[str, Any]:
        """
        Analyze the impact of changing an item.
        
        Args:
            project_id: Project identifier.
            item_id: Item ID to analyze impact for.
            
        Returns:
            Impact analysis report.
        """
        # Get project
        project = await self.db.execute(
            select(Project).where(Project.external_id == project_id)
        )
        project = project.scalar_one_or_none()
        if not project:
            return {"error": "Project not found"}

        # Find the item
        item_result = await self.db.execute(
            select(KnowledgeItem)
            .where(
                KnowledgeItem.project_id == project.id,
                KnowledgeItem.external_id == item_id,
            )
        )
        item = item_result.scalar_one_or_none()
        if not item:
            return {"error": "Item not found"}

        impact = {
            "item_id": item_id,
            "item_type": item.content_type.value,
            "directly_affected": [],
            "indirectly_affected": [],
            "total_impact_count": 0,
        }

        # Find directly related items
        visited = set()
        await self._find_affected_items(
            item.id,
            visited,
            impact["directly_affected"],
            direct=True,
        )

        # Find indirectly related items (2nd degree)
        for direct_item in impact["directly_affected"]:
            await self._find_affected_items(
                direct_item["id"],
                visited,
                impact["indirectly_affected"],
                direct=False,
            )

        impact["total_impact_count"] = (
            len(impact["directly_affected"]) +
            len(impact["indirectly_affected"])
        )

        return impact

    async def _find_affected_items(
        self,
        item_id: UUID,
        visited: Set[UUID],
        affected_list: List[Dict],
        direct: bool,
    ):
        """Recursively find affected items."""
        if item_id in visited:
            return
        visited.add(item_id)

        # Find relationships where this item is the target
        rel_result = await self.db.execute(
            select(KnowledgeRelationship)
            .where(KnowledgeRelationship.target_item_id == item_id)
        )
        
        for rel in rel_result.scalars():
            source = await self.db.get(KnowledgeItem, rel.source_item_id)
            if source and source.id not in visited:
                affected_list.append({
                    "id": source.external_id or str(source.id),
                    "title": source.title,
                    "type": source.content_type.value,
                    "relationship": rel.relationship_type,
                })
