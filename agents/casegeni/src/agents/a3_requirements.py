from __future__ import annotations
import re
from src.agents.base import AgentBase


class A3Requirements(AgentBase):
    def __init__(self, base_dir):
        super().__init__(base_dir, "A3 Requirements - Offline.updated.json")

    # ── AC extraction (multiple strategies, most specific first) ────────

    def _extract_acceptance_lines(self, block: str) -> list[str]:
        """Extract acceptance criteria from a story block using multiple strategies."""
        # Strategy 1: Explicit AC section header
        ac_lines = self._extract_from_ac_section(block)
        if ac_lines:
            return ac_lines

        # Strategy 2: Inline AC IDs (AC1: ..., AC2: ...) anywhere in block
        ac_lines = re.findall(r"AC\d+\s*:\s*(.+)", block, flags=re.I)
        if ac_lines:
            return [x.strip() for x in ac_lines]

        # Strategy 3: Given/When/Then patterns (common BDD format)
        ac_lines = self._extract_given_when_then(block)
        if ac_lines:
            return ac_lines

        # Strategy 4: Bullet-pointed or dash-prefixed lines
        ac_lines = self._extract_bullet_items(block)
        if ac_lines:
            return ac_lines

        # Strategy 5: Numbered list items (not under an explicit header)
        ac_lines = self._extract_numbered_items(block)
        if ac_lines:
            return ac_lines

        # Strategy 6: Keyword-based (must, should, shall, verify, ensure, validate)
        ac_lines = [
            line.strip() for line in block.splitlines()
            if line.strip() and re.match(
                r"^(must|should|shall|verify|ensure|validate|the system|the user|system should|user should)\b",
                line.strip(), flags=re.I,
            )
        ]
        if ac_lines:
            return ac_lines

        # Strategy 7: Treat meaningful sentences as ACs (last resort)
        return self._extract_sentence_fallback(block)

    def _extract_from_ac_section(self, block: str) -> list[str]:
        """Extract ACs from an explicit 'Acceptance Criteria' section."""
        lines = [line.rstrip() for line in block.splitlines()]
        ac_lines: list[str] = []
        in_ac_section = False
        for raw in lines:
            line = raw.strip()
            if not line:
                continue
            lower = line.lower()
            # Detect AC section header
            if re.match(r"^acceptance\s+criter", lower):
                in_ac_section = True
                continue
            # Stop if we hit another section header
            if in_ac_section and re.match(r"^(story|user story|epic)\s*:", line, flags=re.I):
                break
            if in_ac_section:
                # Numbered: 1) ... | 1. ... | 1: ... | 1 -
                if re.match(r"^\d+[\).:\-]?\s+", line):
                    ac_lines.append(re.sub(r"^\d+[\).:\-]?\s*", "", line).strip())
                    continue
                # AC ID: AC1: ... or AC 1: ...
                if re.match(r"^ac\s*\d+\s*:\s*", line, flags=re.I):
                    ac_lines.append(re.sub(r"^ac\s*\d+\s*:\s*", "", line, flags=re.I).strip())
                    continue
                # Bullet: - ... | * ... | bullet ...
                if re.match(r"^[-*\u2022]\s+", line):
                    ac_lines.append(re.sub(r"^[-*\u2022]\s+", "", line).strip())
                    continue
                # Given/When/Then line
                if re.match(r"^(given|when|then)\b", line, flags=re.I):
                    ac_lines.append(line)
                    continue
                # Continuation of previous AC line
                if ac_lines and len(line) > 5:
                    ac_lines[-1] = f"{ac_lines[-1]} {line}".strip()
        return ac_lines

    def _extract_given_when_then(self, block: str) -> list[str]:
        """Extract Given/When/Then acceptance criteria."""
        gwt_pattern = re.compile(
            r"(Given\b.+?When\b.+?Then\b.+?)(?=\nGiven\b|\n\n|\n(?:AC|Story|User Story|Epic)\b|\Z)",
            flags=re.I | re.DOTALL,
        )
        matches = gwt_pattern.findall(block)
        if matches:
            return [re.sub(r"\s+", " ", m).strip() for m in matches]
        return []

    def _extract_bullet_items(self, block: str) -> list[str]:
        """Extract bullet or dash items (- item, * item)."""
        items: list[str] = []
        for line in block.splitlines():
            stripped = line.strip()
            if re.match(r"^[-*\u2022]\s+", stripped):
                items.append(re.sub(r"^[-*\u2022]\s+", "", stripped).strip())
        return items if len(items) >= 2 else []

    def _extract_numbered_items(self, block: str) -> list[str]:
        """Extract numbered list items."""
        items: list[str] = []
        for line in block.splitlines():
            stripped = line.strip()
            m = re.match(r"^\d+[\).:\-]\s+(.+)", stripped)
            if m:
                items.append(m.group(1).strip())
        return items if len(items) >= 2 else []

    def _extract_sentence_fallback(self, block: str) -> list[str]:
        """Last resort: extract meaningful sentences as ACs.
        Skips story title line and As a/I want to/So that lines."""
        skip_patterns = re.compile(
            r"^(as an?\b|i want\b|so that\b|epic\s*:|story\s*:|user story\s*:)",
            flags=re.I,
        )
        candidates: list[str] = []
        for line in block.splitlines():
            stripped = line.strip()
            if not stripped or len(stripped) < 10:
                continue
            if skip_patterns.match(stripped):
                continue
            candidates.append(stripped)
        return candidates

    # ── Story block splitting (multiple format support) ─────────────

    def _split_story_blocks(self, text: str) -> list[str]:
        """Split input text into individual story blocks.
        Supports: explicit markers, separators, numbered, paragraph-based."""

        # Strategy 1: Horizontal rule separators (---, ===, ___)
        if re.search(r"\n\s*[-=_]{3,}\s*\n", text):
            blocks = re.split(r"\n\s*[-=_]{3,}\s*\n", text)
            blocks = [b.strip() for b in blocks if b.strip()]
            if len(blocks) > 1:
                return blocks

        # Strategy 2: Explicit "User Story:" / "Story:" markers
        marker_blocks = re.split(r"(?=(?:User\s+)?Story\s*(?:\d+\s*)?:)", text, flags=re.I)
        parsed = [b.strip() for b in marker_blocks if re.search(r"(?:User\s+)?Story\s*(?:\d+\s*)?:", b, flags=re.I)]
        if len(parsed) > 0:
            return parsed

        # Strategy 3: Numbered story headers (1. Title, #1 Title, US-1, ST1)
        numbered = re.split(
            r"(?=\n(?:\d+[\).]\s+|#\d+\s+|(?:US|ST)[-_]?\d+\s*[:\-]\s*))",
            text, flags=re.I,
        )
        numbered = [b.strip() for b in numbered if b.strip()]
        if len(numbered) > 1:
            return numbered

        # Strategy 4: Multiple "As a ..." blocks (split on "As a" at start of line)
        as_a_blocks = re.split(r"(?=^As\s+an?\s+)", text, flags=re.I | re.MULTILINE)
        as_a_blocks = [b.strip() for b in as_a_blocks if b.strip()]
        as_a_story_count = sum(1 for b in as_a_blocks if re.match(r"^As\s+an?\s+", b, flags=re.I))
        if as_a_story_count > 1:
            return as_a_blocks

        # Strategy 5: Double blank line separation
        dbl_blank = re.split(r"\n\s*\n\s*\n", text)
        dbl_blank = [b.strip() for b in dbl_blank if b.strip() and len(b.strip()) > 20]
        if len(dbl_blank) > 1:
            return dbl_blank

        # Fallback: treat entire text as one block
        return [text.strip()] if text.strip() else []

    def _extract_story_title(self, block: str, idx: int) -> str:
        """Extract story title from a block, handling many formats."""
        # "User Story:" or "Story:" header
        m = re.search(r"(?:User\s+)?Story\s*(?:\d+\s*)?:\s*(.+)", block, flags=re.I)
        if m:
            return m.group(1).strip()

        # "US-1: Title" or "ST1: Title"
        m = re.match(r"(?:US|ST)[-_]?\d+\s*[:\-]\s*(.+)", block.strip(), flags=re.I)
        if m:
            return m.group(1).strip()

        # "#1 Title" or "1. Title" (numbered)
        m = re.match(r"(?:#?\d+[\).]\s*)(.+)", block.strip())
        if m and len(m.group(1).strip()) < 180:
            return m.group(1).strip()

        # First non-empty line if it looks like a title
        first_line = next((ln.strip() for ln in block.splitlines() if ln.strip()), "")
        if first_line and len(first_line) < 180 and not re.match(
            r"^(as\s+a|given|when|then|ac\d+)\b", first_line, flags=re.I
        ):
            return first_line

        return f"Story {idx}"

    # ── Main execution ───────────────────────────────────────────────

    def execute(self, document_text: str) -> dict:
        stories = []
        epic_match = re.search(r"Epic\s*:\s*(.+)", document_text, flags=re.I)
        epic_title = epic_match.group(1).strip() if epic_match else ""

        story_blocks = self._split_story_blocks(document_text)

        for idx, block in enumerate(story_blocks, start=1):
            story_title = self._extract_story_title(block, idx)
            ac_lines = self._extract_acceptance_lines(block)

            acs = []
            for j, ac in enumerate(ac_lines, start=1):
                acs.append({
                    "story_id": f"ST{idx}",
                    "story_title": story_title,
                    "ac_id": f"ST{idx}-AC{j}",
                    "text": ac,
                })
            stories.append({
                "story_id": f"ST{idx}",
                "story_title": story_title,
                "epic_title": epic_title,
                "acceptance_criteria": acs,
            })

        all_acs = [ac for s in stories for ac in s["acceptance_criteria"]]
        return {
            "epic_title": epic_title,
            "stories": stories,
            "requirements": all_acs,
            "summary": {"story_count": len(stories), "ac_count": len(all_acs)}
        }
