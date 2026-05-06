"""LLM-as-a-Judge confidence scorer for requirements quality.

Provides a secondary "confidence score" signal to complement the deterministic
penalty-based scoring. The LLM evaluates overall requirements quality holistically,
returning a 0–100 confidence score with reasoning.

This is an OPTIONAL signal — if the LLM call fails or is disabled, the blended
score falls back to redistributing the LLM-judge weight across penalty + gates.
"""

import json
import logging
import time

logger = logging.getLogger(__name__)

_LLM_JUDGE_PROMPT = """You are a senior requirements quality auditor. Evaluate the following user stories
for overall quality on a scale of 0–100. Consider:

1. **Clarity**: Are stories unambiguous, specific, and free of jargon?
2. **Completeness**: Do they have proper structure (As a/I want/So that), acceptance criteria, and edge cases?
3. **Testability**: Can each acceptance criterion be objectively verified?
4. **Consistency**: Are there contradictions or duplicates across stories?
5. **Value articulation**: Is the business value clearly stated?

Return ONLY a JSON object (no markdown, no code fences):
{{
  "confidence_score": <integer 0-100>,
  "reasoning": "<2-3 sentence explanation>",
  "dimensions": {{
    "clarity": <integer 0-100>,
    "completeness": <integer 0-100>,
    "testability": <integer 0-100>,
    "consistency": <integer 0-100>,
    "value_articulation": <integer 0-100>
  }}
}}

USER STORIES:
{stories_text}
"""


def evaluate_llm_confidence(stories: list, domain: str = "general") -> dict:
    """Run LLM-as-a-Judge evaluation on the given stories.

    Args:
        stories: List of story dicts with description, acceptance_criteria, etc.
        domain: Domain context for the evaluation.

    Returns:
        dict with keys:
            - confidence_score (float 0-100)
            - reasoning (str)
            - dimensions (dict)
            - success (bool)
            - latency_ms (int)
    """
    t0 = time.time()

    # Format stories for the prompt
    stories_text = _format_stories_for_judge(stories)
    if not stories_text.strip():
        return _fallback_result("No stories to evaluate", t0)

    prompt = _LLM_JUDGE_PROMPT.format(stories_text=stories_text)

    try:
        from llm.model_adapter import generate_eval_response
        raw = generate_eval_response(prompt)
        result = _parse_judge_response(raw)
        result["success"] = True
        result["latency_ms"] = int((time.time() - t0) * 1000)
        logger.info("[LLM-Judge] confidence_score=%s latency=%dms",
                    result["confidence_score"], result["latency_ms"])
        return result
    except Exception as e:
        logger.warning("[LLM-Judge] Failed: %s — falling back to neutral score", e)
        return _fallback_result(str(e), t0)


def _format_stories_for_judge(stories: list) -> str:
    """Format stories into readable text for the judge prompt."""
    parts = []
    for i, s in enumerate(stories, 1):
        if not isinstance(s, dict):
            continue
        sid = s.get("story_id", f"Story-{i}")
        desc = s.get("description", "")
        acs = s.get("acceptance_criteria", [])
        ac_text = "\n".join(f"  - {ac}" for ac in acs) if acs else "  (none)"
        parts.append(f"[{sid}]\n{desc}\nAcceptance Criteria:\n{ac_text}")
    return "\n\n".join(parts)


def _parse_judge_response(raw: str) -> dict:
    """Parse the LLM judge JSON response with fallback handling."""
    # Strip markdown fences if present
    text = raw.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        lines = [l for l in lines if not l.strip().startswith("```")]
        text = "\n".join(lines)

    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        # Try to extract JSON from mixed content
        import re
        match = re.search(r'\{[^{}]*"confidence_score"[^{}]*\}', text, re.DOTALL)
        if match:
            data = json.loads(match.group())
        else:
            raise ValueError(f"Could not parse LLM judge response: {text[:200]}")

    score = float(data.get("confidence_score", 50))
    score = max(0.0, min(100.0, score))

    return {
        "confidence_score": score,
        "reasoning": data.get("reasoning", ""),
        "dimensions": data.get("dimensions", {}),
    }


def _fallback_result(reason: str, t0: float) -> dict:
    """Return a neutral fallback when the LLM judge is unavailable."""
    return {
        "confidence_score": None,  # None signals "not available" to blending logic
        "reasoning": f"LLM judge unavailable: {reason}",
        "dimensions": {},
        "success": False,
        "latency_ms": int((time.time() - t0) * 1000),
    }
