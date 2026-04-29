"""
ZenseAI.QI Knowledge Service - GitHub Connector

Syncs repositories, issues, PRs, and documentation from GitHub.
"""

from datetime import datetime
from typing import Any, Dict, List, Optional
import base64

import httpx

from .base import (
    BaseConnector,
    ConnectorConfig,
    ConnectorType,
    ContentItem,
    SyncResult,
    SyncStatus,
)


class GitHubConnector(BaseConnector):
    """
    Connector for GitHub.
    
    Syncs:
    - Issues
    - Pull Requests
    - README files
    - Documentation files (markdown)
    - Code comments
    - Discussions (if enabled)
    
    Configuration:
        credentials:
            token: GitHub Personal Access Token or GitHub App token
            base_url: API base URL (default: https://api.github.com)
        filters:
            repos: List of repos to sync (e.g., ["owner/repo1", "owner/repo2"])
            include_issues: Sync issues (default: True)
            include_prs: Sync pull requests (default: True)
            include_docs: Sync markdown files (default: True)
            include_readme: Sync README files (default: True)
            doc_paths: Paths to look for docs (default: ["docs/", "documentation/"])
            issue_labels: Only sync issues with these labels
            issue_state: Issue state filter ("open", "closed", "all")
    """

    def __init__(self, config: ConnectorConfig):
        super().__init__(config)
        self.client: Optional[httpx.AsyncClient] = None
        self.base_url: str = "https://api.github.com"

    @property
    def connector_type(self) -> ConnectorType:
        return ConnectorType.GITHUB

    async def connect(self) -> bool:
        """Establish connection to GitHub."""
        try:
            import os
            token = self.config.credentials.get("token", "")
            self.base_url = self.config.credentials.get("base_url", "https://api.github.com").rstrip("/")

            if not token:
                raise ValueError("Missing GitHub token")

            verify_ssl = os.environ.get("KB_SSL_VERIFY", "false").lower() in ("true", "1", "yes")
            self.client = httpx.AsyncClient(
                headers={
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": "2022-11-28",
                },
                timeout=30.0,
                verify=verify_ssl,
            )

            self.is_connected = await self.test_connection()
            return self.is_connected

        except Exception as e:
            self.is_connected = False
            raise ConnectionError(f"Failed to connect to GitHub: {e}")

    async def disconnect(self) -> None:
        """Close GitHub connection."""
        if self.client:
            await self.client.aclose()
            self.client = None
        self.is_connected = False

    async def test_connection(self) -> bool:
        """Test GitHub connection."""
        if not self.client:
            return False

        try:
            response = await self.client.get(f"{self.base_url}/user")
            return response.status_code == 200
        except Exception:
            return False

    async def fetch(
        self,
        since: Optional[datetime] = None,
        limit: Optional[int] = None,
    ) -> List[ContentItem]:
        """Fetch content from GitHub."""
        if not self.client or not self.is_connected:
            raise ConnectionError("Not connected to GitHub")

        items = []
        repos = self.config.filters.get("repos", [])

        if not repos:
            # Fetch user's repos if none specified
            repos = await self._fetch_user_repos()

        for repo in repos:
            repo_items = await self._fetch_repo_content(repo, since)
            items.extend(repo_items)

            if limit and len(items) >= limit:
                return items[:limit]

        return items

    async def fetch_by_id(self, external_id: str) -> Optional[ContentItem]:
        """Fetch a specific item by ID."""
        if not self.client or not self.is_connected:
            raise ConnectionError("Not connected to GitHub")

        # Parse external_id format: "repo:owner/repo:type:id"
        try:
            parts = external_id.split(":")
            if len(parts) < 4:
                return None

            repo = parts[1]
            item_type = parts[2]
            item_id = parts[3]

            if item_type == "issue":
                return await self._fetch_issue(repo, int(item_id))
            elif item_type == "pr":
                return await self._fetch_pr(repo, int(item_id))
            elif item_type == "file":
                return await self._fetch_file(repo, item_id)

        except Exception:
            return None

        return None

    async def _fetch_user_repos(self) -> List[str]:
        """Fetch repositories for authenticated user."""
        if not self.client:
            return []

        repos = []
        page = 1

        while True:
            response = await self.client.get(
                f"{self.base_url}/user/repos",
                params={"page": page, "per_page": 100},
            )
            response.raise_for_status()
            data = response.json()

            if not data:
                break

            for repo in data:
                repos.append(repo["full_name"])

            if len(data) < 100:
                break
            page += 1

        return repos

    async def _fetch_repo_content(
        self,
        repo: str,
        since: Optional[datetime] = None,
    ) -> List[ContentItem]:
        """Fetch all content from a repository."""
        items = []

        # Fetch issues
        if self.config.filters.get("include_issues", True):
            issues = await self._fetch_issues(repo, since)
            items.extend(issues)

        # Fetch PRs
        if self.config.filters.get("include_prs", True):
            prs = await self._fetch_prs(repo, since)
            items.extend(prs)

        # Fetch README
        if self.config.filters.get("include_readme", True):
            readme = await self._fetch_readme(repo)
            if readme:
                items.append(readme)

        # Fetch documentation files
        if self.config.filters.get("include_docs", True):
            docs = await self._fetch_docs(repo)
            items.extend(docs)

        return items

    async def _fetch_issues(
        self,
        repo: str,
        since: Optional[datetime] = None,
    ) -> List[ContentItem]:
        """Fetch issues from repository."""
        if not self.client:
            return []

        items = []
        page = 1
        state = self.config.filters.get("issue_state", "all")
        labels = self.config.filters.get("issue_labels", [])

        while True:
            params = {
                "state": state,
                "page": page,
                "per_page": 100,
                "sort": "updated",
                "direction": "desc",
            }

            if since:
                params["since"] = since.isoformat()

            if labels:
                params["labels"] = ",".join(labels)

            response = await self.client.get(
                f"{self.base_url}/repos/{repo}/issues",
                params=params,
            )
            response.raise_for_status()
            data = response.json()

            if not data:
                break

            for issue in data:
                # Skip pull requests (they appear in issues endpoint)
                if "pull_request" in issue:
                    continue

                items.append(self._parse_issue(repo, issue))

            if len(data) < 100:
                break
            page += 1

        return items

    async def _fetch_prs(
        self,
        repo: str,
        since: Optional[datetime] = None,
    ) -> List[ContentItem]:
        """Fetch pull requests from repository."""
        if not self.client:
            return []

        items = []
        page = 1
        state = self.config.filters.get("pr_state", "all")

        while True:
            response = await self.client.get(
                f"{self.base_url}/repos/{repo}/pulls",
                params={
                    "state": state,
                    "page": page,
                    "per_page": 100,
                    "sort": "updated",
                    "direction": "desc",
                },
            )
            response.raise_for_status()
            data = response.json()

            if not data:
                break

            for pr in data:
                # Filter by since date
                if since:
                    updated = datetime.fromisoformat(pr["updated_at"].replace("Z", "+00:00"))
                    if updated < since:
                        continue

                items.append(self._parse_pr(repo, pr))

            if len(data) < 100:
                break
            page += 1

        return items

    async def _fetch_readme(self, repo: str) -> Optional[ContentItem]:
        """Fetch README file from repository."""
        if not self.client:
            return None

        try:
            response = await self.client.get(
                f"{self.base_url}/repos/{repo}/readme",
            )
            response.raise_for_status()
            data = response.json()

            content = ""
            if data.get("encoding") == "base64":
                content = base64.b64decode(data["content"]).decode("utf-8")
            else:
                content = data.get("content", "")

            return ContentItem(
                external_id=f"repo:{repo}:file:README",
                title=f"README - {repo}",
                content=content,
                content_type="documentation",
                external_url=data.get("html_url"),
                metadata={
                    "repo": repo,
                    "path": data.get("path"),
                    "sha": data.get("sha"),
                },
            )

        except httpx.HTTPStatusError:
            return None

    async def _fetch_docs(self, repo: str) -> List[ContentItem]:
        """Fetch documentation files from repository."""
        if not self.client:
            return []

        items = []
        doc_paths = self.config.filters.get("doc_paths", ["docs/", "documentation/", "doc/"])

        for doc_path in doc_paths:
            try:
                response = await self.client.get(
                    f"{self.base_url}/repos/{repo}/contents/{doc_path}",
                )
                
                if response.status_code != 200:
                    continue

                data = response.json()
                
                if isinstance(data, list):
                    for file_info in data:
                        if file_info["type"] == "file" and file_info["name"].endswith(".md"):
                            doc = await self._fetch_file(repo, file_info["path"])
                            if doc:
                                items.append(doc)

            except Exception:
                continue

        return items

    async def _fetch_file(self, repo: str, path: str) -> Optional[ContentItem]:
        """Fetch a specific file from repository."""
        if not self.client:
            return None

        try:
            response = await self.client.get(
                f"{self.base_url}/repos/{repo}/contents/{path}",
            )
            response.raise_for_status()
            data = response.json()

            content = ""
            if data.get("encoding") == "base64":
                content = base64.b64decode(data["content"]).decode("utf-8")
            else:
                content = data.get("content", "")

            return ContentItem(
                external_id=f"repo:{repo}:file:{path}",
                title=f"{data.get('name', path)} - {repo}",
                content=content,
                content_type="documentation",
                external_url=data.get("html_url"),
                metadata={
                    "repo": repo,
                    "path": path,
                    "sha": data.get("sha"),
                    "size": data.get("size"),
                },
            )

        except Exception:
            return None

    async def _fetch_issue(self, repo: str, issue_number: int) -> Optional[ContentItem]:
        """Fetch a specific issue."""
        if not self.client:
            return None

        try:
            response = await self.client.get(
                f"{self.base_url}/repos/{repo}/issues/{issue_number}",
            )
            response.raise_for_status()
            issue = response.json()
            return self._parse_issue(repo, issue)

        except Exception:
            return None

    async def _fetch_pr(self, repo: str, pr_number: int) -> Optional[ContentItem]:
        """Fetch a specific pull request."""
        if not self.client:
            return None

        try:
            response = await self.client.get(
                f"{self.base_url}/repos/{repo}/pulls/{pr_number}",
            )
            response.raise_for_status()
            pr = response.json()
            return self._parse_pr(repo, pr)

        except Exception:
            return None

    def _parse_issue(self, repo: str, issue: Dict[str, Any]) -> ContentItem:
        """Parse GitHub issue into ContentItem."""
        # Determine content type based on labels
        labels = [label["name"].lower() for label in issue.get("labels", [])]
        content_type = "bug" if "bug" in labels else "requirement"

        if any(l in labels for l in ["feature", "enhancement"]):
            content_type = "user_story"

        return ContentItem(
            external_id=f"repo:{repo}:issue:{issue['number']}",
            title=f"#{issue['number']} {issue['title']}",
            content=issue.get("body") or "",
            content_type=content_type,
            external_url=issue.get("html_url"),
            metadata={
                "repo": repo,
                "number": issue["number"],
                "state": issue.get("state"),
                "labels": [label["name"] for label in issue.get("labels", [])],
                "assignees": [a["login"] for a in issue.get("assignees", [])],
                "author": issue.get("user", {}).get("login"),
                "created_at": issue.get("created_at"),
                "updated_at": issue.get("updated_at"),
                "comments_count": issue.get("comments", 0),
            },
        )

    def _parse_pr(self, repo: str, pr: Dict[str, Any]) -> ContentItem:
        """Parse GitHub PR into ContentItem."""
        # Combine title, description, and branch info
        content = f"{pr.get('body') or ''}\n\n---\nBranch: {pr.get('head', {}).get('ref')} → {pr.get('base', {}).get('ref')}"

        return ContentItem(
            external_id=f"repo:{repo}:pr:{pr['number']}",
            title=f"PR #{pr['number']} {pr['title']}",
            content=content,
            content_type="code_change",
            external_url=pr.get("html_url"),
            metadata={
                "repo": repo,
                "number": pr["number"],
                "state": pr.get("state"),
                "merged": pr.get("merged", False),
                "draft": pr.get("draft", False),
                "head_branch": pr.get("head", {}).get("ref"),
                "base_branch": pr.get("base", {}).get("ref"),
                "author": pr.get("user", {}).get("login"),
                "created_at": pr.get("created_at"),
                "updated_at": pr.get("updated_at"),
                "additions": pr.get("additions", 0),
                "deletions": pr.get("deletions", 0),
                "changed_files": pr.get("changed_files", 0),
            },
        )

    async def sync(self) -> SyncResult:
        """Perform full GitHub sync."""
        result = SyncResult(
            connector_type=self.connector_type,
            project_id=self.config.project_id,
            status=SyncStatus.IN_PROGRESS,
        )

        try:
            if not self.is_connected:
                await self.connect()

            items = await self.fetch()

            # Group by repo for metadata
            repo_counts = {}
            type_counts = {}
            for item in items:
                repo = item.metadata.get("repo", "unknown")
                repo_counts[repo] = repo_counts.get(repo, 0) + 1
                type_counts[item.content_type] = type_counts.get(item.content_type, 0) + 1

            result.items_synced = len(items)
            result.status = SyncStatus.COMPLETED
            result.metadata = {
                "repo_counts": repo_counts,
                "type_counts": type_counts,
            }

        except Exception as e:
            result.status = SyncStatus.FAILED
            result.errors.append(str(e))

        result.completed_at = datetime.utcnow()
        return result
