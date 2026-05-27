"""
ZenseAI.QI Knowledge Service - Data Connectors

Connectors for syncing data from external sources into the knowledge base.
"""

from .base import BaseConnector, ConnectorConfig, SyncResult, ConnectorType, SyncStatus, ContentItem
from .jira import JiraConnector
from .confluence import ConfluenceConnector
from .github import GitHubConnector
from .azure_search import AzureSearchConnector
from .file_upload import FileUploadHandler
from .url_crawler import URLCrawler

__all__ = [
    "BaseConnector",
    "ConnectorConfig",
    "SyncResult",
    "ConnectorType",
    "SyncStatus",
    "ContentItem",
    "JiraConnector",
    "ConfluenceConnector",
    "GitHubConnector",
    "AzureSearchConnector",
    "FileUploadHandler",
    "URLCrawler",
]
