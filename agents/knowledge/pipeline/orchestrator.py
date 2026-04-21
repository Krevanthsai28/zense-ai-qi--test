"""
ZenseAI.QI Knowledge Service - Pipeline Orchestrator

Orchestrates the flow of knowledge between agents in a pipeline.
"""

import asyncio
from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Any, Callable, Dict, List, Optional, Set
from uuid import UUID, uuid4
import structlog

from client import KnowledgeClient, AgentSource, ContentType


logger = structlog.get_logger(__name__)


class PipelineStage(str, Enum):
    """Stages in the knowledge pipeline."""
    REQUIREMENTS = "requirements"          # Raw requirements input
    STORY_GENERATION = "story_generation"  # DeepSpeci: Generate stories
    STORY_REFINEMENT = "story_refinement"  # DeepSpeci: Refine stories
    TEST_GENERATION = "test_generation"    # CaseGeni: Generate tests
    SECURITY_ANALYSIS = "security_analysis"  # Secure-Xi
    PERFORMANCE_ANALYSIS = "performance_analysis"  # Perf-Xi
    ACCESSIBILITY_AUDIT = "accessibility_audit"  # Accessibility
    GAME_SCENARIO = "game_scenario"        # Game-Xi
    TEST_EXECUTION = "test_execution"      # Auto-PlayPilot
    COMPLETED = "completed"


class PipelineStatus(str, Enum):
    """Pipeline execution status."""
    PENDING = "pending"
    RUNNING = "running"
    PAUSED = "paused"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


@dataclass
class StageResult:
    """Result from a pipeline stage."""
    stage: PipelineStage
    status: str  # "success", "failed", "skipped"
    items_produced: int = 0
    items_ingested: int = 0
    duration_seconds: float = 0.0
    errors: List[str] = field(default_factory=list)
    metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass
class PipelineRun:
    """A pipeline execution run."""
    id: UUID = field(default_factory=uuid4)
    project_id: str = ""
    name: str = ""
    stages: List[PipelineStage] = field(default_factory=list)
    current_stage: Optional[PipelineStage] = None
    status: PipelineStatus = PipelineStatus.PENDING
    results: Dict[str, StageResult] = field(default_factory=dict)
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    config: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        """Convert to dictionary."""
        return {
            "id": str(self.id),
            "project_id": self.project_id,
            "name": self.name,
            "stages": [s.value for s in self.stages],
            "current_stage": self.current_stage.value if self.current_stage else None,
            "status": self.status.value,
            "results": {k: v.__dict__ for k, v in self.results.items()},
            "started_at": self.started_at.isoformat() if self.started_at else None,
            "completed_at": self.completed_at.isoformat() if self.completed_at else None,
        }


# Type for stage handlers
StageHandler = Callable[[PipelineRun, KnowledgeClient], StageResult]


class PipelineOrchestrator:
    """
    Orchestrates knowledge flow between agents.
    
    The orchestrator manages:
    1. Pipeline definition (which stages to run)
    2. Stage execution (running each stage in order)
    3. Knowledge transfer (passing outputs between stages)
    4. Error handling and recovery
    5. Progress tracking
    
    Pipeline Flow:
        Requirements → DeepSpeci (Stories) → CaseGeni (Tests) → 
        [Security/Perf/A11y Analysis] → Auto-PlayPilot (Execution)
    """

    def __init__(self, project_id: str):
        """
        Initialize the orchestrator.
        
        Args:
            project_id: Project identifier.
        """
        self.project_id = project_id
        self._handlers: Dict[PipelineStage, StageHandler] = {}
        self._active_runs: Dict[UUID, PipelineRun] = {}
        self._kb_client: Optional[KnowledgeClient] = None

    def register_handler(
        self,
        stage: PipelineStage,
        handler: StageHandler,
    ):
        """
        Register a handler for a pipeline stage.
        
        Args:
            stage: The pipeline stage.
            handler: Async function to handle the stage.
        """
        self._handlers[stage] = handler

    async def create_pipeline(
        self,
        name: str,
        stages: List[PipelineStage],
        config: Optional[Dict[str, Any]] = None,
    ) -> PipelineRun:
        """
        Create a new pipeline run.
        
        Args:
            name: Pipeline name.
            stages: Stages to execute.
            config: Pipeline configuration.
            
        Returns:
            Created pipeline run.
        """
        pipeline = PipelineRun(
            project_id=self.project_id,
            name=name,
            stages=stages,
            config=config or {},
        )
        self._active_runs[pipeline.id] = pipeline
        
        logger.info(
            "pipeline_created",
            pipeline_id=str(pipeline.id),
            name=name,
            stages=[s.value for s in stages],
        )
        
        return pipeline

    async def run_pipeline(
        self,
        pipeline: PipelineRun,
        auto_ingest: bool = True,
    ) -> PipelineRun:
        """
        Execute a pipeline.
        
        Args:
            pipeline: Pipeline run to execute.
            auto_ingest: Automatically ingest stage outputs.
            
        Returns:
            Completed pipeline run.
        """
        pipeline.status = PipelineStatus.RUNNING
        pipeline.started_at = datetime.utcnow()

        # Initialize KB client
        self._kb_client = KnowledgeClient()
        await self._kb_client.__aenter__()

        try:
            for stage in pipeline.stages:
                if pipeline.status in (PipelineStatus.CANCELLED, PipelineStatus.PAUSED):
                    break

                pipeline.current_stage = stage
                result = await self._execute_stage(pipeline, stage)
                pipeline.results[stage.value] = result

                if result.status == "failed":
                    # Decide whether to continue or fail
                    if pipeline.config.get("fail_fast", False):
                        pipeline.status = PipelineStatus.FAILED
                        break

                logger.info(
                    "stage_completed",
                    pipeline_id=str(pipeline.id),
                    stage=stage.value,
                    status=result.status,
                    items=result.items_produced,
                )

            if pipeline.status == PipelineStatus.RUNNING:
                pipeline.status = PipelineStatus.COMPLETED

        except Exception as e:
            pipeline.status = PipelineStatus.FAILED
            logger.error(
                "pipeline_failed",
                pipeline_id=str(pipeline.id),
                error=str(e),
            )

        finally:
            pipeline.completed_at = datetime.utcnow()
            pipeline.current_stage = None

            if self._kb_client:
                await self._kb_client.__aexit__(None, None, None)

        return pipeline

    async def _execute_stage(
        self,
        pipeline: PipelineRun,
        stage: PipelineStage,
    ) -> StageResult:
        """Execute a single pipeline stage."""
        start_time = datetime.utcnow()

        handler = self._handlers.get(stage)
        if not handler:
            logger.warning(
                "no_handler_for_stage",
                stage=stage.value,
            )
            return StageResult(
                stage=stage,
                status="skipped",
                metadata={"reason": "No handler registered"},
            )

        try:
            result = await handler(pipeline, self._kb_client)
            result.duration_seconds = (datetime.utcnow() - start_time).total_seconds()
            return result

        except Exception as e:
            return StageResult(
                stage=stage,
                status="failed",
                errors=[str(e)],
                duration_seconds=(datetime.utcnow() - start_time).total_seconds(),
            )

    async def pause_pipeline(self, pipeline_id: UUID):
        """Pause a running pipeline."""
        if pipeline_id in self._active_runs:
            self._active_runs[pipeline_id].status = PipelineStatus.PAUSED

    async def resume_pipeline(self, pipeline_id: UUID) -> Optional[PipelineRun]:
        """Resume a paused pipeline."""
        if pipeline_id in self._active_runs:
            pipeline = self._active_runs[pipeline_id]
            if pipeline.status == PipelineStatus.PAUSED:
                # Find remaining stages
                remaining = []
                found_current = False
                for stage in pipeline.stages:
                    if stage == pipeline.current_stage:
                        found_current = True
                    if found_current:
                        remaining.append(stage)

                pipeline.stages = remaining
                return await self.run_pipeline(pipeline)
        return None

    async def cancel_pipeline(self, pipeline_id: UUID):
        """Cancel a running pipeline."""
        if pipeline_id in self._active_runs:
            self._active_runs[pipeline_id].status = PipelineStatus.CANCELLED

    def get_pipeline(self, pipeline_id: UUID) -> Optional[PipelineRun]:
        """Get a pipeline by ID."""
        return self._active_runs.get(pipeline_id)

    def list_pipelines(
        self,
        status: Optional[PipelineStatus] = None,
    ) -> List[PipelineRun]:
        """List all pipelines, optionally filtered by status."""
        pipelines = list(self._active_runs.values())
        if status:
            pipelines = [p for p in pipelines if p.status == status]
        return pipelines


# ── Default Stage Handlers ─────────────────────────────────────────

async def requirements_stage_handler(
    pipeline: PipelineRun,
    kb_client: KnowledgeClient,
) -> StageResult:
    """
    Requirements stage: Ingest raw requirements.
    
    Expects pipeline.config to have:
        - requirements_text: Raw requirements text
        - or requirements_file: Path to requirements file
    """
    requirements = pipeline.config.get("requirements_text", "")
    
    if not requirements:
        return StageResult(
            stage=PipelineStage.REQUIREMENTS,
            status="skipped",
            metadata={"reason": "No requirements provided"},
        )

    # Ingest requirements
    result = await kb_client.ingest(
        project_id=pipeline.project_id,
        items=[{
            "title": f"Requirements - {pipeline.name}",
            "content": requirements,
            "content_type": "requirement",
        }],
        agent_source="external",
    )

    return StageResult(
        stage=PipelineStage.REQUIREMENTS,
        status="success",
        items_produced=1,
        items_ingested=result.get("items_ingested", 0),
        metadata={"ingest_result": result},
    )


async def story_generation_stage_handler(
    pipeline: PipelineRun,
    kb_client: KnowledgeClient,
) -> StageResult:
    """
    Story generation stage: Call DeepSpeci to generate stories.
    
    This is a placeholder - actual implementation would call DeepSpeci API.
    """
    # In real implementation, this would:
    # 1. Retrieve requirements from KB
    # 2. Call DeepSpeci API
    # 3. Ingest generated stories
    
    return StageResult(
        stage=PipelineStage.STORY_GENERATION,
        status="success",
        metadata={"note": "Placeholder - call DeepSpeci API"},
    )


async def test_generation_stage_handler(
    pipeline: PipelineRun,
    kb_client: KnowledgeClient,
) -> StageResult:
    """
    Test generation stage: Call CaseGeni to generate test cases.
    
    This is a placeholder - actual implementation would call CaseGeni API.
    """
    # In real implementation, this would:
    # 1. Retrieve stories from KB
    # 2. Call CaseGeni API
    # 3. Ingest generated test cases
    
    return StageResult(
        stage=PipelineStage.TEST_GENERATION,
        status="success",
        metadata={"note": "Placeholder - call CaseGeni API"},
    )


# ── Pipeline Templates ─────────────────────────────────────────────

def create_full_pipeline_stages() -> List[PipelineStage]:
    """Create a full pipeline with all stages."""
    return [
        PipelineStage.REQUIREMENTS,
        PipelineStage.STORY_GENERATION,
        PipelineStage.STORY_REFINEMENT,
        PipelineStage.TEST_GENERATION,
        PipelineStage.SECURITY_ANALYSIS,
        PipelineStage.PERFORMANCE_ANALYSIS,
        PipelineStage.ACCESSIBILITY_AUDIT,
        PipelineStage.TEST_EXECUTION,
    ]


def create_story_to_test_pipeline() -> List[PipelineStage]:
    """Create a pipeline from stories to tests."""
    return [
        PipelineStage.STORY_GENERATION,
        PipelineStage.STORY_REFINEMENT,
        PipelineStage.TEST_GENERATION,
    ]


def create_requirements_only_pipeline() -> List[PipelineStage]:
    """Create a pipeline for requirements ingestion only."""
    return [
        PipelineStage.REQUIREMENTS,
        PipelineStage.STORY_GENERATION,
    ]
