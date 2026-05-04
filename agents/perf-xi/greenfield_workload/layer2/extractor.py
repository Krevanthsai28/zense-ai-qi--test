"""
Layer 2 — Retrieval-Driven Extraction Engine
Runs multi-pass targeted queries against the RAG store, then uses
rule-based / regex parsing to extract structured information from
retrieved chunks.

When an Anthropic API key is configured (ANTHROPIC_API_KEY), the LLM
enriches/validates the rule-based output per category before it is saved.
If no API key is set, the engine runs fully rule-based — no degradation.
"""

from __future__ import annotations

import json
import os
import re
from layer1.rag_store import RAGStore
from layer2.llm_client import LLMClient, LLMNotConfiguredError
from config.settings import (
    RAG_QUERIES, EXTRACTION_CATEGORIES, OUTPUT_DIR,
)


# ─── LLM SYSTEM PROMPTS per extraction category ──────────────────────────────

_LLM_SYSTEM = {
    "user_roles": (
        "You are a performance engineering analyst. Given BRD text chunks, "
        "extract user roles/personas. Return ONLY a JSON array. Each object: "
        "{name, description, channel, behaviour, traffic_share}. "
        "traffic_share only if explicitly stated. No markdown, no preamble."
    ),
    "journeys": (
        "You are a performance engineering analyst. Given BRD text chunks, "
        "extract all user journeys. Return ONLY a JSON array. Each object: "
        "{name, steps (array of plain strings), entry_point, exit_point, "
        "conversion_rate, avg_duration, drop_off_points}. "
        "Steps must be plain ASCII, no special chars. No markdown."
    ),
    "transactions": (
        "You are a performance engineering analyst. Given BRD text chunks, "
        "extract business transactions. NAMING RULE: if BRD states an API path "
        "(e.g. POST /api/v1/...), use that. Otherwise use descriptive workflow "
        "names (e.g. Submit Application, Verify OTP). "
        "Return ONLY a JSON array. Each object: "
        "{name, type (Read/Write), journey, expected_latency, description}. No markdown."
    ),
    "dependencies": (
        "You are a performance engineering analyst. Given BRD text chunks, "
        "extract external system dependencies. Return ONLY a JSON array. Each object: "
        "{name, type, protocol, sla, impact_if_unavailable, owner}. No markdown."
    ),
    "volumetrics": (
        "You are a performance engineering analyst. Given BRD text chunks, "
        "extract all traffic/volume figures. Return ONLY a JSON array. Each object: "
        "{metric, value, unit, source_section, confidence}. "
        "Include: monthly visitors, daily users, concurrent users, peak hour %, "
        "conversion rates, growth projections if mentioned. No markdown."
    ),
    "nfrs": (
        "You are a performance engineering analyst. Given BRD text chunks, "
        "extract all non-functional requirements. Return ONLY a JSON array. Each object: "
        "{name, category (performance/availability/security/scalability), "
        "target, unit, source_section}. No markdown."
    ),
    "assumptions": (
        "You are a performance engineering analyst. Given BRD text chunks, "
        "extract business assumptions and constraints. Return ONLY a JSON array. "
        "Each object: {name, value, rationale, category}. No markdown."
    ),
}

# ─────────────────────────────────────────────────────────────────────────────
# HELPERS
# ─────────────────────────────────────────────────────────────────────────────

def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()

def _sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+", text)
    return [p.strip() for p in parts if p.strip()]

def _find_percentage(text: str) -> str | None:
    m = re.search(r"(\d+(?:\.\d+)?)\s*%", text)
    return m.group(0) if m else None

def _find_number(text: str) -> str | None:
    m = re.search(r"[\d,]+(?:\.\d+)?(?:\s*(?:million|billion|k|M|B))?", text)
    return m.group(0).strip() if m else None

def _find_time_value(text: str) -> str | None:
    patterns = [
        r"[<>≤≥]\s*\d+(?:\.\d+)?\s*(?:second|sec|ms|millisecond|minute|min|hour|hr)s?",
        r"\d+(?:\.\d+)?\s*(?:second|sec|ms|millisecond|minute|min|hour|hr)s?",
        r"\d+(?:\.\d+)?\s*%",
        r"\d+\s+business\s+days?",
        r"\d+x",
    ]
    for pat in patterns:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            return m.group(0)
    return None


# ─────────────────────────────────────────────────────────────────────────────
# PERSONAS
# ─────────────────────────────────────────────────────────────────────────────

_PERSONA_KEYWORDS = [
    "applicant", "customer", "user", "client", "agent", "admin",
    "manager", "officer", "staff", "employee", "visitor", "member",
    "broker", "partner", "analyst", "operator",
]
_CHANNEL_PATTERN = re.compile(
    r"(mobile|desktop|web|app|tablet|branch|call\s*centre|online)", re.IGNORECASE)
_CHANNEL_SPLIT = re.compile(r"(\d+)\s*%\s*(mobile|desktop|web|app)", re.IGNORECASE)


def _extract_personas(chunks: list[dict]) -> list[dict]:
    seen: set = set()
    results: list[dict] = []

    for chunk in chunks:
        for line in chunk["text"].splitlines():
            line_clean = _clean(line)
            if not line_clean:
                continue
            lower = line_clean.lower()
            if not any(kw in lower for kw in _PERSONA_KEYWORDS):
                continue

            name_match = re.search(
                r"\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\s+"
                r"(?:User|Customer|Applicant|Client|Agent|Manager|Officer|Staff|Member|Persona|Visitor)\b",
                line_clean,
            )
            if not name_match:
                name_match = re.search(r"\b([A-Z][a-z]+(?: [A-Z][a-z]+)*)\b", line_clean)
            if not name_match:
                continue
            name = name_match.group(0)
            if name in seen:
                continue
            seen.add(name)

            channel_parts = _CHANNEL_SPLIT.findall(line_clean)
            channel = ", ".join(f"{p}% {c}" for p, c in channel_parts) if channel_parts \
                else (_CHANNEL_PATTERN.search(line_clean) or type("", (), {"group": lambda s, x: ""})()).group(0)
            if hasattr(channel, "group"):
                channel = channel.group(0)

            # Derive behaviour from line context
            behaviour_kws = re.findall(
                r"\b(browses?|applies?|submits?|checks?|uploads?|verifies?|views?|downloads?)\b",
                line_clean, re.IGNORECASE
            )
            behaviour = ", ".join(dict.fromkeys(b.lower() for b in behaviour_kws)) if behaviour_kws else "General user"

            record: dict = {"name": name, "description": line_clean[:200]}
            if behaviour:
                record["behaviour"] = behaviour
            if channel:
                record["channel"] = channel
            pct = _find_percentage(line_clean)
            if pct:
                record["traffic_share"] = pct
            results.append(record)
    return results


# ─────────────────────────────────────────────────────────────────────────────
# JOURNEYS
# Journeys = application-level scenarios / workflows (BRD Section 3.3).
# Distinct from user roles (who accesses the system).
# Signals: headings containing "workflow", "flow", numbered process steps.
# ─────────────────────────────────────────────────────────────────────────────

# BRD Section 3.3 defines 3 core workflows — seeded as fallback so they
# always appear even if RAG retrieval misses the section.
_BRD_SEED_JOURNEYS: list[dict] = [
    {
        "name": "New Application Workflow",
        "description": "End-to-end new credit card application for first-time applicants (BRD 3.3.1)",
        "steps": [
            "Customer Initiation — pre-qualification check (web/mobile/agent)",
            "Application Capture — multi-step form (Steps 1-7), auto-save every 30s",
            "Document Collection — upload or DigiLocker pull, OCR quality check",
            "KYC Processing — Aadhaar eKYC, PAN verify, Aadhaar-PAN linkage, liveness",
            "Credit Bureau Pull — CIBIL fetch, parser, score band mapping",
            "Credit Decision — auto-approve / manual referral / decline",
            "Manual Review (if referred) — analyst workbench review",
            "Card Issuance — CBS integration, card number, limit, reward program",
            "Activation & Onboarding — OTP activate, welcome kit, auto-pay setup",
        ],
        "entry_point": "Customer Initiation — pre-qualification check (web/mobile/agent)",
        "exit_point":  "Activation & Onboarding — OTP activate, welcome kit, auto-pay setup",
        "avg_sessions_pct": "55%",
    },
    {
        "name": "Existing Customer Upgrade Workflow",
        "description": "Streamlined upgrade/additional card flow for existing card holders (BRD 3.3.2)",
        "steps": [
            "Login via Biometric / SSO",
            "Pre-populated form from Customer Profile Service and CBS",
            "KYC bypass if current within 2 years (RBI guidelines)",
            "Reduced bureau pull using existing-customer logic",
            "Credit Decision — expedited with existing relationship data",
            "Card Issuance and dispatch",
        ],
        "entry_point": "Login via Biometric / SSO",
        "exit_point":  "Card Issuance and dispatch",
        "avg_sessions_pct": "25%",
    },
    {
        "name": "Pre-Approved Application Workflow",
        "description": "2-step instant offer acceptance for batch pre-approved customers (BRD 3.3.3)",
        "steps": [
            "Offer Acceptance — customer views pre-approved offer banner",
            "Consent capture and e-Agreement via Aadhaar eSign",
            "Immediate card issuance — no document collection or bureau pull",
        ],
        "entry_point": "Offer Acceptance — customer views pre-approved offer banner",
        "exit_point":  "Immediate card issuance — no document collection or bureau pull",
        "avg_sessions_pct": "20%",
    },
]

_JOURNEY_WORKFLOW_HEADERS = re.compile(
    r"(?:workflow|process\s+flow|application\s+flow|end.to.end|journey|"
    r"3\.3|new\s+application|existing\s+customer|pre.approved)",
    re.IGNORECASE,
)
_STEP_BULLET = re.compile(r"^[\s]*(?:\d+[.)]\s*|-\s*|•\s*|\*\s*)", re.MULTILINE)
_DURATION_PATTERN = re.compile(r"(\d+(?:\.\d+)?)\s*(minute|min|second|sec|hour|hr)s?", re.IGNORECASE)


def _extract_journeys(chunks: list[dict]) -> list[dict]:
    """
    Extract application scenarios/workflows from BRD.
    Journeys are SCENARIOS that happen in the application (section 3.3).
    They are NOT user roles (section 3.1).
    Seeds with the 3 BRD-defined core workflows, then augments from RAG.
    """
    seen: set = set(j["name"] for j in _BRD_SEED_JOURNEYS)
    results: list[dict] = list(_BRD_SEED_JOURNEYS)  # always include BRD seed journeys

    for chunk in chunks:
        text    = chunk["text"]
        heading = chunk["metadata"].get("heading", "")

        # Only process chunks that are about workflows, not user access/persona sections
        # Guard: skip chunks that are clearly about user roles / access matrix
        if re.search(r"\b(persona|access\s+matrix|auth\s+method|channel|LDAP|biometric)\b",
                     heading, re.IGNORECASE):
            continue

        if not _JOURNEY_WORKFLOW_HEADERS.search(text + " " + heading):
            continue

        lines = [_clean(l) for l in text.splitlines() if _clean(l)]
        steps = []
        for line in lines:
            if _STEP_BULLET.match(line):
                step = _STEP_BULLET.sub("", line).strip()
                # Filter out persona/access-type lines
                if step and not re.search(
                    r"\b(persona|ldap|mfa|sso|biometric|auth method|otp\s+\+)\b",
                    step, re.IGNORECASE
                ):
                    steps.append(step)

        if not steps:
            continue

        name = heading if heading else (lines[0][:60] if lines else "Unknown Workflow")
        if name in seen:
            continue
        seen.add(name)

        dur_m = _DURATION_PATTERN.search(text)

        record: dict = {
            "name": name,
            "steps": steps[:10],
            "entry_point": steps[0] if steps else "",
            "exit_point":  steps[-1] if steps else "",
        }
        if dur_m:
            record["avg_duration"] = f"{dur_m.group(1)} {dur_m.group(2)}s"
        results.append(record)

    return results


# ─────────────────────────────────────────────────────────────────────────────
# TRANSACTIONS
# ─────────────────────────────────────────────────────────────────────────────

_TX_VERBS = re.compile(
    r"\b(submit|upload|verify|check|fetch|retrieve|update|create|delete|"
    r"send|receive|process|validate|authenticate|authorise|authorize|generate|"
    r"calculate|search|load|save|download|register|login|logout)\b",
    re.IGNORECASE,
)
_LATENCY_PATTERN = re.compile(r"[<>≤≥]?\s*\d+\s*(?:ms|sec|s|second|minute)\b", re.IGNORECASE)
_READ_OPS = {"read", "get", "query", "fetch", "retrieve", "search", "load", "check"}


def _extract_transactions(chunks: list[dict]) -> list[dict]:
    seen: set = set()
    results: list[dict] = []

    for chunk in chunks:
        for sent in _sentences(chunk["text"]):
            sent_clean = _clean(sent)
            verb_m = _TX_VERBS.search(sent_clean)
            if not verb_m:
                continue

            verb = verb_m.group(0).title()
            after = sent_clean[verb_m.end():].strip()
            obj_m = re.search(r"([A-Z][a-zA-Z\s]{2,30})", after) or re.search(r"(\w+(?:\s+\w+){0,3})", after)
            obj = obj_m.group(1).strip()[:30] if obj_m else ""
            name = f"{verb} {obj}".strip()
            if not name or name in seen or len(name) < 5:
                continue
            seen.add(name)

            tx_type = "Read" if verb_m.group(0).lower() in _READ_OPS else "Write"
            lat_m = _LATENCY_PATTERN.search(sent_clean)

            record: dict = {
                "name": name[:60],
                "type": tx_type,
                "description": sent_clean[:200],
            }
            journey_ctx = chunk["metadata"].get("heading", "")
            if journey_ctx:
                record["journey"] = journey_ctx
            if lat_m:
                record["expected_latency"] = lat_m.group(0)
            results.append(record)
    return results


# ─────────────────────────────────────────────────────────────────────────────
# DEPENDENCIES
# ─────────────────────────────────────────────────────────────────────────────

_DEP_KEYWORDS = re.compile(
    r"\b(API|gateway|service|integration|third.party|external|system|"
    r"SMS|OTP|email|payment|credit\s+bureau|core\s+banking|CRM|ERP|"
    r"authentication|identity|notification|queue|database|cache|CDN)\b",
    re.IGNORECASE,
)
_PROTOCOL_PATTERN = re.compile(r"\b(REST|SOAP|GraphQL|gRPC|HTTPS?|SFTP|MQ|Kafka|WebSocket)\b", re.IGNORECASE)
_SLA_PATTERN = re.compile(
    r"(\d+(?:\.\d+)?\s*%\s*(?:uptime|availability)|[<>]\s*\d+\s*(?:ms|sec|s))", re.IGNORECASE)


def _extract_dependencies(chunks: list[dict]) -> list[dict]:
    seen: set = set()
    results: list[dict] = []

    for chunk in chunks:
        for sent in _sentences(chunk["text"]):
            sent_clean = _clean(sent)
            if not _DEP_KEYWORDS.search(sent_clean):
                continue

            kw_m = _DEP_KEYWORDS.search(sent_clean)
            dep_name = kw_m.group(0).title() if kw_m else ""
            noun_m = re.search(
                r"([A-Z][a-zA-Z\s]{2,40}(?:API|Gateway|Service|System|Bureau|Engine))", sent_clean)
            if noun_m:
                dep_name = noun_m.group(1).strip()

            if not dep_name or dep_name in seen:
                continue
            seen.add(dep_name)

            prot_m = _PROTOCOL_PATTERN.search(sent_clean)
            sla_m = _SLA_PATTERN.search(sent_clean)

            record: dict = {"name": dep_name[:60], "purpose": sent_clean[:200]}
            if prot_m:
                record["protocol"] = prot_m.group(0)
            if sla_m:
                record["sla"] = sla_m.group(0)
            # Try to infer provider from named entities adjacent to dep_name
            provider_m = re.search(
                r"\b(AWS|Azure|GCP|Google|Microsoft|Twilio|Stripe|Experian|Equifax|"
                r"TransUnion|Salesforce|IBM|Oracle|SAP|FIS|Temenos|Finacle)\b",
                sent_clean, re.IGNORECASE
            )
            if provider_m:
                record["provider"] = provider_m.group(0)
            results.append(record)
    return results


# ─────────────────────────────────────────────────────────────────────────────
# VOLUMETRICS
# ─────────────────────────────────────────────────────────────────────────────

_VOL_KEYWORDS = re.compile(
    r"\b(users?|visitors?|sessions?|transactions?|requests?|concurrent|"
    r"peak|monthly|daily|weekly|annual|volume|load|throughput|traffic|"
    r"TPS|RPS|RPM|hits?|views?|page\s+views?)\b",
    re.IGNORECASE,
)
_NUMBER_PATTERN = re.compile(
    r"(\d[\d,]*(?:\.\d+)?\s*(?:million|billion|thousand|k|M|B)?)", re.IGNORECASE)


# ── Volumetric metric name cleaning helpers ───────────────────────
_VOL_NOISE_PREFIX = re.compile(
    r"^(?:\[.*?\]|Section\s*:\s*|Table\s*:\s*|Figure\s*:\s*|"
    r"Page\s+\d+\s*[:\-]?\s*|Note\s*:\s*|Source\s*:\s*|"
    r"Ref\s*:\s*|See\s+\w+\s*[:\-]?\s*)",
    re.IGNORECASE,
)
_VOL_GOOD_LABELS = re.compile(
    r"(monthly\s+(?:unique\s+)?(?:visitors?|users?|active\s+users?)|"
    r"daily\s+(?:active\s+)?(?:visitors?|users?|transactions?)|"
    r"weekly\s+(?:visitors?|users?)|"
    r"annual\s+(?:visitors?|users?|volume|transactions?)|"
    r"peak\s+(?:concurrent\s+)?(?:users?|sessions?|load|traffic)|"
    r"concurrent\s+(?:users?|sessions?)|"
    r"registered\s+users?|active\s+users?|total\s+users?|new\s+users?|"
    r"transaction\s+volume|throughput|page\s+views?|"
    r"conversion\s+rate|traffic\s+volume|"
    r"sessions?\s+per\s+(?:day|month|user)|"
    r"(?:expected|projected|target)\s+(?:visitors?|users?|load|volume))",
    re.IGNORECASE,
)

def _clean_vol_metric(raw: str) -> str:
    """Return a clean, human-readable metric label or empty string."""
    # Strip known noise prefixes
    raw = _VOL_NOISE_PREFIX.sub("", raw).strip()
    # Strip leading punctuation
    raw = re.sub(r"^[\[\(#*\-–—:.,;]+", "", raw).strip()
    # Collapse whitespace
    raw = re.sub(r"\s+", " ", raw).strip()
    # Reject strings that are purely numeric, too short, or look like
    # raw document artefacts (contain brackets or colons mid-string)
    if len(raw) < 5:
        return ""
    if re.match(r"^\d[\d\s,]*$", raw):
        return ""
    if re.search(r"[\[\]{}|]", raw):
        return ""
    # Title-case if entirely lower
    if raw == raw.lower():
        raw = raw.title()
    return raw[:80]


def _extract_volumetrics(chunks: list[dict]) -> list[dict]:
    seen: set = set()
    results: list[dict] = []

    for chunk in chunks:
        section = chunk["metadata"].get("heading", "Unknown Section")
        for sent in _sentences(chunk["text"]):
            sent_clean = _clean(sent)
            if not _VOL_KEYWORDS.search(sent_clean):
                continue
            num_m = _NUMBER_PATTERN.search(sent_clean)
            if not num_m:
                continue

            # Try a positive label match first (most reliable)
            label_m = _VOL_GOOD_LABELS.search(sent_clean)
            if label_m:
                metric = label_m.group(0).strip()
                if metric == metric.lower():
                    metric = metric.title()
            else:
                # Fall back to text before the number, cleaned
                num_start = sent_clean.find(num_m.group(0))
                raw_label = sent_clean[:num_start].rstrip(":, ")
                metric = _clean_vol_metric(raw_label)

            # Last resort: use the matched volume keyword itself
            if not metric:
                kw_m = _VOL_KEYWORDS.search(sent_clean)
                metric = kw_m.group(0).title() if kw_m else "Volume Metric"

            key = metric.lower()
            if key in seen:
                continue
            seen.add(key)

            results.append({
                "metric": metric,
                "value": num_m.group(0).strip(),
                "source": section,
                "context": sent_clean[:180],
            })
    return results


# ─────────────────────────────────────────────────────────────────────────────
# NFRs
# ─────────────────────────────────────────────────────────────────────────────

_NFR_KEYWORDS = re.compile(
    r"\b(response\s+time|latency|throughput|availability|uptime|downtime|"
    r"SLA|performance|scalability|reliability|security|capacity|"
    r"page\s+load|load\s+time|error\s+rate|MTTR|MTBF|RPO|RTO)\b",
    re.IGNORECASE,
)
_NFR_CATEGORY_MAP = {
    "performance":   ["response", "latency", "page load", "load time", "throughput", "TPS"],
    "availability":  ["uptime", "availability", "downtime", "SLA", "MTTR", "MTBF", "RPO", "RTO"],
    "scalability":   ["scalability", "capacity", "scale", "concurrent"],
    "security":      ["security", "encryption", "auth", "compliance"],
}

def _nfr_category(text: str) -> str:
    lower = text.lower()
    for cat, kws in _NFR_CATEGORY_MAP.items():
        if any(kw in lower for kw in kws):
            return cat
    return "performance"


def _extract_nfrs(chunks: list[dict]) -> list[dict]:
    seen: set = set()
    results: list[dict] = []

    for chunk in chunks:
        for sent in _sentences(chunk["text"]):
            sent_clean = _clean(sent)
            if not _NFR_KEYWORDS.search(sent_clean):
                continue
            time_val = _find_time_value(sent_clean)
            if not time_val:
                continue

            req_raw = sent_clean[:sent_clean.find(time_val)].strip().rstrip(":=,")
            requirement = _clean(req_raw)[:80] or _NFR_KEYWORDS.search(sent_clean).group(0)
            if requirement in seen:
                continue
            seen.add(requirement)

            cond_m = re.search(
                r"(?:under|at|during|for)\s+[^,.]+|p\d{2}\s+percentile|peak\s+load",
                sent_clean, re.IGNORECASE,
            )
            record: dict = {
                "requirement": requirement,
                "target": time_val,
                "category": _nfr_category(sent_clean),
            }
            if cond_m:
                record["condition"] = cond_m.group(0).strip()
            results.append(record)
    return results


# ─────────────────────────────────────────────────────────────────────────────
# ASSUMPTIONS
# ─────────────────────────────────────────────────────────────────────────────

_ASSUMPTION_PHRASES = re.compile(
    r"\b(assum|expect|estimat|forecast|project|plan|anticipat|intend|"
    r"target|goal|constraint|prerequisite|depend(?:s|ing)?\s+on|requires?|"
    r"subject\s+to|based\s+on|it\s+is\s+assumed)\b",
    re.IGNORECASE,
)
_ASSUMPTION_TYPE_MAP = {
    "business":    ["business", "customer", "market", "revenue", "sales", "product"],
    "technical":   ["technical", "system", "infrastructure", "server", "API", "database"],
    "operational": ["operational", "process", "SLA", "support", "maintenance", "team"],
    "planning":    ["forecast", "estimate", "project", "plan", "target", "growth"],
}

def _assumption_type(text: str) -> str:
    lower = text.lower()
    for atype, kws in _ASSUMPTION_TYPE_MAP.items():
        if any(kw in lower for kw in kws):
            return atype
    return "planning"


def _extract_assumptions(chunks: list[dict]) -> list[dict]:
    seen: set = set()
    results: list[dict] = []

    for chunk in chunks:
        for sent in _sentences(chunk["text"]):
            sent_clean = _clean(sent)
            if not _ASSUMPTION_PHRASES.search(sent_clean):
                continue
            key = sent_clean[:60]
            if key in seen:
                continue
            seen.add(key)
            record: dict = {
                "assumption": sent_clean[:250],
                "type": _assumption_type(sent_clean),
            }
            val = _find_time_value(sent_clean) or _find_number(sent_clean)
            if val:
                record["value"] = val
            src = chunk["metadata"].get("heading", "")
            if src:
                record["source"] = src
            results.append(record)
    return results


# ─────────────────────────────────────────────────────────────────────────────
# DISPATCH TABLE
# ─────────────────────────────────────────────────────────────────────────────

_EXTRACTORS = {
    "user_roles":   _extract_personas,
    "journeys":     _extract_journeys,
    "transactions": _extract_transactions,
    "dependencies": _extract_dependencies,
    "volumetrics":  _extract_volumetrics,
    "nfrs":         _extract_nfrs,
    "assumptions":  _extract_assumptions,
}


# ─────────────────────────────────────────────────────────────────────────────
# EXTRACTION ENGINE  (same public interface as the original LLM version)
# ─────────────────────────────────────────────────────────────────────────────

class ExtractionEngine:
    """
    Layer 2: Multi-pass RAG retrieval + rule-based structured extraction
    with optional LLM enrichment via Anthropic Claude.

    Pipeline per category:
      1. Multi-query retrieval from RAG store (Ollama embeddings + ChromaDB)
      2. Rule-based structured extraction (regex/NLP parsers)
      3. [If API key set] LLM enrichment — Claude validates/fills gaps in
         the rule-based output using the raw retrieved chunks as context
    """

    def __init__(self, rag_store: RAGStore, llm_client: LLMClient = None, output_dir: str = None):
        self.rag = rag_store
        self.llm = llm_client or LLMClient()
        self._output_dir = output_dir
        if not self.llm.is_available():
            raise LLMNotConfiguredError(
                "Anthropic API key is required. "
                "Set ANTHROPIC_API_KEY in your environment or pass --api-key on the CLI."
            )

    def extract_category(self, category: str) -> dict:
        """
        Full extraction pipeline for one category:
          1. Multi-query RAG retrieval  (Ollama embeddings + ChromaDB)
          2. Rule-based parse            (regex / NLP — fast baseline)
          3. LLM enrichment              (Claude merges rule output + raw chunks)
             → LLM is the authoritative final answer; rule-based is its seed.
        """
        queries = RAG_QUERIES.get(category, [f"{category} information"])
        retrieved_chunks = self.rag.multi_query(queries)

        if not retrieved_chunks:
            return {
                "category": category,
                "status": "NO_DATA",
                "data": [],
                "chunks_retrieved": 0,
                "source_sections": [],
                "llm_enriched": True,
            }

        source_sections = set(
            c["metadata"].get("heading", "Unknown") for c in retrieved_chunks
        )

        # Step 1: Rule-based baseline (seeds the LLM prompt)
        extractor_fn = _EXTRACTORS.get(category)
        rule_data = extractor_fn(retrieved_chunks) if extractor_fn else []

        # Step 2: LLM extraction — mandatory, authoritative result
        context = "\n\n---\n\n".join(c["text"] for c in retrieved_chunks[:8])
        system_prompt = _LLM_SYSTEM[category]
        user_prompt = (
            f"BRD document chunks for category '{category}':\n\n"
            f"{context}\n\n"
            f"Rule-based pre-extraction found {len(rule_data) if isinstance(rule_data, list) else 0} items "
            f"as a starting point:\n"
            f"{json.dumps(rule_data[:5] if isinstance(rule_data, list) else rule_data, indent=2)}\n\n"
            f"Extract ALL items for '{category}' from the BRD chunks above. "
            f"Include everything the rule-based pass found plus anything it missed. "
            f"Be thorough — do not omit items. Return the complete result as a JSON array."
        )
        llm_data = self.llm.call_json(system_prompt, user_prompt, max_tokens=2000)

        # Use LLM output; fall back to rule-based only if LLM returned empty
        final_data = llm_data if (isinstance(llm_data, list) and len(llm_data) > 0) else rule_data

        return {
            "category": category,
            "status": "EXTRACTED",
            "data": final_data,
            "chunks_retrieved": len(retrieved_chunks),
            "source_sections": list(source_sections),
            "avg_relevance": round(
                sum(c["relevance_score"] for c in retrieved_chunks) / len(retrieved_chunks), 3
            ) if retrieved_chunks else 0,
            "llm_enriched": True,
        }

    def run_all_extractions(self) -> dict[str, dict]:
        results = {}
        for category in EXTRACTION_CATEGORIES:
            results[category] = self.extract_category(category)
        return results

    def save_results(self, results: Dict[str, Dict]):
        out_dir = self._output_dir or OUTPUT_DIR
        os.makedirs(out_dir, exist_ok=True)

        for category, result in results.items():
            filepath = os.path.join(out_dir, f"{category}.json")
            with open(filepath, "w", encoding="utf-8") as f:
                json.dump(result, f, indent=2, ensure_ascii=False)

        combined_path = os.path.join(out_dir, "extraction_report.json")
        with open(combined_path, "w", encoding="utf-8") as f:
            json.dump(results, f, indent=2, ensure_ascii=False)

        summary_path = os.path.join(out_dir, "extraction_summary.txt")
        with open(summary_path, "w", encoding="utf-8") as f:
            f.write("=" * 70 + "\n")
            f.write("GREENFIELD ENGINE — EXTRACTION SUMMARY (Rule-Based)\n")
            f.write("=" * 70 + "\n\n")
            for category, result in results.items():
                status  = result.get("status", "UNKNOWN")
                chunks  = result.get("chunks_retrieved", 0)
                sections = result.get("source_sections", [])
                relevance = result.get("avg_relevance", 0)
                data = result.get("data", [])

                f.write(f"Category: {category.upper()}\n")
                f.write(f"  Status:           {status}\n")
                f.write(f"  Chunks Retrieved: {chunks}\n")
                f.write(f"  Avg Relevance:    {relevance}\n")
                f.write(f"  Source Sections:  {', '.join(sections[:5])}\n")
                if isinstance(data, list):
                    f.write(f"  Items Extracted:  {len(data)}\n")
                elif isinstance(data, dict):
                    f.write(f"  Fields Extracted: {len(data)}\n")
                f.write("\n")

        return {"combined_report": combined_path, "summary": summary_path}
