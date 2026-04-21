"""
ZenseAI.QI Knowledge Service - Traceability API Routes

API endpoints for traceability matrix and coverage analysis.
"""

from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from db import get_db, ContentType
from pipeline.traceability import TraceabilityEngine, TraceLink, CoverageMetrics


router = APIRouter(prefix="/traceability", tags=["Traceability"])


# ── Request/Response Models ────────────────────────────────────────

class TraceLinkResponse(BaseModel):
    """A traceability link."""
    source_id: str
    source_title: str
    source_type: str
    target_id: str
    target_title: str
    target_type: str
    relationship: str
    confidence: float = 1.0
    auto_inferred: bool = False


class CoverageResponse(BaseModel):
    """Coverage metrics response."""
    project_id: str
    total_requirements: int = 0
    covered_requirements: int = 0
    total_stories: int = 0
    stories_with_tests: int = 0
    total_test_cases: int = 0
    requirements_coverage_pct: float = 0.0
    stories_coverage_pct: float = 0.0


class MatrixResponse(BaseModel):
    """Traceability matrix response."""
    project_id: str
    generated_at: datetime
    rows: List[str]
    columns: List[str]
    cells: Dict[str, str]  # "row:col" -> relationship
    metrics: CoverageResponse


class GapsResponse(BaseModel):
    """Coverage gaps response."""
    project_id: str
    requirements_without_stories: List[str] = []
    stories_without_tests: List[str] = []
    orphan_test_cases: List[str] = []
    total_gaps: int = 0


class ImpactAnalysisResponse(BaseModel):
    """Impact analysis response."""
    item_id: str
    item_type: str
    directly_affected: List[Dict[str, Any]] = []
    indirectly_affected: List[Dict[str, Any]] = []
    total_impact_count: int = 0


# ── Endpoints ──────────────────────────────────────────────────────

@router.get("/{project_id}/links", response_model=List[TraceLinkResponse])
async def get_trace_links(
    project_id: str,
    source_type: Optional[str] = Query(None, description="Filter by source content type"),
    target_type: Optional[str] = Query(None, description="Filter by target content type"),
    db: AsyncSession = Depends(get_db),
):
    """Get all traceability links for a project."""
    engine = TraceabilityEngine(db)

    # Parse content types
    src_type = ContentType(source_type) if source_type else None
    tgt_type = ContentType(target_type) if target_type else None

    links = await engine.get_trace_links(project_id, src_type, tgt_type)

    return [
        TraceLinkResponse(
            source_id=link.source_id,
            source_title=link.source_title,
            source_type=link.source_type,
            target_id=link.target_id,
            target_title=link.target_title,
            target_type=link.target_type,
            relationship=link.relationship,
            confidence=link.confidence,
            auto_inferred=link.auto_inferred,
        )
        for link in links
    ]


@router.get("/{project_id}/matrix", response_model=MatrixResponse)
async def get_traceability_matrix(
    project_id: str,
    row_type: str = Query("requirement", description="Content type for rows"),
    column_type: str = Query("test_case", description="Content type for columns"),
    db: AsyncSession = Depends(get_db),
):
    """Generate a traceability matrix."""
    engine = TraceabilityEngine(db)

    try:
        r_type = ContentType(row_type)
        c_type = ContentType(column_type)
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid content type: {e}"
        )

    matrix = await engine.generate_matrix(project_id, r_type, c_type)

    # Convert tuple keys to string keys
    cells = {f"{r}:{c}": v for (r, c), v in matrix.cells.items()}

    return MatrixResponse(
        project_id=project_id,
        generated_at=matrix.generated_at,
        rows=matrix.rows,
        columns=matrix.columns,
        cells=cells,
        metrics=CoverageResponse(
            project_id=project_id,
            total_requirements=matrix.metrics.total_requirements,
            covered_requirements=matrix.metrics.covered_requirements,
            total_stories=matrix.metrics.total_stories,
            stories_with_tests=matrix.metrics.stories_with_tests,
            total_test_cases=matrix.metrics.total_test_cases,
            requirements_coverage_pct=matrix.metrics.requirements_coverage_pct,
            stories_coverage_pct=matrix.metrics.stories_coverage_pct,
        ),
    )


@router.get("/{project_id}/coverage", response_model=CoverageResponse)
async def get_coverage_metrics(
    project_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Get coverage metrics for a project."""
    engine = TraceabilityEngine(db)
    metrics = await engine.calculate_coverage(project_id)

    return CoverageResponse(
        project_id=project_id,
        total_requirements=metrics.total_requirements,
        covered_requirements=metrics.covered_requirements,
        total_stories=metrics.total_stories,
        stories_with_tests=metrics.stories_with_tests,
        total_test_cases=metrics.total_test_cases,
        requirements_coverage_pct=metrics.requirements_coverage_pct,
        stories_coverage_pct=metrics.stories_coverage_pct,
    )


@router.get("/{project_id}/gaps", response_model=GapsResponse)
async def get_coverage_gaps(
    project_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Find coverage gaps in a project."""
    engine = TraceabilityEngine(db)
    gaps = await engine.find_gaps(project_id)

    total_gaps = (
        len(gaps.get("requirements_without_stories", [])) +
        len(gaps.get("stories_without_tests", [])) +
        len(gaps.get("orphan_test_cases", []))
    )

    return GapsResponse(
        project_id=project_id,
        requirements_without_stories=gaps.get("requirements_without_stories", []),
        stories_without_tests=gaps.get("stories_without_tests", []),
        orphan_test_cases=gaps.get("orphan_test_cases", []),
        total_gaps=total_gaps,
    )


@router.get("/{project_id}/impact/{item_id}", response_model=ImpactAnalysisResponse)
async def get_impact_analysis(
    project_id: str,
    item_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Analyze the impact of changing an item."""
    engine = TraceabilityEngine(db)
    impact = await engine.impact_analysis(project_id, item_id)

    if "error" in impact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=impact["error"]
        )

    return ImpactAnalysisResponse(
        item_id=impact["item_id"],
        item_type=impact["item_type"],
        directly_affected=impact["directly_affected"],
        indirectly_affected=impact["indirectly_affected"],
        total_impact_count=impact["total_impact_count"],
    )


@router.get("/{project_id}/matrix/html")
async def get_traceability_matrix_html(
    project_id: str,
    row_type: str = Query("requirement", description="Content type for rows"),
    column_type: str = Query("test_case", description="Content type for columns"),
    db: AsyncSession = Depends(get_db),
):
    """Generate a traceability matrix as HTML."""
    engine = TraceabilityEngine(db)

    try:
        r_type = ContentType(row_type)
        c_type = ContentType(column_type)
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid content type: {e}"
        )

    matrix = await engine.generate_matrix(project_id, r_type, c_type)

    return {"html": matrix.to_html()}
