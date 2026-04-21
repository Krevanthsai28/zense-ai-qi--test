import json
import logging
from llm.model_adapter import generate_response, parse_json_response

logger = logging.getLogger(__name__)

def critique_stories(stories: list, previous_score: int = None) -> dict:
    """Checks for clarity, ambiguity, completeness, and INVEST compliance."""
    prompt = f"""Critique the following user stories.
Check for: clarity, ambiguity, completeness, and INVEST compliance.
Assign a quality score from 0.0 to 1.0. If the score is below 0.8, provide specific feedback to fix them.

Return ONLY a JSON object with this exact schema:
{{
  "quality_score": 0.9,
  "feedback": "Specific feedback for improvement or 'All good'"
}}

Stories:
{json.dumps(stories, indent=2)}
"""
    response_text = generate_response(prompt, model_config={"temperature": 0.1, "task": "critique", "json_mode": True})
    try:
        data = parse_json_response(response_text)
        raw_score = data.get("quality_score")
        # Handle LLM returning score as list, string, or nested structure
        if raw_score is None:
            logger.warning("Critique: LLM returned no quality_score — using fallback")
            fallback = (previous_score / 100.0) if previous_score is not None else 0.7
            raw_score = fallback
        if isinstance(raw_score, list):
            raw_score = raw_score[0] if raw_score else (previous_score / 100.0 if previous_score is not None else 0.7)
        if isinstance(raw_score, dict):
            raw_score = raw_score.get("score", (previous_score / 100.0 if previous_score is not None else 0.7))
        score = float(raw_score)
        # Clamp to valid range
        score = max(0.0, min(1.0, score))
        # Convert to 0-100 scale
        score_pct = round(score * 100)
        logger.debug("Critique score: %d/100 (raw=%.2f)", score_pct, score)
        return {
             "quality_score": score_pct,
             "feedback": str(data.get("feedback", "No feedback provided"))
        }
    except Exception as e:
        logger.warning("Critique parse error: %s — using fallback score", e)
        fallback_score = previous_score if previous_score is not None else 50
        return {"quality_score": fallback_score, "feedback": f"Parsing failed — using fallback score (error: {e})"}
