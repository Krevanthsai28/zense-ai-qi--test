"""Gate 0 Classification Engine — multi-domain detection + gate routing.

Combines domain_detector.py and doc_classifier.py to produce a classification
result that drives which gates execute.

Supports multi-domain classification:
  - functional + security
  - functional + performance
  - etc.

Each domain maps to allowed gates. Only selected gates execute.

Output:
{
    primary_domains: [],
    secondary_domains: [],
    selected_gates: [],
    rejected_gates: [],
    reasoning: { gate_name: "why selected or rejected" },
    confidence: float,
}
"""

import re
import logging
from typing import Optional

from agents.domain_detector import detect_domain_by_keywords, _DOMAIN_KEYWORDS
from config.gate_config import get_gate_applicability

logger = logging.getLogger(__name__)

# ── Domain → Gate mapping ────────────────────────────────────────
# Each concern maps to the gates it activates.
# A document can have multiple concerns (multi-domain).
_CONCERN_GATE_MAP = {
    "functional": [
        "gate_1_6cs",
        "gate_3_moscow",
        "gate_5_feasibility",
        "gate_7_duplicate",
        "gate_8_test_readiness",
    ],
    "security": [
        "gate_2_regulatory",
        "gate_6_security",
    ],
    "risk": [
        "gate_9_risk",
    ],
    "compliance": [
        "gate_2_regulatory",
    ],
    "alignment": [
        "gate_4_okr",
    ],
}

# ── Industry → Concerns mapping ─────────────────────────────────
# Maps detected industry domain to which concerns are relevant.
_INDUSTRY_CONCERNS = {
    "Banking / Fintech": ["functional", "security", "compliance", "risk"],
    "Banking & Finance": ["functional", "security", "compliance", "risk"],
    "Healthcare": ["functional", "security", "compliance", "risk"],
    "Healthcare & Life Sciences": ["functional", "security", "compliance", "risk"],
    "Insurance": ["functional", "security", "compliance", "risk"],
    "E-Commerce": ["functional", "security", "risk"],
    "Retail & E-Commerce": ["functional", "security", "risk"],
    "Telecom": ["functional", "security", "risk"],
    "Telecommunications": ["functional", "security", "risk"],
    "Logistics": ["functional", "risk"],
    "Supply Chain & Logistics": ["functional", "risk"],
    "Government & Public Sector": ["functional", "security", "compliance", "risk"],
    "Gaming & Interactive Entertainment": ["functional", "security", "risk"],
    "General Software": ["functional"],
    "General software": ["functional"],
}

# ── Content-based concern detection keywords ─────────────────────
# Split into "strong" (intent signals) and "weak" (mentions).
# Strong keywords alone can trigger; weak need higher threshold.
_CONCERN_KEYWORDS = {
    "security": {
        "strong": [
            "vulnerability", "threat model", "penetration test", "security audit",
            "rbac", "access control policy", "data protection", "gdpr compliance",
            "pci compliance", "sensitive data handling", "security requirement",
            "encryption requirement", "security scan", "owasp",
        ],
        "weak": [
            "security", "authentication", "authorization", "encrypt", "password",
            "token", "oauth", "mfa", "two-factor", "ssl", "tls", "certificate",
            "login", "credentials", "privacy",
        ],
    },
    "compliance": {
        "strong": [
            "regulatory requirement", "compliance audit", "gdpr", "hipaa",
            "pci-dss", "sox", "iso 27001", "nist", "legal mandate",
            "data retention policy", "regulatory reporting",
        ],
        "weak": [
            "regulatory", "compliance", "audit", "regulation", "standard",
            "policy", "legal", "jurisdiction",
        ],
    },
    "risk": {
        "strong": [
            "risk assessment", "risk mitigation", "disaster recovery",
            "business continuity", "failover strategy", "rollback plan",
            "sla requirement", "high availability requirement",
        ],
        "weak": [
            "risk", "vulnerability", "threat", "impact", "downtime",
            "sla", "service level",
        ],
    },
    "alignment": {
        "strong": [
            "okr", "key result", "strategic objective", "business objective",
            "kpi target", "alignment requirement",
        ],
        "weak": [
            "kpi", "objective", "strategic", "goal", "metric", "target",
            "alignment",
        ],
    },
}

ALL_GATE_IDS = [
    "gate_1_6cs", "gate_2_regulatory", "gate_3_moscow", "gate_4_okr",
    "gate_5_feasibility", "gate_6_security", "gate_7_duplicate",
    "gate_8_test_readiness", "gate_9_risk",
]

GATE_NAMES = {
    "gate_1_6cs": "6Cs Quality",
    "gate_2_regulatory": "Regulatory Compliance",
    "gate_3_moscow": "Business Value (MoSCoW)",
    "gate_4_okr": "OKR Alignment",
    "gate_5_feasibility": "Technical Feasibility",
    "gate_6_security": "Security & Privacy",
    "gate_7_duplicate": "Duplicate Elimination",
    "gate_8_test_readiness": "Test Readiness",
    "gate_9_risk": "Risk Assessment",
}


def classify_document_concerns(
    text: str,
    domain: str = "General software",
) -> dict:
    """Classify document into multiple domains/concerns and determine gate routing.

    Args:
        text: Full document text
        domain: Already-detected primary industry domain

    Returns:
        {
            "primary_domains": [str],
            "secondary_domains": [str],
            "selected_gates": [str],       # gate_ids to execute
            "rejected_gates": [str],       # gate_ids to skip
            "reasoning": {gate_name: "why selected/rejected"},
            "confidence": float,
        }
    """
    text_lower = text.lower()

    # 1. Detect content-based concerns using intent-based classification
    # Strong keywords (intent signals): 1 match is sufficient
    # Weak keywords (mentions): need 3+ matches to indicate actual concern
    detected_concerns = set(["functional"])  # Always include functional
    concern_confidence = {"functional": 1.0}

    for concern, keyword_groups in _CONCERN_KEYWORDS.items():
        strong_kws = keyword_groups.get("strong", [])
        weak_kws = keyword_groups.get("weak", [])

        strong_hits = 0
        for kw in strong_kws:
            if " " in kw:
                strong_hits += len(re.findall(re.escape(kw), text_lower))
            else:
                strong_hits += len(re.findall(r'\b' + re.escape(kw) + r'\b', text_lower))

        weak_hits = 0
        for kw in weak_kws:
            if " " in kw:
                weak_hits += len(re.findall(re.escape(kw), text_lower))
            else:
                weak_hits += len(re.findall(r'\b' + re.escape(kw) + r'\b', text_lower))

        # Intent-based triggering:
        # - Any strong keyword = the document explicitly requires this concern
        # - 3+ weak keywords = enough signal that this concern is relevant
        if strong_hits >= 1 or weak_hits >= 3:
            detected_concerns.add(concern)
            total_kws = len(strong_kws) + len(weak_kws)
            # Weighted confidence: strong hits count 3x
            weighted_hits = strong_hits * 3 + weak_hits
            concern_confidence[concern] = min(1.0, weighted_hits / max(total_kws, 1) * 3)
        elif weak_hits >= 2:
            # Borderline: detected but low confidence — flag as secondary only
            concern_confidence[concern] = min(0.5, weak_hits / max(len(weak_kws), 1) * 2)

    # 2. Add concerns from industry domain
    industry_concerns = set()
    domain_normalized = domain.strip()
    for industry, concerns in _INDUSTRY_CONCERNS.items():
        if industry.lower() == domain_normalized.lower() or domain_normalized.lower() in industry.lower():
            industry_concerns = set(concerns)
            break

    if not industry_concerns:
        industry_concerns = {"functional"}

    # Merge: detected concerns + industry concerns
    all_concerns = detected_concerns | industry_concerns

    # 3. Map concerns to gates
    selected_gates = set()
    gate_reasons = {}

    for concern in all_concerns:
        gates_for_concern = _CONCERN_GATE_MAP.get(concern, [])
        for gate_id in gates_for_concern:
            selected_gates.add(gate_id)
            gate_name = GATE_NAMES.get(gate_id, gate_id)
            source_parts = []
            if concern in detected_concerns and concern != "functional":
                source_parts.append(f"content mentions {concern} concerns")
            if concern in industry_concerns:
                source_parts.append(f"{domain} domain requires {concern}")
            if concern == "functional":
                source_parts.append("universal quality check")
            gate_reasons[gate_name] = f"Selected: {'; '.join(source_parts)}"

    # 4. Build rejected gates with reasoning
    rejected_gates = set(ALL_GATE_IDS) - selected_gates
    for gate_id in rejected_gates:
        gate_name = GATE_NAMES.get(gate_id, gate_id)
        gate_reasons[gate_name] = f"Skipped: no {_gate_to_concern(gate_id)} concerns detected in content or domain"

    # 5. Classify into primary and secondary domains
    primary_domains = sorted(detected_concerns & industry_concerns) if industry_concerns else sorted(detected_concerns)
    secondary_domains = sorted((detected_concerns | industry_concerns) - set(primary_domains))

    # If primary is empty, functional is always primary
    if not primary_domains:
        primary_domains = ["functional"]

    # 6. Confidence: average of detected concern confidences
    avg_confidence = sum(concern_confidence.values()) / max(len(concern_confidence), 1)

    print(f"   [Classification] Domain: {domain}")
    print(f"   [Classification] Detected concerns: {sorted(all_concerns)}")
    print(f"   [Classification] Selected gates: {sorted(selected_gates)} ({len(selected_gates)}/{len(ALL_GATE_IDS)})")
    print(f"   [Classification] Rejected gates: {sorted(rejected_gates)}")

    return {
        "primary_domains": primary_domains,
        "secondary_domains": secondary_domains,
        "selected_gates": sorted(selected_gates),
        "rejected_gates": sorted(rejected_gates),
        "reasoning": gate_reasons,
        "confidence": round(avg_confidence, 2),
    }


def _gate_to_concern(gate_id: str) -> str:
    """Map a gate_id back to its concern category."""
    for concern, gates in _CONCERN_GATE_MAP.items():
        if gate_id in gates:
            return concern
    return "unknown"
