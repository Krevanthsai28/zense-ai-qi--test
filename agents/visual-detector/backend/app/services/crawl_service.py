"""
Multi-Page Crawl & Auto-Mapping Service.

Feature 7: Given a Figma file with multiple frames and a site URL, this service:
1. Crawls the target site to discover pages (sitemap + link discovery)
2. Uses the vision LLM to auto-map Figma frames to discovered pages
3. Returns mapping suggestions that can be batch-executed

This enables running design comparisons across an entire site without
manually entering each page's node ID.
"""
import json
import logging
import re
from typing import Optional
from urllib.parse import urljoin, urlparse

import httpx

from app.services import llm_service, figma_service

logger = logging.getLogger(__name__)

MAX_CRAWL_PAGES = 20
CRAWL_TIMEOUT = 30.0


async def discover_site_pages(base_url: str, max_pages: int = MAX_CRAWL_PAGES) -> list[dict]:
    """
    Discover pages on the target site via:
    1. robots.txt / sitemap.xml
    2. Link crawling from the homepage
    Returns a list of {url, title, path} dicts.
    """
    discovered = []
    seen_urls = set()
    parsed_base = urlparse(base_url)
    base_domain = parsed_base.netloc

    # Try sitemap first
    sitemap_urls = await _fetch_sitemap(base_url)
    for url in sitemap_urls[:max_pages]:
        if url not in seen_urls:
            seen_urls.add(url)
            discovered.append({"url": url, "title": "", "path": urlparse(url).path})

    # Crawl homepage for links
    if len(discovered) < max_pages:
        homepage_links = await _crawl_page_links(base_url, base_domain)
        for link in homepage_links:
            if len(discovered) >= max_pages:
                break
            if link["url"] not in seen_urls:
                seen_urls.add(link["url"])
                discovered.append(link)

    logger.info("Discovered %d pages on %s", len(discovered), base_url)
    return discovered


async def get_figma_frames(file_key: str, token: str) -> list[dict]:
    """
    Get all top-level frames from a Figma file.
    Returns [{nodeId, name, width, height}] for each frame/page.
    """
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.get(
                f"https://api.figma.com/v1/files/{file_key}",
                params={"depth": 2},
                headers={"X-Figma-Token": token},
            )
            resp.raise_for_status()

        data = resp.json()
        frames = []

        # Navigate to canvas pages
        document = data.get("document", {})
        for page in document.get("children", []):
            if page.get("type") == "CANVAS":
                for frame in page.get("children", []):
                    if frame.get("type") in ("FRAME", "COMPONENT", "SECTION"):
                        bounds = frame.get("absoluteBoundingBox", {})
                        frames.append({
                            "nodeId": frame.get("id", ""),
                            "name": frame.get("name", ""),
                            "width": bounds.get("width", 0),
                            "height": bounds.get("height", 0),
                            "pageName": page.get("name", ""),
                        })

        logger.info("Found %d frames in Figma file %s", len(frames), file_key)
        return frames

    except Exception as exc:
        logger.exception("Failed to get Figma frames: %s", exc)
        return []


async def auto_map_frames_to_pages(
    file_key: str,
    token: str,
    target_url: str,
    frames: Optional[list[dict]] = None,
    pages: Optional[list[dict]] = None,
    llm_config: Optional[dict] = None,
) -> dict:
    """
    Use LLM to auto-map Figma frames to discovered site pages.
    Returns mapping suggestions with confidence scores.
    """
    if not frames:
        frames = await get_figma_frames(file_key, token)
    if not pages:
        pages = await discover_site_pages(target_url)

    if not frames or not pages:
        return {
            "error": "insufficient_data",
            "mappings": [],
            "unmappedFrames": frames or [],
            "unmappedPages": pages or [],
        }

    if not llm_config or not llm_config.get("api_key"):
        return _heuristic_mapping(frames, pages)

    provider_name = llm_config.get("provider", "")
    api_key = llm_config.get("api_key", "")
    model = llm_config.get("model", "")
    base_url = llm_config.get("endpoint") or llm_config.get("base_url")

    # LLM-powered mapping
    system_prompt = """\
You are a UX Engineer mapping Figma design frames to website pages.

Given a list of Figma frames (with names) and discovered website pages (with URLs and paths),
determine which frame corresponds to which page.

CRITICAL: Output ONLY valid JSON — no markdown, no explanation.

Return:
{
  "mappings": [
    {
      "frameNodeId": "123:456",
      "frameName": "Product Page - Desktop",
      "pageUrl": "https://example.com/product/abc",
      "pagePath": "/product/abc",
      "confidence": 0.92,
      "reasoning": "Frame name contains 'Product' matching the /product/ URL path"
    }
  ],
  "unmappedFrames": [{"nodeId": "789:012", "name": "Mobile Variant"}],
  "unmappedPages": [{"url": "https://example.com/about", "path": "/about"}]
}

Rules:
- Match by name similarity, URL path keywords, and frame dimensions (desktop = ~1440px wide)
- confidence: 0.0-1.0 (only suggest mappings with confidence > 0.5)
- A frame can map to at most one page and vice versa
- Skip mobile/tablet variants (match only desktop frames to pages)
- If unsure, leave it in unmapped"""

    user_content = json.dumps({
        "figmaFrames": [{"nodeId": f["nodeId"], "name": f["name"], "width": f["width"], "height": f["height"]} for f in frames[:30]],
        "sitePages": [{"url": p["url"], "path": p["path"], "title": p.get("title", "")} for p in pages[:30]],
    }, indent=2)

    try:
        raw = await llm_service.chat_completion(
            provider=provider_name,
            api_key=api_key,
            model=model,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": f"Map these frames to pages:\n{user_content}"},
            ],
            base_url=base_url,
            temperature=0.1,
            max_tokens=2048,
        )
        result = _parse_json_safe(raw)
        if not result:
            return _heuristic_mapping(frames, pages)
        return result
    except Exception as exc:
        logger.warning("LLM mapping failed, falling back to heuristics: %s", exc)
        return _heuristic_mapping(frames, pages)


def _heuristic_mapping(frames: list[dict], pages: list[dict]) -> dict:
    """Fallback: match frames to pages by name/path keyword overlap."""
    mappings = []
    used_frames = set()
    used_pages = set()

    for frame in frames:
        if frame["nodeId"] in used_frames:
            continue
        fname = frame["name"].lower().replace("-", " ").replace("_", " ")
        best_match = None
        best_score = 0

        for page in pages:
            if page["url"] in used_pages:
                continue
            path = page.get("path", "").lower().replace("-", " ").replace("/", " ").strip()
            title = page.get("title", "").lower()

            # Simple keyword overlap scoring
            frame_words = set(fname.split())
            page_words = set(path.split()) | set(title.split())
            overlap = frame_words & page_words
            score = len(overlap) / max(len(frame_words), 1)

            # Boost for exact path match
            if any(w in path for w in frame_words if len(w) > 3):
                score += 0.3

            if score > best_score and score > 0.3:
                best_score = score
                best_match = page

        if best_match:
            mappings.append({
                "frameNodeId": frame["nodeId"],
                "frameName": frame["name"],
                "pageUrl": best_match["url"],
                "pagePath": best_match.get("path", ""),
                "confidence": min(best_score, 1.0),
                "reasoning": "Matched by keyword similarity",
            })
            used_frames.add(frame["nodeId"])
            used_pages.add(best_match["url"])

    unmapped_frames = [f for f in frames if f["nodeId"] not in used_frames]
    unmapped_pages = [p for p in pages if p["url"] not in used_pages]

    return {
        "mappings": mappings,
        "unmappedFrames": unmapped_frames,
        "unmappedPages": unmapped_pages,
    }


# ── Crawling utilities ────────────────────────────────────────────────────────


async def _fetch_sitemap(base_url: str) -> list[str]:
    """Try to fetch and parse sitemap.xml."""
    parsed = urlparse(base_url)
    sitemap_url = f"{parsed.scheme}://{parsed.netloc}/sitemap.xml"

    try:
        async with httpx.AsyncClient(timeout=CRAWL_TIMEOUT, follow_redirects=True) as client:
            resp = await client.get(sitemap_url)
            if resp.status_code != 200:
                return []

        # Simple XML URL extraction
        urls = re.findall(r"<loc>(.*?)</loc>", resp.text)
        return [u for u in urls if parsed.netloc in u][:MAX_CRAWL_PAGES]
    except Exception:
        return []


async def _crawl_page_links(url: str, base_domain: str) -> list[dict]:
    """Crawl a page and extract internal links."""
    try:
        async with httpx.AsyncClient(timeout=CRAWL_TIMEOUT, follow_redirects=True) as client:
            resp = await client.get(url)
            if resp.status_code != 200:
                return []

        links = []
        # Extract <a href="..."> links
        href_pattern = re.compile(r'<a\s+[^>]*href=["\']([^"\']+)["\']', re.IGNORECASE)
        title_pattern = re.compile(r'<title>(.*?)</title>', re.IGNORECASE | re.DOTALL)

        page_title = ""
        title_match = title_pattern.search(resp.text)
        if title_match:
            page_title = title_match.group(1).strip()

        for match in href_pattern.finditer(resp.text):
            href = match.group(1)
            # Resolve relative URLs
            full_url = urljoin(url, href)
            parsed = urlparse(full_url)

            # Only internal links
            if parsed.netloc != base_domain:
                continue
            # Skip anchors, assets, query-heavy URLs
            if parsed.fragment or any(parsed.path.endswith(ext) for ext in ('.js', '.css', '.png', '.jpg', '.pdf')):
                continue

            clean_url = f"{parsed.scheme}://{parsed.netloc}{parsed.path}"
            links.append({
                "url": clean_url,
                "title": "",
                "path": parsed.path,
            })

        # Deduplicate
        seen = set()
        unique = []
        for link in links:
            if link["url"] not in seen:
                seen.add(link["url"])
                unique.append(link)

        return unique

    except Exception as exc:
        logger.warning("Crawl failed for %s: %s", url, exc)
        return []


def _parse_json_safe(text: str) -> dict:
    """Parse JSON from LLM response."""
    if not text:
        return {}
    if "```json" in text:
        text = text.split("```json")[1].split("```")[0].strip()
    elif "```" in text:
        parts = text.split("```")
        if len(parts) >= 3:
            text = parts[1].strip()

    first_brace = text.find("{")
    if first_brace == -1:
        return {}
    last_brace = text.rfind("}")
    if last_brace <= first_brace:
        return {}

    try:
        return json.loads(text[first_brace:last_brace + 1])
    except json.JSONDecodeError:
        return {}
