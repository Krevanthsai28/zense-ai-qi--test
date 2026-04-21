"""Story Structurer — transforms raw/informal text into proper user story format.

Converts unstructured input into:
  "As a [actor], I want [action], So that [value]"

Handles:
  - Generic actors ("user") → specific roles inferred from context
  - Missing "As a" structure → parsed and restructured
  - Missing "So that" benefit → inferred from action context
  - Vague descriptions → clarified with concrete language

This is a DETERMINISTIC pre-processing step (no LLM call) that runs
BEFORE the LLM refinement pass. It ensures even very raw input gets
a usable structure for downstream gates.
"""

import re
from typing import Optional

# ── Actor inference rules ────────────────────────────────────────
# Maps context keywords to specific actor roles.
# Order matters — first match wins.
_ACTOR_INFERENCE_RULES = [
    # Authentication & account management
    (r"\b(?:login|log\s*in|sign\s*in|authenticate|credentials|password|mfa|two.?factor)\b",
     "registered user"),
    (r"\b(?:register|sign\s*up|create\s+account|onboard)\b",
     "new user"),
    (r"\b(?:admin|administrator|manage\s+users?|user\s+management|configuration|settings)\b",
     "system administrator"),
    # E-commerce
    (r"\b(?:checkout|cart|purchase|buy|order|payment|shipping)\b",
     "customer"),
    (r"\b(?:product\s+catalog|inventory|stock|warehouse|fulfillment)\b",
     "store manager"),
    # Finance
    (r"\b(?:transaction|transfer|balance|account\s+statement|deposit|withdraw)\b",
     "account holder"),
    (r"\b(?:loan|mortgage|credit|interest\s+rate)\b",
     "applicant"),
    # Healthcare
    (r"\b(?:patient|appointment|medical\s+record|prescription|diagnosis)\b",
     "patient"),
    (r"\b(?:doctor|physician|clinician|provider|nurse)\b",
     "healthcare provider"),
    # Reporting & analytics
    (r"\b(?:report|dashboard|analytics|metrics|insight|export\s+data)\b",
     "business analyst"),
    # API & developer
    (r"\b(?:api|endpoint|webhook|sdk|integration|developer)\b",
     "API consumer"),
    # Search & browse
    (r"\b(?:search|browse|filter|find|discover)\b",
     "end user"),
    # Notification & communication
    (r"\b(?:notification|alert|email|sms|message|notify)\b",
     "notification recipient"),
]

# Actors that are considered too generic
_GENERIC_ACTORS = {"user", "person", "someone", "anyone", "they", "people", "individual"}

# ── Vague term replacements for descriptions ─────────────────────
_VAGUE_REPLACEMENTS = {
    "should work": "must function correctly with a verifiable success response",
    "it should work": "the system must return a verifiable success response",
    "correct details": "valid, pre-registered credentials",
    "proper": "defined and documented",
    "appropriate": "specified and validated",
    "relevant": "applicable to the current context",
}


def structure_story(story: dict) -> dict:
    """Transform a single story dict into proper user story format.

    Applies:
      1. Description restructuring into "As a [role], I want [action], So that [value]"
      2. Actor specialization (generic actors → context-specific roles)
      3. Vague term cleanup in description

    Returns a new dict (does not mutate input).
    """
    if not isinstance(story, dict):
        return story

    result = dict(story)
    desc = (result.get("description") or "").strip()
    if not desc:
        return result

    # Check if already in proper format
    as_a_match = re.search(
        r"(?i)^[Aa]s\s+(?:a|an)\s+(.+?),?\s+I\s+want\s+(.+?)(?:,?\s+[Ss]o\s+that\s+(.+))?$",
        desc,
        re.DOTALL,
    )

    if as_a_match:
        # Already structured — just normalize actor and clean vague terms
        actor = as_a_match.group(1).strip().rstrip(",.")
        action = as_a_match.group(2).strip().rstrip(",.")
        benefit = (as_a_match.group(3) or "").strip().rstrip(",.")

        actor = _specialize_actor(actor, desc)
        action = _clean_vague_terms(action)

        if not benefit:
            benefit = _infer_benefit(action, desc)

        result["description"] = _format_story(actor, action, benefit)
    else:
        # Not structured — split into primary intent + secondary clauses
        # Take only the first sentence as the primary intent for structuring
        primary_desc, extra_clauses = _split_primary_intent(desc)
        actor, action, benefit = _parse_unstructured(primary_desc)

        # If there were extra clauses (e.g. "When user enters..."),
        # clean them and they'll inform AC generation, not the description
        result["description"] = _format_story(actor, action, benefit)

    # Update title if it's generic
    title = result.get("title", "")
    if not title or title in ("Imported story", "Untitled", ""):
        action_part = re.sub(r"(?i)^as\s+a.*?I\s+want\s+(?:to\s+)?", "", result["description"])
        action_part = action_part.split(",")[0].split(" so that")[0].strip()
        result["title"] = action_part[:80]

    return result


def structure_stories(stories: list) -> list:
    """Apply story structuring to all stories in a list."""
    return [structure_story(s) for s in stories]


def _split_primary_intent(text: str) -> tuple:
    """Split multi-sentence input into primary intent + extra clauses.

    "User should be able to login. When user enters correct details it should work."
    → primary: "User should be able to login"
    → extra:   ["When user enters correct details it should work"]
    """
    # Split on sentence boundaries: period, semicolon, or "When" starting a new clause
    parts = re.split(r'(?<=[.;!])\s+|(?=\bWhen\b)', text.strip())
    parts = [p.strip().rstrip(".;!") for p in parts if p.strip()]

    if not parts:
        return text, []

    primary = parts[0]
    extra = parts[1:] if len(parts) > 1 else []
    return primary, extra


def _specialize_actor(actor: str, context: str) -> str:
    """Replace generic actors with context-appropriate specific roles."""
    if actor.lower().strip() not in _GENERIC_ACTORS:
        return actor

    context_lower = context.lower()
    for pattern, role in _ACTOR_INFERENCE_RULES:
        if re.search(pattern, context_lower):
            return role

    return actor  # Keep original if no match


def _parse_unstructured(text: str) -> tuple:
    """Parse unstructured/informal text into (actor, action, benefit).

    Handles patterns like:
      - "User should be able to login"
      - "The system should allow users to search products"
      - "Login functionality"
      - "When user enters correct details it should work"
    """
    text_lower = text.lower().strip()
    text_clean = text.strip()

    # Pattern: "[Subject] should be able to [action]"
    m = re.match(
        r"(?i)(?:the\s+)?(\w+)\s+should\s+be\s+able\s+to\s+(.+)",
        text_clean,
    )
    if m:
        actor = _specialize_actor(m.group(1).strip(), text_clean)
        action = _clean_vague_terms(m.group(2).strip().rstrip("."))
        return actor, action, _infer_benefit(action, text_clean)

    # Pattern: "The system should allow/enable/let [subject] to [action]"
    m = re.match(
        r"(?i)(?:the\s+)?system\s+(?:should\s+)?(?:allow|enable|let)\s+(\w+)\s+to\s+(.+)",
        text_clean,
    )
    if m:
        actor = _specialize_actor(m.group(1).strip(), text_clean)
        action = _clean_vague_terms(m.group(2).strip().rstrip("."))
        return actor, action, _infer_benefit(action, text_clean)

    # Pattern: "[Subject] should/can/must [action]"
    m = re.match(
        r"(?i)(?:the\s+)?(\w+)\s+(?:should|can|must|needs?\s+to|wants?\s+to)\s+(.+)",
        text_clean,
    )
    if m:
        actor = _specialize_actor(m.group(1).strip(), text_clean)
        action = _clean_vague_terms(m.group(2).strip().rstrip("."))
        return actor, action, _infer_benefit(action, text_clean)

    # Pattern: "When [subject] [action], [outcome]"
    m = re.match(
        r"(?i)when\s+(?:the\s+)?(\w+)\s+(.+)",
        text_clean,
    )
    if m:
        actor = _specialize_actor(m.group(1).strip(), text_clean)
        raw_action = _clean_vague_terms(m.group(2).strip().rstrip("."))
        return actor, raw_action, _infer_benefit(raw_action, text_clean)

    # Fallback: treat entire text as action, infer actor
    actor = _specialize_actor("user", text_clean)
    action = _clean_vague_terms(text_clean.rstrip("."))
    return actor, action, _infer_benefit(action, text_clean)


def _infer_benefit(action: str, context: str) -> str:
    """Infer a reasonable business benefit from the action description."""
    action_lower = action.lower()

    benefit_map = [
        (r"\b(?:login|log\s*in|sign\s*in|authenticate)\b",
         "I can securely access my account and personalized content"),
        (r"\b(?:register|sign\s*up|create\s+account)\b",
         "I can start using the system's features"),
        (r"\b(?:search|find|browse|filter)\b",
         "I can quickly locate the information or items I need"),
        (r"\b(?:checkout|purchase|buy|order|payment)\b",
         "I can complete my transaction efficiently"),
        (r"\b(?:report|dashboard|analytics)\b",
         "I can make informed decisions based on data"),
        (r"\b(?:notification|alert|notify)\b",
         "I stay informed about relevant changes in real-time"),
        (r"\b(?:export|download)\b",
         "I can use the data in external tools or for offline reference"),
        (r"\b(?:reset\s+password|forgot\s+password|recover)\b",
         "I can regain access to my account without assistance"),
        (r"\b(?:profile|settings|preferences)\b",
         "I can customize my experience to match my needs"),
        (r"\b(?:delete|remove|cancel)\b",
         "I can manage my data and maintain control over my account"),
    ]

    for pattern, benefit in benefit_map:
        if re.search(pattern, action_lower) or re.search(pattern, context.lower()):
            return benefit

    return "I can accomplish my goal effectively"


def _clean_vague_terms(text: str) -> str:
    """Replace common vague phrases with concrete alternatives."""
    result = text
    for vague, concrete in _VAGUE_REPLACEMENTS.items():
        result = re.sub(re.escape(vague), concrete, result, flags=re.IGNORECASE)
    return result


def _format_story(actor: str, action: str, benefit: str) -> str:
    """Format into canonical user story description."""
    # Clean up action: remove leading "to " if present
    action = re.sub(r"^to\s+", "", action.strip(), flags=re.IGNORECASE)
    # Ensure first letter of action is lowercase (unless it's an acronym)
    if action and action[0].isupper() and not action[:2].isupper():
        action = action[0].lower() + action[1:]

    # Singularize plural actors captured from "allow users to..."
    actor = actor.strip()
    if actor.lower().endswith("s") and actor.lower() not in ("business analyst",):
        # Check if it's a simple plural (e.g., "users" → "user")
        singular = actor[:-1]
        if singular.lower() in _GENERIC_ACTORS or actor.lower() in ("users", "customers", "patients"):
            actor = singular

    # Use "an" before vowel sounds (but not "user", "universal", etc.)
    _CONSONANT_U_WORDS = {"user", "universal", "unique", "unified", "unit", "utility", "usual"}
    first_word = actor.split()[0].lower()
    if first_word in _CONSONANT_U_WORDS:
        article = "a"
    elif actor[0].lower() in "aeiou":
        article = "an"
    else:
        article = "a"

    desc = f"As {article} {actor}, I want to {action}"
    if benefit:
        desc += f", So that {benefit}"
    return desc
