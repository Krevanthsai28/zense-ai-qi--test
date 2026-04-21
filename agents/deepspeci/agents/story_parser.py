"""Deterministic story parser — extracts user stories from raw text using
regex patterns only.  No LLM calls.

Handles common formats:
- "As a [role], I want [goal], So that [benefit]"
- Story IDs like US-001, US-1, STORY-1, #1, etc.
- Acceptance criteria: "Given/When/Then", bullet lists, numbered items
- Stories separated by blank lines, headings, or numbered lists
"""

import re
from typing import Optional

# ── Story pattern matching ──────────────────────────────────────

# "As a …, I want …, So that …" — captures role, goal, benefit
_AS_A_RE = re.compile(
    r"[Aa]s\s+(?:a|an)\s+(?P<role>.+?)"
    r",?\s+I\s+want\s+(?P<goal>.+?)"
    r"(?:,?\s+[Ss]o\s+that\s+(?P<benefit>.+?))?$",
    re.MULTILINE | re.DOTALL,
)

# Story IDs: US-001, US_1, STORY-1, #1, ID: US-001, etc.
_STORY_ID_RE = re.compile(
    r"(?:(?:US|User[\s_-]?Story|STORY|REQ)[\s_-]*(\d+))",
    re.IGNORECASE,
)

# Section heading that indicates a new story
_HEADING_RE = re.compile(
    r"^(?:#{1,4}\s+|(?:User\s+)?Story\s*[\d#:]+|US[-_]?\d+)",
    re.IGNORECASE | re.MULTILINE,
)

# Acceptance criteria markers - match various forms:
# "Acceptance Criteria:", "Acceptance:", "AC:", "Criteria:", "ACs:", "Requirements:", etc.
_AC_HEADER_RE = re.compile(
    r"(?:acceptance(?:\s+criteria)?|ACs?|criteria|requirements?|scenarios?|test\s*cases?|conditions?|expected\s*(?:behavior|results?|outcomes?)|validations?)\s*:?\s*$",
    re.IGNORECASE | re.MULTILINE,
)

# Also match "Notes:", "Steps:", "Preconditions:" sections which often contain additional criteria
_NOTES_HEADER_RE = re.compile(
    r"(?:notes?|steps?|pre[-\s]?conditions?|post[-\s]?conditions?|constraints?|assumptions?)\s*:?\s*$",
    re.IGNORECASE | re.MULTILINE,
)

# Given/When/Then BDD format
_GWT_RE = re.compile(
    r"^\s*[-*•]?\s*(?:Given|When|Then|And|But)\b.+",
    re.IGNORECASE | re.MULTILINE,
)

# Various bullet/list formats
_BULLET_RE = re.compile(r"^\s*[-*•]\s+(.+)", re.MULTILINE)
_CHECKBOX_RE = re.compile(r"^\s*[-*]\s*\[[ xX]?\]\s+(.+)", re.MULTILINE)  # - [ ] or - [x]
_NUMBERED_RE = re.compile(r"^\s*\d+[.)]\s+(.+)", re.MULTILINE)
_LETTERED_RE = re.compile(r"^\s*[a-zA-Z][.)]\s+(.+)", re.MULTILINE)  # a. b. c.

# "Should" statements often describe acceptance criteria
_SHOULD_RE = re.compile(
    r"^\s*[-*•]?\s*(?:it\s+)?(?:should|must|shall|needs?\s+to|has\s+to|will)\s+.+",
    re.IGNORECASE | re.MULTILINE,
)

# "Verify/Ensure/Check that" patterns
_VERIFY_RE = re.compile(
    r"^\s*[-*•]?\s*(?:verify|ensure|check|confirm|validate|test)\s+(?:that\s+)?.+",
    re.IGNORECASE | re.MULTILINE,
)

# ── Input quality gate for acceptance criteria ──────────────────

# Procedural / navigational verbs — these describe *actions*, not *criteria*
_PROCEDURAL_RE = re.compile(
    r"^(?:[-*•\d.)\s]*)"                         # optional bullet/number prefix
    r"(?:user\s+)?(?:go(?:es)?(?:\s+to)?|navigate(?:s)?(?:\s+to)?|open(?:s)?|"
    r"click(?:s)?|tap(?:s)?|press(?:es)?|enter(?:s)?|type(?:s)?|"
    r"select(?:s)?|choose(?:s)?|scroll(?:s)?|swipe(?:s)?|drag(?:s)?|"
    r"submit(?:s)?|fill(?:s)?(?:\s+in)?|log(?:s)?\s*in|sign(?:s)?\s*in|"
    r"log(?:s)?\s*out|sign(?:s)?\s*out|upload(?:s)?|download(?:s)?|"
    r"search(?:es)?(?:\s+for)?|browse(?:s)?|visit(?:s)?|view(?:s)?|"
    r"launch(?:es)?|start(?:s)?|run(?:s)?)\b",
    re.IGNORECASE,
)

# Vague / low-specificity phrases that don't describe a testable outcome
_VAGUE_AC_RE = re.compile(
    r"^(?:[-*•\d.)\s]*)"
    r"(?:[\w\s]+?\s+)?"                       # optional subject (e.g. "Valid credentials")
    r"(?:should(?:\s+not)?|must(?:\s+not)?|shall(?:\s+not)?)\s+"
    r"(?:work|change|load|happen|run|function|be\s+(?:ok|fine|good|correct|proper|successful|working|right|done|fixed|there)|"
    r"not\s+(?:come|happen|show|appear|break|fail|crash|error)|"
    r"(?:go|redirect|navigate)\s+(?:to\s+)?\S+)\s*$",
    re.IGNORECASE,
)

# Strong AC signals — presence of any of these makes the line likely a real AC
_STRONG_AC_SIGNAL_RE = re.compile(
    r"given\b.+?when\b.+?then\b"                # BDD format
    r"|(?:display|show|render|contain|include)\s+(?:a|an|the)\b"  # UI expectations
    r"|(?:return|respond|status\s*code)\s+\d"    # API expectations
    r"|(?:within|less\s+than|at\s+(?:most|least))\s+\d"  # timing
    r"|(?:(?:at\s+(?:most|least)|exactly|no\s+more\s+than|maximum|minimum)\s+\d)"  # quantity
    r"|(?:error\s+message|validation\s+message|toast|notification|alert)\b"  # specific UI feedback
    r"|(?:database|db|table|record|row|field|column)\b"  # data layer
    r"|(?:redirect(?:ed)?\s+to|navigate(?:d)?\s+to)\s+(?:the\s+)?\S+\s+page\b"  # specific navigation
    r"|(?:enabled|disabled|visible|hidden|read[- ]?only|editable)\b"  # state
    r"|(?:format|pattern|regex|match(?:es)?)\b.+\b(?:like|such\s+as|e\.?g\.?)\b"  # format specs
    r"|(?:email|sms|notification)\s+(?:is\s+)?sent\b"  # async outcomes
    r"|(?:AC\s*\d+\s*:)"                          # explicit AC ID prefix
    ,
    re.IGNORECASE | re.DOTALL,
)


def _is_genuine_ac(line: str) -> bool:
    """Quality gate: is this line a genuine acceptance criterion vs informal note?

    Returns True if the line looks like a real, testable acceptance criterion.
    Returns False for procedural steps, vague assertions, and short informal notes.
    """
    stripped = line.strip()
    if not stripped:
        return False

    # Strong signal: explicit BDD, specific UI/API expectation, or AC ID prefix → always accept
    if _STRONG_AC_SIGNAL_RE.search(stripped):
        return True

    # Pure procedural action (click, enter, navigate…) → not an AC
    if _PROCEDURAL_RE.match(stripped):
        return False

    # Vague "should work / should change / should not come" → not an AC
    if _VAGUE_AC_RE.match(stripped):
        return False

    # Too short to be a meaningful AC (< 25 chars, e.g. "Page should change")
    if len(stripped) < 25:
        return False

    # Passed all filters → accept
    return True

def _extract_story_id(block: str, index: int) -> str:
    """Extract or generate a story ID from a text block."""
    m = _STORY_ID_RE.search(block)
    if m:
        num = m.group(1)
        return f"US-{num.zfill(3)}"
    return f"US-{str(index + 1).zfill(3)}"


def _extract_all_list_items(text: str) -> list[str]:
    """Extract all list items from text using multiple formats."""
    items = []
    
    # Try checkbox format first (most specific)
    checkbox_items = _CHECKBOX_RE.findall(text)
    if checkbox_items:
        items.extend(checkbox_items)
    
    # Then regular bullets (skip if line was already processed as checkbox)
    for match in _BULLET_RE.finditer(text):
        full_line = match.group().strip()
        captured = match.group(1).strip()
        # Skip if this looks like a checkbox line (starts with [ ] or [x])
        if not captured.startswith('['):
            items.append(captured)
    
    # Numbered lists
    items.extend(_NUMBERED_RE.findall(text))
    # Lettered lists (a. b. c.)
    items.extend(_LETTERED_RE.findall(text))
    
    # Deduplicate while preserving order
    seen = set()
    unique = []
    for item in items:
        item = item.strip()
        if item and item not in seen:
            seen.add(item)
            unique.append(item)
    return unique


def _extract_acceptance_criteria(block: str) -> list[str]:
    """Extract acceptance criteria from a story block.
    
    Handles ANY input format:
    - Bullet points (-, *, •)
    - Checkbox format (- [ ], - [x])
    - Numbered lists (1. 2. 3.)
    - Lettered lists (a. b. c.)
    - Given/When/Then BDD format
    - "Should/Must/Shall" statements
    - "Verify/Ensure/Check that" patterns
    - Headers: Acceptance Criteria, Requirements, Scenarios, Test Cases, etc.
    - Notes, Steps, Preconditions sections
    
    Priority:
    1. Explicit headers with list items (Acceptance:, Requirements:, etc.)
    2. Notes/Steps sections
    3. Any list items after the story description
    4. Should/Must statements
    5. Verify/Ensure/Check patterns  
    6. Proper BDD format (Given/When/Then chain)
    7. Plain text lines after description
    """
    criteria = []
    # Track how many items came from explicit headers (Phases 1 & 2).
    # Items under an explicit "Acceptance Criteria:" or "Notes:" header were
    # deliberately labeled by the user — they should bypass the quality gate.
    explicit_header_count = 0

    # === PHASE 1: Check for explicit acceptance section headers ===
    ac_match = _AC_HEADER_RE.search(block)
    if ac_match:
        after_header = block[ac_match.end():]
        # Find the next section header to bound this section
        notes_match = _NOTES_HEADER_RE.search(after_header)
        next_header = re.search(r'^[A-Z][a-zA-Z\s]+:\s*$', after_header, re.MULTILINE)
        
        if notes_match:
            ac_section = after_header[:notes_match.start()]
        elif next_header:
            ac_section = after_header[:next_header.start()]
        else:
            ac_section = after_header
        
        items = _extract_all_list_items(ac_section)
        if items:
            criteria.extend(items)
            explicit_header_count = len(criteria)
    
    # === PHASE 2: Capture notes/steps sections as additional criteria ===
    notes_match = _NOTES_HEADER_RE.search(block)
    if notes_match:
        after_notes = block[notes_match.end():]
        # Find next header to bound
        next_header = re.search(r'^[A-Z][a-zA-Z\s]+:\s*$', after_notes, re.MULTILINE)
        notes_section = after_notes[:next_header.start()] if next_header else after_notes
        
        items = _extract_all_list_items(notes_section)
        for item in items:
            if item not in criteria:
                criteria.append(item)
        explicit_header_count = len(criteria)
    
    # === PHASE 3: Try to find list items anywhere after the story description ===
    if not criteria:
        # Split by double newlines or single newlines to find sections
        sections = re.split(r'\n\s*\n', block)
        for section in sections[1:]:  # Skip first section (usually the story itself)
            items = _extract_all_list_items(section)
            criteria.extend(items)
    
    # === PHASE 4: Look for "Should/Must/Shall" statements ===
    if not criteria:
        should_matches = _SHOULD_RE.findall(block)
        if should_matches:
            for line in should_matches:
                line = line.strip().lstrip("-*• ")
                # Skip if it's part of the main story description
                if not re.search(r'I\s+want|So\s+that|As\s+a', line, re.IGNORECASE):
                    if line not in criteria:
                        criteria.append(line)
    
    # === PHASE 5: Look for "Verify/Ensure/Check" patterns ===
    if not criteria:
        verify_matches = _VERIFY_RE.findall(block)
        if verify_matches:
            for line in verify_matches:
                line = line.strip().lstrip("-*• ")
                if line not in criteria:
                    criteria.append(line)
    
    # === PHASE 6: Look for proper BDD format (Given/When/Then chain) ===
    if not criteria:
        gwt_matches = _GWT_RE.findall(block)
        if gwt_matches:
            gwt_text = " ".join(gwt_matches).lower()
            # Only treat as BDD if it has proper structure (Given/When AND Then)
            has_proper_bdd = ('given' in gwt_text or 'when' in gwt_text) and 'then' in gwt_text
            
            if has_proper_bdd:
                current = []
                for line in gwt_matches:
                    line = line.strip().lstrip("-*• ")
                    if line.lower().startswith(("given", "when")) and current:
                        criteria.append(" ".join(current))
                        current = [line]
                    elif line.lower().startswith("then") and current:
                        current.append(line)
                        criteria.append(" ".join(current))
                        current = []
                    else:
                        current.append(line)
                if current:
                    criteria.append(" ".join(current))
    
    # === PHASE 7: Last resort - plain text lines after description ===
    if not criteria:
        # Find where the "As a...So that" ends
        as_a_match = _AS_A_RE.search(block)
        if as_a_match:
            after_story = block[as_a_match.end():].strip()
            # Split into lines and take non-empty lines as criteria
            lines = [l.strip() for l in after_story.split('\n') if l.strip()]
            # Filter out header-like lines
            for line in lines:
                if not re.match(r'^[A-Z][a-zA-Z\s]*:\s*$', line):  # Not a header
                    if len(line) > 10:  # Reasonable length for a criterion
                        criteria.append(line)
    
    # === QUALITY GATE: Filter out informal notes / procedural steps ===
    # Only applies to items found through HEURISTIC phases (3–7).
    # Items under explicit headers ("Acceptance:", "Notes:", etc.) are kept
    # as-is because the user deliberately labeled them as acceptance criteria.
    if explicit_header_count > 0:
        # Keep all header-sourced items; only filter heuristic-sourced tail
        header_items = criteria[:explicit_header_count]
        heuristic_items = criteria[explicit_header_count:]
        filtered = header_items + [c for c in heuristic_items if _is_genuine_ac(c)]
    else:
        # No explicit header — apply quality gate to everything
        filtered = [c for c in criteria if _is_genuine_ac(c)]
    return filtered


def _parse_as_a_story(block: str, index: int) -> Optional[dict]:
    """Try to parse a block as a single user story."""
    m = _AS_A_RE.search(block)
    if not m:
        return None

    role = m.group("role").strip().rstrip(",.")
    goal = m.group("goal").strip().rstrip(",.")
    benefit = (m.group("benefit") or "").strip().rstrip(",.")

    description = f"As a {role}, I want {goal}"
    if benefit:
        description += f", So that {benefit}"

    return {
        "story_id": _extract_story_id(block, index),
        "title": goal[:80] if goal else f"Story {index + 1}",
        "description": description,
        "acceptance_criteria": _extract_acceptance_criteria(block),
    }


def _split_into_blocks(text: str) -> list[str]:
    """Split text into candidate story blocks.

    Strategy: split at story boundaries (story IDs, headings, or "As a"
    patterns) rather than at blank lines, so acceptance criteria stay
    attached to their parent story.
    """
    # Try splitting by story-ID headings first
    parts = re.split(
        r"(?=\b(?:US|User[\s_-]?Story|STORY)[\s_-]*\d+\b)",
        text,
        flags=re.IGNORECASE,
    )
    blocks = [p.strip() for p in parts if p.strip()]

    if len(blocks) > 1:
        return blocks

    # Try splitting by markdown headings
    parts = re.split(r"(?=^#{1,4}\s+)", text, flags=re.MULTILINE)
    blocks = [p.strip() for p in parts if p.strip()]
    if len(blocks) > 1:
        return blocks

    # Try splitting at each "As a/an" boundary (keeps AC with its story)
    parts = re.split(r"(?=\bAs\s+(?:a|an)\s+)", text, flags=re.IGNORECASE)
    blocks = [p.strip() for p in parts if p.strip()]
    if len(blocks) > 1:
        return blocks

    # Try splitting by numbered list items (1. 2. 3.)
    parts = re.split(r"(?=^\d+[.)]\s+)", text, flags=re.MULTILINE)
    blocks = [p.strip() for p in parts if p.strip()]
    if len(blocks) > 1:
        return blocks

    return [text]


def parse_user_stories(text: str) -> list[dict]:
    """Parse user stories from raw text deterministically (no LLM).

    Returns a list of story dicts with keys:
      story_id, title, description, acceptance_criteria
    """
    if not text or not text.strip():
        return []

    blocks = _split_into_blocks(text)
    stories = []

    for i, block in enumerate(blocks):
        story = _parse_as_a_story(block, len(stories))
        if story:
            stories.append(story)

    # If regex found nothing, wrap the entire text as a single story
    if not stories:
        stories.append({
            "story_id": "US-001",
            "title": "Imported story",
            "description": text.strip()[:500],
            "acceptance_criteria": _extract_acceptance_criteria(text),
        })

    return stories


def is_user_story_document(text: str) -> bool:
    """Fast heuristic: does this text look like a user-story document?

    Returns True if the text contains multiple "As a … I want …" patterns
    or explicit story IDs, OR if the text is short informal/conversational
    input describing a user scenario (not a BRD or technical spec).
    """
    as_a_count = len(re.findall(r"\bAs\s+(?:a|an)\s+", text, re.IGNORECASE))
    i_want_count = len(re.findall(r"\bI\s+want\b", text, re.IGNORECASE))
    story_id_count = len(_STORY_ID_RE.findall(text))
    ac_count = len(re.findall(r"\b(?:acceptance\s+criteria|given\s+.+when\s+.+then)\b", text, re.IGNORECASE))

    # Strong signal: multiple "As a" patterns
    if as_a_count >= 2 and i_want_count >= 2:
        return True

    # Medium signal: story IDs + at least one "As a"
    if story_id_count >= 2 and as_a_count >= 1:
        return True

    # Weak but sufficient: single story with acceptance criteria
    if as_a_count >= 1 and ac_count >= 1:
        return True

    # ── Informal input detection ────────────────────────────────
    # Short text (<2000 chars) with user-action language (click, enter, login,
    # navigate, should, must) but no BRD/spec markers is likely an informal
    # user story jotted down as notes.  Route it through the user-story
    # pipeline so the parser + quality gate handle it correctly, instead of
    # the BRD pipeline which would invent features per line.
    stripped = text.strip()
    if len(stripped) < 2000:
        lines = [l.strip() for l in stripped.splitlines() if l.strip()]
        if 1 <= len(lines) <= 30:
            # Count lines with user-action / expectation language
            action_re = re.compile(
                r"\b(?:click|tap|enter|type|login|log\s*in|sign\s*in|navigate|"
                r"go(?:es)?\s+to|open|submit|select|upload|search|view|"
                r"should|must|shall|verify|ensure|check|expect|redirect|"
                r"display|page|button|form|field|input|link|screen)\b",
                re.IGNORECASE,
            )
            action_lines = sum(1 for l in lines if action_re.search(l))
            # BRD / spec markers that disqualify informal-story classification
            brd_markers = re.compile(
                r"\b(?:stakeholder|executive\s+summary|business\s+requirement|"
                r"scope|objective|appendix|table\s+of\s+contents|"
                r"functional\s+requirement|non[- ]functional|"
                r"architecture|infrastructure|deployment|"
                r"class\s+diagram|sequence\s+diagram|api\s+endpoint)\b",
                re.IGNORECASE,
            )
            has_brd_markers = brd_markers.search(stripped)
            # If ≥50% of lines are action/expectation language & no BRD markers
            if not has_brd_markers and action_lines >= len(lines) * 0.5:
                return True

    return False
