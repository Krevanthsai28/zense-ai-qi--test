from __future__ import annotations
from src.agents.base import AgentBase


# ---------------------------------------------------------------------------
# Dimension weights for the 8-factor offline scoring model
# Each dimension contributes a score in the range noted; total drives P0–P3.
# ---------------------------------------------------------------------------
#
# Dimension               Max pts  Basis
# ─────────────────────── ───────  ──────────────────────────────────────────
# Business Impact             3    revenue / CX / statutory keywords in AC
# Functional Criticality      2    Smoke / EndToEnd / core keyword signals
# Integration & Dep. Risk     2    API / ETL + integration keyword signals
# Data Risk                   2    PII / GDPR / accuracy keywords
# Failure Blast Radius        2    multi-region / multi-role / bulk keywords
# Defect Probability          2    complex logic / legacy project state
# Environment Applicability   1    prod / UAT / critical env tags
# Usage Frequency             1    daily / high-frequency keyword signals
# ─────────────────────────────────────────────────────────────────────────
# Total max = 15
#
# Score → Priority mapping (thresholds tuned to keep P0 selective):
#   score >= 8   → P0 – Must Test  (go-live blocker / compliance / financial)
#   score  5–7   → P1 – High       (key business / critical integration)
#   score  3–4   → P2 – Medium     (secondary flows / limited users)
#   score  0–2   → P3 – Low        (informational / cosmetic / rare edge)


_BUSINESS_IMPACT_KEYWORDS = {
    # statutory / compliance / financial
    "payroll", "invoice", "payment", "billing", "tax", "vat", "gst",
    "statutory", "regulatory", "compliance", "audit", "financial",
    "revenue", "settlement", "refund", "penalty", "sla",
    # customer-experience critical
    "checkout", "order placement", "login", "authentication", "registration",
}

# Domain-specific critical keywords — each domain has its own concept of "business impact".
# A match here contributes to the business-impact dimension just like _BUSINESS_IMPACT_KEYWORDS.
_DOMAIN_BUSINESS_IMPACT_KEYWORDS: dict[str, set[str]] = {
    "healthcare": {
        "patient safety", "patient", "diagnosis", "clinical", "treatment",
        "prescription", "dosage", "lab result", "discharge", "ehr", "emr",
        "hipaa", "phi", "insurance claim", "prior authorization", "referral",
        "vital", "medication", "allergy", "icd", "cpt", "fhir", "hl7",
        "appointment", "emergency", "critical care", "chronic", "acute",
    },
    "financial_services": {
        "loan", "credit score", "interest rate", "mortgage", "wire transfer",
        "overdraft", "kyc", "aml", "anti-money laundering", "underwriting",
        "clearing", "settlement", "forex", "disbursement", "neft", "rtgs",
        "upi", "transaction", "ledger", "collateral", "beneficiary",
    },
    "telecom": {
        "subscriber", "sim card", "roaming", "data plan", "cdr",
        "mobile number", "portability", "voip", "prepaid", "postpaid",
        "recharge", "tariff", "billing", "activation", "deactivation",
        "bandwidth", "network", "outage", "service restoration",
    },
    "logistics_transportation": {
        "shipment", "dispatch", "delivery", "tracking", "freight",
        "warehouse", "customs", "carrier", "last mile", "supply chain",
        "consignment", "manifest", "bill of lading", "sla", "routes",
        "fleet", "pick and pack", "distribution", "3pl",
    },
    "manufacturing_supply_chain": {
        "work order", "production", "assembly", "bill of materials", "bom",
        "batch", "lot", "serial number", "receiving", "inspection",
        "supplier", "vendor", "rfq", "quality control", "defect", "recall",
    },
    "construction_real_estate": {
        "change order", "rfi", "submittal", "lien", "bid", "retainage",
        "substantial completion", "punch list", "lease", "rent",
        "maintenance", "permit", "safety", "compliance", "inspection",
    },
    "ecommerce_retail": {
        "checkout", "order", "cart", "payment", "refund", "return",
        "inventory", "product listing", "promotion", "shipping", "merchant",
        "fulfillment", "coupon", "discount", "sku", "catalog",
    },
    "gaming": {
        "matchmaking", "leaderboard", "in-app purchase", "microtransaction",
        "loot box", "battle pass", "season pass", "anti-cheat", "ban",
        "account", "login", "progression", "ranking", "tournament",
        "game server", "latency", "session", "player data", "save game",
    },
}

# Domains where compliance / patient-safety / financial regulation means
# even ordinary test cases carry inherent risk → get a base score boost.
_HIGH_CRITICALITY_DOMAINS = {"healthcare", "financial_services"}
_MEDIUM_CRITICALITY_DOMAINS = {"telecom", "logistics_transportation", "manufacturing_supply_chain"}

_CRITICALITY_KEYWORDS = {
    "core", "primary", "main", "critical", "essential", "mandatory",
    "must", "required", "key", "primary flow",
}

_INTEGRATION_KEYWORDS = {
    "integration", "upstream", "downstream", "webhook", "callback",
    "third-party", "external system", "api call", "etl", "pipeline",
    "sync", "feed", "interface", "message queue", "event",
}

_DATA_RISK_KEYWORDS = {
    "pii", "gdpr", "personal data", "sensitive", "confidential",
    "ssn", "credit card", "password", "token", "secret", "phi",
    "data accuracy", "data integrity", "corruption", "loss",
    "masked", "encrypted", "anonymised", "de-identified",
}

_BLAST_RADIUS_KEYWORDS = {
    "all users", "all tenants", "every customer", "all regions",
    "bulk", "batch", "mass", "global", "enterprise-wide",
    "cross-module", "end-to-end", "platform",
}

_DEFECT_PROBABILITY_KEYWORDS = {
    "complex", "conditional", "state machine", "state transition",
    "concurrency", "race condition", "async", "retry", "timeout",
    "calculation", "formula", "algorithm", "rounding",
    "unauthorized", "permission", "role-based", "access control",
}

_HIGH_FREQUENCY_KEYWORDS = {
    "daily", "every day", "frequent", "real-time", "always",
    "high volume", "peak", "every transaction", "per request",
}


def _score_test_case(tc: dict, project_state: str) -> tuple[int, str]:
    """Return (score, priority_reason) using the 8-dimension model."""
    ac = (tc.get("ac_text") or "").lower()
    title = (tc.get("title") or "").lower()
    description = (tc.get("description") or "").lower()
    expected = (tc.get("expected_result") or "").lower()
    # Broaden text corpus: include description and expected_result alongside ac_text
    text = f"{ac} {title} {description} {expected}"
    tags = {t.lower() for t in tc.get("tags", [])}
    layer = tc.get("test_case_layer", "")
    scenario = tc.get("scenario_type", "")
    exec_tags = set(tc.get("execution_tags") or [])
    functional_test_type = (tc.get("functional_test_type") or "").strip()
    nft = (tc.get("non_functional_type") or "").lower()
    # Normalise domain: A5 stamps it as title-case (e.g. "Healthcare"), normalise to snake_case key
    domain_raw = (tc.get("domain") or "").lower().replace(" ", "_")
    reasons: list[str] = []

    # Fast-path: Smoke and Sanity tests are gate-level blockers — always P0.
    if functional_test_type in {"Smoke", "Sanity"} or "Smoke" in exec_tags:
        return 8, f"forced-P0: {functional_test_type or 'Smoke tag'} is a go-live gate"

    # Domain baseline boost — regulated / high-stakes domains raise the floor so
    # even generic test cases in those domains don't unfairly land at P3.
    # High criticality (healthcare, financial): +2 base
    # Medium criticality (telecom, logistics, manufacturing): +1 base
    domain_boost = 0
    if any(domain_raw.startswith(d) for d in _HIGH_CRITICALITY_DOMAINS):
        domain_boost = 2
        reasons.append(f"domain-baseline=+2 ({domain_raw})")
    elif any(domain_raw.startswith(d) for d in _MEDIUM_CRITICALITY_DOMAINS):
        domain_boost = 1
        reasons.append(f"domain-baseline=+1 ({domain_raw})")

    # 1. Business Impact (0–3)
    # Check generic keywords first, then domain-specific keyword set.
    bi = 0
    domain_keywords = _DOMAIN_BUSINESS_IMPACT_KEYWORDS.get(domain_raw, set())
    if any(k in text for k in _BUSINESS_IMPACT_KEYWORDS) or any(k in text for k in domain_keywords):
        bi = 2
    if any(k in text for k in {"payroll", "payment", "invoice", "statutory", "regulatory", "compliance", "revenue"}):
        bi = 3
    # Domain-specific high-impact override — critical clinical/financial terms always bi=3
    if domain_raw.startswith("healthcare") and any(k in text for k in {"patient safety", "hipaa", "phi", "medication", "emergency", "critical care"}):
        bi = 3
    if domain_raw.startswith("financial") and any(k in text for k in {"kyc", "aml", "anti-money laundering", "wire transfer", "cleared", "settlement"}):
        bi = 3
    if bi:
        reasons.append(f"business-impact={bi}")

    # 2. Functional Criticality (0–2)
    # functional_test_type (Smoke, Sanity, Regression) is a first-class signal from A5
    fc = 0
    if "Smoke" in exec_tags or functional_test_type == "Smoke":
        fc = 2
    elif "E2E" in exec_tags or "Integration" in exec_tags or functional_test_type in {"Sanity", "Regression"}:
        fc = 2
    elif any(k in text for k in _CRITICALITY_KEYWORDS):
        fc = 1
    if fc:
        reasons.append(f"functional-criticality={fc}")

    # 3. Integration & Dependency Risk (0–2)
    ir = 0
    if layer in {"API", "ETL"}:
        ir += 1
    if any(k in text for k in _INTEGRATION_KEYWORDS):
        ir = min(ir + 1, 2)
    if ir:
        reasons.append(f"integration-risk={ir}")

    # 4. Data Risk (0–2)
    dr = 0
    if nft == "security" or functional_test_type == "Security":
        dr = 2
    elif any(k in text for k in _DATA_RISK_KEYWORDS):
        dr = 2
    if dr:
        reasons.append(f"data-risk={dr}")

    # 5. Failure Blast Radius (0–2)
    br = 0
    if any(k in text for k in _BLAST_RADIUS_KEYWORDS):
        br = 1
    if "E2E" in exec_tags or "Integration" in exec_tags:
        br = min(br + 1, 2)
    if br:
        reasons.append(f"blast-radius={br}")

    # 6. Defect Probability (0–2)
    dp = 0
    if scenario in {"Negative", "Exception Handling"}:
        dp += 1
    if project_state == "Brownfield":
        dp += 1
    if any(k in text for k in _DEFECT_PROBABILITY_KEYWORDS):
        dp = min(dp + 1, 2)
    dp = min(dp, 2)
    if dp:
        reasons.append(f"defect-probability={dp}")

    # 7. Environment Applicability (0–1)
    ea = 0
    if "prod" in tags or "production" in tags or "uat" in tags or "critical" in tags or "UAT" in exec_tags:
        ea = 1
    if ea:
        reasons.append(f"env-applicability={ea}")

    # 8. Usage Frequency (0–1)
    uf = 0
    if any(k in text for k in _HIGH_FREQUENCY_KEYWORDS):
        uf = 1
    if uf:
        reasons.append(f"usage-frequency={uf}")

    score = bi + fc + ir + dr + br + dp + ea + uf + domain_boost
    reason_str = "; ".join(reasons) if reasons else "low signal across all dimensions"
    return score, reason_str


def _score_to_priority(score: int) -> str:
    if score >= 8:
        return "P0"
    if score >= 5:
        return "P1"
    if score >= 3:
        return "P2"
    return "P3"


def _derive_automation_hint(tc: dict) -> str:
    """
    Multi-signal automation classification.

    Rules applied in priority order:

    1. UAT execution tag  → "No"   (user-acceptance is inherently manual)
    2. Smoke / Regression / E2E tags → "Yes"  (CI gate; must be automated)
    3. API / Database / ETL layer  → "Yes"   (script-friendly, no visual dep)
    4. non_functional_type == performance → "Yes"  (k6 / JMeter / Gatling)
    5. non_functional_type == security    → "Maybe" (mix of scanners + pentest)
    6. non_functional_type == compatibility → "Maybe" (cross-browser varies)
    7. UI layer + Positive scenario → "Yes"  (stable happy-path, high ROI)
    8. UI layer + anything else     → "Maybe" (edge/exception UI flows are fragile)
    9. fallthrough                  → "Maybe"
    """
    layer = tc.get("test_case_layer", "")
    scenario = tc.get("scenario_type", "")
    nft = (tc.get("non_functional_type") or "").lower()
    exec_tags = set(tc.get("execution_tags") or [])

    if "UAT" in exec_tags:
        return "No"
    if exec_tags & {"Smoke", "Regression", "E2E"}:
        return "Yes"
    if layer in {"API", "Database", "ETL"}:
        return "Yes"
    if nft == "performance":
        return "Yes"
    if nft in {"security", "compatibility"}:
        return "Maybe"
    if layer == "UI":
        return "Yes" if scenario == "Positive" else "Maybe"
    return "Maybe"


class A6Prioritization(AgentBase):
    def __init__(self, base_dir):
        super().__init__(base_dir, "A6 Prioritization - Offline.updated.json")

    def execute(self, test_cases: list[dict], project_state: str) -> dict:
        for tc in test_cases:
            score, reason = _score_test_case(tc, project_state)
            tc["priority"] = _score_to_priority(score)
            tc["priority_reason"] = reason
            tc["risk_score"] = score

            tc["automation_hint"] = _derive_automation_hint(tc)
            tc["automated"] = tc["automation_hint"]
        return {"test_cases": test_cases}
