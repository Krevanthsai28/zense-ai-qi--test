"""
ZenseAI.QI Knowledge Service - Jira Connector

Syncs issues, epics, stories, and tasks from Jira.
"""

import asyncio
import base64
from datetime import datetime
from typing import Any, Dict, List, Optional
import re

import httpx

from .base import (
    BaseConnector,
    ConnectorConfig,
    ConnectorType,
    ContentItem,
    SyncResult,
    SyncStatus,
)


class JiraConnector(BaseConnector):
    """
    Connector for Jira Cloud/Server.
    
    Syncs:
    - Epics
    - User Stories
    - Tasks
    - Bugs
    - Sub-tasks
    - Comments
    - Attachments (metadata only)
    
    Configuration:
        credentials:
            server: Jira server URL (e.g., https://company.atlassian.net)
            email: User email for authentication
            api_token: Jira API token
        filters:
            project_keys: List of project keys to sync (e.g., ["PROJ", "TEST"])
            issue_types: List of issue types to sync (e.g., ["Story", "Bug"])
            sprint_ids: List of sprint IDs to sync (e.g., ["1", "2"]), or ["all"] to include all sprints
            jql: Custom JQL query for filtering
            include_comments: Whether to include comments (default: True)
            include_attachments: Whether to include attachment metadata (default: False)
    """

    def __init__(self, config: ConnectorConfig):
        super().__init__(config)
        self.client: Optional[httpx.AsyncClient] = None
        self.base_url: str = ""
        self.auth_header: str = ""

    @property
    def connector_type(self) -> ConnectorType:
        return ConnectorType.JIRA

    def _normalize_server_url(self, server: str) -> str:
        normalized = (server or "").rstrip("/")
        if normalized.endswith("/wiki"):
            normalized = normalized[: -len("/wiki")]
        return normalized

    async def connect(self) -> bool:
        """Establish connection to Jira."""
        try:
            import os
            server = self._normalize_server_url(
                str(
                    self.config.credentials.get("server")
                    or self.config.credentials.get("base_url")
                    or self.config.credentials.get("baseUrl")
                    or ""
                )
            )
            email = self.config.credentials.get("email", "")
            api_token = self.config.credentials.get("api_token", "")

            if not all([server, email, api_token]):
                raise ValueError("Missing Jira credentials (server, email, api_token)")

            self.base_url = f"{server}/rest/api/3"
            
            # Create Basic Auth header
            auth_string = f"{email}:{api_token}"
            auth_bytes = base64.b64encode(auth_string.encode()).decode()
            self.auth_header = f"Basic {auth_bytes}"

            verify_ssl = os.environ.get("KB_SSL_VERIFY", "false").lower() in ("true", "1", "yes")
            self.client = httpx.AsyncClient(
                headers={
                    "Authorization": self.auth_header,
                    "Accept": "application/json",
                    "Content-Type": "application/json",
                },
                timeout=30.0,
                verify=verify_ssl,
            )

            # Test connection
            self.is_connected = await self.test_connection()
            return self.is_connected

        except Exception as e:
            self.is_connected = False
            raise ConnectionError(f"Failed to connect to Jira: {e}")

    async def disconnect(self) -> None:
        """Close Jira connection."""
        if self.client:
            await self.client.aclose()
            self.client = None
        self.is_connected = False

    async def test_connection(self) -> bool:
        """Test Jira connection by fetching current user."""
        if not self.client:
            return False

        try:
            response = await self.client.get(f"{self.base_url}/myself")
            return response.status_code == 200
        except Exception:
            return False

    async def fetch(
        self,
        since: Optional[datetime] = None,
        limit: Optional[int] = None,
    ) -> List[ContentItem]:
        """
        Fetch issues from Jira.
        
        Args:
            since: Only fetch issues updated after this time.
            limit: Maximum number of issues to fetch.
            
        Returns:
            List of content items.
        """
        if not self.client or not self.is_connected:
            raise ConnectionError("Not connected to Jira")

        items = []
        start_at = 0
        max_results = min(limit or 100, 100)  # Jira max is 100 per request

        # Build JQL query
        jql = self._build_jql(since)

        while True:
            payload = {
                "jql": jql,
                "startAt": start_at,
                "maxResults": max_results,
                "expand": ["renderedFields"],
                "fields": ["*all"],
            }

            response = await self.client.post(f"{self.base_url}/search", json=payload)

            # Jira Cloud can deprecate /search on some tenants. Try compatible
            # fallbacks before failing.
            if response.status_code in (404, 405, 410):
                response = await self.client.get(
                    f"{self.base_url}/search",
                    params={
                        "jql": jql,
                        "startAt": start_at,
                        "maxResults": max_results,
                        "expand": "renderedFields",
                        "fields": "*all",
                    },
                )

            if response.status_code in (404, 405, 410):
                response = await self.client.get(
                    f"{self.base_url}/search/jql",
                    params={
                        "jql": jql,
                        "startAt": start_at,
                        "maxResults": max_results,
                        "expand": "renderedFields",
                        "fields": "*all",
                    },
                )

            response.raise_for_status()
            data = response.json()

            issues = data.get("issues", [])
            if not issues:
                break

            for issue in issues:
                item = self._parse_issue(issue)
                items.append(item)

                # Include comments if configured
                if self.config.filters.get("include_comments", True):
                    comments = await self._fetch_comments(issue["key"])
                    items.extend(comments)

            # Check if we've fetched all issues
            start_at += len(issues)
            if start_at >= data.get("total", 0):
                break

            if limit and len(items) >= limit:
                items = items[:limit]
                break

        return items

    async def fetch_by_id(self, external_id: str) -> Optional[ContentItem]:
        """Fetch a specific issue by key."""
        if not self.client or not self.is_connected:
            raise ConnectionError("Not connected to Jira")

        try:
            response = await self.client.get(
                f"{self.base_url}/issue/{external_id}",
                params={
                    "expand": "renderedFields",
                    "fields": "*all",
                },
            )
            response.raise_for_status()
            issue = response.json()
            return self._parse_issue(issue)
        except httpx.HTTPStatusError as e:
            if e.response.status_code == 404:
                return None
            raise

    async def fetch_sprints(self, project_key: str) -> List[Dict[str, Any]]:
        """
        Fetch available sprints for a project.
        
        Returns a list of sprints with id, name, state, etc.
        """
        if not self.client or not self.is_connected:
            raise ConnectionError("Not connected to Jira")

        try:
            # Jira Cloud API for sprints
            response = await self.client.get(
                f"{self.base_url}/board",
                params={"projectKey": project_key},
            )
            if response.status_code != 200:
                return []
            
            boards = response.json().get("values", [])
            if not boards:
                return []
            
            board_id = boards[0]["id"]
            
            # Fetch sprints for this board
            sprints_response = await self.client.get(
                f"{self.base_url}/board/{board_id}/sprint",
                params={"state": "active,closed,future"},
            )
            
            if sprints_response.status_code == 200:
                return sprints_response.json().get("values", [])
            return []
        except Exception as e:
            self.logger.error(f"Error fetching sprints for {project_key}: {e}")
            return []

    def _build_jql(self, since: Optional[datetime] = None) -> str:
        """Build JQL query from filters."""
        conditions = []

        # Project filter
        project_keys = self.config.filters.get("project_keys", [])
        if project_keys:
            projects = ", ".join(project_keys)
            conditions.append(f"project IN ({projects})")

        # Issue type filter
        issue_types = self.config.filters.get("issue_types", [])
        if issue_types:
            types = ", ".join(f'"{t}"' for t in issue_types)
            conditions.append(f"issuetype IN ({types})")

        # Sprint filter (sprint_ids list or 'all' for all sprints)
        sprint_ids = self.config.filters.get("sprint_ids", [])
        if sprint_ids and sprint_ids != ["all"]:
            # Filter for specific sprints
            sprints = ", ".join(str(s) for s in sprint_ids)
            conditions.append(f"sprint IN ({sprints})")
        elif sprint_ids == ["all"]:
            # Include all sprints (no sprint filter condition)
            pass

        # Time filter for incremental sync
        if since:
            conditions.append(f'updated >= "{since.strftime("%Y-%m-%d %H:%M")}"')

        # Custom JQL
        custom_jql = self.config.filters.get("jql", "")
        if custom_jql:
            conditions.append(f"({custom_jql})")

        # Default: order by updated descending
        jql = " AND ".join(conditions) if conditions else "ORDER BY updated DESC"
        if conditions:
            jql += " ORDER BY updated DESC"

        return jql
    def _parse_issue(self, issue: Dict[str, Any]) -> ContentItem:
        """Parse Jira issue into ContentItem."""
        fields = issue.get("fields", {})
        rendered = issue.get("renderedFields", {})

        # Build content from description
        description = rendered.get("description") or fields.get("description") or ""
        if isinstance(description, dict):
            # ADF format - extract text content
            description = self._extract_adf_text(description)

        # Determine content type based on issue type
        issue_type = fields.get("issuetype", {}).get("name", "Issue").lower()
        content_type_map = {
            "epic": "epic",
            "story": "user_story",
            "user story": "user_story",
            "test": "test_case",
            "test case": "test_case",
            "task": "task",
            "sub-task": "task",
            "bug": "bug",
            "requirement": "requirement",
        }
        content_type = content_type_map.get(issue_type, "requirement")

        # Extract relationships
        parent_id = None
        if fields.get("parent"):
            parent_id = fields["parent"]["key"]

        children_ids = []
        for subtask in fields.get("subtasks", []):
            children_ids.append(subtask["key"])

        related_ids = []
        for link in fields.get("issuelinks", []) or []:
            inward = link.get("inwardIssue")
            outward = link.get("outwardIssue")
            if inward and inward.get("key"):
                related_ids.append(str(inward["key"]))
            if outward and outward.get("key"):
                related_ids.append(str(outward["key"]))

        plugin_related_ids = self._extract_plugin_related_issue_keys(fields)
        related_ids.extend(plugin_related_ids)
        related_ids = list(dict.fromkeys(related_ids))

        # Extract metadata
        metadata = {
            "issue_type": fields.get("issuetype", {}).get("name"),
            "status": fields.get("status", {}).get("name"),
            "priority": fields.get("priority", {}).get("name"),
            "assignee": fields.get("assignee", {}).get("displayName") if fields.get("assignee") else None,
            "reporter": fields.get("reporter", {}).get("displayName") if fields.get("reporter") else None,
            "labels": fields.get("labels", []),
            "components": [c.get("name") for c in fields.get("components", [])],
            "created": fields.get("created"),
            "updated": fields.get("updated"),
            "plugin_test_links": plugin_related_ids,
        }

        # Build external URL
        server = self._normalize_server_url(
            str(
                self.config.credentials.get("server")
                or self.config.credentials.get("base_url")
                or self.config.credentials.get("baseUrl")
                or ""
            )
        )
        external_url = f"{server}/browse/{issue['key']}"

        return ContentItem(
            external_id=issue["key"],
            title=f"[{issue['key']}] {fields.get('summary', 'Untitled')}",
            content=description,
            content_type=content_type,
            external_url=external_url,
            metadata=metadata,
            parent_id=parent_id,
            children_ids=children_ids,
            related_ids=related_ids,
        )

    def _extract_issue_keys(self, value: Any) -> List[str]:
        """Recursively collect Jira issue keys from nested values."""
        keys: List[str] = []
        issue_key_pattern = re.compile(r"\b([A-Z][A-Z0-9]+-\d+)\b")

        if value is None:
            return keys
        if isinstance(value, str):
            return issue_key_pattern.findall(value)
        if isinstance(value, dict):
            for nested in value.values():
                keys.extend(self._extract_issue_keys(nested))
            return keys
        if isinstance(value, list):
            for nested in value:
                keys.extend(self._extract_issue_keys(nested))
            return keys
        return keys

    def _extract_plugin_related_issue_keys(self, fields: Dict[str, Any]) -> List[str]:
        """Extract XRAY/Zephyr-style test links from plugin/custom fields."""
        if not fields:
            return []

        plugin_markers = ("xray", "zephyr", "tm4j", "test", "qase")
        keys: List[str] = []

        for field_name, field_value in fields.items():
            lowered = str(field_name or "").lower()
            if not any(marker in lowered for marker in plugin_markers):
                continue
            keys.extend(self._extract_issue_keys(field_value))

        return list(dict.fromkeys(keys))

    async def _fetch_comments(self, issue_key: str) -> List[ContentItem]:
        """Fetch comments for an issue."""
        if not self.client:
            return []

        try:
            response = await self.client.get(
                f"{self.base_url}/issue/{issue_key}/comment",
            )
            response.raise_for_status()
            data = response.json()

            comments = []
            for comment in data.get("comments", []):
                body = comment.get("body", "")
                if isinstance(body, dict):
                    body = self._extract_adf_text(body)

                comments.append(ContentItem(
                    external_id=f"{issue_key}-comment-{comment['id']}",
                    title=f"Comment on {issue_key}",
                    content=body,
                    content_type="comment",
                    external_url=None,
                    metadata={
                        "author": comment.get("author", {}).get("displayName"),
                        "created": comment.get("created"),
                        "updated": comment.get("updated"),
                    },
                    parent_id=issue_key,
                ))

            return comments

        except Exception:
            return []

    def _extract_adf_text(self, adf: Dict[str, Any]) -> str:
        """Extract plain text from Atlassian Document Format."""
        if not isinstance(adf, dict):
            return str(adf)

        text_parts = []

        def extract_recursive(node):
            if isinstance(node, dict):
                if node.get("type") == "text":
                    text_parts.append(node.get("text", ""))
                for child in node.get("content", []):
                    extract_recursive(child)
            elif isinstance(node, list):
                for item in node:
                    extract_recursive(item)

        extract_recursive(adf)
        return "\n".join(text_parts)

    async def sync(self) -> SyncResult:
        """Perform full Jira sync."""
        result = SyncResult(
            connector_type=self.connector_type,
            project_id=self.config.project_id,
            status=SyncStatus.IN_PROGRESS,
        )

        try:
            if not self.is_connected:
                await self.connect()

            items = await self.fetch()

            # Group by type for metadata
            type_counts = {}
            for item in items:
                type_counts[item.content_type] = type_counts.get(item.content_type, 0) + 1

            result.items_synced = len(items)
            result.status = SyncStatus.COMPLETED
            result.metadata = {
                "type_counts": type_counts,
                "jql": self._build_jql(),
            }

        except Exception as e:
            result.status = SyncStatus.FAILED
            result.errors.append(str(e))

        result.completed_at = datetime.utcnow()
        return result
