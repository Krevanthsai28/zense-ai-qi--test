"""
ZenseAI.QI Knowledge Service - URL Crawler

Crawls web pages and extracts content.
"""

import asyncio
import hashlib
import re
from datetime import datetime
from typing import Any, Dict, List, Optional, Set
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup

from .base import (
    BaseConnector,
    ConnectorConfig,
    ConnectorType,
    ContentItem,
    SyncResult,
    SyncStatus,
)


class URLCrawler(BaseConnector):
    """
    Crawler for web pages.
    
    Features:
    - Single page extraction
    - Multi-page crawling with depth control
    - Content extraction (text, headers, links)
    - Robots.txt compliance
    - Rate limiting
    
    Configuration:
        credentials: {} (not needed for public pages)
            headers: Custom headers for authenticated sites
            cookies: Cookies for session-based auth
        filters:
            urls: List of URLs to crawl
            max_depth: Maximum crawl depth (default: 1)
            max_pages: Maximum pages to crawl (default: 100)
            follow_external: Follow external links (default: False)
            allowed_domains: Only crawl these domains
            exclude_patterns: URL patterns to exclude (regex)
            include_patterns: Only include URLs matching these patterns
            rate_limit_ms: Delay between requests in ms (default: 500)
            respect_robots: Respect robots.txt (default: True)
    """

    def __init__(self, config: ConnectorConfig):
        super().__init__(config)
        self.client: Optional[httpx.AsyncClient] = None
        self.crawled_urls: Set[str] = set()
        self.robots_cache: Dict[str, List[str]] = {}

    @property
    def connector_type(self) -> ConnectorType:
        return ConnectorType.URL_CRAWL

    async def connect(self) -> bool:
        """Initialize HTTP client."""
        try:
            import os
            headers = self.config.credentials.get("headers", {})
            cookies = self.config.credentials.get("cookies", {})

            default_headers = {
                "User-Agent": "ZenseAI-Knowledge-Crawler/1.0",
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.5",
            }
            default_headers.update(headers)

            verify_ssl = os.environ.get("KB_SSL_VERIFY", "false").lower() in ("true", "1", "yes")
            self.client = httpx.AsyncClient(
                headers=default_headers,
                cookies=cookies,
                timeout=30.0,
                follow_redirects=True,
                verify=verify_ssl,
            )

            self.is_connected = True
            return True

        except Exception as e:
            self.is_connected = False
            raise ConnectionError(f"Failed to initialize crawler: {e}")

    async def disconnect(self) -> None:
        """Close HTTP client."""
        if self.client:
            await self.client.aclose()
            self.client = None
        self.is_connected = False
        self.crawled_urls.clear()

    async def test_connection(self) -> bool:
        """Test connection to first URL."""
        if not self.client:
            return False

        urls = self.config.filters.get("urls", [])
        if not urls:
            return True

        try:
            response = await self.client.head(urls[0])
            return response.status_code < 400
        except Exception:
            return False

    async def fetch(
        self,
        since: Optional[datetime] = None,
        limit: Optional[int] = None,
    ) -> List[ContentItem]:
        """Crawl configured URLs."""
        if not self.client or not self.is_connected:
            raise ConnectionError("Crawler not connected")

        items = []
        urls = self.config.filters.get("urls", [])
        max_depth = self.config.filters.get("max_depth", 1)
        max_pages = self.config.filters.get("max_pages", 100)

        if limit:
            max_pages = min(max_pages, limit)

        self.crawled_urls.clear()

        for url in urls:
            if len(items) >= max_pages:
                break

            url_items = await self._crawl_url(url, depth=0, max_depth=max_depth, max_pages=max_pages - len(items))
            items.extend(url_items)

        return items

    async def fetch_by_id(self, external_id: str) -> Optional[ContentItem]:
        """Fetch a specific URL by its ID."""
        if not self.client or not self.is_connected:
            raise ConnectionError("Crawler not connected")

        # external_id format: "url:<hash>"
        if not external_id.startswith("url:"):
            return None

        # We can't reverse the hash, so just return None
        # In practice, the URL would be stored in the database
        return None

    async def crawl_single(self, url: str) -> ContentItem:
        """Crawl a single URL and return content."""
        if not self.client:
            raise ConnectionError("Crawler not connected")

        return await self._extract_page(url)

    async def _crawl_url(
        self,
        url: str,
        depth: int,
        max_depth: int,
        max_pages: int,
    ) -> List[ContentItem]:
        """Recursively crawl a URL."""
        if depth > max_depth or len(self.crawled_urls) >= max_pages:
            return []

        # Normalize URL
        url = self._normalize_url(url)
        if url in self.crawled_urls:
            return []

        # Check if URL is allowed
        if not self._is_url_allowed(url):
            return []

        # Check robots.txt
        if self.config.filters.get("respect_robots", True):
            if not await self._check_robots(url):
                return []

        # Rate limiting
        rate_limit = self.config.filters.get("rate_limit_ms", 500)
        await asyncio.sleep(rate_limit / 1000)

        items = []
        self.crawled_urls.add(url)

        try:
            item = await self._extract_page(url)
            items.append(item)

            # Find and crawl child links
            if depth < max_depth:
                links = await self._extract_links(url)
                for link in links:
                    if len(items) + len(self.crawled_urls) >= max_pages:
                        break
                    child_items = await self._crawl_url(link, depth + 1, max_depth, max_pages)
                    items.extend(child_items)

        except Exception as e:
            # Log error but continue crawling
            pass

        return items

    async def _extract_page(self, url: str) -> ContentItem:
        """Extract content from a single page."""
        if not self.client:
            raise ConnectionError("Crawler not connected")

        response = await self.client.get(url)
        response.raise_for_status()

        content_type = response.headers.get("content-type", "")
        
        if "text/html" in content_type:
            return self._parse_html(url, response.text)
        elif "application/json" in content_type:
            return self._parse_json(url, response.text)
        else:
            # Plain text or other
            return ContentItem(
                external_id=f"url:{self._url_hash(url)}",
                title=url,
                content=response.text,
                content_type="documentation",
                external_url=url,
                metadata={
                    "crawled_at": datetime.utcnow().isoformat(),
                    "content_type": content_type,
                    "status_code": response.status_code,
                },
            )

    def _parse_html(self, url: str, html: str) -> ContentItem:
        """Parse HTML page and extract content."""
        soup = BeautifulSoup(html, "html.parser")

        # Remove unwanted elements
        for element in soup(["script", "style", "nav", "footer", "header", "aside"]):
            element.decompose()

        # Extract title
        title = ""
        if soup.title:
            title = soup.title.string or ""
        if not title:
            h1 = soup.find("h1")
            title = h1.get_text(strip=True) if h1 else url

        # Extract main content
        # Try to find main content area
        main_content = soup.find("main") or soup.find("article") or soup.find("div", {"id": "content"}) or soup.find("div", {"class": "content"})
        
        if main_content:
            content = main_content.get_text(separator="\n", strip=True)
        else:
            content = soup.get_text(separator="\n", strip=True)

        # Extract description meta tag
        description = ""
        meta_desc = soup.find("meta", {"name": "description"})
        if meta_desc and meta_desc.get("content"):
            description = meta_desc["content"]

        # Extract headings for structure
        headings = []
        for h in soup.find_all(["h1", "h2", "h3"]):
            headings.append({"level": h.name, "text": h.get_text(strip=True)})

        return ContentItem(
            external_id=f"url:{self._url_hash(url)}",
            title=title,
            content=content,
            content_type="documentation",
            external_url=url,
            metadata={
                "crawled_at": datetime.utcnow().isoformat(),
                "description": description,
                "headings": headings,
                "word_count": len(content.split()),
            },
        )

    def _parse_json(self, url: str, json_text: str) -> ContentItem:
        """Parse JSON response."""
        import json
        
        try:
            data = json.loads(json_text)
            # Pretty print JSON for readability
            content = json.dumps(data, indent=2)
        except json.JSONDecodeError:
            content = json_text

        return ContentItem(
            external_id=f"url:{self._url_hash(url)}",
            title=url,
            content=content,
            content_type="api_response",
            external_url=url,
            metadata={
                "crawled_at": datetime.utcnow().isoformat(),
                "content_type": "application/json",
            },
        )

    async def _extract_links(self, url: str) -> List[str]:
        """Extract links from a page for further crawling."""
        if not self.client:
            return []

        try:
            response = await self.client.get(url)
            soup = BeautifulSoup(response.text, "html.parser")

            links = []
            base_domain = urlparse(url).netloc

            for a in soup.find_all("a", href=True):
                href = a["href"]
                full_url = urljoin(url, href)
                parsed = urlparse(full_url)

                # Skip non-http links
                if parsed.scheme not in ("http", "https"):
                    continue

                # Check domain restrictions
                if not self.config.filters.get("follow_external", False):
                    if parsed.netloc != base_domain:
                        continue

                allowed_domains = self.config.filters.get("allowed_domains", [])
                if allowed_domains and parsed.netloc not in allowed_domains:
                    continue

                # Normalize and add
                normalized = self._normalize_url(full_url)
                if normalized not in self.crawled_urls and self._is_url_allowed(normalized):
                    links.append(normalized)

            return links

        except Exception:
            return []

    def _normalize_url(self, url: str) -> str:
        """Normalize URL for deduplication."""
        parsed = urlparse(url)
        # Remove fragment and trailing slash
        path = parsed.path.rstrip("/") or "/"
        return f"{parsed.scheme}://{parsed.netloc}{path}"

    def _is_url_allowed(self, url: str) -> bool:
        """Check if URL is allowed based on include/exclude patterns."""
        exclude_patterns = self.config.filters.get("exclude_patterns", [])
        include_patterns = self.config.filters.get("include_patterns", [])

        # Check exclude patterns
        for pattern in exclude_patterns:
            if re.search(pattern, url):
                return False

        # Check include patterns
        if include_patterns:
            for pattern in include_patterns:
                if re.search(pattern, url):
                    return True
            return False

        return True

    async def _check_robots(self, url: str) -> bool:
        """Check if URL is allowed by robots.txt."""
        if not self.client:
            return True

        parsed = urlparse(url)
        robots_url = f"{parsed.scheme}://{parsed.netloc}/robots.txt"

        if parsed.netloc not in self.robots_cache:
            try:
                response = await self.client.get(robots_url)
                if response.status_code == 200:
                    self.robots_cache[parsed.netloc] = self._parse_robots(response.text)
                else:
                    self.robots_cache[parsed.netloc] = []
            except Exception:
                self.robots_cache[parsed.netloc] = []

        # Check disallowed paths
        disallowed = self.robots_cache.get(parsed.netloc, [])
        for path in disallowed:
            if parsed.path.startswith(path):
                return False

        return True

    def _parse_robots(self, robots_txt: str) -> List[str]:
        """Parse robots.txt and extract disallowed paths."""
        disallowed = []
        in_user_agent_block = False

        for line in robots_txt.split("\n"):
            line = line.strip().lower()

            if line.startswith("user-agent:"):
                agent = line.split(":", 1)[1].strip()
                in_user_agent_block = agent in ("*", "zenseai-knowledge-crawler")

            elif line.startswith("disallow:") and in_user_agent_block:
                path = line.split(":", 1)[1].strip()
                if path:
                    disallowed.append(path)

        return disallowed

    def _url_hash(self, url: str) -> str:
        """Generate hash for URL."""
        return hashlib.sha256(url.encode()).hexdigest()[:16]

    async def sync(self) -> SyncResult:
        """Perform full crawl sync."""
        result = SyncResult(
            connector_type=self.connector_type,
            project_id=self.config.project_id,
            status=SyncStatus.IN_PROGRESS,
        )

        try:
            if not self.is_connected:
                await self.connect()

            items = await self.fetch()

            # Group by domain for metadata
            domain_counts = {}
            for item in items:
                parsed = urlparse(item.external_url or "")
                domain = parsed.netloc
                domain_counts[domain] = domain_counts.get(domain, 0) + 1

            result.items_synced = len(items)
            result.status = SyncStatus.COMPLETED
            result.metadata = {
                "domain_counts": domain_counts,
                "total_crawled": len(self.crawled_urls),
            }

        except Exception as e:
            result.status = SyncStatus.FAILED
            result.errors.append(str(e))

        result.completed_at = datetime.utcnow()
        return result
