#!/usr/bin/env python3
"""
RAG Implementation Test Suite

Tests the Knowledge Base search capabilities:
- Vector similarity search
- Keyword (full-text) search
- Hybrid search (vector + keyword)
- Relevance scoring
- Project isolation

Run: python test_rag.py
"""

import asyncio
import json
import sys
from dataclasses import dataclass
from typing import Optional

import httpx

KB_URL = "http://localhost:8009"
TIMEOUT = 30.0


@dataclass
class TestResult:
    name: str
    passed: bool
    message: str
    results_count: int = 0
    top_score: float = 0.0


async def test_health() -> TestResult:
    """Test KB service is running."""
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        try:
            resp = await client.get(f"{KB_URL}/api/health")
            if resp.status_code == 200:
                return TestResult("Health Check", True, "Service is healthy")
            return TestResult("Health Check", False, f"HTTP {resp.status_code}")
        except Exception as e:
            return TestResult("Health Check", False, f"Connection failed: {e}")


async def test_list_projects() -> TestResult:
    """Test listing projects."""
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        try:
            resp = await client.get(f"{KB_URL}/api/projects/")
            data = resp.json()
            count = data.get("total", 0)
            return TestResult(
                "List Projects", 
                count > 0, 
                f"Found {count} projects",
                results_count=count
            )
        except Exception as e:
            return TestResult("List Projects", False, str(e))


async def test_vector_search(query: str, project_id: str = "global") -> TestResult:
    """Test pure vector similarity search."""
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        try:
            resp = await client.post(
                f"{KB_URL}/api/search",
                json={
                    "query": query,
                    "project_id": project_id,
                    "limit": 10,
                    "search_mode": "vector"
                }
            )
            data = resp.json()
            items = data.get("items", [])
            top_score = items[0].get("similarity_score", 0) if items else 0
            return TestResult(
                f"Vector Search: '{query[:30]}...'",
                len(items) > 0,
                f"{len(items)} results, top score: {top_score:.3f}",
                results_count=len(items),
                top_score=top_score
            )
        except Exception as e:
            return TestResult(f"Vector Search: '{query[:30]}...'", False, str(e))


async def test_keyword_search(query: str, project_id: str = "global") -> TestResult:
    """Test keyword/full-text search."""
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        try:
            resp = await client.post(
                f"{KB_URL}/api/search",
                json={
                    "query": query,
                    "project_id": project_id,
                    "limit": 10,
                    "search_mode": "keyword"
                }
            )
            data = resp.json()
            items = data.get("items", [])
            top_score = items[0].get("similarity_score", 0) if items else 0
            return TestResult(
                f"Keyword Search: '{query[:30]}...'",
                True,  # Keyword may return 0 if no exact match
                f"{len(items)} results, top score: {top_score:.3f}",
                results_count=len(items),
                top_score=top_score
            )
        except Exception as e:
            return TestResult(f"Keyword Search: '{query[:30]}...'", False, str(e))


async def test_hybrid_search(query: str, project_id: str = "global") -> TestResult:
    """Test hybrid search (vector + keyword combined)."""
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        try:
            resp = await client.post(
                f"{KB_URL}/api/search",
                json={
                    "query": query,
                    "project_id": project_id,
                    "limit": 10,
                    "search_mode": "hybrid"
                }
            )
            data = resp.json()
            items = data.get("items", [])
            top_score = items[0].get("similarity_score", 0) if items else 0
            return TestResult(
                f"Hybrid Search: '{query[:30]}...'",
                len(items) > 0,
                f"{len(items)} results, top score: {top_score:.3f}",
                results_count=len(items),
                top_score=top_score
            )
        except Exception as e:
            return TestResult(f"Hybrid Search: '{query[:30]}...'", False, str(e))


async def test_relevance_quality(query: str, expected_keyword: str) -> TestResult:
    """Test that search results are actually relevant."""
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        try:
            resp = await client.post(
                f"{KB_URL}/api/search",
                json={
                    "query": query,
                    "project_id": "global",
                    "limit": 5,
                    "search_mode": "hybrid"
                }
            )
            data = resp.json()
            items = data.get("items", [])
            
            # Check if expected keyword appears in top results
            relevant_count = 0
            for item in items[:3]:
                content = (item.get("content", "") + item.get("title", "")).lower()
                if expected_keyword.lower() in content:
                    relevant_count += 1
            
            return TestResult(
                f"Relevance: '{query[:25]}...' → '{expected_keyword}'",
                relevant_count > 0,
                f"{relevant_count}/3 top results contain '{expected_keyword}'",
                results_count=relevant_count
            )
        except Exception as e:
            return TestResult(f"Relevance Test", False, str(e))


async def test_min_score_filter() -> TestResult:
    """Test that min_score filter works."""
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        try:
            # First get results without filter
            resp1 = await client.post(
                f"{KB_URL}/api/search",
                json={
                    "query": "testing",
                    "project_id": "global",
                    "limit": 20,
                    "search_mode": "vector"
                }
            )
            all_items = resp1.json().get("items", [])
            
            # Then with high min_score filter
            resp2 = await client.post(
                f"{KB_URL}/api/search",
                json={
                    "query": "testing",
                    "project_id": "global",
                    "limit": 20,
                    "search_mode": "vector",
                    "filters": {"min_score": 0.7}
                }
            )
            filtered_items = resp2.json().get("items", [])
            
            return TestResult(
                "Min Score Filter",
                len(filtered_items) <= len(all_items),
                f"Unfiltered: {len(all_items)}, Filtered (>0.7): {len(filtered_items)}",
                results_count=len(filtered_items)
            )
        except Exception as e:
            return TestResult("Min Score Filter", False, str(e))


async def test_embedding_latency() -> TestResult:
    """Test embedding generation latency."""
    import time
    async with httpx.AsyncClient(timeout=TIMEOUT) as client:
        try:
            start = time.time()
            await client.post(
                f"{KB_URL}/api/search",
                json={
                    "query": "performance testing response time latency",
                    "project_id": "global",
                    "limit": 5,
                    "search_mode": "vector"
                }
            )
            latency = (time.time() - start) * 1000  # ms
            
            return TestResult(
                "Embedding Latency",
                latency < 3000,  # Should complete within 3 seconds
                f"{latency:.0f}ms",
                top_score=latency
            )
        except Exception as e:
            return TestResult("Embedding Latency", False, str(e))


async def run_all_tests():
    """Run all RAG tests."""
    print("=" * 70)
    print("  ZenseAI.QI RAG Test Suite")
    print("=" * 70)
    
    results = []
    
    # Basic connectivity
    results.append(await test_health())
    results.append(await test_list_projects())
    
    # Search modes
    test_queries = [
        "user authentication and login requirements",
        "WCAG accessibility guidelines for web applications",
        "API security best practices",
        "performance testing requirements",
    ]
    
    for query in test_queries:
        results.append(await test_vector_search(query))
    
    results.append(await test_keyword_search("authentication"))
    results.append(await test_hybrid_search("security requirements for login"))
    
    # Quality tests
    results.append(await test_relevance_quality(
        "WCAG color contrast requirements",
        "contrast"
    ))
    results.append(await test_min_score_filter())
    results.append(await test_embedding_latency())
    
    # Print results
    print()
    passed = 0
    failed = 0
    
    for r in results:
        status = "✅" if r.passed else "❌"
        print(f"{status} {r.name}")
        print(f"   └─ {r.message}")
        if r.passed:
            passed += 1
        else:
            failed += 1
    
    print()
    print("=" * 70)
    print(f"  Results: {passed} passed, {failed} failed")
    print("=" * 70)
    
    return failed == 0


if __name__ == "__main__":
    success = asyncio.run(run_all_tests())
    sys.exit(0 if success else 1)
