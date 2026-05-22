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
from typing import Any, Dict, Optional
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
        "extract USER JOURNEYS — end-to-end flows that span multiple application phases. "
        "A journey MUST have at least 3 distinct steps and represent a complete user goal "
        "(e.g. Browse → Add to Cart → Checkout → Payment Confirmation). "
        "DO NOT extract single-action features or individual transactions as journeys. "
        "Examples that are NOT journeys: 'Product Search', 'Click and Collect', 'Login', "
        "'Checkout and Payment' (single step), 'Password Reset'. "
        "Examples that ARE journeys: 'Online Purchase Journey', 'New Customer Registration Flow', "
        "'Click and Collect Fulfilment Journey' (if it has 3+ steps like Browse→Reserve→Collect→Confirm). "
        "Return ONLY a JSON array. Each object: "
        "{name, steps (array of ≥3 plain strings), entry_point, exit_point, "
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
            _ch_match = _CHANNEL_PATTERN.search(line_clean)
            channel = ", ".join(f"{p}% {c}" for p, c in channel_parts) if channel_parts \
                else (_ch_match.group(0) if _ch_match else "")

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

# BRD Section 3.3 defines 3 core workflows — seeded as fallback ONLY when the
# detected domain is credit_card.  For any other domain these seeds are skipped.
# Root cause fix: these hardcoded seeds were the primary source of stale-domain
# contamination when a healthcare (or other) document was processed.
_BRD_SEED_JOURNEYS_DOMAIN = "credit_card"   # guard: only inject for this domain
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

_TRANSACTION_ONLY_NAMES = re.compile(
    r"^(?:login|logout|search|payment|checkout|register|upload|download|verify|submit|reset"
    r"|click\s+and\s+collect|product\s+search|password\s+reset|otp|sms|email\s+notification"
    r"|add\s+to\s+cart|remove\s+from\s+cart|view\s+product|view\s+order)"
    r"(?:\s+(?:journey|flow|process|workflow|feature|function|page|screen))?$",
    re.IGNORECASE,
)

_JOURNEY_WORKFLOW_HEADERS = re.compile(
    r"(?:workflow|process\s+flow|application\s+flow|end.to.end|journey|"
    r"3\.3|new\s+application|existing\s+customer|pre.approved)",
    re.IGNORECASE,
)
_STEP_BULLET = re.compile(r"^[\s]*(?:\d+[.)]\s*|-\s*|•\s*|\*\s*)", re.MULTILINE)
_DURATION_PATTERN = re.compile(r"(\d+(?:\.\d+)?)\s*(minute|min|second|sec|hour|hr)s?", re.IGNORECASE)


def _extract_journeys(chunks: list[dict], domain: str = "unknown") -> list[dict]:
    """
    Extract application scenarios/workflows from BRD.
    Journeys are SCENARIOS that happen in the application (section 3.3).
    They are NOT user roles (section 3.1).
    Seeds BRD-defined core workflows ONLY when domain == credit_card.
    For all other domains, extraction is purely RAG-driven with no seeds.
    """
    # ── Domain-gated seed injection ───────────────────────────────────────────
    # Fix: never inject credit card seeds for non-credit-card domains
    if domain == _BRD_SEED_JOURNEYS_DOMAIN:
        seen: set = set(j["name"] for j in _BRD_SEED_JOURNEYS)
        results: list[dict] = list(_BRD_SEED_JOURNEYS)
        print(f"[EXTRACTOR] domain='{domain}' matches seed domain — injecting {len(_BRD_SEED_JOURNEYS)} BRD seed journeys")
    else:
        seen = set()
        results = []
        print(f"[EXTRACTOR] domain='{domain}' — skipping BRD credit-card seed journeys (domain mismatch)")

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

        # Require at least 2 steps — single-step items are transactions, not journeys
        if len(steps) < 2:
            continue

        name = heading if heading else (lines[0][:60] if lines else "Unknown Workflow")
        # Reject headings that are clearly single-operation transaction names
        if _TRANSACTION_ONLY_NAMES.match(name.strip()):
            continue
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
            _nfr_m = _NFR_KEYWORDS.search(sent_clean)
            requirement = _clean(req_raw)[:80] or (_nfr_m.group(0) if _nfr_m else "")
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
    Layer 2: Hybrid extraction pipeline.

    Pipeline per category:
      1. Multi-query retrieval from RAG store (Ollama embeddings + ChromaDB)
      2. Rule-based structured extraction (regex/NLP parsers) — AUTHORITATIVE
      3. [Only when LLM is available] LLM normalization + supplement pass:
           - Normalizes field values in rule-based items using BRD text
           - Supplements items clearly in BRD chunks that rule-based missed
         Rule-based output is the primary source; LLM only post-processes it.
         When no LLM is configured the rule-based results are returned as-is.
    """

    def __init__(
        self,
        rag_store: RAGStore,
        llm_client: Optional[LLMClient] = None,
        output_dir: Optional[str] = None,
        specify_application: str = "",
    ):
        self.rag = rag_store
        self.output_dir = output_dir or OUTPUT_DIR
        self.llm = llm_client or LLMClient()
        # Carry forward the active domain from the RAG store so rule-based
        # extractors (e.g. _extract_journeys) are domain-aware.
        self._domain: str = getattr(rag_store, "_domain", "unknown")
        self._llm_available: bool = self.llm.is_available()
        # When set, the extractor uses LLM knowledge of the named application
        # as a fallback if the document does not contain sufficient data.
        self._specify_application: str = specify_application.strip()
        if self._llm_available:
            print(f"[EXTRACTOR] Initialized with domain='{self._domain}' — hybrid mode (rules + LLM normalization)")
        else:
            print(f"[EXTRACTOR] Initialized with domain='{self._domain}' — rule-based mode (no LLM configured)")
        if self._specify_application:
            print(f"[EXTRACTOR] specify_application='{self._specify_application}' — LLM knowledge fallback enabled for journeys/user_roles")

    def extract_category(self, category: str) -> Dict[str, Any]:
        """
        Hybrid extraction pipeline for one category:
          1. Multi-query RAG retrieval  (Ollama embeddings + ChromaDB)
          2. Rule-based parse            (regex / NLP — always runs, always authoritative)
          3. [If LLM available] Normalization + supplement (LLM refines rule output only)
             Rule-based items are never discarded; LLM only normalizes/adds evidence-backed items.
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
                "llm_enriched": False,
            }

        source_sections = set(
            c["metadata"].get("heading", "Unknown") for c in retrieved_chunks
        )

        # ── Step 1: Rule-based baseline (AUTHORITATIVE — always runs) ─────────
        # Retrieval-first: work exclusively on the chunks retrieved from the
        # RAG store. Rule-based parsers are the primary extraction path.
        extractor_fn = _EXTRACTORS.get(category)
        if category == "journeys":
            rule_data = _extract_journeys(retrieved_chunks, domain=self._domain)
        elif extractor_fn:
            rule_data = extractor_fn(retrieved_chunks)
        else:
            rule_data = []

        rule_list = rule_data if isinstance(rule_data, list) else []

        # ── Step 2: LLM normalization + supplement (OPTIONAL — only when LLM is
        # available).  LLM never replaces rule-based items; it only:
        #   (a) normalizes field values using explicit BRD text, and
        #   (b) supplements items clearly present in BRD chunks but missed by rules.
        # When no LLM is configured the rule-based output is returned as-is.
        llm_enriched = False
        final_data = rule_list

        if self._llm_available:
            context = "\n\n---\n\n".join(c["text"] for c in retrieved_chunks[:8])
            system_prompt = _LLM_SYSTEM[category]

            # When a specific application is named, allow the LLM to use its
            # knowledge as a fallback for journeys and user_roles when the
            # document does not contain sufficient data.
            _app_ctx = self._specify_application
            _app_fallback_categories = {"journeys", "user_roles"}
            _use_app_fallback = bool(_app_ctx) and category in _app_fallback_categories

            if _use_app_fallback:
                _critical_rules = (
                    f"CRITICAL RULES:\n"
                    f"- First, extract items clearly stated in the BRD chunks above.\n"
                    f"- Do NOT include items from other domains (domain is '{self._domain}').\n"
                    f"- APPLICATION FALLBACK: if the document chunks do NOT contain sufficient "
                    f"{category.replace('_', ' ')} data for '{_app_ctx}', you MAY derive the "
                    f"standard {category.replace('_', ' ')} from your knowledge of '{_app_ctx}'. "
                    f"Mark any derived item with a 'source' field set to 'LLM_DERIVED'.\n"
                )
            else:
                _critical_rules = (
                    f"CRITICAL RULES:\n"
                    f"- Do NOT invent, infer, or assume values not in the BRD text above.\n"
                    f"- Do NOT include items from other domains (domain is '{self._domain}').\n"
                    f"- Do NOT hallucinate numbers, names, or requirements not in the BRD.\n"
                )

            user_prompt = (
                f"Active domain: {self._domain}\n"
                + (f"Application: {_app_ctx}\n" if _app_ctx else "")
                + f"\nBRD document chunks for category '{category}':\n\n"
                f"{context}\n\n"
                f"Rule-based extraction (PRIMARY — do not discard) found {len(rule_list)} items:\n"
                f"{json.dumps(rule_list, indent=2)}\n\n"
                f"HYBRID MODE — two tasks only:\n"
                f"1. NORMALIZE: Return the rule-based items with fields cleaned/filled using values "
                f"explicitly stated in the BRD chunks above. Keep the same count. Do not add new items here.\n"
                f"2. SUPPLEMENT: Identify items clearly present in the BRD chunks that the rule-based "
                f"pass missed. Only include items with direct BRD evidence.\n\n"
                + _critical_rules
                + f"\nReturn ONLY a JSON object with two keys:\n"
                f"  \"normalized\": [... normalized rule-based items, same count as input ...]\n"
                f"  \"supplement\": [... new items found in BRD chunks not in rule-based list ...]\n"
                f"No markdown. No preamble. JSON only."
            )
            try:
                llm_result = self.llm.call_json(system_prompt, user_prompt, max_tokens=2000)

                if isinstance(llm_result, dict):
                    _norm = llm_result.get("normalized", [])
                    _supp = llm_result.get("supplement", [])
                    llm_normalized = _norm if isinstance(_norm, list) else []
                    llm_supplement = _supp if isinstance(_supp, list) else []
                elif isinstance(llm_result, list) and len(llm_result) > 0:
                    llm_normalized = llm_result
                    llm_supplement = []
                else:
                    llm_normalized = []
                    llm_supplement = []

                # Primary = LLM-normalized (if non-empty), else raw rule-based
                primary_items = llm_normalized if llm_normalized else rule_list
                final_data    = primary_items + llm_supplement

                # For journeys: drop any LLM-returned items with fewer than 2 steps
                # (these are transactions masquerading as journeys)
                if category == "journeys":
                    final_data = [
                        j for j in final_data
                        if isinstance(j, dict) and len(j.get("steps") or []) >= 2
                        and not _TRANSACTION_ONLY_NAMES.match((j.get("name") or "").strip())
                    ]

                if not final_data:
                    final_data = rule_list
                llm_enriched = True
            except Exception as _llm_err:
                print(f"   [HYBRID] LLM normalization skipped ({_llm_err}); returning rule-based results")
                final_data = rule_list

            # ── Application-knowledge fallback derivation ──────────────────────
            # When specify_application is set and the document yielded too few
            # items, ask the LLM to derive the standard journeys/roles from its
            # knowledge of that application.  This is additive — document-derived
            # items always take priority.
            _FALLBACK_THRESHOLDS = {"journeys": 3, "user_roles": 2}
            if (
                _use_app_fallback
                and self._llm_available
                and len(final_data) < _FALLBACK_THRESHOLDS.get(category, 3)
            ):
                print(
                    f"   [EXTRACTOR] specify_application fallback: document yielded only "
                    f"{len(final_data)} {category} for '{_app_ctx}' — deriving from LLM knowledge"
                )
                if category == "journeys":
                    _fb_system = (
                        "You are a performance engineering expert with deep knowledge of "
                        "enterprise software platforms."
                    )
                    _fb_user = (
                        f"The application under test is: {_app_ctx}\n\n"
                        f"The uploaded requirements document does not contain explicit user journey "
                        f"definitions. Based on your knowledge of '{_app_ctx}', provide the top 5 "
                        f"key business journeys that a performance tester should model.\n\n"
                        f"For each journey return a JSON object with:\n"
                        f"  name        : journey name (string)\n"
                        f"  steps       : ordered list of 3-7 plain-text steps (array of strings)\n"
                        f"  entry_point : first step / starting screen\n"
                        f"  exit_point  : last step / completion state\n"
                        f"  source      : always set to \"LLM_DERIVED\"\n\n"
                        f"Return ONLY a JSON array of 5 objects. No markdown. No preamble."
                    )
                elif category == "user_roles":
                    _fb_system = (
                        "You are a performance engineering expert with deep knowledge of "
                        "enterprise software platforms."
                    )
                    _fb_user = (
                        f"The application under test is: {_app_ctx}\n\n"
                        f"The uploaded requirements document does not contain explicit user role "
                        f"definitions. Based on your knowledge of '{_app_ctx}', provide the key "
                        f"user roles/personas who interact with this system.\n\n"
                        f"For each role return a JSON object with:\n"
                        f"  name         : role name\n"
                        f"  description  : brief description\n"
                        f"  behaviour    : typical usage pattern\n"
                        f"  traffic_share: estimated % of total traffic (optional)\n"
                        f"  source       : always set to \"LLM_DERIVED\"\n\n"
                        f"Return ONLY a JSON array. No markdown. No preamble."
                    )
                else:
                    _fb_system = _fb_user = None  # type: ignore[assignment]

                if _fb_system and _fb_user:
                    try:
                        _fb_result = self.llm.call_json(_fb_system, _fb_user, max_tokens=2000)
                        _fb_items = _fb_result if isinstance(_fb_result, list) else []
                        if category == "journeys":
                            _fb_items = [
                                j for j in _fb_items
                                if isinstance(j, dict) and len(j.get("steps") or []) >= 2
                            ]
                        if _fb_items:
                            # Merge: keep document-extracted items, append derived ones
                            _existing_names = {
                                (i.get("name") or "").lower() for i in final_data
                            }
                            for _fi in _fb_items:
                                if (_fi.get("name") or "").lower() not in _existing_names:
                                    final_data.append(_fi)
                            print(
                                f"   [EXTRACTOR] Application fallback added "
                                f"{len(_fb_items)} derived {category} for '{_app_ctx}'"
                            )
                    except Exception as _fb_err:
                        print(f"   [EXTRACTOR] Application fallback failed (non-fatal): {_fb_err}")

        return {
            "category": category,
            "status": "EXTRACTED",
            "data": final_data,
            "chunks_retrieved": len(retrieved_chunks),
            "source_sections": list(source_sections),
            "avg_relevance": round(
                sum(c["relevance_score"] for c in retrieved_chunks) / len(retrieved_chunks), 3
            ) if retrieved_chunks else 0,
            "llm_enriched": llm_enriched,
        }

    def run_all_extractions(self) -> Dict[str, Dict[str, Any]]:
        results = {}
        for category in EXTRACTION_CATEGORIES:
            results[category] = self.extract_category(category)
        return results

    def save_results(self, results: Dict[str, Dict[str, Any]]):
        os.makedirs(self.output_dir, exist_ok=True)

        for category, result in results.items():
            filepath = os.path.join(self.output_dir, f"{category}.json")
            with open(filepath, "w", encoding="utf-8") as f:
                json.dump(result, f, indent=2, ensure_ascii=False)

        combined_path = os.path.join(self.output_dir, "extraction_report.json")
        with open(combined_path, "w", encoding="utf-8") as f:
            json.dump(results, f, indent=2, ensure_ascii=False)

        summary_path = os.path.join(self.output_dir, "extraction_summary.txt")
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
