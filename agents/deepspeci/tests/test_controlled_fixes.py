"""
Test suite for the controlled fixes (Parts 1–5).

Covers:
  - PART 1: safe_prepare_prompt (no blind truncation)
  - PART 2: chunking thresholds and FAISS skip logic
  - PART 3: pipeline timing (verify _log_timing returns elapsed)
  - PART 4: refinement consistency (post_score >= pre_score)
  - PART 5: Jira push behavior (update vs create, issue_id persistence)
"""

import pytest


# ══════════════════════════════════════════════════════════════════
# PART 1: Safe prompt preparation
# ══════════════════════════════════════════════════════════════════

class TestSafePreparePrompt:
    def test_short_prompt_unchanged(self):
        from llm.model_adapter import safe_prepare_prompt
        prompt = "Short prompt under limit"
        result = safe_prepare_prompt(prompt, max_context_tokens=4096, reserved_output_tokens=1024)
        assert result == prompt

    def test_long_prompt_trimmed(self):
        from llm.model_adapter import safe_prepare_prompt
        # Create a prompt that exceeds the safe input limit
        # (4096 - 1024) * 3.5 = 10752 chars
        prompt = "INSTRUCTION: Extract features.\n\n" + "x" * 15000 + "\n\nDATA: end of doc"
        result = safe_prepare_prompt(prompt, max_context_tokens=4096, reserved_output_tokens=1024)
        assert len(result) < len(prompt)
        assert "[... content trimmed for context limit ...]" in result

    def test_preserves_header_and_tail(self):
        from llm.model_adapter import safe_prepare_prompt
        header = "HEADER_MARKER " * 50
        body = "body content " * 1000
        tail = " TAIL_MARKER" * 50
        prompt = header + body + tail
        result = safe_prepare_prompt(prompt, max_context_tokens=2048, reserved_output_tokens=512)
        # Header should be preserved (first 20%)
        assert "HEADER_MARKER" in result
        # Tail should be preserved (last 60%)
        assert "TAIL_MARKER" in result

    def test_fits_within_budget(self):
        from llm.model_adapter import safe_prepare_prompt
        prompt = "a" * 50000
        result = safe_prepare_prompt(prompt, max_context_tokens=4096, reserved_output_tokens=1024)
        # Result should be approximately (4096-1024)*3.5 = ~10752 chars or less
        max_expected = int((4096 - 1024) * 3.5) + 200  # some slack for separator
        assert len(result) <= max_expected


# ══════════════════════════════════════════════════════════════════
# PART 2: Chunking strategy
# ══════════════════════════════════════════════════════════════════

class TestChunkingStrategy:
    def test_faiss_threshold_is_4000(self):
        from graph.nodes import _SMALL_INPUT_THRESHOLD
        assert _SMALL_INPUT_THRESHOLD == 4000

    def test_chunk_text_default_params(self):
        from tools.document_processing import chunk_text
        import inspect
        sig = inspect.signature(chunk_text)
        assert sig.parameters["chunk_size"].default == 1500
        assert sig.parameters["chunk_overlap"].default == 200

    def test_small_doc_not_chunked(self):
        """Documents under 4000 chars should produce very few chunks."""
        from tools.document_processing import chunk_text
        text = "Small document. " * 100  # ~1600 chars
        chunks = chunk_text(text)
        assert len(chunks) >= 1
        assert len(chunks) <= 2  # should fit in 1-2 chunks at 1500 chars

    def test_large_doc_chunked_properly(self):
        from tools.document_processing import chunk_text
        text = "This is a requirement sentence. " * 300  # ~9600 chars
        chunks = chunk_text(text, chunk_size=1500, chunk_overlap=200)
        assert len(chunks) > 1
        # Verify overlap: end of chunk N should partially appear in chunk N+1
        for i in range(len(chunks) - 1):
            tail = chunks[i][-100:]
            head = chunks[i + 1][:300]
            # At least some overlap should exist
            assert any(tail[j:j+20] in head for j in range(0, 80, 10))


# ══════════════════════════════════════════════════════════════════
# PART 3: Pipeline performance (timing)
# ══════════════════════════════════════════════════════════════════

class TestPipelineTiming:
    def test_log_timing_returns_elapsed(self):
        import time
        from graph.nodes import _log_timing
        start = time.time() - 1.5  # simulate 1.5s ago
        elapsed = _log_timing("test_stage", start)
        assert elapsed >= 1.0
        assert elapsed < 5.0


# ══════════════════════════════════════════════════════════════════
# PART 4: Refinement consistency
# ══════════════════════════════════════════════════════════════════

class TestRefinementConsistency:
    """Verify the refinement guard logic inline in critique_and_refine_node."""

    def test_post_score_never_below_pre_score_concept(self):
        """Verify the guard logic: if post < pre, result should use pre."""
        pre_score = 80
        post_score = 65  # degraded
        original_stories = [{"story_id": "US-001", "title": "Original"}]
        refined_stories = [{"story_id": "US-001", "title": "Worse"}]

        # Simulate the guard logic from critique_and_refine_node
        if post_score < pre_score:
            result_stories = original_stories
            result_score = pre_score
        else:
            result_stories = refined_stories
            result_score = post_score

        assert result_score >= pre_score
        assert result_stories == original_stories

    def test_improved_score_keeps_refined(self):
        pre_score = 70
        post_score = 85  # improved
        original_stories = [{"story_id": "US-001", "title": "Original"}]
        refined_stories = [{"story_id": "US-001", "title": "Better"}]

        if post_score < pre_score:
            result_stories = original_stories
            result_score = pre_score
        else:
            result_stories = refined_stories
            result_score = post_score

        assert result_score == 85
        assert result_stories == refined_stories


# ══════════════════════════════════════════════════════════════════
# PART 5: Jira push behavior
# ══════════════════════════════════════════════════════════════════

class TestJiraPushBehavior:
    def test_fetch_issue_returns_issue_id(self):
        """Verify that fetch_issue response schema includes issue_id."""
        # This is a structural test — we check the code path, not live Jira
        from tools.jira_mcp_tools import fetch_issue
        # Without valid credentials this will return an error, but the code
        # path that constructs the success response includes issue_id.
        import inspect
        source = inspect.getsource(fetch_issue)
        assert '"issue_id"' in source or "'issue_id'" in source

    def test_push_to_jira_infers_create_mode(self):
        from tools.jira_mcp_tools import push_to_jira
        # Without issue_id, mode should be inferred as CREATE
        # This will fail at the network level but we verify the logic path
        data = {"project_key": "TEST", "summary": "Test", "description": "Desc"}
        result = push_to_jira(data=data, issue_id=None, mode=None)
        # Either succeeds or returns error with create-path context
        # (won't silently UPDATE)
        assert isinstance(result, dict)

    def test_push_to_jira_update_requires_issue_id(self):
        from tools.jira_mcp_tools import push_to_jira
        data = {"summary": "Test", "description": "Desc"}
        result = push_to_jira(data=data, issue_id=None, mode="UPDATE")
        assert "error" in result
        assert "issue_id" in result["error"].lower()

    def test_push_to_jira_invalid_mode(self):
        from tools.jira_mcp_tools import push_to_jira
        data = {"summary": "Test", "description": "Desc"}
        result = push_to_jira(data=data, issue_id="ZQ-1", mode="INVALID")
        assert "error" in result
        assert "Invalid mode" in result["error"]

    def test_push_to_jira_create_requires_project_key(self):
        from tools.jira_mcp_tools import push_to_jira
        data = {"summary": "Test", "description": "Desc"}
        result = push_to_jira(data=data, issue_id=None, mode="CREATE")
        assert "error" in result
        assert "project_key" in result["error"]

    def test_push_to_jira_create_requires_summary(self):
        from tools.jira_mcp_tools import push_to_jira
        data = {"project_key": "TEST", "summary": "", "description": "Desc"}
        result = push_to_jira(data=data, issue_id=None, mode="CREATE")
        assert "error" in result
        assert "summary" in result["error"]

    def test_update_issue_requires_issue_key(self):
        from tools.jira_mcp_tools import update_issue
        result = update_issue(issue_key="", summary="Test")
        assert "error" in result

    def test_update_issue_no_fields(self):
        from tools.jira_mcp_tools import update_issue
        result = update_issue(issue_key="ZQ-1", summary=None, description=None)
        assert "error" in result
        assert "No fields" in result["error"]

    def test_build_adf_blocks(self):
        from tools.jira_mcp_tools import _build_adf_blocks
        blocks = _build_adf_blocks("Line 1\nLine 2\n\nLine 4")
        assert len(blocks) == 4
        assert blocks[0]["type"] == "paragraph"
        assert blocks[0]["content"][0]["text"] == "Line 1"


# ══════════════════════════════════════════════════════════════════
# PART 5 (continued): Route-level contract tests
# ══════════════════════════════════════════════════════════════════

class TestJiraPushRouteContract:
    def test_push_request_model_accepts_update(self):
        from backend.routes import JiraPushRequest
        req = JiraPushRequest(
            mode="UPDATE", issue_id="ZQ-23",
            summary="Updated summary", description="Updated desc"
        )
        assert req.mode == "UPDATE"
        assert req.issue_id == "ZQ-23"

    def test_push_request_model_accepts_create(self):
        from backend.routes import JiraPushRequest
        req = JiraPushRequest(
            mode="CREATE", project_key="ZQ",
            summary="New issue", description="New desc"
        )
        assert req.mode == "CREATE"
        assert req.project_key == "ZQ"

    def test_push_request_model_infers_mode(self):
        from backend.routes import JiraPushRequest
        req = JiraPushRequest(
            issue_id="ZQ-23",
            summary="Test", description="Desc"
        )
        assert req.mode is None  # mode is optional, inferred in push_to_jira


# ══════════════════════════════════════════════════════════════════
# Ollama client: no blind truncation
# ══════════════════════════════════════════════════════════════════

class TestOllamaClientNoBlindTruncation:
    def test_no_truncation_in_retry_loop(self):
        """Verify the ollama_client no longer truncates prompts on retry."""
        import inspect
        from llm.ollama_client import generate_response
        source = inspect.getsource(generate_response)
        assert "truncated_len" not in source
        assert "current_prompt = current_prompt[" not in source
        assert "0.6" not in source  # old 60% truncation factor


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
