"""
Layer 0 — BRD Pre-flight Domain & Geography Classifier
=======================================================
Step 0 of the prompt-engineered CPM pipeline.

Performs four classification dimensions on raw BRD text BEFORE the RAG
indexing and extraction layers run.  The outputs drive algorithm routing
in Layer 4 (PATH A: Transactional vs PATH B: Catalogue).

Classifications produced:
  portal_type        — "transactional_application" | "catalogue_ecommerce" |
                       "admin_portal" | "generic"
  domain             — one of the 17 domain keys from config/settings.py
  mapped_domain      — one of 4 enterprise categories (BFSI | MCS | Healthcare | TMT)
  detected_subdomain — free-text subdomain (e.g. "Retail / E-commerce")
  application_type   — "Catalogue / E-commerce Platform" | "Transactional System" | ...
  geography          — "india" | "uk" | "usa" | "south_africa" | "not_provided"
  geography_tz       — timezone string (e.g. "IST", "GMT", "EST", "Not Provided")
  peak_concentration — float: fraction of daily traffic in the single peak hour
  operational_users  — List[dict] — agents/analysts/admins with headcount
  india_api_ceiling  — bool: True ONLY when geography=india + BFSI + explicit UIDAI/eKYC in BRD
  uidai_ekyc_applicable — "Applicable – UIDAI eKYC rate limit: 100 calls/min" | "Not Applicable"
  algorithm_routing  — "Path A – Transactional Application Model" |
                       "Path B – MAU → DAU → Peak → Little's Law"

Enterprise Domain Categories (mandatory — no free-text):
  BFSI        → "Banking, Financial Services & Insurance (BFSI)"
  MCS         → "MCS (Manufacturing, Consumer & Services)"
  Healthcare  → "Healthcare & Life Sciences"
  TMT         → "Technology, Media & Telecom (TMT)"
  Unknown     → "Unknown (Needs Review)"

Critical Override Rule:
  If ANY of [cart, checkout, catalogue, product, pdp, marketplace, seller] detected
  → FORCE domain = MCS (Consumer / Retail) regardless of BFSI keyword presence.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

# ─────────────────────────────────────────────────────────────────────────────
# ENTERPRISE DOMAIN CLASSIFICATION (4-TIER)
# These are the ONLY valid values for mapped_domain.  No free-text allowed.
# ─────────────────────────────────────────────────────────────────────────────

ENTERPRISE_DOMAIN_LABELS: Dict[str, str] = {
    "BFSI":       "Banking, Financial Services & Insurance (BFSI)",
    "MCS":        "MCS (Manufacturing, Consumer & Services)",
    "Healthcare": "Healthcare & Life Sciences",
    "TMT":        "Technology, Media & Telecom (TMT)",
    "Unknown":    "Unknown (Needs Review)",
}

# Fine-grained domain key → enterprise category key
FINE_DOMAIN_TO_ENTERPRISE: Dict[str, str] = {
    "financial_services":          "BFSI",
    "banking_core":                "BFSI",
    "insurance":                   "BFSI",
    "capital_markets_trading":     "BFSI",
    "ecommerce_retail":            "MCS",
    "manufacturing_supply_chain":  "MCS",
    "logistics_transportation":    "MCS",
    "construction_real_estate":    "MCS",
    "human_resources_payroll":     "MCS",
    "enterprise_admin_platform":   "MCS",
    "government_public_sector":    "MCS",
    "healthcare":                  "Healthcare",
    "telecommunications":          "TMT",
    "energy_utilities":            "TMT",
    "identity_access_management":  "TMT",
    "education_edtech":            "TMT",
    "generic":                     "Unknown",
}

# Fine-grained domain key → human-readable subdomain
FINE_DOMAIN_TO_SUBDOMAIN: Dict[str, str] = {
    "financial_services":          "Financial Services / Fintech",
    "banking_core":                "Core Banking / Lending",
    "insurance":                   "Insurance",
    "capital_markets_trading":     "Capital Markets & Trading",
    "ecommerce_retail":            "Retail / E-commerce",
    "manufacturing_supply_chain":  "Manufacturing & Supply Chain",
    "logistics_transportation":    "Logistics & Transportation",
    "construction_real_estate":    "Construction & Real Estate",
    "human_resources_payroll":     "HR & Payroll",
    "enterprise_admin_platform":   "Enterprise Admin Platform",
    "government_public_sector":    "Government & Public Sector",
    "healthcare":                  "Healthcare & Life Sciences",
    "telecommunications":          "Telecommunications",
    "energy_utilities":            "Energy & Utilities",
    "identity_access_management":  "Identity & Access Management",
    "education_edtech":            "Education & EdTech",
    "generic":                     "Unknown / Generic",
}

# Weighted keyword dictionaries for enterprise domain scoring
# Value = weight (2 = high-value signal, 1 = generic signal)
_ENTERPRISE_DOMAIN_KEYWORDS: Dict[str, Dict[str, int]] = {
    "BFSI": {
        # High-value signals (weight 2)
        "loan": 2, "credit": 2, "debit": 2, "emi": 2,
        "kyc": 2, "ekyc": 2, "ekYC": 2,
        "aml": 2, "fraud": 2,
        "underwriting": 2, "premium": 2, "claim": 2,
        "trading": 2, "investment": 2, "portfolio": 2,
        "core banking": 2, "wallet": 2, "fintech": 2, "settlement": 2,
        "mutual fund": 2, "broker": 2, "interest": 2,
        # Generic signals (weight 1)
        "account": 1, "transaction": 1, "payment": 1, "transfer": 1,
        "upi": 1, "neft": 1, "rtgs": 1, "imps": 1, "card": 1,
        "risk": 1, "compliance": 1, "insurance": 1, "policy": 1,
        "banking": 1, "bank": 1,
    },
    "MCS": {
        # High-value retail indicators (weight 2) — also used for override
        "cart": 2, "checkout": 2, "catalogue": 2, "product": 2,
        "marketplace": 2, "seller": 2,
        "sku": 2, "inventory": 2, "order management": 2,
        "pdp": 2, "plp": 2, "vendor": 2,
        "fulfillment": 2, "supply chain": 2,
        # Generic signals (weight 1)
        "browse": 1, "search": 1, "merchant": 1,
        "pricing": 1, "discount": 1, "offer": 1, "promotion": 1, "coupon": 1,
        "logistics": 1, "shipment": 1, "delivery": 1, "tracking": 1,
        "warehouse": 1, "customer": 1, "consumer": 1, "loyalty": 1,
        "wishlist": 1, "returns": 1, "refund": 1, "exchange": 1,
        "storefront": 1, "retail": 1, "e-commerce": 1, "shopping": 1,
        "order": 1, "manufacturing": 1,
    },
    "Healthcare": {
        # High-value signals (weight 2)
        "patient": 2, "emr": 2, "ehr": 2, "prescription": 2,
        "diagnosis": 2, "clinical trial": 2,
        "hipaa": 2, "hl7": 2, "fhir": 2,
        # Generic signals (weight 1)
        "doctor": 1, "hospital": 1, "clinic": 1,
        "appointment": 1, "consultation": 1, "treatment": 1,
        "lab": 1, "radiology": 1, "payer": 1, "provider": 1,
        "pharma": 1, "drug": 1, "health record": 1, "medical history": 1,
        "claim": 1,
    },
    "TMT": {
        # High-value signals (weight 2)
        "subscriber": 2, "5g": 2, "ott": 2, "streaming": 2,
        "saas": 2, "api platform": 2,
        # Generic signals (weight 1)
        "telecom": 1, "telco": 1, "network": 1,
        "sim": 1, "4g": 1, "broadband": 1,
        "video": 1, "content": 1, "media": 1,
        "subscription": 1, "plan": 1, "recharge": 1,
        "cdn": 1, "latency": 1, "bandwidth": 1,
        "gaming": 1, "ads": 1, "campaign": 1,
        "platform": 1, "cloud service": 1,
    },
}

# Critical override signals — ANY match forces MCS (Consumer / Retail)
# This takes precedence over BFSI keywords like "payment" or "transaction".
# NOTE: "product" is intentionally excluded — it is too generic and appears in
# BFSI BRDs ("loan product", "banking product") causing false retail override.
_RETAIL_OVERRIDE_SIGNALS: List[str] = [
    "cart", "checkout", "catalogue", "pdp", "plp", "marketplace", "seller",
    "shopping cart", "add to cart", "product catalogue", "product listing",
]

# Confidence threshold — below this the domain is flagged as "Unknown (Needs Review)"
_DOMAIN_CONFIDENCE_THRESHOLD: float = 0.30

# Enterprise-level peak concentration table
# Key: enterprise category key
_ENTERPRISE_PEAK_CONCENTRATION: Dict[str, float] = {
    "BFSI":       0.225,   # 20–25% range, use midpoint
    "MCS":        0.40,    # ~40% — catalogue / evening + sale drops
    "Healthcare": 0.20,    # OPD morning + evening shift
    "TMT":        0.20,    # configurable default
    "Unknown":    0.20,    # configurable default
}

# UIDAI/eKYC explicit BRD evidence keywords (required for india_api_ceiling = True)
_UIDAI_EKYC_SIGNALS: List[str] = [
    "uidai", "ekyc", "ekYC", "e-kyc", "aadhaar authentication",
    "aadhar verification", "aadhaar otp", "aadhaar xml", "digilocker",
    "account aggregator", "aa framework",
]

# ─────────────────────────────────────────────────────────────────────────────
# CONSTANTS (legacy — retained for backward compatibility with Layer 4)
# ─────────────────────────────────────────────────────────────────────────────

# Portal-type signal keywords
_TRANSACTIONAL_SIGNALS = [
    "application form", "multi-step form", "kyc", "ekYC", "ekyc",
    "cibil", "credit bureau", "bureau pull", "uidai", "aadhaar",
    "document upload", "eligibility check", "loan application",
    "card application", "form submission", "otp verification",
    "identity verification", "digital onboarding", "account opening",
    "insurance application", "claim submission", "tax filing",
    "registration form", "permit application", "patient registration",
    "7 step", "7-step", "multi step", "wizard",
]

_CATALOGUE_SIGNALS = [
    "product catalogue", "browse", "shopping cart", "add to cart",
    "checkout", "sku", "product listing", "search results",
    "storefront", "marketplace", "wishlist", "flash sale",
    "product page", "category page", "recommendation engine",
    "order history", "customer order",
]

_ADMIN_SIGNALS = [
    "admin console", "admin panel", "admin portal", "configuration",
    "user management", "audit log", "super admin", "role management",
    "dashboard", "reporting module", "bulk upload", "tenant management",
]

# Geography detection signals → (geography_key, timezone, display_name)
_GEOGRAPHY_SIGNALS: List[Dict[str, Any]] = [
    {
        "key": "india",
        "tz": "IST",
        "display": "India (IST, UTC +5:30)",
        "keywords": [
            "india", "indian", "inr", "rupee", "uidai", "aadhaar", "aadhar",
            "rbi", "sebi", "irda", "pan card", "pan number", "ap-south-1",
            "mumbai", "delhi", "bangalore", "bengaluru", "hyderabad", "chennai",
            "kolkata", "pune", "india stack", "digilocker", "account aggregator",
            "neft", "rtgs", "imps", "upi", "bhim", "nach", "npci",
        ],
    },
    {
        "key": "uk",
        "tz": "GMT",
        "display": "United Kingdom (GMT/BST, UTC 0/+1)",
        "keywords": [
            "united kingdom", "uk", "gbp", "pound sterling", "fca", "pra",
            "bank of england", "eu-west-2", "london", "manchester", "scotland",
            "wales", "hmrc", "nhs", "dvla", "ico",
        ],
    },
    {
        "key": "usa",
        "tz": "EST",
        "display": "United States (EST/PST, UTC -5/-8)",
        "keywords": [
            "united states", "usa", "us dollar", "usd", "fdic", "frb",
            "federal reserve", "finra", "sec usa", "us-east-1", "us-west-2",
            "social security", "ssn", "irs", "new york", "california",
            "texas", "florida", "cfpb",
        ],
    },
    {
        "key": "south_africa",
        "tz": "SAST",
        "display": "South Africa (SAST, UTC +2)",
        "keywords": [
            "south africa", "south african", "zar", "rand", "sarb",
            "south african reserve bank", "fsca", "johannesburg", "cape town",
            "durban", "fica", "rica", "afrikaans",
        ],
    },
    {
        "key": "australia",
        "tz": "AEST",
        "display": "Australia (AEST, UTC +10)",
        "keywords": [
            "australia", "australian", "aud", "apra", "asic", "rba",
            "ap-southeast-2", "sydney", "melbourne", "brisbane",
        ],
    },
    {
        "key": "uae",
        "tz": "GST",
        "display": "UAE (GST, UTC +4)",
        "keywords": [
            "uae", "united arab emirates", "aed", "dirham", "cbuae",
            "me-central-1", "dubai", "abu dhabi", "dfsa",
        ],
    },
]

# Domains for which operational user tiers should be calculated
_OPERATIONAL_USER_DOMAINS = {
    "financial_services", "banking_core", "insurance",
    "healthcare", "government_public_sector", "enterprise_admin_platform",
}

# Operational role keywords + default concurrent headcounts
_OPERATIONAL_ROLE_DEFAULTS: List[Dict[str, Any]] = [
    {"role": "Sales / Field Agents",        "keywords": ["sales agent", "field agent", "relationship manager", "rm"],          "default_concurrent": 200},
    {"role": "Credit Analysts / Operations","keywords": ["credit analyst", "credit ops", "operations analyst", "underwriter"], "default_concurrent": 80},
    {"role": "Compliance / Fraud Officers", "keywords": ["compliance officer", "fraud officer", "aml analyst"],                 "default_concurrent": 20},
    {"role": "System Administrators",       "keywords": ["system admin", "sysadmin", "admin user", "super admin"],              "default_concurrent": 10},
]

# Geography-aware peak traffic concentration table (fraction of daily visitors in single peak hour)
# Key: (domain, geography), fallback: ("*", geography) then ("*", "*")
_PEAK_CONCENTRATION: Dict[Any, float] = {
    ("financial_services",     "india"):        0.25,  # Two IST peaks: 10-13 + 18-21
    ("financial_services",     "generic"):      0.20,
    ("banking_core",           "india"):        0.25,
    ("banking_core",           "generic"):      0.20,
    ("insurance",              "india"):        0.20,
    ("insurance",              "generic"):      0.18,
    ("ecommerce_retail",       "india"):        0.40,
    ("ecommerce_retail",       "generic"):      0.40,  # Evening + sale drops
    ("healthcare",             "generic"):      0.20,  # OPD morning + evening shift
    ("government_public_sector","india"):       0.20,
    ("government_public_sector","generic"):     0.18,  # Business hours, deadline spikes
    ("logistics_transportation","generic"):     0.35,  # Morning dispatch window
    ("capital_markets_trading", "generic"):     0.30,  # Market open/close windows
    ("*",                      "india"):        0.22,
    ("*",                      "generic"):      0.20,
}

# India API ceilings — fine-grained domains eligible for UIDAI eKYC ceiling check.
# Actual flag is only set when EXPLICIT UIDAI/eKYC evidence is found in the BRD.
_INDIA_API_CEILING_DOMAINS = {"financial_services", "banking_core", "insurance"}

# ─────────────────────────────────────────────────────────────────────────────
# DATA CLASS
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class DomainClassification:
    """Structured output of the pre-flight BRD classifier."""

    # ── Legacy fields (backward compatible with Layer 4) ──────────────────
    portal_type: str            = "generic"         # transactional_application | catalogue_ecommerce | admin_portal | generic
    portal_type_confidence: str = "LOW"             # HIGH | MEDIUM | LOW
    domain: str                 = "generic"         # fine-grained domain key (from Layer 1)
    domain_confidence: str      = "LOW"
    geography: str              = "not_provided"    # india | uk | usa | south_africa | not_provided
    geography_tz: str           = "Not Provided"
    geography_display: str      = "Not Provided"
    peak_concentration: float   = 0.20             # fraction of daily in peak hour
    operational_users: List[Dict[str, Any]] = field(default_factory=list)
    operational_users_total_cu: int = 0
    india_api_ceiling: bool     = False             # True ONLY with explicit UIDAI/eKYC BRD evidence
    raw_scores: Dict[str, Any]  = field(default_factory=dict)

    # ── New enterprise fields ──────────────────────────────────────────────
    mapped_domain: str          = "Unknown (Needs Review)"     # one of ENTERPRISE_DOMAIN_LABELS values
    detected_subdomain: str     = "Unknown / Generic"          # free-text subdomain
    application_type: str       = "Context-Driven Application" # derived from domain + portal_type
    algorithm_routing: str      = "Path B – MAU → DAU → Peak → Little's Law"
    uidai_ekyc_applicable: str  = "Not Applicable"            # human-readable eKYC status
    enterprise_domain_key: str  = "Unknown"                   # BFSI | MCS | Healthcare | TMT | Unknown


# ─────────────────────────────────────────────────────────────────────────────
# CLASSIFIER
# ─────────────────────────────────────────────────────────────────────────────

class DomainClassifier:
    """
    Pre-flight BRD classifier (Step 0 of the CPM pipeline).

    Usage::
        from layer0.domain_classifier import DomainClassifier
        clf = DomainClassifier(brd_text_sample=text[:5000], llm_client=llm)
        result = clf.classify()

    Rule-based detection runs first (keyword frequency).
    LLM enrichment is called only when confidence is LOW and an LLM is available.
    """

    def __init__(
        self,
        brd_text_sample: str,
        full_text: Optional[str] = None,
        llm_client: Optional[Any] = None,
    ) -> None:
        """
        Parameters
        ----------
        brd_text_sample : str
            First ~5 000 characters of the BRD (used for fast rule-based scan).
        full_text : str, optional
            Full BRD text — used for deeper operational-user headcount parsing.
        llm_client : LLMClient, optional
            Layer 2 LLMClient instance.  Used for LLM enrichment when confidence is LOW.
        """
        self._sample = brd_text_sample.lower()
        self._full   = (full_text or brd_text_sample).lower()
        self._llm    = llm_client
        self._result = DomainClassification()

    # ── Public API ─────────────────────────────────────────────────────────

    def classify(self) -> Dict[str, Any]:
        """Run all classification dimensions and return a dict."""
        self._classify_portal_type()
        self._classify_enterprise_domain()   # NEW: BRD-driven 4-tier enterprise classification
        self._classify_geography()
        self._extract_operational_users()
        self._derive_peak_concentration()
        self._flag_india_api_ceiling()
        self._derive_application_type()
        self._derive_algorithm_routing()

        # LLM enrichment when low confidence (non-blocking)
        if self._result.portal_type_confidence == "LOW" and self._llm is not None:
            self._llm_enrich_portal_type()

        return self._to_dict()

    # ── Step 1: Portal type ────────────────────────────────────────────────

    def _classify_portal_type(self) -> None:
        transactional_hits = sum(
            1 for sig in _TRANSACTIONAL_SIGNALS if sig.lower() in self._sample
        )
        catalogue_hits = sum(
            1 for sig in _CATALOGUE_SIGNALS if sig.lower() in self._sample
        )
        admin_hits = sum(
            1 for sig in _ADMIN_SIGNALS if sig.lower() in self._sample
        )

        self._result.raw_scores["portal_type"] = {
            "transactional": transactional_hits,
            "catalogue":     catalogue_hits,
            "admin":         admin_hits,
        }

        scores = {
            "transactional_application": transactional_hits,
            "catalogue_ecommerce":       catalogue_hits,
            "admin_portal":              admin_hits,
        }
        best = max(scores, key=lambda k: scores[k])
        best_score = scores[best]
        second_best = sorted(scores.values(), reverse=True)[1]

        if best_score == 0:
            self._result.portal_type = "generic"
            self._result.portal_type_confidence = "LOW"
        elif best_score >= 4 and best_score > second_best:
            self._result.portal_type = best
            self._result.portal_type_confidence = "HIGH"
        elif best_score >= 2:
            self._result.portal_type = best
            self._result.portal_type_confidence = "MEDIUM"
        else:
            self._result.portal_type = best
            self._result.portal_type_confidence = "LOW"

    # ── Step 1b: Enterprise domain (BRD-driven, weighted) ─────────────────

    def _classify_enterprise_domain(self) -> None:
        """
        Classify BRD into one of 4 enterprise domains using weighted keyword scoring.

        Rules (in priority order):
        1. RETAIL OVERRIDE: ANY of [cart, checkout, catalogue, product, pdp,
           marketplace, seller] → FORCE MCS (Consumer / Retail).
        2. WEIGHTED SCORING: Count weighted keyword matches per enterprise domain.
        3. CONFIDENCE CHECK: If winning score / total < threshold → Unknown.
        4. SELECT highest-scoring domain.
        """
        text = self._sample

        # ── Rule 1: Critical retail override ──────────────────────────────
        retail_override_hit = [sig for sig in _RETAIL_OVERRIDE_SIGNALS if sig in text]
        if retail_override_hit:
            self._result.mapped_domain = ENTERPRISE_DOMAIN_LABELS["MCS"]
            self._result.enterprise_domain_key = "MCS"
            self._result.detected_subdomain = "Retail / E-commerce"
            self._result.raw_scores["enterprise_domain"] = {
                "retail_override": True,
                "override_signals": retail_override_hit,
            }
            return

        # ── Rule 2: Weighted keyword scoring ──────────────────────────────
        scores: Dict[str, int] = {key: 0 for key in _ENTERPRISE_DOMAIN_KEYWORDS}
        match_counts: Dict[str, List[str]] = {key: [] for key in _ENTERPRISE_DOMAIN_KEYWORDS}

        for domain_key, keywords in _ENTERPRISE_DOMAIN_KEYWORDS.items():
            for kw, weight in keywords.items():
                if kw.lower() in text:
                    scores[domain_key] += weight
                    match_counts[domain_key].append(kw)

        total_score = sum(scores.values())
        self._result.raw_scores["enterprise_domain"] = {
            "scores": dict(scores),
            "matches": {k: v for k, v in match_counts.items() if v},
            "total_score": total_score,
            "retail_override": False,
        }

        best_key = max(scores, key=lambda k: scores[k])
        best_score = scores[best_key]

        # ── Rule 3: Confidence gate ────────────────────────────────────────
        if total_score == 0 or best_score == 0:
            self._result.mapped_domain = ENTERPRISE_DOMAIN_LABELS["Unknown"]
            self._result.enterprise_domain_key = "Unknown"
            self._result.detected_subdomain = "Unknown / Generic"
            return

        confidence = best_score / total_score if total_score > 0 else 0
        self._result.raw_scores["enterprise_domain"]["confidence"] = round(confidence, 3)

        if confidence < _DOMAIN_CONFIDENCE_THRESHOLD:
            self._result.mapped_domain = ENTERPRISE_DOMAIN_LABELS["Unknown"]
            self._result.enterprise_domain_key = "Unknown"
            self._result.detected_subdomain = "Needs Review"
            return

        # ── Rule 4: Select winning domain ─────────────────────────────────
        self._result.mapped_domain = ENTERPRISE_DOMAIN_LABELS.get(best_key, ENTERPRISE_DOMAIN_LABELS["Unknown"])
        self._result.enterprise_domain_key = best_key

        # Derive subdomain from enterprise key (will be overridden by fine-grained
        # domain injection from Layer 1 in classify_brd() when available)
        subdomain_defaults = {
            "BFSI":       "Financial Services / Banking",
            "MCS":        "Manufacturing / Consumer Services",
            "Healthcare": "Healthcare & Life Sciences",
            "TMT":        "Technology / Telecom / Media",
        }
        self._result.detected_subdomain = subdomain_defaults.get(best_key, "Unknown / Generic")

    # ── Step 1c: Application type (derived) ───────────────────────────────

    def _derive_application_type(self) -> None:
        """Derive human-readable application type from enterprise domain + portal type."""
        ek = self._result.enterprise_domain_key
        pt = self._result.portal_type
        sub = self._result.detected_subdomain.lower()

        # Retail / E-commerce override
        if ek == "MCS" and ("retail" in sub or "e-commerce" in sub or "ecommerce" in sub):
            self._result.application_type = "Catalogue / E-commerce Platform"
        elif ek == "BFSI":
            self._result.application_type = "Transactional System"
        elif ek == "Healthcare":
            self._result.application_type = "Clinical / Patient Management System"
        elif ek == "TMT":
            self._result.application_type = "Platform / Digital Services"
        elif ek == "MCS":
            self._result.application_type = "Consumer / Commerce Platform"
        else:
            self._result.application_type = "Context-Driven Application"

    # ── Step 1d: Algorithm routing (derived) ──────────────────────────────

    def _derive_algorithm_routing(self) -> None:
        """
        Derive algorithm routing path.
        - MCS (Retail): always Path B – MAU → DAU → Peak → Little's Law
        - BFSI (transactional): Path A only if explicitly transactional portal
        - Others: Path B default
        """
        ek = self._result.enterprise_domain_key
        pt = self._result.portal_type

        if ek == "MCS":
            self._result.algorithm_routing = "Path B – MAU → DAU → Peak → Little's Law"
        elif ek == "BFSI" and pt == "transactional_application":
            self._result.algorithm_routing = "Path A – Transactional Application Model"
        else:
            self._result.algorithm_routing = "Path B – MAU → DAU → Peak → Little's Law"

    # ── Step 2: Geography ─────────────────────────────────────────────────

    def _classify_geography(self) -> None:
        """
        Extract geography ONLY from BRD text.
        Strict rule: NEVER default location.  If no geography signals found,
        geography = "not_provided" and display = "Not Provided".
        """
        geo_scores: Dict[str, int] = {}
        for geo in _GEOGRAPHY_SIGNALS:
            hits = sum(1 for kw in geo["keywords"] if kw in self._sample)
            geo_scores[geo["key"]] = hits

        self._result.raw_scores["geography"] = geo_scores

        best_key = max(geo_scores, key=lambda k: geo_scores[k])
        best_hits = geo_scores[best_key]

        if best_hits == 0:
            # STRICT: Do NOT default — geography not found in BRD
            self._result.geography         = "not_provided"
            self._result.geography_tz      = "Not Provided"
            self._result.geography_display = "Not Provided"
        else:
            geo_info = next(g for g in _GEOGRAPHY_SIGNALS if g["key"] == best_key)
            self._result.geography         = best_key
            self._result.geography_tz      = geo_info["tz"]
            self._result.geography_display = geo_info["display"]

    # ── Step 3: Operational users ─────────────────────────────────────────

    def _extract_operational_users(self) -> None:
        """
        Extract operational user tiers (agents, analysts, admins) from BRD.

        Two passes:
        1. Named headcount — looks for pattern: '<number> <role_keyword>'
        2. Default injection — if domain is BFSI/Healthcare and no headcounts
           found, inject domain defaults labelled as DEFAULT provenance.
        """
        users: List[Dict[str, Any]] = []
        total_cu = 0

        for role_def in _OPERATIONAL_ROLE_DEFAULTS:
            matched_count: Optional[int] = None

            # Pass 1: explicit headcount in BRD
            for kw in role_def["keywords"]:
                # Pattern: digits before or after keyword (within 40 chars)
                patterns = [
                    rf"(\d[\d,]+)\s+{re.escape(kw)}",  # "200 sales agents"
                    rf"{re.escape(kw)}\s+[:\-–]\s*(\d[\d,]+)",  # "sales agents: 200"
                    rf"{re.escape(kw)}.*?(\d[\d,]+)",   # "team of sales agents (200)"
                ]
                for pat in patterns:
                    m = re.search(pat, self._full, re.IGNORECASE)
                    if m:
                        try:
                            matched_count = int(m.group(1).replace(",", ""))
                            break
                        except (ValueError, IndexError):
                            pass
                if matched_count is not None:
                    break

            # Pass 2: default injection (only for operational user domains)
            domain = self._result.domain if self._result.domain != "generic" else ""
            if matched_count is None:
                # Only inject defaults if a role keyword appears at all in full text
                role_mentioned = any(kw in self._full for kw in role_def["keywords"])
                if role_mentioned:
                    matched_count = role_def["default_concurrent"]
                    provenance = "DEFAULT"
                else:
                    continue  # role not relevant for this BRD
            else:
                provenance = "BRD_EXTRACTED"

            users.append({
                "role":       role_def["role"],
                "concurrent": matched_count,
                "provenance": provenance,
            })
            total_cu += matched_count

        self._result.operational_users = users
        self._result.operational_users_total_cu = total_cu

    # ── Step 4: Peak concentration ────────────────────────────────────────

    def _derive_peak_concentration(self) -> None:
        """
        Derive peak concentration using enterprise domain categories:
        - MCS (Retail)  → ~40%
        - BFSI          → 20–25% (midpoint 22.5%)
        - Healthcare    → 20%
        - TMT           → 20%
        - Unknown       → 20% (configurable)

        Falls back to fine-grained legacy table if enterprise key not resolved.
        """
        ek  = self._result.enterprise_domain_key
        domain  = self._result.domain
        geo     = self._result.geography

        # Enterprise-driven primary lookup
        if ek and ek != "Unknown":
            self._result.peak_concentration = _ENTERPRISE_PEAK_CONCENTRATION.get(ek, 0.20)
            return

        # Fallback: legacy fine-grained table (for edge cases)
        conc = (
            _PEAK_CONCENTRATION.get((domain, geo))
            or _PEAK_CONCENTRATION.get((domain, "generic"))
            or _PEAK_CONCENTRATION.get(("*", geo))
            or _PEAK_CONCENTRATION.get(("*", "generic"), 0.20)
        )
        self._result.peak_concentration = conc

    # ── Step 5: India API ceiling flag ───────────────────────────────────

    def _flag_india_api_ceiling(self) -> None:
        """
        Set india_api_ceiling = True ONLY when ALL three conditions are met:
        1. Geography is explicitly India (detected from BRD text, not defaulted)
        2. Enterprise domain is BFSI (or fine-grained domain is BFSI category)
        3. UIDAI / eKYC keyword explicitly present in the BRD text

        Removes the hardcoded "UIDAI eKYC rate limit applies" default.
        """
        geo_is_india = (self._result.geography == "india")
        domain_is_bfsi = (
            self._result.enterprise_domain_key == "BFSI"
            or self._result.domain in _INDIA_API_CEILING_DOMAINS
        )
        uidai_explicit = any(sig in self._full for sig in _UIDAI_EKYC_SIGNALS)

        applies = geo_is_india and domain_is_bfsi and uidai_explicit
        self._result.india_api_ceiling = applies
        self._result.uidai_ekyc_applicable = (
            "Applicable – UIDAI eKYC rate limit: 100 calls/min"
            if applies
            else "Not Applicable"
        )

    # ── Optional LLM enrichment ───────────────────────────────────────────

    def _llm_enrich_portal_type(self) -> None:
        """
        Ask the LLM to disambiguate portal type when rule-based confidence is LOW.
        Fails silently — result stays as rule-based output if LLM unavailable.
        """
        try:
            system = (
                "You are a performance engineering analyst. Given a BRD excerpt, "
                "classify the portal type as ONE of: "
                "transactional_application | catalogue_ecommerce | admin_portal | generic. "
                "Return ONLY a JSON object: "
                "{\"portal_type\": \"<value>\", \"confidence\": \"HIGH|MEDIUM|LOW\", \"rationale\": \"<1 sentence>\"}. "
                "No markdown, no preamble."
            )
            user = f"BRD excerpt:\n{self._sample[:3000]}\n\nClassify portal type:"
            response = self._llm.call(system, user)

            import json as _json
            raw = re.sub(r"```[a-z]*\n?", "", response).strip()
            parsed = _json.loads(raw)

            pt = parsed.get("portal_type", "").strip().lower().replace(" ", "_")
            valid_types = {"transactional_application", "catalogue_ecommerce", "admin_portal", "generic"}
            if pt in valid_types:
                self._result.portal_type = pt
                self._result.portal_type_confidence = parsed.get("confidence", "MEDIUM")
                self._result.raw_scores["portal_type_llm_rationale"] = parsed.get("rationale", "")
        except Exception:
            pass  # Fail silently — rule-based result is used

    # ── Serialisation ─────────────────────────────────────────────────────

    def _to_dict(self) -> Dict[str, Any]:
        r = self._result
        return {
            # ── Legacy fields (backward compatible) ──────────────────────
            "portal_type":                r.portal_type,
            "portal_type_confidence":     r.portal_type_confidence,
            "domain":                     r.domain,
            "geography":                  r.geography,
            "geography_tz":               r.geography_tz,
            "geography_display":          r.geography_display,
            "peak_concentration":         r.peak_concentration,
            "operational_users":          r.operational_users,
            "operational_users_total_cu": r.operational_users_total_cu,
            "india_api_ceiling":          r.india_api_ceiling,
            "raw_scores":                 r.raw_scores,
            # ── New enterprise fields ─────────────────────────────────────
            "mapped_domain":              r.mapped_domain,
            "detected_subdomain":         r.detected_subdomain,
            "application_type":           r.application_type,
            "algorithm_routing":          r.algorithm_routing,
            "uidai_ekyc_applicable":      r.uidai_ekyc_applicable,
            "enterprise_domain_key":      r.enterprise_domain_key,
        }


# ─────────────────────────────────────────────────────────────────────────────
# CONVENIENCE FUNCTION (matches Layer 1 detect_domain signature pattern)
# ─────────────────────────────────────────────────────────────────────────────

def classify_brd(
    sections: List[Any],
    llm_client: Optional[Any] = None,
    domain: str = "generic",
) -> Dict[str, Any]:
    """
    Convenience wrapper called by main.py after Layer 1 document reading.

    Parameters
    ----------
    sections : List[DocumentSection]
        Sections from Layer 1 document reader.
    llm_client : LLMClient, optional
    domain : str
        Fine-grained domain detected by Layer 1 RAG store (used to enrich
        enterprise-level classification with the richer keyword library).

    Returns
    -------
    dict  — DomainClassification as dict with all fields populated.

    Enrichment logic (after Layer 1 domain injection):
    - Maps fine-grained domain → enterprise category (BFSI / MCS / Healthcare / TMT)
    - Overrides subdomain with fine-grained human-readable label
    - Re-derives peak concentration, algorithm routing, application type, and
      india_api_ceiling using the authoritative enterprise domain key.
    - NEVER defaults geography — returns "Not Provided" if not in BRD.
    - NEVER applies UIDAI eKYC ceiling unless explicitly evidenced in BRD.
    """
    # Build text sample from first sections (up to ~5000 chars for fast scan)
    sample_chars = []
    total = 0
    for sec in sections:
        text = str(getattr(sec, "content", "") or "")
        heading = str(getattr(sec, "heading", "") or "")
        chunk = f"{heading}\n{text}\n"
        sample_chars.append(chunk)
        total += len(chunk)
        if total >= 5000:
            break
    sample = "\n".join(sample_chars)[:6000]

    # Full text for operational-user extraction
    full_text = "\n".join(
        f"{getattr(s, 'heading', '')}\n{getattr(s, 'content', '')}"
        for s in sections
    )

    clf = DomainClassifier(
        brd_text_sample=sample,
        full_text=full_text,
        llm_client=llm_client,
    )
    result = clf.classify()

    # ── Inject fine-grained domain from Layer 1 detection ─────────────────
    result["domain"] = domain
    clf._result.domain = domain

    # ── Enrich enterprise domain from Layer 1 fine-grained domain ─────────
    # Layer 1 (RAG keyword library) is ALWAYS authoritative for enterprise domain.
    # This prevents false retail-override from generic words like "product" in BFSI BRDs.
    enterprise_key_from_l1 = FINE_DOMAIN_TO_ENTERPRISE.get(domain, "Unknown")

    if enterprise_key_from_l1 != "Unknown":
        # Layer 1's domain unconditionally overrides keyword-based enterprise detection
        clf._result.enterprise_domain_key = enterprise_key_from_l1
        clf._result.mapped_domain = ENTERPRISE_DOMAIN_LABELS.get(
            enterprise_key_from_l1, ENTERPRISE_DOMAIN_LABELS["Unknown"]
        )
        result["enterprise_domain_key"] = enterprise_key_from_l1
        result["mapped_domain"] = clf._result.mapped_domain

    # Always override subdomain with fine-grained human-readable label
    fine_subdomain = FINE_DOMAIN_TO_SUBDOMAIN.get(domain, "")
    if fine_subdomain:
        clf._result.detected_subdomain = fine_subdomain
        result["detected_subdomain"] = fine_subdomain

    # ── Re-derive enterprise-sensitive fields with correct domain ──────────
    clf._derive_peak_concentration()
    clf._flag_india_api_ceiling()
    clf._derive_application_type()
    clf._derive_algorithm_routing()

    result["peak_concentration"]    = clf._result.peak_concentration
    result["india_api_ceiling"]     = clf._result.india_api_ceiling
    result["uidai_ekyc_applicable"] = clf._result.uidai_ekyc_applicable
    result["application_type"]      = clf._result.application_type
    result["algorithm_routing"]     = clf._result.algorithm_routing

    return result
