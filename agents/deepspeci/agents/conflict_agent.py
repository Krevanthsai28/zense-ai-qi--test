import json
from llm.model_adapter import generate_eval_response, parse_json_response


def _compact_stories(stories: list) -> str:
    """Serialise stories compactly for conflict analysis."""
    compact = []
    for s in stories:
        if not isinstance(s, dict):
            compact.append(str(s)[:200])
            continue
        compact.append({
            "story_id": s.get("story_id", ""),
            "description": s.get("description", "")[:300],
        })
    return json.dumps(compact, indent=1)


def detect_conflicts(stories: list, domain: str = "General software") -> list:
    """Detect logical conflicts between user stories."""
    stories_text = _compact_stories(stories)
    prompt = f"""You are a requirements engineering expert in the '{domain}' domain.
Analyze the following user stories for logical conflicts, contradictions, or overlapping scope.

Return ONLY a JSON object with this exact schema:
{{
  "conflicts": [
    {{
      "story_ids": ["US-001", "US-002"],
      "description": "These stories contradict each other because..."
    }}
  ]
}}

If no conflicts are found, return: {{"conflicts": []}}

Stories:
{stories_text}
"""
    # Retry logic for transient LLM failures
    for attempt in range(2):
        try:
            response_text = generate_eval_response(prompt, model_config={"temperature": 0.1, "task": "conflict_detection", "json_mode": True})
            data = parse_json_response(response_text)
            return data.get("conflicts", [])
        except Exception as e:
            exc_type = type(e).__name__
            if attempt == 0 and "InvalidArgument" in exc_type:
                print(f"   [RETRY] Conflict detection failed with {exc_type}: {e} — retrying (attempt 2/2)")
                continue
            print(f"Conflict detection error ({exc_type}): {e}")
            return []
    return []
