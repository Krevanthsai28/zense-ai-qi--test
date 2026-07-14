"""
ZenseAI.QI Knowledge Service - Confluence Connector

Syncs pages, spaces, and documentation from Confluence.
"""

import base64
import os
from datetime import datetime
from typing import Any, Dict, List, Optional
from html import unescape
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


class ConfluenceConnector(BaseConnector):
    """
    Connector for Confluence Cloud/Server.
    
    Syncs:
    - Pages
    - Blog posts
    - Page attachments (metadata)
    - Page comments
    
    Configuration:
        credentials:
            server: Confluence server URL (e.g., https://company.atlassian.net/wiki)
            email: User email for authentication
            api_token: Atlassian API token
        filters:
            space_keys: List of space keys to sync (e.g., ["DEV", "DOCS"])
            content_types: Types to sync (e.g., ["page", "blogpost"])
            include_archived: Include archived content (default: False)
            include_comments: Include page comments (default: True)
            label_filter: Only sync pages with these labels
    """

    def __init__(self, config: ConnectorConfig):
        super().__init__(config)
        self.client: Optional[httpx.AsyncClient] = None
        self.base_url: str = ""

    @property
    def connector_type(self) -> ConnectorType:
        return ConnectorType.CONFLUENCE

    async def connect(self) -> bool:
        """Establish connection to Confluence."""
        try:
            server = self.config.credentials.get("server", "").rstrip("/")
            email = self.config.credentials.get("email", "")
            api_token = self.config.credentials.get("api_token", "")

            if not all([server, email, api_token]):
                raise ValueError("Missing Confluence credentials")

            # Handle both wiki and non-wiki URLs
            if "/wiki" not in server:
                server = f"{server}/wiki"
            
            self.base_url = f"{server}/rest/api"

            # Create Basic Auth header
            auth_string = f"{email}:{api_token}"
            auth_bytes = base64.b64encode(auth_string.encode()).decode()

            verify_ssl = os.environ.get("KB_SSL_VERIFY", "false").lower() in ("true", "1", "yes")
            self.client = httpx.AsyncClient(
                headers={
                    "Authorization": f"Basic {auth_bytes}",
                    "Accept": "application/json",
                    "Content-Type": "application/json",
                },
                timeout=30.0,
                verify=verify_ssl,
            )

            self.is_connected = await self.test_connection()
            return self.is_connected

        except Exception as e:
            self.is_connected = False
            raise ConnectionError(f"Failed to connect to Confluence: {e}")

    async def disconnect(self) -> None:
        """Close Confluence connection."""
        if self.client:
            await self.client.aclose()
            self.client = None
        self.is_connected = False

    async def test_connection(self) -> bool:
        """Test Confluence connection."""
        if not self.client:
            return False

        try:
            response = await self.client.get(f"{self.base_url}/space", params={"limit": 1})
            return response.status_code == 200
        except Exception:
            return False

    async def fetch(
        self,
        since: Optional[datetime] = None,
        limit: Optional[int] = None,
    ) -> List[ContentItem]:
        """Fetch content from Confluence."""
        if not self.client or not self.is_connected:
            raise ConnectionError("Not connected to Confluence")

        items = []
        space_keys = self.config.filters.get("space_keys", [])
        page_ids = [str(page_id) for page_id in (self.config.filters.get("page_ids", []) or []) if page_id]
        content_types = self.config.filters.get("content_types", ["page"])

        # Page-scoped sync (selected pages in selected space)
        if page_ids:
            allowed_space_keys = set(space_keys) if space_keys else None
            for page_id in page_ids:
                page = await self.fetch_by_id(page_id)
                if not page:
                    continue

                page_space_key = str((page.metadata or {}).get("space_key", ""))
                if allowed_space_keys and page_space_key not in allowed_space_keys:
                    continue

                items.append(page)

                if self.config.filters.get("include_comments", False):
                    comments = await self._fetch_comments(page_id)
                    items.extend(comments)

                if limit and len(items) >= limit:
                    return items[:limit]

            return items

        # If no space keys specified, fetch all spaces
        if not space_keys:
            space_keys = await self._fetch_all_space_keys()

        for space_key in space_keys:
            for content_type in content_types:
                space_items = await self._fetch_space_content(
                    space_key, content_type, since, limit
                )
                items.extend(space_items)

                if limit and len(items) >= limit:
                    return items[:limit]

        return items

    async def fetch_by_id(self, external_id: str) -> Optional[ContentItem]:
        """Fetch a specific page by ID."""
        if not self.client or not self.is_connected:
            raise ConnectionError("Not connected to Confluence")

        try:
            response = await self.client.get(
                f"{self.base_url}/content/{external_id}",
                params={
                    "expand": "body.storage,version,ancestors,space,metadata.labels",
                },
            )
            response.raise_for_status()
            page = response.json()
            return self._parse_content(page)
        except httpx.HTTPStatusError as e:
            if e.response.status_code == 404:
                return None
            raise

    async def _fetch_all_space_keys(self) -> List[str]:
        """Fetch all available space keys."""
        if not self.client:
            return []

        space_keys = []
        start = 0
        limit = 25

        while True:
            response = await self.client.get(
                f"{self.base_url}/space",
                params={"start": start, "limit": limit},
            )
            response.raise_for_status()
            data = response.json()

            spaces = data.get("results", [])
            if not spaces:
                break

            for space in spaces:
                space_keys.append(space["key"])

            if len(spaces) < limit:
                break
            start += limit

        return space_keys

    async def _fetch_space_content(
        self,
        space_key: str,
        content_type: str,
        since: Optional[datetime] = None,
        limit: Optional[int] = None,
    ) -> List[ContentItem]:
        """Fetch content from a specific space."""
        if not self.client:
            return []

        items = []
        start = 0
        page_limit = min(limit or 25, 25)

        # Build CQL query
        cql = f"space = {space_key} AND type = {content_type}"
        if since:
            cql += f' AND lastModified >= "{since.strftime("%Y-%m-%d")}"'

        # Label filter
        labels = self.config.filters.get("label_filter", [])
        if labels:
            label_cql = " OR ".join(f'label = "{label}"' for label in labels)
            cql += f" AND ({label_cql})"

        # Archived filter
        if not self.config.filters.get("include_archived", False):
            cql += " AND status = current"

        while True:
            response = await self.client.get(
                f"{self.base_url}/content/search",
                params={
                    "cql": cql,
                    "start": start,
                    "limit": page_limit,
                    "expand": "body.storage,version,ancestors,space,metadata.labels",
                },
            )
            response.raise_for_status()
            data = response.json()

            results = data.get("results", [])
            if not results:
                break

            for content in results:
                item = self._parse_content(content)
                items.append(item)

                # Fetch comments if configured
                if self.config.filters.get("include_comments", False):
                    comments = await self._fetch_comments(content["id"])
                    items.extend(comments)

            if len(results) < page_limit:
                break

            start += len(results)
            if limit and len(items) >= limit:
                break

        return items

    def _parse_content(self, content: Dict[str, Any]) -> ContentItem:
        """Parse Confluence content into ContentItem."""
        title = content.get("title", "Untitled")

        # Extract body content
        body = ""
        if "body" in content:
            body_storage = content["body"].get("storage", {})
            body = body_storage.get("value", "")
            # Convert HTML to plain text (basic)
            body = self._html_to_text(body)

        # Keep title as explicit first heading so downstream extraction logic can
        # behave similarly to file uploads where filenames/titles are strong signals.
        if body:
            body = f"# {title}\n\n{body}"
        else:
            body = f"# {title}"

        # Determine content type
        content_type_map = {
            "page": "documentation",
            "blogpost": "documentation",
            "comment": "comment",
        }
        content_type = content_type_map.get(content.get("type", "page"), "documentation")

        # Extract labels
        labels = []
        if "metadata" in content and "labels" in content["metadata"]:
            labels = [
                label["name"]
                for label in content["metadata"]["labels"].get("results", [])
            ]

        # Extract parent
        parent_id = None
        ancestors = content.get("ancestors", [])
        if ancestors:
            parent_id = ancestors[-1]["id"]

        # Build metadata
        safe_title = re.sub(r"[^\w\-. ]+", "", title).strip() or "confluence_page"
        metadata = {
            "space_key": content.get("space", {}).get("key"),
            "space_name": content.get("space", {}).get("name"),
            "version": content.get("version", {}).get("number"),
            "created_by": content.get("version", {}).get("by", {}).get("displayName"),
            "created_date": content.get("version", {}).get("when"),
            "labels": labels,
            "type": content.get("type"),
            "source": "confluence",
            "filename": f"{safe_title}.confluence",
        }

        # Build URL
        server = self.config.credentials.get("server", "").rstrip("/")
        if "/wiki" not in server:
            server = f"{server}/wiki"
        space_key = content.get("space", {}).get("key", "")
        
        # Confluence Cloud URL format
        external_url = f"{server}/spaces/{space_key}/pages/{content['id']}"

        return ContentItem(
            external_id=content["id"],
            title=title,
            content=body,
            content_type=content_type,
            external_url=external_url,
            metadata=metadata,
            parent_id=parent_id,
        )

    async def _fetch_comments(self, content_id: str) -> List[ContentItem]:
        """Fetch comments for a page."""
        if not self.client:
            return []

        try:
            response = await self.client.get(
                f"{self.base_url}/content/{content_id}/child/comment",
                params={
                    "expand": "body.storage,version",
                    "limit": 100,
                },
            )
            response.raise_for_status()
            data = response.json()

            comments = []
            for comment in data.get("results", []):
                body = ""
                if "body" in comment:
                    body = comment["body"].get("storage", {}).get("value", "")
                    body = self._html_to_text(body)

                comments.append(ContentItem(
                    external_id=f"{content_id}-comment-{comment['id']}",
                    title=f"Comment on page {content_id}",
                    content=body,
                    content_type="comment",
                    metadata={
                        "author": comment.get("version", {}).get("by", {}).get("displayName"),
                        "created": comment.get("version", {}).get("when"),
                    },
                    parent_id=content_id,
                ))

            return comments

        except Exception:
            return []

    def _html_to_text(self, html: str) -> str:
        """Convert HTML to plain text."""
        # Remove script and style elements
        html = re.sub(r'<(script|style)[^>]*>.*?</\1>', '', html, flags=re.DOTALL | re.IGNORECASE)
        # Replace heading tags with Markdown-like markers to preserve hierarchy
        html = re.sub(r'<h1[^>]*>(.*?)</h1>', r'\n# \1\n', html, flags=re.DOTALL | re.IGNORECASE)
        html = re.sub(r'<h2[^>]*>(.*?)</h2>', r'\n## \1\n', html, flags=re.DOTALL | re.IGNORECASE)
        html = re.sub(r'<h3[^>]*>(.*?)</h3>', r'\n### \1\n', html, flags=re.DOTALL | re.IGNORECASE)
        html = re.sub(r'<h[4-6][^>]*>(.*?)</h[4-6]>', r'\n#### \1\n', html, flags=re.DOTALL | re.IGNORECASE)

        # Keep list semantics (bullets/numbers) before removing tags
        html = re.sub(r'<li[^>]*>', '\n- ', html, flags=re.IGNORECASE)
        html = re.sub(r'</li>', '', html, flags=re.IGNORECASE)
        html = re.sub(r'</(ul|ol)>', '\n', html, flags=re.IGNORECASE)

        # Replace common block elements with newlines
        html = re.sub(r'</(p|div|br|tr|table|section|article)>', '\n', html, flags=re.IGNORECASE)
        # Remove remaining tags
        html = re.sub(r'<[^>]+>', '', html)
        # Decode HTML entities
        html = unescape(html)
        # Clean up whitespace
        html = re.sub(r'\r', '', html)
        html = re.sub(r'\t+', ' ', html)
        html = re.sub(r'\n\s*\n', '\n\n', html)
        html = re.sub(r' {2,}', ' ', html)
        return html.strip()

    async def sync(self) -> SyncResult:
        """Perform full Confluence sync."""
        result = SyncResult(
            connector_type=self.connector_type,
            project_id=self.config.project_id,
            status=SyncStatus.IN_PROGRESS,
        )

        try:
            if not self.is_connected:
                await self.connect()

            items = await self.fetch()

            # Group by space for metadata
            space_counts = {}
            for item in items:
                space = item.metadata.get("space_key", "unknown")
                space_counts[space] = space_counts.get(space, 0) + 1

            result.items_synced = len(items)
            result.status = SyncStatus.COMPLETED
            result.metadata = {"space_counts": space_counts}

        except Exception as e:
            result.status = SyncStatus.FAILED
            result.errors.append(str(e))

        result.completed_at = datetime.utcnow()
        return result
