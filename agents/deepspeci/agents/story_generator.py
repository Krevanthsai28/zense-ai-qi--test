import json

from llm.model_adapter import generate_response, parse_json_response

def generate_stories(items: list, domain: str, source_type: str) -> list:
    """Transforms features or capabilities into refined, INVEST-compliant User Stories.

    The prompt includes self-refinement instructions so that the generated
    stories are high quality on the first pass, reducing the need for
    separate refinement iterations.
    """
    prompt = f"""You are an expert Agile Product Owner in the '{domain}' domain.
Convert the following {source_type} into structured, high-quality User Stories.

CRITICAL DECOMPOSITION RULES:
- Create EXACTLY ONE user story per input item — do NOT merge items
- If an item contains multiple sub-requirements, create separate stories for each
- You MUST produce at least {max(len(items), 2)} user stories
- Never collapse the entire list into a single story

QUALITY RULES:
- Each story MUST use: "As a [specific role], I want [concrete action], So that [measurable benefit]"
- Avoid vague words like "quickly", "easily", "various", "etc." — use concrete language.
- Each story must be Independent, Negotiable, Valuable, Estimable, Small, and Testable (INVEST).
- Each acceptance criterion MUST use BDD Given/When/Then format with numbered IDs:
  "AC1: Given [specific context], When [specific action], Then [specific measurable outcome]"
  "AC2: Given [specific context], When [specific action], Then [specific measurable outcome]"
- Always number acceptance criteria as AC1, AC2, AC3, etc.
- Provide at least 2 acceptance criteria per story.

Return ONLY a JSON object with this structure (fill in real values for
every story \u2014 do NOT copy the placeholders):
{{
  "user_stories": [
    {{
      "story_id": "<sequential ID like US-001>",
      "title": "<short descriptive title>",
      "description": "As a [role], I want [action], So that [benefit]",
      "acceptance_criteria": [
        "AC1: Given [context], When [action], Then [expected result]",
        "AC2: Given [context], When [action], Then [expected result]"
      ]
    }}
  ]
}}

Items to convert (create one story per item):
{json.dumps(items[:25], indent=1)}
"""
    response_text = generate_response(prompt, model_config={"temperature": 0.15, "task": "story_generation", "json_mode": True})
    try:
        data = parse_json_response(response_text)
        stories = data.get("user_stories", [])
        return _sanitize_stories(stories)
    except Exception as e:
        print(f"Story generation parse error: {e}")
        return []


# ── Sanity checks on parsed stories ─────────────────────────────────────────
#
# Even after `parse_json_response` succeeds, the parsed payload can be
# corrupted if the LLM emitted a malformed JSON document that the cleaner
# "repaired" by collapsing several stories into a single oversized
# acceptance-criterion string. This validator drops obviously-broken stories
# rather than passing the corruption downstream to CaseGeni / Payments Rail
# (where it surfaces as one story whose AC contains the raw JSON for stories
# 2..N).
import re as _re_sanity

_NEXT_STORY_MARKER = _re_sanity.compile(
    r'"story_id"\s*:|"acceptance_criteria"\s*:|"description"\s*:',
    _re_sanity.IGNORECASE,
)


def _looks_corrupted(story: dict) -> bool:
    """Heuristic: does this story's AC list smuggle another story inside it?"""
    acs = story.get("acceptance_criteria") or []
    for ac in acs:
        if not isinstance(ac, str):
            continue
        # An AC of >2 KB almost certainly contains spillover content.
        if len(ac) > 2000:
            return True
        # An AC that contains JSON field markers (story_id":, description":,
        # acceptance_criteria":) is carrying a follow-up story as text.
        if _NEXT_STORY_MARKER.search(ac):
            return True
    return False


def _sanitize_stories(stories: list) -> list:
    """Drop stories with corrupted acceptance criteria and log loudly."""
    clean: list = []
    for s in stories:
        if not isinstance(s, dict):
            continue
        if _looks_corrupted(s):
            print(
                f"   [story_gen] ⚠️ dropping corrupted story "
                f"{s.get('story_id') or '<no id>'} — AC contains spillover"
            )
            continue
        clean.append(s)
    return clean
