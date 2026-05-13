"""
Layer 3a — Pattern Mapping Engine
Maps the extracted application characteristics to curated workload
archetypes from the pattern library.

Supports multi-pattern matching with confidence scoring and rationale
text for each match.  Operates entirely on structured Layer 2 output —
no raw document access needed.
"""

from __future__ import annotations
import json
import os
from typing import Any, Dict, List, Optional, Tuple
from config.settings import OUTPUT_DIR


# ─────────────────────────────────────────────────────────────────────────────
# PATTERN LIBRARY
# Each pattern defines:
#   signals   — keywords/phrases searched across Layer 2 data
#   weight    — how much each signal contributes to the confidence score
#   characteristics — what the pattern implies for workload behaviour
# ─────────────────────────────────────────────────────────────────────────────

PATTERN_LIBRARY: List[Dict] = [
    {
        "id": "acquisition_funnel",
        "name": "Acquisition Funnel Portal",
        "description": (
            "Multi-step application funnel where users browse, compare, and apply. "
            "Traffic is front-loaded on browse/compare pages with steep drop-off at "
            "submission. Read-heavy at entry, write-heavy at conversion."
        ),
        "signals": {
            "journey_keywords": [
                "browse", "compare", "apply", "application", "product page",
                "eligibility", "offer", "card selection", "product details",
            ],
            "transaction_keywords": [
                "submit application", "check eligibility", "get offer",
                "product listing", "compare products",
            ],
            "persona_keywords": [
                "applicant", "new customer", "prospect", "first-time",
            ],
            "dependency_keywords": [
                "credit bureau", "eligibility engine", "offer engine",
            ],
        },
        "weights": {
            "journey_keywords": 0.35,
            "transaction_keywords": 0.30,
            "persona_keywords": 0.20,
            "dependency_keywords": 0.15,
        },
        "workload_characteristics": {
            "traffic_shape": "Front-loaded funnel — high browse, low submit",
            "read_write_ratio": "80% read, 20% write",
            "peak_behaviour": "Campaign-driven spikes on product pages",
            "concurrency_profile": "High at entry, drops through funnel stages",
            "critical_transactions": [
                "Product listing load", "Eligibility check", "Application submit",
            ],
            "bottleneck_risk": "Eligibility and offer engine under campaign load",
        },
    },
    {
        "id": "multi_step_onboarding",
        "name": "Multi-Step Onboarding Flow",
        "description": (
            "Progressive multi-screen form completion with state persistence. "
            "Users pass through ordered stages with save-and-resume behaviour. "
            "Session-heavy with moderate write intensity per step."
        ),
        "signals": {
            "journey_keywords": [
                "onboarding", "step", "page", "form", "personal details",
                "employment", "document", "review", "submit", "confirm",
                "progressive", "multi-step", "wizard",
            ],
            "transaction_keywords": [
                "save draft", "next step", "submit form", "upload document",
                "verify", "validate",
            ],
            "persona_keywords": [
                "applicant", "new user", "registrant",
            ],
            "dependency_keywords": [
                "document store", "form validation", "session store",
            ],
        },
        "weights": {
            "journey_keywords": 0.40,
            "transaction_keywords": 0.30,
            "persona_keywords": 0.15,
            "dependency_keywords": 0.15,
        },
        "workload_characteristics": {
            "traffic_shape": "Distributed across multiple steps; peak at submit",
            "read_write_ratio": "40% read, 60% write",
            "peak_behaviour": "Concurrent completions at campaign close",
            "concurrency_profile": "Long-lived sessions; moderate active concurrency",
            "critical_transactions": [
                "Form step save", "Document upload", "Final submit",
            ],
            "bottleneck_risk": "Session store and document upload under simultaneous peak",
        },
    },
    {
        "id": "otp_dependency_flow",
        "name": "OTP Dependency Flow",
        "description": (
            "Flows with synchronous OTP verification steps introducing external "
            "dependency latency. OTP timeout/retry behaviour creates load spikes "
            "and drop-off risk at verification stages."
        ),
        "signals": {
            "journey_keywords": [
                "otp", "one-time password", "verify", "verification", "sms",
                "mobile number", "authenticate", "2fa", "two-factor",
            ],
            "transaction_keywords": [
                "send otp", "verify otp", "resend otp", "otp timeout",
                "sms notification",
            ],
            "persona_keywords": [],
            "dependency_keywords": [
                "sms gateway", "otp service", "notification service",
                "twilio", "msg91",
            ],
        },
        "weights": {
            "journey_keywords": 0.30,
            "transaction_keywords": 0.35,
            "persona_keywords": 0.05,
            "dependency_keywords": 0.30,
        },
        "workload_characteristics": {
            "traffic_shape": "Spiky at OTP request and retry windows",
            "read_write_ratio": "30% read, 70% write",
            "peak_behaviour": "Retry storms if gateway is slow; timeout cascades",
            "concurrency_profile": "Short-lived transactions; high burst at auth step",
            "critical_transactions": [
                "OTP send", "OTP verify", "OTP resend",
            ],
            "bottleneck_risk": "SMS gateway SLA directly impacts user journey completion",
        },
    },
    {
        "id": "document_upload_flow",
        "name": "Document Upload Flow",
        "description": (
            "Flows requiring file uploads (ID proof, income docs, images). "
            "Upload bandwidth, virus scan, and storage latency become critical "
            "bottlenecks under concurrent load."
        ),
        "signals": {
            "journey_keywords": [
                "upload", "document", "attachment", "file", "photo",
                "identity proof", "income", "bank statement", "selfie",
            ],
            "transaction_keywords": [
                "upload document", "upload file", "document scan",
                "virus check", "ocr", "document verification",
            ],
            "persona_keywords": [],
            "dependency_keywords": [
                "document store", "s3", "blob storage", "ocr service",
                "virus scanner", "antivirus",
            ],
        },
        "weights": {
            "journey_keywords": 0.35,
            "transaction_keywords": 0.35,
            "persona_keywords": 0.05,
            "dependency_keywords": 0.25,
        },
        "workload_characteristics": {
            "traffic_shape": "Upload bursts; longer latency tail for large files",
            "read_write_ratio": "20% read, 80% write",
            "peak_behaviour": "Concurrent uploads at submission deadline periods",
            "concurrency_profile": "Upload threads consume bandwidth; queue depth matters",
            "critical_transactions": [
                "Document upload", "Virus scan", "OCR extraction",
            ],
            "bottleneck_risk": "Storage throughput and scan service under simultaneous submissions",
        },
    },
    {
        "id": "status_tracking_flow",
        "name": "Status Tracking Flow",
        "description": (
            "Post-submission status polling by users awaiting outcomes. "
            "Creates sustained, repetitive read load after submission peaks. "
            "Polling frequency drives concurrency."
        ),
        "signals": {
            "journey_keywords": [
                "status", "track", "check status", "application status",
                "track application", "follow up", "notification", "update",
            ],
            "transaction_keywords": [
                "check status", "get status", "status update",
                "poll", "notification",
            ],
            "persona_keywords": [
                "existing customer", "returning user", "submitted applicant",
            ],
            "dependency_keywords": [
                "notification service", "push notification", "email service",
            ],
        },
        "weights": {
            "journey_keywords": 0.40,
            "transaction_keywords": 0.30,
            "persona_keywords": 0.15,
            "dependency_keywords": 0.15,
        },
        "workload_characteristics": {
            "traffic_shape": "Sustained background polling; spikes at outcome events",
            "read_write_ratio": "90% read, 10% write",
            "peak_behaviour": "Status spike when bulk decisions are released",
            "concurrency_profile": "Moderate sustained; high on notification trigger",
            "critical_transactions": [
                "Status query", "Notification dispatch",
            ],
            "bottleneck_risk": "Database read throughput under polling storms",
        },
    },
    {
        "id": "search_heavy_portal",
        "name": "Search-Heavy Portal",
        "description": (
            "Catalogue browsing with search, filter, and sort operations. "
            "Search index performance is the primary bottleneck. "
            "High read throughput with low write frequency."
        ),
        "signals": {
            "journey_keywords": [
                "search", "filter", "sort", "browse", "catalogue",
                "product listing", "results", "facet",
            ],
            "transaction_keywords": [
                "search", "filter results", "product search",
                "catalogue query",
            ],
            "persona_keywords": [
                "shopper", "visitor", "browser",
            ],
            "dependency_keywords": [
                "search engine", "elasticsearch", "solr", "opensearch",
            ],
        },
        "weights": {
            "journey_keywords": 0.40,
            "transaction_keywords": 0.30,
            "persona_keywords": 0.15,
            "dependency_keywords": 0.15,
        },
        "workload_characteristics": {
            "traffic_shape": "Sustained high read; spikes on promotions",
            "read_write_ratio": "95% read, 5% write",
            "peak_behaviour": "Traffic surge on campaign launch or product release",
            "concurrency_profile": "Very high concurrent readers; low writer contention",
            "critical_transactions": [
                "Search query", "Product detail load",
            ],
            "bottleneck_risk": "Search index under concurrent complex queries",
        },
    },
    {
        "id": "payment_flow",
        "name": "Payment Flow",
        "description": (
            "Checkout and payment processing with external payment gateway "
            "dependencies. Strict latency SLAs at payment step; failure "
            "handling and retry behaviour critical."
        ),
        "signals": {
            "journey_keywords": [
                "payment", "checkout", "pay", "transaction", "billing",
                "card payment", "net banking", "upi",
            ],
            "transaction_keywords": [
                "initiate payment", "payment gateway", "payment confirmation",
                "refund", "payment status",
            ],
            "persona_keywords": [],
            "dependency_keywords": [
                "payment gateway", "razorpay", "stripe", "payu",
                "payment processor",
            ],
        },
        "weights": {
            "journey_keywords": 0.30,
            "transaction_keywords": 0.35,
            "persona_keywords": 0.05,
            "dependency_keywords": 0.30,
        },
        "workload_characteristics": {
            "traffic_shape": "Sharp transaction peaks; timeout-driven retry spikes",
            "read_write_ratio": "20% read, 80% write",
            "peak_behaviour": "Festival/campaign payment surges",
            "concurrency_profile": "High contention at payment step; strict ordering",
            "critical_transactions": [
                "Initiate payment", "Gateway callback", "Confirmation write",
            ],
            "bottleneck_risk": "Gateway latency directly degrades user experience",
        },
    },
]


# ─────────────────────────────────────────────────────────────────────────────
# HELPERS
# ─────────────────────────────────────────────────────────────────────────────

def _extract_text_corpus(extraction_results: Dict[str, Any]) -> Dict[str, str]:
    """
    Flatten Layer 2 extraction results into plain-text corpora per signal
    bucket.  This lets the pattern scorer run simple substring matching
    without needing to know the exact shape of every extraction dict.
    """
    journey_text = ""
    transaction_text = ""
    persona_text = ""
    dependency_text = ""

    def _items(category: str) -> List[Any]:
        result = extraction_results.get(category, {})
        data = result.get("data", [])
        return data if isinstance(data, list) else []

    for item in _items("journeys"):
        journey_text += " ".join([
            item.get("name", ""),
            " ".join(item.get("steps", [])),
            item.get("entry_point", ""),
            item.get("exit_point", ""),
        ]).lower() + " "

    for item in _items("transactions"):
        transaction_text += " ".join([
            item.get("name", ""),
            item.get("description", ""),
            item.get("journey", ""),
        ]).lower() + " "

    for item in _items("user_roles"):
        persona_text += " ".join([
            item.get("name", ""),
            item.get("description", ""),
            item.get("behaviour", ""),
        ]).lower() + " "

    for item in _items("dependencies"):
        dependency_text += " ".join([
            item.get("name", ""),
            item.get("purpose", ""),
        ]).lower() + " "

    return {
        "journey_keywords": journey_text,
        "transaction_keywords": transaction_text,
        "persona_keywords": persona_text,
        "dependency_keywords": dependency_text,
    }


def _score_pattern(
    pattern: Dict,
    corpus: Dict[str, str],
) -> Tuple[float, Dict[str, List[str]]]:
    """
    Score a single pattern against the corpus.

    Returns:
        confidence  — float 0.0–1.0
        evidence    — dict of signal bucket → matched keywords
    """
    total_weight = 0.0
    weighted_score = 0.0
    evidence: Dict[str, List[str]] = {}

    for bucket, keywords in pattern["signals"].items():
        if not keywords:
            continue

        text = corpus.get(bucket, "")
        matched = [kw for kw in keywords if kw.lower() in text]
        ratio = len(matched) / len(keywords) if keywords else 0.0
        weight = pattern["weights"].get(bucket, 0.0)

        weighted_score += ratio * weight
        total_weight += weight
        evidence[bucket] = matched

    confidence = weighted_score / total_weight if total_weight > 0 else 0.0
    return round(confidence, 3), evidence


def _confidence_label(score: float) -> str:
    # Thresholds calibrated for structured-corpus matching (Layer 2 extracts
    # field values, not raw BRD sentences, so raw keyword hit ratios are
    # inherently lower than full-text matching would produce).
    if score >= 0.40:
        return "HIGH"
    elif score >= 0.20:
        return "MEDIUM"
    elif score >= 0.08:
        return "LOW"
    return "NONE"


# ─────────────────────────────────────────────────────────────────────────────
# PATTERN MAPPER  (public class)
# ─────────────────────────────────────────────────────────────────────────────


# ─────────────────────────────────────────────────────────────────────────────
# APPLICATION TYPE INFERENCE
# Maps keyword signals in the extraction corpus to a human-readable
# application type label (e.g. "Credit Card Application Portal").
# This label is shown on the Pipeline Summary page.
# ─────────────────────────────────────────────────────────────────────────────

APPLICATION_TYPE_RULES = [
    {
        "label": "Credit Card Application Portal",
        "keywords": ["credit card", "card application", "card product", "credit limit",
                     "card eligibility", "card offer", "card scheme", "visa", "mastercard"],
        "priority": 10,
    },
    {
        "label": "Personal Loan Application Portal",
        "keywords": ["personal loan", "loan application", "loan eligibility", "loan offer",
                     "loan amount", "emi", "repayment", "loan disburs"],
        "priority": 10,
    },
    {
        "label": "Home Loan / Mortgage Portal",
        "keywords": ["home loan", "mortgage", "property", "home finance",
                     "housing loan", "real estate"],
        "priority": 10,
    },
    {
        "label": "Insurance Application Portal",
        "keywords": ["insurance", "policy", "premium", "claim", "underwriting",
                     "coverage", "insurer"],
        "priority": 10,
    },
    {
        "label": "Bank Account Opening Portal",
        "keywords": ["account opening", "savings account", "current account",
                     "bank account", "kyc", "know your customer"],
        "priority": 9,
    },
    {
        "label": "Investment / Trading Platform",
        "keywords": ["investment", "trading", "portfolio", "mutual fund",
                     "stocks", "shares", "demat", "brokerage"],
        "priority": 9,
    },
    {
        "label": "E-Commerce Platform",
        "keywords": ["product catalogue", "shopping cart", "checkout", "order",
                     "delivery", "merchant", "payment gateway", "add to cart"],
        "priority": 8,
    },
    {
        "label": "Travel Booking Portal",
        "keywords": ["flight", "hotel", "booking", "itinerary", "seat",
                     "reservation", "travel", "airline", "check-in"],
        "priority": 8,
    },
    {
        "label": "Healthcare Patient Portal",
        "keywords": ["patient", "appointment", "doctor", "prescription",
                     "medical record", "clinic", "hospital", "health"],
        "priority": 8,
    },
    {
        "label": "Government / Citizen Services Portal",
        "keywords": ["citizen", "government", "licence", "permit", "tax",
                     "registration", "ministry", "department", "public service"],
        "priority": 7,
    },
    {
        "label": "Customer Onboarding Portal",
        "keywords": ["onboarding", "registration", "sign up", "new customer",
                     "account creation", "welcome", "first login"],
        "priority": 6,
    },
    {
        "label": "Financial Services Application Portal",
        "keywords": ["financial", "fintech", "banking", "payment", "transaction",
                     "fund transfer", "core banking", "neft", "rtgs", "upi"],
        "priority": 5,
    },
]


def _infer_application_type(corpus: Dict[str, Any]) -> Dict[str, Any]:
    """
    Score APPLICATION_TYPE_RULES against the extraction corpus and return
    the best-matching application type label with a confidence score.
    """
    # Build a single lowercased text blob from all corpus buckets.
    # Corpus values are strings (not lists), so join them directly.
    all_text = " ".join(
        v if isinstance(v, str) else " ".join(v)
        for v in corpus.values()
    ).lower()

    best_label = "Application Portal"
    best_score = 0
    best_priority = 0
    matched_keywords = []

    for rule in APPLICATION_TYPE_RULES:
        hits = [kw for kw in rule["keywords"] if kw.lower() in all_text]
        score = len(hits) / len(rule["keywords"])
        # Weight by priority so domain-specific rules beat generic ones
        weighted = score * rule["priority"]
        if weighted > best_score or (weighted == best_score and rule["priority"] > best_priority):
            best_score = weighted
            best_priority = rule["priority"]
            best_label = rule["label"]
            matched_keywords = hits

    confidence = round(min(best_score / max(best_priority, 1), 1.0), 3)
    return {
        "application_type": best_label,
        "confidence": confidence,
        "matched_keywords": matched_keywords[:6],
    }


class PatternMapper:
    """
    Layer 3a: Classifies the application into workload archetypes.

    Input:  Layer 2 extraction_results dict
    Output: pattern_report dict with ranked matches, confidence scores,
            workload characteristics, and rationale
    """

    def __init__(self, extraction_results: Dict, output_dir: Optional[str] = None):
        self.extraction_results = extraction_results
        self.output_dir = output_dir or OUTPUT_DIR
        self.corpus = _extract_text_corpus(extraction_results)

    def run(self) -> Dict[str, Any]:
        """
        Score all patterns against the extracted corpus.
        Returns the full pattern report.
        """
        matches = []

        for pattern in PATTERN_LIBRARY:
            confidence, evidence = _score_pattern(pattern, self.corpus)
            label = _confidence_label(confidence)

            if label == "NONE":
                continue  # skip patterns with no signal at all

            # Build rationale text
            matched_signals = [
                f"{len(kws)} '{bucket.replace('_keywords', '')}' signals matched "
                f"({', '.join(kws[:3])}{'...' if len(kws) > 3 else ''})"
                for bucket, kws in evidence.items() if kws
            ]
            rationale = (
                f"Pattern '{pattern['name']}' scored {confidence:.1%} confidence. "
                + ("; ".join(matched_signals) if matched_signals else "Weak signal match.")
            )

            matches.append({
                "pattern_id": pattern["id"],
                "pattern_name": pattern["name"],
                "description": pattern["description"],
                "confidence": confidence,
                "confidence_label": label,
                "evidence": evidence,
                "rationale": rationale,
                "workload_characteristics": pattern["workload_characteristics"],
            })

        # Sort by confidence descending
        matches.sort(key=lambda x: x["confidence"], reverse=True)

        # Primary pattern = highest confidence
        primary = matches[0] if matches else None
        secondary = [m for m in matches[1:] if m["confidence_label"] in ("HIGH", "MEDIUM")]

        app_type_info = _infer_application_type(self.corpus)

        report = {
            "primary_pattern": primary,
            "secondary_patterns": secondary,
            "all_matches": matches,
            "application_type": app_type_info["application_type"],
            "application_type_confidence": app_type_info["confidence"],
            "application_type_keywords": app_type_info["matched_keywords"],
            "summary": {
                "total_patterns_evaluated": len(PATTERN_LIBRARY),
                "patterns_matched": len(matches),
                "primary_pattern_name": primary["pattern_name"] if primary else "UNCLASSIFIED",
                "primary_confidence": primary["confidence"] if primary else 0.0,
                "primary_confidence_label": primary["confidence_label"] if primary else "NONE",
                "secondary_pattern_names": [m["pattern_name"] for m in secondary],
                "classification_note": self._classification_note(primary, secondary),
                "application_type": app_type_info["application_type"],
            },
        }

        return report

    def _classification_note(self, primary: Optional[Dict], secondary: List[Dict]) -> str:
        if not primary:
            return (
                "No pattern matched with sufficient confidence. "
                "Review Layer 2 extraction quality — too few signals found."
            )
        return f"Primary classification: {primary['pattern_name']} ({primary['confidence']:.1%})."

    def save_report(self, report: Dict[str, Any]) -> str:
        """Save pattern report to output directory."""
        os.makedirs(self.output_dir, exist_ok=True)
        filepath = os.path.join(self.output_dir, "pattern_report.json")
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2, ensure_ascii=False)
        return filepath
