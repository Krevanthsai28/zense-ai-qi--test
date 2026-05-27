"""
ZenseAI.QI Knowledge Service - Base Connector

Abstract base class for all data connectors.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel


class ConnectorType(str, Enum):
    """Supported connector types."""
    JIRA = "jira"
    CONFLUENCE = "confluence"
    GITHUB = "github"
    AZURE_SEARCH = "azure_search"
    FILE_UPLOAD = "file_upload"
    URL_CRAWL = "url_crawl"
    AGENT_OUTPUT = "agent_output"


class SyncStatus(str, Enum):
    """Sync operation status."""
    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    FAILED = "failed"
    PARTIAL = "partial"


@dataclass
class ConnectorConfig:
    """Configuration for a data connector."""
    connector_type: ConnectorType
    project_id: str
    credentials: Dict[str, Any] = field(default_factory=dict)
    filters: Dict[str, Any] = field(default_factory=dict)
    sync_schedule: Optional[str] = None  # Cron expression
    last_sync: Optional[datetime] = None
    enabled: bool = True


@dataclass
class SyncResult:
    """Result of a sync operation."""
    connector_type: ConnectorType
    project_id: str
    status: SyncStatus
    items_synced: int = 0
    items_updated: int = 0
    items_deleted: int = 0
    items_failed: int = 0
    errors: List[str] = field(default_factory=list)
    started_at: datetime = field(default_factory=datetime.utcnow)
    completed_at: Optional[datetime] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        """Convert to dictionary."""
        return {
            "connector_type": self.connector_type.value,
            "project_id": self.project_id,
            "status": self.status.value,
            "items_synced": self.items_synced,
            "items_updated": self.items_updated,
            "items_deleted": self.items_deleted,
            "items_failed": self.items_failed,
            "errors": self.errors,
            "started_at": self.started_at.isoformat(),
            "completed_at": self.completed_at.isoformat() if self.completed_at else None,
            "metadata": self.metadata,
        }


class ContentItem(BaseModel):
    """A content item extracted from a data source."""
    external_id: str
    title: str
    content: str
    content_type: str
    external_url: Optional[str] = None
    metadata: Dict[str, Any] = {}
    parent_id: Optional[str] = None
    children_ids: List[str] = []
    related_ids: List[str] = []


class BaseConnector(ABC):
    """
    Abstract base class for all data connectors.
    
    Each connector implements:
    - connect(): Establish connection to data source
    - fetch(): Retrieve items from data source
    - sync(): Full sync with deduplication
    - incremental_sync(): Sync only changed items
    """

    def __init__(self, config: ConnectorConfig):
        self.config = config
        self.is_connected = False

    @property
    @abstractmethod
    def connector_type(self) -> ConnectorType:
        """Return the connector type."""
        pass

    @abstractmethod
    async def connect(self) -> bool:
        """
        Establish connection to the data source.
        
        Returns:
            True if connection successful, False otherwise.
        """
        pass

    @abstractmethod
    async def disconnect(self) -> None:
        """Close connection to the data source."""
        pass

    @abstractmethod
    async def test_connection(self) -> bool:
        """
        Test if the connection is valid.
        
        Returns:
            True if connection is valid, False otherwise.
        """
        pass

    @abstractmethod
    async def fetch(
        self,
        since: Optional[datetime] = None,
        limit: Optional[int] = None,
    ) -> List[ContentItem]:
        """
        Fetch items from the data source.
        
        Args:
            since: Only fetch items modified after this time.
            limit: Maximum number of items to fetch.
            
        Returns:
            List of content items.
        """
        pass

    @abstractmethod
    async def fetch_by_id(self, external_id: str) -> Optional[ContentItem]:
        """
        Fetch a specific item by its external ID.
        
        Args:
            external_id: The external ID of the item.
            
        Returns:
            The content item, or None if not found.
        """
        pass

    async def sync(self) -> SyncResult:
        """
        Perform a full sync from the data source.
        
        Returns:
            SyncResult with sync statistics.
        """
        result = SyncResult(
            connector_type=self.connector_type,
            project_id=self.config.project_id,
            status=SyncStatus.IN_PROGRESS,
        )

        try:
            if not self.is_connected:
                await self.connect()

            items = await self.fetch()
            result.items_synced = len(items)
            result.status = SyncStatus.COMPLETED

        except Exception as e:
            result.status = SyncStatus.FAILED
            result.errors.append(str(e))

        result.completed_at = datetime.utcnow()
        return result

    async def incremental_sync(self, since: datetime) -> SyncResult:
        """
        Perform an incremental sync from the data source.
        
        Args:
            since: Only sync items modified after this time.
            
        Returns:
            SyncResult with sync statistics.
        """
        result = SyncResult(
            connector_type=self.connector_type,
            project_id=self.config.project_id,
            status=SyncStatus.IN_PROGRESS,
        )

        try:
            if not self.is_connected:
                await self.connect()

            items = await self.fetch(since=since)
            result.items_synced = len(items)
            result.status = SyncStatus.COMPLETED

        except Exception as e:
            result.status = SyncStatus.FAILED
            result.errors.append(str(e))

        result.completed_at = datetime.utcnow()
        return result

    async def __aenter__(self):
        """Async context manager entry."""
        await self.connect()
        return self

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        """Async context manager exit."""
        await self.disconnect()
