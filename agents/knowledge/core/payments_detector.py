"""
ZenseAI.QI Knowledge Service — Payments Domain Detector

Inspects extracted document text and decides:
  - Is this a payments-domain document?
  - Which payment sub-domains are present?

Used as a routing gate before the generic ContentChunker so that
payments documents are redirected to PaymentsFlowExtractor instead.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import List


# ── Domain keyword tables ──────────────────────────────────────────────────

# Presence of ANY of these triggers the payments route
_STRONG_SIGNALS = [
    # ISO 20022 message families
    r"\bpacs\.\d{3}\b", r"\bpain\.\d{3}\b", r"\bcamt\.\d{3}\b", r"\badmi\.\d{3}\b",
    r"\bremt\.\d{3}\b",
    # ACH / NACHA
    r"\bnacha\b", r"\bach\b", r"\bodfi\b", r"\brdfi\b", r"\bsec\s+code\b",
    r"\bppd\b", r"\bccd\b", r"\bweb\s+entry\b",
    # DebiCheck / SA
    r"\bdebicheck\b", r"\bdebi\s*check\b", r"\bemi\b", r"\bemandates?\b",
    r"\bauthenticated\s+debit\b", r"\bpasa\b",
    # General rail identifiers
    r"\bfednow\b", r"\bfedwire\b", r"\bsepa\b", r"\bchaps\b",
    r"\bpayshap\b", r"\brtgs\b", r"\beft\b",
    r"\bswift\s+gpi\b", r"\bswift\b",
    # Lifecycle keywords
    r"\bmandate\s+lifecycle\b", r"\bpayment\s+lifecycle\b",
    r"\bclearing\s+and\s+settlement\b", r"\bnetting\b",
    r"\bsettlement\s+finality\b",
    # Exception flows
    r"\bdispute\s+resolution\b", r"\bchargeback\b", r"\breturn\s+reason\b",
    r"\br-transaction\b", r"\bRFI\b",
]

# Softer signals — need a cluster to trigger
_SOFT_SIGNALS = [
    r"\boriginator\b", r"\bbeneficiary\b", r"\borderer\b", r"\bpayee\b",
    r"\bpayer\b", r"\bacquirer\b", r"\bissuer\b",
    r"\bclearing\b", r"\bsettlement\b", r"\bmandate\b",
    r"\bdebit\s+order\b", r"\bcredit\s+transfer\b",
    r"\bpayment\b", r"\bremittance\b",
    r"\bauthentication\b", r"\bauthorisation\b", r"\bauthorization\b",
    r"\btransaction\b", r"\bfunds\s+transfer\b",
    r"\bdispute\b", r"\breturn\b", r"\breject\b", r"\brefund\b",
    r"\bretry\b", r"\breversals?\b",
    r"\bstate\s+machine\b", r"\bstate\s+transition\b",
    r"\bmessage\s+type\b", r"\bscheme\b", r"\brail\b",
]

_STRONG_RE = re.compile("|".join(_STRONG_SIGNALS), re.IGNORECASE)
_SOFT_RE = re.compile("|".join(_SOFT_SIGNALS), re.IGNORECASE)

# Sub-domain presence detection
_SUBDOMAIN_PATTERNS: dict[str, list[str]] = {
    "mandate": [
        r"\bmandate\b", r"\bdebicheck\b", r"\bemi\b", r"\bemandates?\b",
        r"\bmandate\s+registration\b", r"\bmandate\s+amendment\b",
        r"\bmandate\s+suspension\b", r"\bmandate\s+cancellation\b",
        r"\bmandate\s+authentication\b",
    ],
    "payment_lifecycle": [
        r"\bpayment\s+initiation\b", r"\bcredit\s+transfer\b",
        r"\bdebit\s+order\b", r"\bpayment\s+instruction\b",
        r"\bpacs\.008\b", r"\bpacs\.003\b",
        r"\bauthoris[ae]tion\b", r"\bposting\b", r"\bconfirmation\b",
    ],
    "clearing_settlement": [
        r"\bclearing\b", r"\bsettlement\b", r"\bnetting\b", r"\bfinality\b",
        r"\bgross\s+settlement\b", r"\bnet\s+settlement\b",
        r"\bliquidity\b", r"\bcutoff\b", r"\bnostro\b", r"\bvostro\b",
    ],
    "exceptions": [
        r"\breturn\b", r"\breject\b", r"\bdispute\b", r"\bchargeback\b",
        r"\brefund\b", r"\breversals?\b", r"\bretry\b",
        r"\btimeout\b", r"\bexception\b", r"\bfailure\b",
        r"\breason\s+code\b", r"\br-transaction\b",
    ],
    "compliance": [
        r"\bofac\b", r"\baml\b", r"\bcft\b", r"\bbsa\b", r"\bsanction\b",
        r"\bsdn\b", r"\bscreening\b", r"\bbop\b",
    ],
}

_SUBDOMAIN_RE = {
    domain: re.compile("|".join(patterns), re.IGNORECASE)
    for domain, patterns in _SUBDOMAIN_PATTERNS.items()
}

# Soft threshold: how many distinct soft-signal matches needed
_SOFT_THRESHOLD = 4


@dataclass
class PaymentsDetectionResult:
    is_payments: bool
    confidence: float          # 0.0 – 1.0
    domains_detected: List[str] = field(default_factory=list)
    strong_match_count: int = 0
    soft_match_count: int = 0


def detect_payments_domain(text: str) -> PaymentsDetectionResult:
    """
    Determine whether ``text`` is a payments-domain document.

    Returns a result with is_payments=True when either:
      - at least one strong signal matches, OR
      - at least _SOFT_THRESHOLD distinct soft signals match

    Also returns which payment sub-domains were detected.
    """
    lower = text[:50_000]  # cap scan at 50K chars for speed

    strong_matches = _STRONG_RE.findall(lower)
    soft_matches = _SOFT_RE.findall(lower)

    strong_count = len(strong_matches)
    # Count distinct soft tokens (de-duped, case-insensitive)
    soft_distinct = len({m.lower() for m in soft_matches})

    is_payments = strong_count > 0 or soft_distinct >= _SOFT_THRESHOLD

    # Confidence: 1.0 on any strong match; proportional on soft-only
    if strong_count > 0:
        confidence = min(1.0, 0.7 + 0.05 * strong_count)
    elif soft_distinct >= _SOFT_THRESHOLD:
        confidence = min(0.7, 0.2 + 0.1 * soft_distinct)
    else:
        confidence = max(0.0, 0.05 * soft_distinct)

    # Detect which sub-domains are present
    domains: list[str] = []
    for domain, pattern in _SUBDOMAIN_RE.items():
        if pattern.search(lower):
            domains.append(domain)

    return PaymentsDetectionResult(
        is_payments=is_payments,
        confidence=round(confidence, 2),
        domains_detected=domains,
        strong_match_count=strong_count,
        soft_match_count=soft_distinct,
    )
