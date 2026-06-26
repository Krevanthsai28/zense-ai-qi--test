"""
ZenseAI.QI Knowledge Service — Payments Flow Extractor

Converts raw extracted text from DOCX / PPTX / PDF payments documents
into a list of structured PaymentFlowChunk objects.

Each chunk represents ONE complete, semantically coherent payment flow and
carries all fields required for:
  - Fine-grained RAG retrieval
  - Refined implementation user story generation
  - UAT user story generation
  - Acceptance criteria generation
  - Test case / test scenario generation
  - End-to-end scenario stitching

## Chunking Strategy (Flow-Based, Not Slide-Based)

**Problem:** Naive slide/heading-based splitting produces incomplete chunks where
flow definition, business rules, state transitions, and test content are scattered
across separate chunks.

**Solution:** Intelligent flow-based merging that groups related sections together:
  1. **Split** document into candidate sections using structural markers
  2. **Classify** each section: flow_definition, business_rules, test_content, metadata, overview
  3. **Merge** consecutive flow_definition sections if they share:
     - Same flow category (mandate, payment, exception, etc.)
     - Common actors or message types
     - Or if sections are short (likely continuation)
  4. **Attach** following business_rules/test_content sections to the last flow
  5. **Emit** complete, self-contained chunks

**Result:** Each chunk includes:
  - Full flow definition
  - Lifecycle stage
  - Input/output messages (ISO/ACH)
  - Actor interactions
  - Business rules
  - State transitions
  - Exceptions
  - Upstream and downstream dependencies
  - Generated UAT stories, acceptance criteria, test scenarios

Extraction strategy (pure heuristic — no LLM required):
  1. Split the raw text into candidate "flow sections" using known
     structural anchors (headings, numbered flows, phase markers).
  2. Merge related sections using flow-based grouping logic.
  3. For each merged section, classify it into a flow category.
  4. Extract all required fields from the complete section text.
  5. Emit one PaymentFlowChunk per merged section.

When extraction_mode='llm-assisted', the caller (connectors.py) has
already normalised the raw text through document_llm.normalize_document()
before calling here, so the text arriving is already clean Markdown.
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from typing import List, Optional, Dict, Any


# ── Flow category labels ───────────────────────────────────────────────────

FLOW_CATEGORIES = {
    "mandate":              "Mandate Lifecycle",
    "payment_execution":    "Payment Execution",
    "clearing_settlement":  "Clearing & Settlement",
    "exception":            "Exception / Error Handling",
    "compliance":           "Compliance & Screening",
    "supporting_rule":      "Supporting Rule / Policy",
}

# ── Category detection keywords (ordered: first match wins) ───────────────

_CATEGORY_RULES: list[tuple[str, list[str]]] = [
    ("mandate", [
        r"\bmandate\b", r"\bdebicheck\b", r"\bemandates?\b",
        r"\bmandate\s+registration\b", r"\bmandate\s+authentication\b",
        r"\bmandate\s+amendment\b", r"\bmandate\s+suspension\b",
        r"\bmandate\s+cancell", r"\bcollection\s+authority\b",
    ]),
    ("clearing_settlement", [
        r"\bclearing\b", r"\bsettlement\b", r"\bnetting\b", r"\bfinality\b",
        r"\bgross\s+settlement\b", r"\bnet\s+settlement\b",
        r"\bliquidity\b", r"\bcutoff\b",
    ]),
    ("exception", [
        r"\breturn\b", r"\breject\b", r"\bdispute\b", r"\bchargeback\b",
        r"\brefund\b", r"\bfailure\b", r"\bretry\b", r"\btimeout\b",
        r"\breversals?\b", r"\breason\s+code\b", r"\br-transaction\b",
    ]),
    ("compliance", [
        r"\bofac\b", r"\baml\b", r"\bsanction\b", r"\bscreening\b",
        r"\bbop\b", r"\bcft\b", r"\bbsa\b",
    ]),
    ("payment_execution", [
        r"\bpayment\b", r"\bcredit\s+transfer\b", r"\bdebit\s+order\b",
        r"\bpayment\s+instruction\b", r"\borigination\b", r"\bposting\b",
        r"\bauthoris[ae]tion\b", r"\bconfirmation\b", r"\bpacs\.\d{3}\b",
        r"\bpain\.\d{3}\b",
    ]),
]

_CATEGORY_RE: list[tuple[str, re.Pattern]] = [
    (cat, re.compile("|".join(patterns), re.IGNORECASE))
    for cat, patterns in _CATEGORY_RULES
]


# ── Field extraction patterns ──────────────────────────────────────────────

_MSG_TYPES_RE = re.compile(
    r"\b(pacs\.\d{3}|pain\.\d{3}|camt\.\d{3}|admi\.\d{3}|remt\.\d{3}"
    r"|CCD|PPD|CTX|WEB|TEL|ARC|POP|RCK|IAT|pacs008|pain001|pain002"
    r"|MT\d{3})\b",
    re.IGNORECASE,
)
_ACTOR_RE = re.compile(
    r"\b(originator|originating\s+bank|ODFI|beneficiary|beneficiary\s+bank"
    r"|RDFI|acquirer|acquiring\s+bank|issuer|issuing\s+bank|clearing\s+house"
    r"|settlement\s+bank|central\s+bank|federal\s+reserve|SARB|PASA|FedNow"
    r"|PayShap|scheme|participant|debtor\s+bank|debtor|creditor\s+bank|creditor"
    r"|customer|merchant|payee|payer|AEDO|DebiCheck\s+Hub|collection\s+bank"
    r"|service\s+provider|sponsor\s+bank|regulated\s+entity)\b",
    re.IGNORECASE,
)
_RULE_RE = re.compile(
    # Pattern 1: bullet list items
    r"^[-\u2022*]\s*(.{10,200})$"
    # Pattern 2: keyword-prefixed rules (rule: / must: / shall: ...)
    r"|(?:rule|policy|must|shall|should|required|mandatory)[:\s]+(.{10,200})"
    # Pattern 3: standalone sentence-lines (no bullet) — caught by actionable filter
    r"|^([A-Z][^\n]{25,200})$",
    # MULTILINE applies to the whole pattern; inline (?m) groups must be at the
    # start of the expression, which raises re.PatternError on Python 3.11+.
    re.IGNORECASE | re.MULTILINE,
)
_STATE_RE = re.compile(
    r"\b(initiated|pending|submitted|accepted|rejected|cleared|settled"
    r"|returned|reversed|failed|cancelled|expired|authenticated"
    r"|authorised|authorized|completed|disputed|refunded|suspended"
    r"|active|inactive|registered|deregistered|amended|declined|blocked)\b",
    re.IGNORECASE,
)
_EXCEPTION_RE = re.compile(
    r"\b(return|reject|dispute|chargeback|refund|reversal|retry|timeout"
    r"|failure|error|exception|decline|block)\b",
    re.IGNORECASE,
)
_UPSTREAM_RE = re.compile(
    r"(?:triggered\s+by|requires|depends\s+on|after|following|pre-?condition)[:\s]+(.{5,120})",
    re.IGNORECASE,
)
_DOWNSTREAM_RE = re.compile(
    r"(?:triggers?|results?\s+in|leads?\s+to|next\s+step|then|followed\s+by"
    r"|notifies?|dispatches?)[:\s]+(.{5,120})",
    re.IGNORECASE,
)
_LIFECYCLE_RE = re.compile(
    r"\b(initiation|validation|authoris[ae]tion|routing|clearing|settlement"
    r"|confirmation|reconciliation|exception\s+handling|returns?\s+processing"
    r"|mandate\s+registration|mandate\s+authentication)\b",
    re.IGNORECASE,
)

# Patterns used to split a document into candidate flow sections
_SECTION_SPLIT_PATTERNS = [
    # ## or ### heading
    r"(?=\n#{1,4}\s)",
    # All-caps heading line (≥ 3 words)
    r"(?=\n[A-Z][A-Z\s/&\-]{10,80}\n)",
    # Numbered section e.g. "3. Payment Initiation" or "3.1 Mandate Flow"
    r"(?=\n\d+(?:\.\d+)*\s+[A-Z][A-Za-z])",
    # "--- Slide N ---" from PPTX extraction
    r"(?=\n---\s*Slide\s+\d+)",
    # "Flow:", "Process:", "Lifecycle:", "Phase:" labels
    r"(?=\n(?:Flow|Process|Lifecycle|Phase|Step|Stage|Procedure)\s*:)",
]

_SECTION_RE = re.compile("|".join(_SECTION_SPLIT_PATTERNS))


# ── Data model ─────────────────────────────────────────────────────────────

@dataclass
class PaymentFlowChunk:
    """
    One complete, generative-ready payment flow unit.

    Content layer (what goes into the KnowledgeItem.content field):
      full_flow_text — the verbatim section text, cleaned.

    Metadata layer (what goes into KnowledgeItem.metadata_):
      All other fields below.

    Generation seeds (for story/test/UAT generation):
      business_actor, business_goal, business_outcome,
      uat_story_seeds, acceptance_criteria_seeds,
      test_scenario_seeds, negative_case_seeds.
    """

    # ── Identity ──────────────────────────────────────────────────
    chunk_id: str = field(default_factory=lambda: str(uuid.uuid4()))
    flow_name: str = ""
    flow_category: str = "payment_execution"   # one of FLOW_CATEGORIES keys
    flow_category_label: str = ""

    # ── Structural fields ──────────────────────────────────────────
    rail: str = ""
    lifecycle_stage: str = ""
    actors: List[str] = field(default_factory=list)
    input_messages: List[str] = field(default_factory=list)
    output_messages: List[str] = field(default_factory=list)
    business_rules: List[str] = field(default_factory=list)
    state_transitions: List[str] = field(default_factory=list)
    exceptions: List[str] = field(default_factory=list)
    upstream_dependencies: List[str] = field(default_factory=list)
    downstream_dependencies: List[str] = field(default_factory=list)

    # ── Coverage tags ──────────────────────────────────────────────
    coverage_tags: List[str] = field(default_factory=list)
    source_anchors: List[str] = field(default_factory=list)  # slide #, heading, page

    # ── Generation seeds ───────────────────────────────────────────
    business_actor: str = ""
    business_goal: str = ""
    business_outcome: str = ""
    uat_story_seeds: List[str] = field(default_factory=list)
    acceptance_criteria_seeds: List[str] = field(default_factory=list)
    test_scenario_seeds: List[str] = field(default_factory=list)
    negative_case_seeds: List[str] = field(default_factory=list)

    # ── Raw content ────────────────────────────────────────────────
    full_flow_text: str = ""

    # ── Parent document ────────────────────────────────────────────
    parent_document_id: str = ""
    parent_document_title: str = ""

    def to_content(self) -> str:
        """
        Build the text block stored as KnowledgeItem.content.
        
        Contains ALL extracted fields from the document for complete RAG retrieval:
        - Full flow definition
        - Lifecycle stage
        - Input/output messages (ISO/ACH)
        - Actor interactions
        - Business rules
        - State transitions
        - Exceptions
        - Upstream and downstream dependencies
        
        Generated test content (UAT stories, AC, test scenarios) lives in
        metadata only and is NOT included to avoid polluting embeddings.
        """
        parts = [self.full_flow_text]
        
        # Lifecycle stage
        if self.lifecycle_stage:
            parts.append(f"\n## Lifecycle Stage\n{self.lifecycle_stage}")
        
        # Rail/Payment system
        if self.rail:
            parts.append(f"\n## Payment Rail\n{self.rail}")
        
        # Actors
        if self.actors:
            parts.append("\n## Actors\n" + "\n".join(f"- {a}" for a in self.actors))
        
        # Input/Output messages
        if self.input_messages:
            parts.append("\n## Input Messages\n" + "\n".join(f"- {m}" for m in self.input_messages))
        if self.output_messages:
            parts.append("\n## Output Messages\n" + "\n".join(f"- {m}" for m in self.output_messages))
        
        # Business rules
        if self.business_rules:
            parts.append("\n## Business Rules\n" + "\n".join(f"- {r}" for r in self.business_rules))
        
        # State transitions
        if self.state_transitions:
            parts.append("\n## State Transitions\n" + "\n".join(f"- {s}" for s in self.state_transitions))
        
        # Exceptions
        if self.exceptions:
            parts.append("\n## Exceptions\n" + "\n".join(f"- {e}" for e in self.exceptions))
        
        # Dependencies
        if self.upstream_dependencies:
            parts.append("\n## Upstream Dependencies\n" + "\n".join(f"- {d}" for d in self.upstream_dependencies))
        if self.downstream_dependencies:
            parts.append("\n## Downstream Dependencies\n" + "\n".join(f"- {d}" for d in self.downstream_dependencies))
        
        # NOTE: Generated seeds (UAT stories, AC, test scenarios, negative cases)
        # are stored in metadata only via to_metadata(). They are NOT included
        # in the searchable content to avoid polluting the vector embeddings
        # with synthetic content. Agents can access them via metadata filters.
        
        return "\n".join(parts)

    def to_metadata(self) -> Dict[str, Any]:
        """Build the dict stored as KnowledgeItem.metadata_."""
        return {
            "chunk_kind": "payment_flow",
            "flow_id": self.chunk_id,
            "flow_name": self.flow_name,
            "flow_category": self.flow_category,
            "flow_category_label": self.flow_category_label,
            "rail": self.rail,
            "lifecycle_stage": self.lifecycle_stage,
            "actors": self.actors,
            "input_messages": self.input_messages,
            "output_messages": self.output_messages,
            "business_rules": self.business_rules,
            "state_transitions": self.state_transitions,
            "exceptions": self.exceptions,
            "upstream_dependencies": self.upstream_dependencies,
            "downstream_dependencies": self.downstream_dependencies,
            "coverage_tags": self.coverage_tags,
            "source_anchors": self.source_anchors,
            "business_actor": self.business_actor,
            "business_goal": self.business_goal,
            "business_outcome": self.business_outcome,
            "uat_story_seeds": self.uat_story_seeds,
            "acceptance_criteria_seeds": self.acceptance_criteria_seeds,
            "test_scenario_seeds": self.test_scenario_seeds,
            "negative_case_seeds": self.negative_case_seeds,
            "parent_document_id": self.parent_document_id,
            "parent_document_title": self.parent_document_title,
        }


# ── Extractor ──────────────────────────────────────────────────────────────

class PaymentsFlowExtractor:
    """
    Converts cleaned document text into a list of PaymentFlowChunk objects.

    Call extract(text, doc_title, doc_id) and receive one chunk per
    identified payment flow section.
    """

    def extract(
        self,
        text: str,
        doc_title: str = "",
        doc_id: str = "",
    ) -> List[PaymentFlowChunk]:
        sections = self._split_sections(text)
        
        # NEW: Merge related sections into complete flows before chunking
        merged_sections = self._merge_flow_sections(sections)
        
        chunks: List[PaymentFlowChunk] = []

        for raw_section in merged_sections:
            section = raw_section.strip()
            if len(section) < 80:
                continue  # skip trivially short sections

            chunk = self._build_chunk(section, doc_title, doc_id)
            if chunk:
                chunks.append(chunk)

        # If no sections were detected (flat document), treat whole as one chunk
        if not chunks and text.strip():
            chunk = self._build_chunk(text.strip(), doc_title, doc_id)
            if chunk:
                chunks = [chunk]

        return chunks

    # ── Internal ──────────────────────────────────────────────────

    def _split_sections(self, text: str) -> List[str]:
        """
        Split document into candidate flow sections — two-strategy approach.

        Strategy 1 (preferred): split on known structural markers:
          --- Slide N ---, ## headings, numbered sections, etc.
        Strategy 2 (fallback): paragraph-heading grouping for normalized text
          (e.g. after LLM normalization removed slide markers).
        """
        parts = _SECTION_RE.split(text)
        parts = [p.strip() for p in parts if p.strip()]
        if len(parts) > 1:
            return parts
        # No structural markers matched — use paragraph-heading fallback
        return self._group_by_headings(text)

    def _group_by_headings(self, text: str) -> List[str]:
        """
        Fallback splitter for normalized/plain text without structural markers.

        Algorithm:
          1. Split on blank lines → paragraph blocks.
          2. A *single-line* block whose first word is uppercase, has ≤8 words,
             and has no trailing punctuation is treated as a section heading.
          3. Each heading starts a new section; non-headings append to the current.
          4. Thin sections (≤80 chars) are merged into the preceding section so
             that diagram-only slides don't create useless solo chunks.
        """
        raw_blocks = [b.strip() for b in re.split(r"\n{2,}", text) if b.strip()]
        if len(raw_blocks) <= 1:
            return [text.strip()] if text.strip() else []

        sections: List[str] = []
        current: List[str] = []

        for block in raw_blocks:
            block_lines = [ln for ln in block.splitlines() if ln.strip()]
            first_line = block_lines[0].strip() if block_lines else ""
            words = first_line.split()

            is_heading = (
                len(block_lines) == 1          # single-line block only
                and 1 <= len(words) <= 8
                and bool(first_line) and first_line[0].isupper()
                and not first_line.endswith(("." , ",", ";", "!", "?", ":"))
                and not re.match(
                    r"^[-\u2022*\u2013]|^Notes:\s|^\d+[.)\s]",
                    first_line, re.IGNORECASE,
                )
            )

            if is_heading and current:
                combined = "\n\n".join(current)
                if len(combined.strip()) >= 80:
                    sections.append(combined)
                current = [block]
            else:
                current.append(block)

        if current:
            combined = "\n\n".join(current)
            if combined.strip():
                sections.append(combined)

        # Merge thin sections (≤80 chars) into the preceding section
        # so diagram-only slides don't create isolated near-empty chunks
        merged: List[str] = []
        for section in sections:
            if merged and len(section.strip()) <= 80:
                merged[-1] = merged[-1] + "\n\n" + section.strip()
            else:
                merged.append(section.strip())

        return merged if merged else [text.strip()]

    def _merge_flow_sections(self, sections: List[str]) -> List[str]:
        """
        Merge related sections into complete payment flows.
        
        Strategy:
          1. Classify each section as: flow_definition, business_rules, test_content, or metadata
          2. Group consecutive flow_definition sections with the same category
          3. Attach following business_rules/test_content sections to the last flow
          4. Return merged sections where each contains a complete flow
        """
        if not sections:
            return []
        
        if len(sections) == 1:
            return sections
        
        # Classify each section
        classified = [(self._classify_section_type(s), s) for s in sections]
        
        merged: List[str] = []
        current_flow: List[str] = []
        current_category: Optional[str] = None
        
        for section_type, section in classified:
            if section_type == "flow_definition":
                # Detect if this is a new flow or continuation of current
                section_category = self._classify_category(section)
                section_actors = set([a.lower() for a in _ACTOR_RE.findall(section)])
                section_msgs = set([m.upper() for m in _MSG_TYPES_RE.findall(section)])
                
                # Check if this should continue the current flow or start a new one
                should_continue = False
                if current_flow and current_category == section_category:
                    # Same category - check for shared context
                    last_section = current_flow[-1]
                    last_actors = set([a.lower() for a in _ACTOR_RE.findall(last_section)])
                    last_msgs = set([m.upper() for m in _MSG_TYPES_RE.findall(last_section)])
                    
                    # Continue if shares actors, messages, or is short (likely continuation)
                    if (section_actors & last_actors) or (section_msgs & last_msgs) or len(section) < 500:
                        should_continue = True
                
                if should_continue:
                    current_flow.append(section)
                else:
                    # Start new flow - save current if exists
                    if current_flow:
                        merged.append("\n\n".join(current_flow))
                    current_flow = [section]
                    current_category = section_category
                    
            elif section_type in ("business_rules", "test_content", "metadata"):
                # Append to current flow if one exists
                if current_flow:
                    current_flow.append(section)
                else:
                    # Orphaned appendix content - treat as standalone
                    merged.append(section)
            else:
                # overview or other - treat as standalone
                if current_flow:
                    merged.append("\n\n".join(current_flow))
                    current_flow = []
                    current_category = None
                merged.append(section)
        
        # Don't forget the last flow
        if current_flow:
            merged.append("\n\n".join(current_flow))
        
        return merged if merged else sections

    def _classify_section_type(self, section: str) -> str:
        """
        Classify a section as one of:
          - flow_definition: describes a specific payment flow/process
          - business_rules: contains rules, constraints, requirements
          - test_content: contains test scenarios, acceptance criteria, UAT stories
          - metadata: message formats, standards lists, navigation
          - overview: introductory/summary content
        """
        section_lower = section.lower()
        
        # Check for test content first (most specific)
        test_markers = [
            "acceptance criteria", "test scenario", "test case", "uat", "user stories",
            "tc-", "negative test", "boundary", "happy path",
        ]
        if any(marker in section_lower for marker in test_markers):
            return "test_content"
        
        # Check for business rules section
        rules_markers = [
            "business rules", "general rules", "rules:", "requirements:",
            "constraints:", "policies:",
        ]
        if any(marker in section_lower for marker in rules_markers):
            return "business_rules"
        
        # Check for state transitions section
        if "state transition" in section_lower or "lifecycle stage" in section_lower:
            return "business_rules"
        
        # Check for metadata/reference sections
        metadata_markers = [
            "message format", "iso20022 format", "swift standard", 
            "clearing", "content:", "notes:", "slide"
        ]
        # Only classify as metadata if it's mostly just lists without action language
        if any(marker in section_lower for marker in metadata_markers):
            # But not if it has substantial flow language
            if not any(word in section_lower for word in ["flow", "process", "step", "lifecycle", "stage"]):
                if len(section.strip()) < 300:  # Short reference section
                    return "metadata"
        
        # Check for overview/intro sections
        overview_markers = ["overview", "introduction", "about ", "what is"]
        if any(marker in section_lower for marker in overview_markers):
            # Unless it also has flow details
            if not any(word in section_lower for word in ["state", "transition", "message", "actor"]):
                return "overview"
        
        # Default: assume it's a flow definition if it has any flow language
        flow_indicators = [
            "flow", "process", "lifecycle", "stage", "step", "phase",
            "authentication", "authoris", "clearing", "settlement",
            "mandate", "payment", "transaction", "collection"
        ]
        if any(indicator in section_lower for indicator in flow_indicators):
            return "flow_definition"
        
        # Final fallback
        return "overview"

    def _build_chunk(
        self,
        section: str,
        doc_title: str,
        doc_id: str,
    ) -> Optional[PaymentFlowChunk]:
        chunk = PaymentFlowChunk(
            full_flow_text=section,
            parent_document_title=doc_title,
            parent_document_id=doc_id,
        )

        # Flow name from first heading or first non-empty line
        chunk.flow_name = self._extract_flow_name(section)
        chunk.flow_category = self._classify_category(section)
        chunk.flow_category_label = FLOW_CATEGORIES.get(chunk.flow_category, chunk.flow_category)

        # Structural extractions
        chunk.actors = self._dedupe(
            [m.strip() for m in _ACTOR_RE.findall(section)]
        )
        msg_matches = _MSG_TYPES_RE.findall(section)
        all_msgs = [m.strip().upper() for m in msg_matches]
        chunk.input_messages = self._dedupe(all_msgs)
        chunk.output_messages = []   # cannot distinguish I/O reliably without LLM

        chunk.business_rules = self._extract_rules(section)
        chunk.state_transitions = self._extract_states(section)
        chunk.exceptions = self._dedupe(
            [m.strip().lower() for m in _EXCEPTION_RE.findall(section)]
        )
        chunk.upstream_dependencies = self._extract_matches(_UPSTREAM_RE, section)
        chunk.downstream_dependencies = self._extract_matches(_DOWNSTREAM_RE, section)
        chunk.lifecycle_stage = self._extract_lifecycle_stage(section)

        # Source anchors (slide numbers, headings)
        chunk.source_anchors = self._extract_anchors(section)

        # Coverage tags = domains covered
        chunk.coverage_tags = [chunk.flow_category]
        if _SUBDOMAIN_TAG_RE.search(section):
            chunk.coverage_tags.append("debicheck")

        # Rail detection
        chunk.rail = self._detect_rail(section)

        # Generation seeds
        chunk.business_actor = self._primary_actor(chunk.actors)
        chunk.business_goal = self._infer_goal(chunk.flow_name, chunk.flow_category)
        chunk.business_outcome = self._infer_outcome(section)
        chunk.uat_story_seeds = self._build_uat_seeds(chunk)
        chunk.acceptance_criteria_seeds = self._build_ac_seeds(chunk)
        chunk.test_scenario_seeds = self._build_test_seeds(chunk)
        chunk.negative_case_seeds = self._build_negative_seeds(chunk)

        return chunk

    # ── Field helpers ──────────────────────────────────────────────

    def _extract_flow_name(self, text: str) -> str:
        """Take the first heading or first substantive line, stripping PPTX markers."""
        for line in text.splitlines():
            line = line.strip().lstrip("#").strip()
            if len(line) > 3:
                # Strip slide markers like "--- Slide 3 ---"
                line = re.sub(r"^---\s*Slide\s+\d+\s*---\s*", "", line)
                # Strip PPTX extraction prefixes like "Title: " and "Content:"
                line = re.sub(r"^(?:Title|Content|Notes):\s*", "", line)
                if line and not re.match(r"^---", line):
                    return line[:120]
        return "Unnamed Flow"

    def _classify_category(self, text: str) -> str:
        for cat, pattern in _CATEGORY_RE:
            if pattern.search(text):
                return cat
        return "supporting_rule"

    # Patterns to exclude from business rules (navigation labels, format names, noise)
    _RULE_NOISE_RE = re.compile(
        r"(?:^Title:|^Content:|^Notes:|^---\s*Slide|^ISO20022|^SWIFT Standards"
        r"|^US Clearing|^UK Clearing|^South Africa|^ROA"
        r"|start again\.?$|^-+$"
        r"|^[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+){1,3}$"  # pure title-case noun phrases (nav labels)
        r")",
        re.IGNORECASE,
    )

    # A genuine business rule must contain action/conditional/constraint language
    _RULE_ACTIONABLE_RE = re.compile(
        r"\b(must|shall|should|will\s+be|required|mandatory|allowed|not\s+allowed"
        r"|only|maximum|minimum|limit|exceed|within|before|after|cannot|may\s+not"
        r"|no\s+more|at\s+least|up\s+to|processed|cancelled|suspended|rejected"
        r"|failed|enabled|presentment"
        r"|authorized|authorize|authoris[ae]|can\s+be|are\s+to|to\s+be"
        r"|authenticat(?:ed|ion\s+\w+))\b",  # 'authenticated' or 'authentication requires' but not bare 'authentication'
        re.IGNORECASE,
    )

    def _extract_rules(self, text: str) -> List[str]:
        rules: List[str] = []
        for m in _RULE_RE.finditer(text):
            rule = (m.group(1) or m.group(2) or m.group(3) or "").strip()
            # Keep only: substantive (>15 chars), not noise, contains action language
            if (
                rule
                and len(rule) > 15
                and not self._RULE_NOISE_RE.search(rule)
                and self._RULE_ACTIONABLE_RE.search(rule)
            ):
                rules.append(rule)
        return self._dedupe(rules)[:20]

    def _extract_states(self, text: str) -> List[str]:
        return self._dedupe(
            [m.strip().title() for m in _STATE_RE.findall(text)]
        )

    def _extract_matches(self, pattern: re.Pattern, text: str) -> List[str]:
        results: List[str] = []
        for m in pattern.finditer(text):
            val = next((g.strip() for g in m.groups() if g), "")
            if val and len(val) > 3:
                # Trim to first sentence
                val = re.split(r"[.;]", val)[0].strip()
                results.append(val)
        return self._dedupe(results)[:10]

    def _extract_lifecycle_stage(self, text: str) -> str:
        m = _LIFECYCLE_RE.search(text)
        return m.group(0).strip().title() if m else ""

    def _extract_anchors(self, text: str) -> List[str]:
        anchors: List[str] = []
        for m in re.finditer(r"---\s*Slide\s+(\d+)\s*---", text):
            anchors.append(f"Slide {m.group(1)}")
        for m in re.finditer(r"^#{1,4}\s+(.+)$", text, re.MULTILINE):
            anchors.append(m.group(1).strip()[:80])
        return anchors[:10]

    def _detect_rail(self, text: str) -> str:
        rails = {
            "DebiCheck": r"\bdebicheck\b",
            "FedNow": r"\bfednow\b",
            "FedWire": r"\bfedwire\b",
            "ACH": r"\bach\b|\bnacha\b",
            "SEPA": r"\bsepa\b",
            "CHAPS": r"\bchaps\b",
            "SWIFT GPI": r"\bswift\s+gpi\b",
            "SWIFT": r"\bswift\b",
            "PayShap": r"\bpayshap\b",
            "RTGS": r"\brtgs\b",
            "ISO 20022": r"\bpacs\.\d{3}\b|\bpain\.\d{3}\b|\bcamt\.\d{3}\b",
        }
        for rail, pat in rails.items():
            if re.search(pat, text, re.IGNORECASE):
                return rail
        return ""

    def _primary_actor(self, actors: List[str]) -> str:
        if not actors:
            return "Customer"
        # Prefer the party initiating or experiencing the flow
        preferred = ["customer", "debtor", "payer", "originator", "merchant"]
        for p in preferred:
            for a in actors:
                if p in a.lower():
                    return a.title()
        return actors[0].title()

    def _infer_goal(self, flow_name: str, category: str) -> str:
        goals = {
            "mandate": f"manage the debit mandate lifecycle",
            "payment_execution": f"initiate and confirm a payment transaction",
            "clearing_settlement": f"clear and settle payment obligations",
            "exception": f"handle payment exceptions, returns, and disputes",
            "compliance": f"meet regulatory screening and compliance requirements",
            "supporting_rule": f"apply the governing rules for this flow",
        }
        goal = goals.get(category, "complete the payment flow")
        return f"{goal} as described in '{flow_name}'"

    def _infer_outcome(self, text: str) -> str:
        """Extract the expected outcome or result statement."""
        m = re.search(
            # Require a longer phrase (>30 chars) to avoid grabbing parentheticals
            # from compound nouns like 'consumer confirmation (mandate authentication)'
            r"(?:expected\s+result|outcome|result\s+in|confirmation\s*:\s*|success)\s+(.{30,200})",
            text, re.IGNORECASE,
        )
        if m:
            return re.split(r"[.\n]", m.group(1))[0].strip()
        return ""

    # ── State classification helpers ──────────────────────────────

    _POSITIVE_STATES = frozenset({
        "authorized", "authenticated", "completed", "accepted", "cleared",
        "settled", "active", "registered", "confirmed", "approved", "submitted",
    })
    _NEGATIVE_STATES = frozenset({
        "suspended", "cancelled", "rejected", "failed", "returned",
        "declined", "blocked", "expired", "disputed", "reversed", "refused",
    })

    def _classify_state(self, state: str) -> str:
        s = state.lower()
        if any(p in s for p in self._POSITIVE_STATES):
            return "positive"
        if any(n in s for n in self._NEGATIVE_STATES):
            return "negative"
        return "intermediate"

    # ── Generation seed builders ───────────────────────────────────

    def _build_uat_seeds(self, c: PaymentFlowChunk) -> List[str]:
        seeds: List[str] = []
        actor = c.business_actor or "User"

        # Primary happy-path story
        seeds.append(
            f"As a {actor}, I want to {c.business_goal} "
            f"so that {c.business_outcome or 'the transaction is completed successfully and is auditable'}."
        )

        # TT authentication type stories (DebiCheck-specific)
        tt_types = sorted(set(re.findall(r"\bTT[123]\b", c.full_flow_text)))
        for tt in tt_types:
            seeds.append(
                f"As a {actor}, I want to authenticate a mandate using {tt} "
                f"so that the mandate is authorised according to the {tt} timing and channel rules."
            )

        # Lifecycle visibility / audit trail story
        seeds.append(
            f"As a {actor}, I want to track the real-time status of my "
            f"{c.flow_name.lower()} so that I have full visibility over the transaction lifecycle."
        )

        # Exception-handling stories
        for exc in c.exceptions[:3]:
            seeds.append(
                f"As a {actor}, I want the system to handle '{exc}' gracefully "
                f"so that I receive a clear reason code and can take corrective action without data loss."
            )

        return seeds

    def _build_ac_seeds(self, c: PaymentFlowChunk) -> List[str]:
        seeds: List[str] = []
        actor = c.business_actor or "User"
        positive_states = [s for s in c.state_transitions if self._classify_state(s) == "positive"]
        negative_states = [s for s in c.state_transitions if self._classify_state(s) == "negative"]

        # ── Happy Path ──────────────────────────────────────────────
        for state in positive_states[:3]:
            seeds.append(
                f"[Happy Path] Given a valid {actor} request, "
                f"the system shall transition to '{state}' state and send confirmation."
            )
        for msg in c.input_messages[:3]:
            seeds.append(
                f"[Happy Path] The system shall correctly process {msg} messages "
                f"and return a successful acknowledgement within SLA."
            )
        for rule in c.business_rules[:3]:
            seeds.append(
                f"[Happy Path] Given the rule '{rule[:100]}', "
                f"the system shall enforce it and allow the transaction to proceed."
            )

        # ── Negative Scenarios ──────────────────────────────────────
        for exc in c.exceptions[:3]:
            seeds.append(
                f"[Negative] When '{exc}' occurs, the system must reject the request, "
                f"return the correct reason code, and update the transaction state."
            )
        for state in negative_states[:2]:
            seeds.append(
                f"[Negative] When error conditions are met, "
                f"the system shall transition to '{state}' state and notify all affected parties."
            )
        for rule in c.business_rules[:2]:
            seeds.append(
                f"[Negative] When the rule '{rule[:80]}' is violated, "
                f"the system shall reject the transaction with an appropriate error code."
            )

        # ── Boundary Cases ───────────────────────────────────────────
        seeds.append(
            f"[Boundary] The system shall accept {c.flow_name} requests at the exact "
            f"maximum and minimum allowed values for all mandatory fields."
        )
        seeds.append(
            f"[Boundary] The system shall reject {c.flow_name} requests that exceed "
            f"the maximum allowed field values."
        )
        if c.actors:
            seeds.append(
                f"[Boundary] The system shall reject operations where the "
                f"{c.actors[0].title()} role is not authorised for this action."
            )

        # ── Exception Cases ──────────────────────────────────────────
        seeds.append(
            f"[Exception] When a network timeout occurs during {c.flow_name}, "
            f"the system shall roll back to a consistent state and enable retry."
        )
        seeds.append(
            f"[Exception] When a duplicate request is submitted for {c.flow_name}, "
            f"the system shall detect and reject the duplicate with an idempotency error."
        )
        if c.upstream_dependencies:
            seeds.append(
                f"[Exception] When the upstream dependency '{c.upstream_dependencies[0][:60]}' "
                f"is unavailable, the system shall fail gracefully and queue for retry."
            )

        return seeds

    def _build_test_seeds(self, c: PaymentFlowChunk) -> List[str]:
        seeds: List[str] = []
        positive_states = [s for s in c.state_transitions if self._classify_state(s) == "positive"]
        negative_states = [s for s in c.state_transitions if self._classify_state(s) == "negative"]

        # Happy path
        seeds.append(
            f"TC-HP-01: {c.flow_name} — end-to-end happy path completes "
            f"without errors and all state transitions are confirmed."
        )
        for i, state in enumerate(positive_states[:3], 2):
            seeds.append(f"TC-HP-{i:02d}: Verify transition to '{state}' state under expected conditions.")
        for msg in c.input_messages[:3]:
            seeds.append(
                f"TC-MSG: Validate {msg} message structure, mandatory fields, "
                f"and acknowledgement SLA."
            )

        # Negative / exception
        for i, exc in enumerate(c.exceptions[:4], 1):
            seeds.append(
                f"TC-EX-{i:02d}: Trigger '{exc}' — verify state rollback, "
                f"correct reason code returned, and {c.business_actor or 'User'} notified."
            )
        for state in negative_states[:2]:
            seeds.append(
                f"TC-NEG: Force transition to '{state}' state — "
                f"verify notification and audit log entry."
            )
        for rule in c.business_rules[:3]:
            seeds.append(f"TC-RU: Violate rule '{rule[:60]}' — verify the system enforces the constraint.")

        # Boundary
        seeds.append(
            f"TC-BC-01: Submit {c.flow_name} with maximum allowed field values — system must accept."
        )
        seeds.append(
            f"TC-BC-02: Submit {c.flow_name} with minimum allowed field values — system must accept."
        )
        seeds.append(
            f"TC-BC-03: Submit {c.flow_name} with invalid/missing mandatory fields — system must reject."
        )

        # Dependencies
        for dep in c.upstream_dependencies[:2]:
            seeds.append(
                f"TC-DEP-UP: Confirm upstream '{dep[:60]}' is satisfied before "
                f"{c.flow_name} starts."
            )
        for dep in c.downstream_dependencies[:2]:
            seeds.append(
                f"TC-DEP-DN: Confirm downstream '{dep[:60]}' is triggered after "
                f"{c.flow_name} completes."
            )

        return seeds

    def _build_negative_seeds(self, c: PaymentFlowChunk) -> List[str]:
        seeds: List[str] = []
        for exc in c.exceptions[:5]:
            seeds.append(f"Test '{exc}' path — verify rejection, reason code, and state update.")
        for rule in c.business_rules[:3]:
            seeds.append(f"Violate rule '{rule[:80]}' — verify the system rejects the transaction.")
        return seeds

    @staticmethod
    def _dedupe(items: List[str]) -> List[str]:
        seen: set[str] = set()
        result: List[str] = []
        for item in items:
            key = item.lower()
            if key not in seen:
                seen.add(key)
                result.append(item)
        return result


# Helper regex for DebiCheck coverage tag
_SUBDOMAIN_TAG_RE = re.compile(r"\bdebicheck\b", re.IGNORECASE)


# ── Singleton factory ──────────────────────────────────────────────────────

_extractor: Optional[PaymentsFlowExtractor] = None


def get_payments_flow_extractor() -> PaymentsFlowExtractor:
    global _extractor
    if _extractor is None:
        _extractor = PaymentsFlowExtractor()
    return _extractor
