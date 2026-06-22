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

Extraction strategy (pure heuristic — no LLM required):
  1. Split the raw text into candidate "flow sections" using known
     structural anchors (headings, numbered flows, phase markers).
  2. For each candidate section, classify it into a flow category.
  3. Extract all required fields from the section text.
  4. Emit one PaymentFlowChunk per section.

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
    r"(?m)^[-•*]\s*(.{10,200})$"
    r"|(?:rule|policy|must|shall|should|required|mandatory)[:\s]+(.{10,200})",
    re.IGNORECASE,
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
        """Build the text block stored as KnowledgeItem.content."""
        parts = [self.full_flow_text]
        if self.business_rules:
            parts.append("\n## Business Rules\n" + "\n".join(f"- {r}" for r in self.business_rules))
        if self.state_transitions:
            parts.append("\n## State Transitions\n" + "\n".join(f"- {s}" for s in self.state_transitions))
        if self.exceptions:
            parts.append("\n## Exceptions\n" + "\n".join(f"- {e}" for e in self.exceptions))
        if self.acceptance_criteria_seeds:
            parts.append(
                "\n## Acceptance Criteria Seeds\n"
                + "\n".join(f"- {a}" for a in self.acceptance_criteria_seeds)
            )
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
        chunks: List[PaymentFlowChunk] = []

        for raw_section in sections:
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
        """Split document into candidate flow sections."""
        parts = _SECTION_RE.split(text)
        return [p for p in parts if p.strip()]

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

    # Patterns to exclude from business rules (noise)
    _RULE_NOISE_RE = re.compile(
        r"(?:^Title:|^Content:|^Notes:|^---\s*Slide|^ISO20022|^SWIFT Standards"
        r"|^US Clearing|^UK Clearing|^South Africa|^ROA"
        r"|start again\.?$|^-+$)",
        re.IGNORECASE,
    )

    def _extract_rules(self, text: str) -> List[str]:
        rules: List[str] = []
        for m in _RULE_RE.finditer(text):
            rule = (m.group(1) or m.group(2) or "").strip()
            # Filter: must be substantive (>15 chars) and not noise
            if rule and len(rule) > 15 and not self._RULE_NOISE_RE.search(rule):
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
        # Prefer customer-facing actors
        preferred = ["customer", "merchant", "originator", "debtor", "payer"]
        for a in actors:
            if any(p in a.lower() for p in preferred):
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
            r"(?:expected\s+result|outcome|result|confirmation|success)[:\s]+(.{10,200})",
            text, re.IGNORECASE,
        )
        if m:
            return re.split(r"[.\n]", m.group(1))[0].strip()
        return ""

    # ── Generation seed builders ───────────────────────────────────

    def _build_uat_seeds(self, c: PaymentFlowChunk) -> List[str]:
        seeds: List[str] = []
        actor = c.business_actor or "User"
        # Happy-path seed
        seeds.append(
            f"As a {actor}, I want to {c.business_goal} "
            f"so that {c.business_outcome or 'the transaction is completed successfully'}."
        )
        # One UAT seed per significant exception
        for exc in c.exceptions[:3]:
            seeds.append(
                f"As a {actor}, I want the system to handle '{exc}' gracefully "
                f"so that I receive a clear reason and can take corrective action."
            )
        return seeds

    def _build_ac_seeds(self, c: PaymentFlowChunk) -> List[str]:
        seeds: List[str] = []
        # State-based AC
        for state in c.state_transitions[:6]:
            seeds.append(f"The transaction must reach '{state}' state when the expected conditions are met.")
        # Rule-based AC
        for rule in c.business_rules[:5]:
            seeds.append(f"Given the rule '{rule[:100]}', the system shall enforce it.")
        # Message-based AC
        for msg in c.input_messages[:4]:
            seeds.append(f"The system must correctly process {msg} messages for this flow.")
        # Exception AC
        for exc in c.exceptions[:3]:
            seeds.append(f"When a '{exc}' occurs, the system must return the correct reason code and update state.")
        return seeds

    def _build_test_seeds(self, c: PaymentFlowChunk) -> List[str]:
        seeds: List[str] = []
        seeds.append(f"Happy path: {c.flow_name} completes end-to-end without errors.")
        for state in c.state_transitions[:4]:
            seeds.append(f"Verify state transition to '{state}'.")
        for msg in c.input_messages[:3]:
            seeds.append(f"Validate {msg} message structure and mandatory fields.")
        for dep in c.upstream_dependencies[:2]:
            seeds.append(f"Verify upstream dependency: '{dep[:80]}' is satisfied before flow starts.")
        for dep in c.downstream_dependencies[:2]:
            seeds.append(f"Verify downstream outcome: '{dep[:80]}' is triggered after flow completes.")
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
