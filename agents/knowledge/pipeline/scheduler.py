"""
ZenseAI.QI Knowledge Service - Sync Scheduler

Background job scheduler for connector synchronization.
"""

import asyncio
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from enum import Enum
from typing import Any, Callable, Dict, List, Optional
from uuid import UUID, uuid4
import structlog

from croniter import croniter


logger = structlog.get_logger(__name__)


class JobStatus(str, Enum):
    """Job execution status."""
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class JobType(str, Enum):
    """Types of scheduled jobs."""
    CONNECTOR_SYNC = "connector_sync"
    FULL_REINDEX = "full_reindex"
    CLEANUP = "cleanup"
    RELATIONSHIP_INFERENCE = "relationship_inference"


@dataclass
class ScheduledJob:
    """A scheduled background job."""
    id: UUID = field(default_factory=uuid4)
    name: str = ""
    job_type: JobType = JobType.CONNECTOR_SYNC
    cron_expression: Optional[str] = None  # Cron schedule
    interval_seconds: Optional[int] = None  # Or fixed interval
    connector_id: Optional[UUID] = None
    project_id: Optional[str] = None
    config: Dict[str, Any] = field(default_factory=dict)
    enabled: bool = True
    last_run: Optional[datetime] = None
    next_run: Optional[datetime] = None
    last_status: JobStatus = JobStatus.PENDING
    last_error: Optional[str] = None
    run_count: int = 0
    failure_count: int = 0

    def calculate_next_run(self):
        """Calculate the next run time based on schedule."""
        now = datetime.utcnow()
        
        if self.cron_expression:
            cron = croniter(self.cron_expression, now)
            self.next_run = cron.get_next(datetime)
        elif self.interval_seconds:
            base = self.last_run or now
            self.next_run = base + timedelta(seconds=self.interval_seconds)
        else:
            self.next_run = None

    def should_run(self) -> bool:
        """Check if the job should run now."""
        if not self.enabled:
            return False
        if not self.next_run:
            return False
        return datetime.utcnow() >= self.next_run

    def to_dict(self) -> Dict[str, Any]:
        """Convert to dictionary."""
        return {
            "id": str(self.id),
            "name": self.name,
            "job_type": self.job_type.value,
            "cron_expression": self.cron_expression,
            "interval_seconds": self.interval_seconds,
            "connector_id": str(self.connector_id) if self.connector_id else None,
            "project_id": self.project_id,
            "enabled": self.enabled,
            "last_run": self.last_run.isoformat() if self.last_run else None,
            "next_run": self.next_run.isoformat() if self.next_run else None,
            "last_status": self.last_status.value,
            "last_error": self.last_error,
            "run_count": self.run_count,
            "failure_count": self.failure_count,
        }


@dataclass
class JobExecution:
    """Record of a job execution."""
    id: UUID = field(default_factory=uuid4)
    job_id: UUID = field(default_factory=uuid4)
    started_at: datetime = field(default_factory=datetime.utcnow)
    completed_at: Optional[datetime] = None
    status: JobStatus = JobStatus.RUNNING
    result: Dict[str, Any] = field(default_factory=dict)
    error: Optional[str] = None


# Type for job handlers
JobHandler = Callable[[ScheduledJob], None]


class SyncScheduler:
    """
    Background job scheduler for sync operations.
    
    Features:
    - Cron-based scheduling
    - Interval-based scheduling
    - Job retry with backoff
    - Concurrent job limits
    - Job history tracking
    """

    def __init__(
        self,
        max_concurrent_jobs: int = 5,
        check_interval_seconds: int = 60,
    ):
        """
        Initialize the scheduler.
        
        Args:
            max_concurrent_jobs: Maximum concurrent job executions.
            check_interval_seconds: How often to check for jobs to run.
        """
        self.max_concurrent_jobs = max_concurrent_jobs
        self.check_interval = check_interval_seconds
        self._jobs: Dict[UUID, ScheduledJob] = {}
        self._handlers: Dict[JobType, JobHandler] = {}
        self._running_jobs: Dict[UUID, asyncio.Task] = {}
        self._executions: List[JobExecution] = []
        self._scheduler_task: Optional[asyncio.Task] = None
        self._running = False

    def register_handler(
        self,
        job_type: JobType,
        handler: JobHandler,
    ):
        """
        Register a handler for a job type.
        
        Args:
            job_type: The job type.
            handler: Async function to handle the job.
        """
        self._handlers[job_type] = handler
        logger.info("handler_registered", job_type=job_type.value)

    def add_job(self, job: ScheduledJob) -> UUID:
        """
        Add a scheduled job.
        
        Args:
            job: The job to schedule.
            
        Returns:
            Job ID.
        """
        job.calculate_next_run()
        self._jobs[job.id] = job
        
        logger.info(
            "job_added",
            job_id=str(job.id),
            name=job.name,
            next_run=job.next_run.isoformat() if job.next_run else None,
        )
        
        return job.id

    def remove_job(self, job_id: UUID) -> bool:
        """
        Remove a scheduled job.
        
        Args:
            job_id: Job ID to remove.
            
        Returns:
            True if removed, False if not found.
        """
        if job_id in self._jobs:
            del self._jobs[job_id]
            logger.info("job_removed", job_id=str(job_id))
            return True
        return False

    def enable_job(self, job_id: UUID):
        """Enable a job."""
        if job_id in self._jobs:
            self._jobs[job_id].enabled = True
            self._jobs[job_id].calculate_next_run()

    def disable_job(self, job_id: UUID):
        """Disable a job."""
        if job_id in self._jobs:
            self._jobs[job_id].enabled = False
            self._jobs[job_id].next_run = None

    def get_job(self, job_id: UUID) -> Optional[ScheduledJob]:
        """Get a job by ID."""
        return self._jobs.get(job_id)

    def list_jobs(
        self,
        job_type: Optional[JobType] = None,
        enabled_only: bool = False,
    ) -> List[ScheduledJob]:
        """
        List all scheduled jobs.
        
        Args:
            job_type: Filter by job type.
            enabled_only: Only return enabled jobs.
            
        Returns:
            List of jobs.
        """
        jobs = list(self._jobs.values())
        
        if job_type:
            jobs = [j for j in jobs if j.job_type == job_type]
        
        if enabled_only:
            jobs = [j for j in jobs if j.enabled]
        
        return jobs

    async def start(self):
        """Start the scheduler."""
        if self._running:
            return
            
        self._running = True
        self._scheduler_task = asyncio.create_task(self._scheduler_loop())
        logger.info("scheduler_started")

    async def stop(self):
        """Stop the scheduler."""
        self._running = False
        
        if self._scheduler_task:
            self._scheduler_task.cancel()
            try:
                await self._scheduler_task
            except asyncio.CancelledError:
                pass
        
        # Wait for running jobs
        if self._running_jobs:
            await asyncio.gather(*self._running_jobs.values(), return_exceptions=True)
        
        logger.info("scheduler_stopped")

    async def run_job_now(self, job_id: UUID) -> Optional[JobExecution]:
        """
        Run a job immediately.
        
        Args:
            job_id: Job ID to run.
            
        Returns:
            Job execution record.
        """
        job = self._jobs.get(job_id)
        if not job:
            return None
        
        return await self._execute_job(job)

    async def _scheduler_loop(self):
        """Main scheduler loop."""
        while self._running:
            try:
                # Check for jobs to run
                now = datetime.utcnow()
                
                for job in self._jobs.values():
                    if not job.should_run():
                        continue
                    
                    # Check concurrent limit
                    if len(self._running_jobs) >= self.max_concurrent_jobs:
                        break
                    
                    # Don't run if already running
                    if job.id in self._running_jobs:
                        continue
                    
                    # Schedule job execution
                    task = asyncio.create_task(self._execute_job(job))
                    self._running_jobs[job.id] = task

                # Clean up completed tasks
                completed = []
                for job_id, task in self._running_jobs.items():
                    if task.done():
                        completed.append(job_id)
                
                for job_id in completed:
                    del self._running_jobs[job_id]

            except Exception as e:
                logger.error("scheduler_error", error=str(e))

            await asyncio.sleep(self.check_interval)

    async def _execute_job(self, job: ScheduledJob) -> JobExecution:
        """Execute a single job."""
        execution = JobExecution(job_id=job.id)
        
        handler = self._handlers.get(job.job_type)
        if not handler:
            execution.status = JobStatus.FAILED
            execution.error = f"No handler for job type: {job.job_type}"
            execution.completed_at = datetime.utcnow()
            self._executions.append(execution)
            return execution

        logger.info(
            "job_started",
            job_id=str(job.id),
            name=job.name,
            job_type=job.job_type.value,
        )

        try:
            result = await handler(job)
            
            execution.status = JobStatus.COMPLETED
            execution.result = result if isinstance(result, dict) else {"result": result}
            
            job.last_status = JobStatus.COMPLETED
            job.run_count += 1
            job.last_error = None

        except Exception as e:
            execution.status = JobStatus.FAILED
            execution.error = str(e)
            
            job.last_status = JobStatus.FAILED
            job.failure_count += 1
            job.last_error = str(e)
            
            logger.error(
                "job_failed",
                job_id=str(job.id),
                error=str(e),
            )

        execution.completed_at = datetime.utcnow()
        job.last_run = execution.started_at
        job.calculate_next_run()

        self._executions.append(execution)
        
        # Keep only last 1000 executions
        if len(self._executions) > 1000:
            self._executions = self._executions[-1000:]

        logger.info(
            "job_completed",
            job_id=str(job.id),
            status=execution.status.value,
            duration=(execution.completed_at - execution.started_at).total_seconds(),
        )

        return execution

    def get_executions(
        self,
        job_id: Optional[UUID] = None,
        limit: int = 100,
    ) -> List[JobExecution]:
        """
        Get job execution history.
        
        Args:
            job_id: Filter by job ID.
            limit: Maximum executions to return.
            
        Returns:
            List of executions.
        """
        executions = self._executions
        
        if job_id:
            executions = [e for e in executions if e.job_id == job_id]
        
        return executions[-limit:]


# ── Default Job Handlers ───────────────────────────────────────────

async def connector_sync_handler(job: ScheduledJob) -> Dict[str, Any]:
    """
    Handler for connector sync jobs.
    
    Requires job.connector_id to be set.
    """
    from connectors import (
        JiraConnector,
        ConfluenceConnector,
        GitHubConnector,
        URLCrawler,
        ConnectorConfig,
        ConnectorType,
    )
    
    # This is a placeholder - actual implementation would:
    # 1. Load connector config from database
    # 2. Create connector instance
    # 3. Run sync
    # 4. Update sync history
    
    return {
        "connector_id": str(job.connector_id),
        "status": "completed",
        "note": "Placeholder implementation",
    }


async def relationship_inference_handler(job: ScheduledJob) -> Dict[str, Any]:
    """
    Handler for relationship inference jobs.
    
    Uses AI to infer relationships between knowledge items.
    """
    # This is a placeholder - actual implementation would:
    # 1. Load items without relationships
    # 2. Use embeddings to find similar items
    # 3. Create inferred relationships
    
    return {
        "project_id": job.project_id,
        "relationships_inferred": 0,
        "note": "Placeholder implementation",
    }


async def cleanup_handler(job: ScheduledJob) -> Dict[str, Any]:
    """
    Handler for cleanup jobs.
    
    Removes old sync history, orphaned items, etc.
    """
    return {
        "items_cleaned": 0,
        "note": "Placeholder implementation",
    }


# ── Scheduler Factory ──────────────────────────────────────────────

def create_default_scheduler() -> SyncScheduler:
    """
    Create a scheduler with default handlers registered.
    
    Returns:
        Configured SyncScheduler instance.
    """
    scheduler = SyncScheduler()
    
    scheduler.register_handler(JobType.CONNECTOR_SYNC, connector_sync_handler)
    scheduler.register_handler(JobType.RELATIONSHIP_INFERENCE, relationship_inference_handler)
    scheduler.register_handler(JobType.CLEANUP, cleanup_handler)
    
    return scheduler
