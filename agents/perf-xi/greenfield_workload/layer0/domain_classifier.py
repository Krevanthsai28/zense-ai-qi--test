"""
Layer 0 — BRD Pre-flight Domain & Geography Classifier
=======================================================
Step 0 of the prompt-engineered CPM pipeline.

Performs four classification dimensions on raw BRD text BEFORE the RAG
indexing and extraction layers run.  The outputs drive algorithm routing
in Layer 4 (PATH A: Transactional vs PATH B: Catalogue).

Classifications produced:
  portal_type      — "transactional_application" | "catalogue_ecommerce" |
                     "admin_portal" | "generic"
  domain           — one of the 17 domain keys from config/settings.py
  geography        — "india" | "uk" | "usa" | "south_africa" | "generic"
  geography_tz     — timezone string (e.g. "IST", "GMT", "EST")
  peak_concentration — float: fraction of daily traffic in the single peak hour
  operational_users  — List[dict] — agents/analysts/admins with headcount
  india_api_ceiling  — bool: True when geography=india + domain is BFSI/banking
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

# ─────────────────────────────────────────────────────────────────────────────
# CONSTANTS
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
        "display": "India (IST)",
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
        "display": "UK (GMT/BST)",
        "keywords": [
            "united kingdom", "uk", "gbp", "pound sterling", "fca", "pra",
            "bank of england", "eu-west-2", "london", "manchester", "scotland",
            "wales", "hmrc", "nhs", "dvla", "ico",
        ],
    },
    {
        "key": "usa",
        "tz": "EST",
        "display": "USA (EST/PST)",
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
        "display": "South Africa (SAST)",
        "keywords": [
            "south africa", "south african", "zar", "rand", "sarb",
            "south african reserve bank", "fsca", "johannesburg", "cape town",
            "durban", "fica", "rica", "afrikaans",
        ],
    },
    {
        "key": "australia",
        "tz": "AEST",
        "display": "Australia (AEST)",
        "keywords": [
            "australia", "australian", "aud", "apra", "asic", "rba",
            "ap-southeast-2", "sydney", "melbourne", "brisbane",
        ],
    },
    {
        "key": "uae",
        "tz": "GST",
        "display": "UAE (GST)",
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

# India API ceilings — domains that trigger UIDAI eKYC ceiling check
_INDIA_API_CEILING_DOMAINS = {"financial_services", "banking_core", "insurance"}

# ─────────────────────────────────────────────────────────────────────────────
# DATA CLASS
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class DomainClassification:
    """Structured output of the pre-flight BRD classifier."""

    portal_type: str            = "generic"         # transactional_application | catalogue_ecommerce | admin_portal | generic
    portal_type_confidence: str = "LOW"             # HIGH | MEDIUM | LOW
    domain: str                 = "generic"         # domain key from config/settings.py
    domain_confidence: str      = "LOW"
    geography: str              = "generic"         # india | uk | usa | south_africa | generic
    geography_tz: str           = "UTC"
    geography_display: str      = "Generic (UTC)"
    peak_concentration: float   = 0.20             # fraction of daily in peak hour
    operational_users: List[Dict[str, Any]] = field(default_factory=list)
    operational_users_total_cu: int = 0
    india_api_ceiling: bool     = False
    raw_scores: Dict[str, Any]  = field(default_factory=dict)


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
        """Run all four classification dimensions and return a dict."""
        self._classify_portal_type()
        self._classify_geography()
        self._extract_operational_users()
        self._derive_peak_concentration()
        self._flag_india_api_ceiling()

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

    # ── Step 2: Geography ─────────────────────────────────────────────────

    def _classify_geography(self) -> None:
        geo_scores: Dict[str, int] = {}
        for geo in _GEOGRAPHY_SIGNALS:
            hits = sum(1 for kw in geo["keywords"] if kw in self._sample)
            geo_scores[geo["key"]] = hits

        self._result.raw_scores["geography"] = geo_scores

        best_key = max(geo_scores, key=lambda k: geo_scores[k])
        best_hits = geo_scores[best_key]

        if best_hits == 0:
            self._result.geography        = "generic"
            self._result.geography_tz     = "UTC"
            self._result.geography_display = "Generic (UTC)"
        else:
            geo_info = next(g for g in _GEOGRAPHY_SIGNALS if g["key"] == best_key)
            self._result.geography        = best_key
            self._result.geography_tz     = geo_info["tz"]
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
        domain  = self._result.domain
        geo     = self._result.geography

        conc = (
            _PEAK_CONCENTRATION.get((domain, geo))
            or _PEAK_CONCENTRATION.get((domain, "generic"))
            or _PEAK_CONCENTRATION.get(("*", geo))
            or _PEAK_CONCENTRATION.get(("*", "generic"), 0.20)
        )
        self._result.peak_concentration = conc

    # ── Step 5: India API ceiling flag ───────────────────────────────────

    def _flag_india_api_ceiling(self) -> None:
        self._result.india_api_ceiling = (
            self._result.geography == "india"
            and self._result.domain in _INDIA_API_CEILING_DOMAINS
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
            "portal_type":            r.portal_type,
            "portal_type_confidence": r.portal_type_confidence,
            "domain":                 r.domain,
            "geography":              r.geography,
            "geography_tz":           r.geography_tz,
            "geography_display":      r.geography_display,
            "peak_concentration":     r.peak_concentration,
            "operational_users":      r.operational_users,
            "operational_users_total_cu": r.operational_users_total_cu,
            "india_api_ceiling":      r.india_api_ceiling,
            "raw_scores":             r.raw_scores,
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
        Domain already detected by Layer 1 RAG store (used to fill in domain
        field since Layer 0 runs after Layer 1 in the pipeline).

    Returns
    -------
    dict  — DomainClassification as dict, with `domain` populated from Layer 1.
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

    # Inject domain from Layer 1 detection (richer keyword library)
    result["domain"] = domain

    # Re-derive peak concentration and india_api_ceiling with the correct domain
    clf._result.domain = domain
    clf._derive_peak_concentration()
    clf._flag_india_api_ceiling()
    result["peak_concentration"] = clf._result.peak_concentration
    result["india_api_ceiling"]  = clf._result.india_api_ceiling

    return result
