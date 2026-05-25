"""
Configuration for the Greenfield Predictive Performance Design Engine.
Adjust these settings based on your machine capability.
"""

import os

# ============================================================
# LLM SETTINGS — Anthropic Claude API
# Used for: Layer 2 enriched extraction, Layer 5b narrative justification
# Set ANTHROPIC_API_KEY in your environment or .env file
# ============================================================
ANTHROPIC_API_KEY  = os.environ.get("ANTHROPIC_API_KEY", "")
ANTHROPIC_MODEL    = os.environ.get("ANTHROPIC_MODEL", "claude-sonnet-4-20250514")
LLM_MAX_TOKENS     = 2000
LLM_TEMPERATURE    = 0.1

# Ollama kept only for local embedding model (mxbai-embed-large)
MODEL_NAME         = "llama3.2"          # legacy — not used for LLM calls
OLLAMA_BASE_URL    = "http://localhost:11434"
TEMPERATURE        = 0.1

# ============================================================
# EMBEDDING MODEL (runs locally via Ollama — no HuggingFace needed)
# ============================================================
# mxbai-embed-large: 1024-dimension embeddings, runs via Ollama
# Pull it once: ollama pull mxbai-embed-large
# No HuggingFace, no external downloads, no SSL issues
EMBEDDING_MODEL = "mxbai-embed-large"

# ============================================================
# CHUNKING SETTINGS
# ============================================================
SECTION_CHUNK_SIZE = 2000       # Max characters per section-level chunk
PARAGRAPH_CHUNK_SIZE = 500      # Max characters per paragraph-level chunk
CHUNK_OVERLAP = 100             # Overlap between consecutive paragraph chunks

# ============================================================
# RAG SETTINGS
# ============================================================
CHROMA_PERSIST_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "models", "chromadb")

# --- Collection model: one collection per concern ---
# current_run   : chunks from the document uploaded in this run only
# domain_knowledge : reusable benchmark/pattern knowledge, domain-tagged
# (COLLECTION_NAME kept for backward compat but is no longer used for queries)
COLLECTION_NAME         = "brd_documents"           # legacy — not queried directly
CURRENT_RUN_COLLECTION  = "current_run"             # primary retrieval target
DOMAIN_KB_COLLECTION    = "domain_knowledge"        # secondary: same-domain only

TOP_K_RESULTS = 8               # Number of chunks to retrieve per query

# --- Domain detection keywords (used to classify input document domain) ---
# Keys become the `domain` metadata field value stored on every Chroma chunk.
# Detection: keyword frequency across the first ~5 000 chars of a document.
# The domain with the highest match count wins.
# Fallback when no domain scores > 0: "generic" (not in this dict).
# NOTE: "credit_card" is NOT a separate key — credit-card BRDs score highest
#       under "financial_services".  The _BRD_SEED_JOURNEYS guard in
#       extractor.py still uses the literal string "credit_card" so those seeds
#       are permanently disabled for all 17 new domains (by design).
DOMAIN_KEYWORDS: dict = {

    # ── 1. Healthcare & Life Sciences ────────────────────────────────────────
    "healthcare": [
        "patient", "hospital", "clinic", "ehr", "emr", "diagnosis", "prescription",
        "physician", "nurse", "lab result", "medical record", "health record",
        "appointment", "telemedicine", "telehealth", "discharge", "ward",
        "pharmacy", "dosage", "icu", "radiology", "pathology", "icd",
        "hl7", "fhir", "clinical", "care plan", "procedure", "referral",
        "insurance claim", "tpa", "prior authorization", "formulary",
        "epic", "meditech", "cerner", "athenahealth",
    ],

    # ── 2. Financial Services (cards, wallets, payments, fintech) ────────────
    "financial_services": [
        "credit card", "debit card", "card application", "card issuance",
        "credit limit", "credit score", "reward points", "card activation",
        "card holder", "annual fee", "balance transfer", "minimum due",
        "cibil", "credit bureau", "bureau pull", "kyc", "aml",
        "pci-dss", "payment gateway", "wallet", "digital payment",
        "fintech", "neobank", "bnpl", "buy now pay later",
        "visa", "mastercard", "rupay", "card scheme",
        "issuer", "acquirer", "merchant", "pos terminal",
        "recurring payment", "mandate", "upi", "bhim",
    ],

    # ── 3. Banking Core (accounts, lending, core banking) ────────────────────
    "banking_core": [
        "savings account", "current account", "account opening",
        "neft", "rtgs", "imps", "fund transfer", "fixed deposit",
        "recurring deposit", "loan", "emi", "mortgage", "overdraft",
        "core banking", "cbs", "finacle", "temenos", "flexcube",
        "branch", "atm", "netbanking", "mobile banking", "cheque",
        "bank statement", "passbook", "clearing", "swift",
        "know your customer", "cdd", "fatf",
    ],

    # ── 4. Insurance ─────────────────────────────────────────────────────────
    "insurance": [
        "policy", "premium", "claim", "underwriting", "insured",
        "policyholder", "sum assured", "renewal", "endorsement",
        "reinsurance", "actuary", "loss ratio", "tpa", "cashless",
        "nominee", "surrender", "maturity", "rider", "coinsurance",
        "motor insurance", "health insurance", "life insurance",
        "property insurance", "liability", "broker", "bancassurance",
    ],

    # ── 5. Capital Markets & Trading ─────────────────────────────────────────
    "capital_markets_trading": [
        "trade", "order", "order management", "execution", "settlement",
        "clearing", "equity", "bond", "derivative", "option", "future",
        "portfolio", "market data", "exchange", "broker", "dealer",
        "algo trading", "algorithmic", "risk management", "position",
        "margin", "tick data", "latency", "fix protocol", "oms",
        "ems", "prime brokerage", "custodian", "corporate action",
        "dividend", "reconciliation", "t+2", "depository",
    ],

    # ── 6. E-Commerce & Retail ───────────────────────────────────────────────
    "ecommerce_retail": [
        "product catalogue", "shopping cart", "checkout", "order",
        "delivery", "inventory", "warehouse", "seller", "buyer",
        "shipment", "return", "refund", "wishlist", "sku",
        "listing", "marketplace", "fulfilment", "coupon", "discount",
        "flash sale", "recommendation engine", "payment gateway",
        "storefront", "pos", "omnichannel", "loyalty programme",
        "review", "rating", "search", "category", "brand",
    ],

    # ── 7. Manufacturing & Supply Chain ──────────────────────────────────────
    "manufacturing_supply_chain": [
        "bom", "bill of materials", "mrp", "erp", "production",
        "shop floor", "work order", "quality control", "qms",
        "supplier", "procurement", "purchase order", "inventory",
        "assembly", "plm", "mes", "scm", "batch", "lot tracking",
        "raw material", "finished goods", "demand planning",
        "capacity planning", "machine", "downtime", "oee",
        "iso 9001", "six sigma", "lean",
    ],

    # ── 8. Logistics & Transportation ────────────────────────────────────────
    "logistics_transportation": [
        "shipment", "tracking", "fleet", "driver", "route",
        "last mile", "dispatch", "eta", "customs", "container",
        "port", "freight", "carrier", "manifest", "waybill",
        "delivery", "pickup", "warehouse management", "wms",
        "tms", "transport management", "vehicle", "consignment",
        "air cargo", "sea freight", "cold chain", "3pl",
    ],

    # ── 9. Construction & Real Estate ────────────────────────────────────────
    "construction_real_estate": [
        "project", "site", "contractor", "blueprint", "permit",
        "inspection", "material", "bid", "tender", "progress",
        "real estate", "property", "listing", "tenant", "lease",
        "renovation", "drawing", "rfi", "change order", "punch list",
        "snagging", "handover", "plot", "unit", "flat", "mortgage",
        "escrow", "title deed", "rera",
    ],

    # ── 10. Identity & Access Management ─────────────────────────────────────
    "identity_access_management": [
        "sso", "single sign-on", "ldap", "active directory",
        "saml", "oauth", "oidc", "openid connect", "mfa",
        "multi-factor authentication", "identity provider", "idp",
        "user provisioning", "deprovisioning", "rbac",
        "role-based access", "access control", "directory",
        "privileged access", "pam", "zero trust", "scim",
        "federation", "token", "jwt", "certificate",
    ],

    # ── 11. Enterprise Admin Platform ────────────────────────────────────────
    "enterprise_admin_platform": [
        "admin panel", "dashboard", "audit log", "configuration",
        "role", "permission", "tenant", "multi-tenant", "saas",
        "settings", "user management", "reporting", "compliance",
        "workflow engine", "notification", "scheduler", "cron",
        "health check", "monitoring", "alerting", "data export",
        "bulk upload", "admin portal", "super admin",
    ],

    # ── 12. Human Resources & Payroll ────────────────────────────────────────
    "human_resources_payroll": [
        "employee", "payroll", "leave", "attendance", "appraisal",
        "recruitment", "onboarding", "offboarding", "separation",
        "pf", "provident fund", "esi", "salary", "hrms", "hris",
        "benefits", "timesheet", "workforce", "job posting",
        "offer letter", "performance review", "okr", "kra",
        "increment", "bonus", "reimbursement", "travel claim",
    ],

    # ── 13. Telecommunications ───────────────────────────────────────────────
    "telecommunications": [
        "subscriber", "sim", "network", "tower", "base station",
        "cdr", "call detail record", "billing", "plan", "roaming",
        "spectrum", "voip", "sms", "data plan", "prepaid", "postpaid",
        "activation", "churn", "recharge", "top-up", "mvno",
        "bss", "oss", "crm telecom", "number portability",
        "4g", "5g", "lte", "isp", "broadband",
    ],

    # ── 14. Energy & Utilities ───────────────────────────────────────────────
    "energy_utilities": [
        "meter", "consumption", "billing", "grid", "power",
        "electricity", "gas", "water", "smart meter", "amr", "ami",
        "outage", "tariff", "usage", "demand response",
        "renewable", "solar", "wind", "scada", "dms", "ems",
        "substation", "feeder", "load forecast", "peak demand",
        "carbon", "emission", "utility", "distribution",
    ],

    # ── 15. Government & Public Sector ───────────────────────────────────────
    "government_public_sector": [
        "citizen", "g2c", "g2b", "e-governance", "service delivery",
        "permit", "licence", "grievance", "public portal",
        "municipality", "tax", "welfare", "benefit", "ration",
        "pension", "subsidy", "birth certificate", "death certificate",
        "land record", "property tax", "election", "aadhaar",
        "digilocker", "umang", "digital india",
    ],

    # ── 16. Education & EdTech ───────────────────────────────────────────────
    "education_edtech": [
        "student", "course", "curriculum", "lms", "learning",
        "assessment", "quiz", "teacher", "faculty", "enrollment",
        "certificate", "lesson", "classroom", "tuition", "exam",
        "grade", "transcript", "campus", "admission", "syllabus",
        "assignment", "e-learning", "mooc", "cohort", "mentor",
        "parent portal", "school", "university", "college",
    ],
}

# ============================================================
# OUTPUT SETTINGS
# ============================================================
OUTPUT_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "output")

# ============================================================
# CPM ALGORITHM CONSTANTS — aligned with prompt-engineered solution
# These drive the dual-path workload engine (Layer 4).
# ============================================================

# Domain-specific average API/backend calls per transaction or application.
# Used by Layer 4 to convert arrival-rate → TPS.
# Source: prompt-engineered solution §5 backend calls table.
DOMAIN_AVG_API_CALLS: dict = {
    "financial_services":         10,  # KYC + Bureau + Fraud + Decision + Notify + Audit + CBS + eKYC + Compliance + Log
    "banking_core":                4,  # Auth + Core + Notify + Audit
    "insurance":                   6,  # Quote + Document + Underwriting + Policy + Notify + Audit
    "healthcare":                  8,  # EHR + HIS + Lab + Pharmacy + Billing + Notify + Consent + Audit
    "government_public_sector":    6,  # Identity + Workflow + Notify + Audit + Storage + Verify
    "ecommerce_retail":            6,  # Catalog + Cart + Inventory + Payment + Loyalty + Notify
    "logistics_transportation":    5,  # WMS + Track + Notify + POD + Route
    "capital_markets_trading":    15,  # MarketData + Order + Fill + Confirm + Risk + Compliance + Audit + Settlement + ...
    "manufacturing_supply_chain": 10,  # BOM + Order + Approval + Dispatch + Inventory + QC + Notify + ...
    "identity_access_management":  3,  # Auth + Authorize + Token
    "enterprise_admin_platform":   6,  # Configure + Audit + Report + Export + Notify + Log
    "human_resources_payroll":     5,  # Leave + Payslip + Profile + Notify + Audit
    "telecommunications":          5,  # Recharge + Plan + Usage + Support + Notify
    "energy_utilities":            4,  # Bill + Payment + Meter + Outage
    "education_edtech":            7,  # Course + Lesson + Quiz + Progress + Cert + Notify + Audit
    "construction_real_estate":    8,  # Project + Document + Approval + Milestone + Notify + Audit + Compliance + Storage
    "generic":                     5,  # Generic enterprise portal baseline
}

# BFSI transactional portal — per-journey session durations (minutes).
# Used by Algorithm 3A (PATH A — Transactional Application Portal).
# Source: prompt-engineered solution §9.2.
BFSI_JOURNEY_SESSION_DEFAULTS: list = [
    {"name": "New Application",    "split_pct": 45, "session_min": 15.0, "sla_tier": "P1",
     "rationale": "Multi-step form (7 steps) + OTP + document upload"},
    {"name": "Pre-Approved",       "split_pct": 35, "session_min":  5.0, "sla_tier": "P1",
     "rationale": "2-step: offer acceptance + eSign"},
    {"name": "Existing Upgrade",   "split_pct": 20, "session_min":  8.0, "sla_tier": "P2",
     "rationale": "Pre-populated form, KYC waived"},
    {"name": "Status Tracking",    "split_pct":  0, "session_min":  3.0, "sla_tier": "P2",
     "rationale": "Status poll + stage check (self-service)"},
    {"name": "Post-Approval",      "split_pct":  0, "session_min":  5.0, "sla_tier": "P2",
     "rationale": "Card activation, rewards setup"},
    {"name": "Pre-Qualification",  "split_pct":  0, "session_min":  1.5, "sla_tier": "P3",
     "rationale": "30-second eligibility check + landing page"},
]

# Domain-specific journey funnels with SLA tier assignments.
# Used by Algorithm 4 (PATH B — Catalogue) and Algorithm 3A (PATH A — Transactional).
# Source: prompt-engineered solution §4 and §9.
DOMAIN_JOURNEY_FUNNELS: dict = {
    "ecommerce_retail": [
        {"name": "Browse",     "split_pct": 50, "sla_tier": "P3"},
        {"name": "Search",     "split_pct": 20, "sla_tier": "P2"},
        {"name": "PDP",        "split_pct": 15, "sla_tier": "P2"},
        {"name": "Cart",       "split_pct":  8, "sla_tier": "P2"},
        {"name": "Checkout",   "split_pct":  5, "sla_tier": "P1"},
        {"name": "Post-Order", "split_pct":  2, "sla_tier": "P3"},
    ],
    "financial_services": BFSI_JOURNEY_SESSION_DEFAULTS,
    "banking_core": [
        {"name": "Fund Transfer",   "split_pct": 30, "session_min": 5.0, "sla_tier": "P1"},
        {"name": "Bill Payment",    "split_pct": 25, "session_min": 3.0, "sla_tier": "P1"},
        {"name": "Investments",     "split_pct": 15, "session_min": 8.0, "sla_tier": "P2"},
        {"name": "Account Services","split_pct": 20, "session_min": 4.0, "sla_tier": "P2"},
        {"name": "Balance / Profile","split_pct":10, "session_min": 2.0, "sla_tier": "P3"},
    ],
    
    "healthcare": [
        {"name": "Clinical Encounter","split_pct": 30, "session_min": 20.0, "sla_tier": "P1"},
        {"name": "Lab Results",       "split_pct": 20, "session_min":  5.0, "sla_tier": "P1"},
        {"name": "Registration",      "split_pct": 15, "session_min": 10.0, "sla_tier": "P2"},
        {"name": "Pharmacy",          "split_pct": 15, "session_min":  7.0, "sla_tier": "P2"},
        {"name": "Billing",           "split_pct": 10, "session_min":  5.0, "sla_tier": "P2"},
        {"name": "Appointment",       "split_pct":  7, "session_min":  5.0, "sla_tier": "P3"},
        {"name": "Records",           "split_pct":  3, "session_min":  3.0, "sla_tier": "P3"},
    ],
    "government_public_sector": [
        {"name": "New Application / Filing","split_pct": 40, "session_min": 15.0, "sla_tier": "P1"},
        {"name": "Document Upload",         "split_pct": 25, "session_min":  8.0, "sla_tier": "P2"},
        {"name": "Certificate",             "split_pct": 20, "session_min":  5.0, "sla_tier": "P2"},
        {"name": "Status Tracking",         "split_pct": 10, "session_min":  3.0, "sla_tier": "P3"},
        {"name": "Profile",                 "split_pct":  5, "session_min":  2.0, "sla_tier": "P3"},
    ],
    "logistics_transportation": [
        {"name": "Order / Dispatch",  "split_pct": 35, "sla_tier": "P1"},
        {"name": "POD",               "split_pct": 20, "sla_tier": "P1"},
        {"name": "Route / Manifest",  "split_pct": 20, "sla_tier": "P2"},
        {"name": "Exception Handling","split_pct": 15, "sla_tier": "P2"},
        {"name": "Shipment Tracking", "split_pct": 10, "sla_tier": "P3"},
    ],
    "insurance": [
        {"name": "Policy Issuance / Underwriting", "split_pct": 30, "session_min": 20.0, "sla_tier": "P1"},
        {"name": "Claims Submission",              "split_pct": 25, "session_min": 15.0, "sla_tier": "P1"},
        {"name": "Policy Renewal",                 "split_pct": 20, "session_min": 10.0, "sla_tier": "P2"},
        {"name": "Quote Generation",               "split_pct": 15, "session_min":  8.0, "sla_tier": "P2"},
        {"name": "Customer / Policy Enquiry",      "split_pct": 10, "session_min":  5.0, "sla_tier": "P3"},
    ],
    "manufacturing_supply_chain": [
        {"name": "Work Order Management",   "split_pct": 30, "session_min": 12.0, "sla_tier": "P1"},
        {"name": "Inventory & BOM",         "split_pct": 25, "session_min":  8.0, "sla_tier": "P2"},
        {"name": "Quality Inspection",      "split_pct": 20, "session_min": 10.0, "sla_tier": "P2"},
        {"name": "Procurement / Sourcing",  "split_pct": 15, "session_min":  8.0, "sla_tier": "P2"},
        {"name": "Reporting & Analytics",   "split_pct": 10, "session_min":  5.0, "sla_tier": "P3"},
    ],
}

# Domains that use PATH A (Application Throughput Model — Algorithm 3A).
# All others use PATH B (MAU → DAU → CU — Little's Law).
TRANSACTIONAL_DOMAINS: set = {
    "financial_services", "banking_core", "insurance",
    "healthcare", "government_public_sector",
}

# SLA tier assignments per domain per journey keyword.
# Used by Layer 4 _assign_sla_tiers().
DOMAIN_SLA_TIERS: dict = {
    "ecommerce_retail": {
        "checkout": "P1", "payment": "P1",
        "cart": "P2", "pdp": "P2", "search": "P2",
        "browse": "P3", "post-order": "P3", "post order": "P3",
    },
    "financial_services": {
        "new application": "P1", "pre-approved": "P1", "pre approved": "P1",
        "existing upgrade": "P2", "status tracking": "P2", "status": "P2",
        "post-approval": "P2", "post approval": "P2",
        "pre-qualification": "P3", "pre qualification": "P3",
    },
    "banking_core": {
        "fund transfer": "P1", "bill payment": "P1",
        "investments": "P2", "account services": "P2",
        "balance": "P3", "profile": "P3",
    },
    "healthcare": {
        "clinical": "P1", "lab": "P1",
        "registration": "P2", "pharmacy": "P2", "billing": "P2",
        "appointment": "P3", "records": "P3",
    },
    "government_public_sector": {
        "application": "P1", "filing": "P1",
        "document upload": "P2", "certificate": "P2",
        "status": "P3", "profile": "P3",
    },
    "logistics_transportation": {
        "order": "P1", "dispatch": "P1", "pod": "P1",
        "route": "P2", "manifest": "P2", "exception": "P2",
        "tracking": "P3",
    },
    "insurance": {
        "policy issuance": "P1", "underwriting": "P1", "claims": "P1", "claim": "P1",
        "renewal": "P2", "quote": "P2", "endorsement": "P2",
        "enquiry": "P3", "inquiry": "P3", "profile": "P3",
    },
    "manufacturing_supply_chain": {
        "work order": "P1", "production": "P1",
        "inventory": "P2", "quality": "P2", "procurement": "P2",
        "reporting": "P3", "analytics": "P3",
    },
}

# India festival / event burst multiplier calendar (reference table).
# Used by Layer 4 burst workload calculation.
# Source: prompt-engineered solution §10.3.
INDIA_FESTIVAL_CALENDAR: dict = {
    "Diwali Season (Oct–Nov)":       {"multiplier_lo": 3.0, "multiplier_hi": 4.0},
    "New Year (Jan)":                {"multiplier_lo": 2.0, "multiplier_hi": 3.0},
    "Income Tax Season (Mar–Apr)":   {"multiplier_lo": 2.0, "multiplier_hi": 2.0},
    "Union Budget Day (Feb 1)":      {"multiplier_lo": 3.0, "multiplier_hi": 5.0},
    "Salary Day (1st–5th/month)":    {"multiplier_lo": 1.5, "multiplier_hi": 2.0},
    "IPL / Cricket Events (Mar–May)":{"multiplier_lo": 2.0, "multiplier_hi": 3.0},
    "Financial Year End (Mar 31)":   {"multiplier_lo": 2.0, "multiplier_hi": 3.0},
}

# UIDAI eKYC hard rate limit (calls per minute).
# Source: prompt-engineered solution §10.2.
UIDAI_EKYC_RATE_LIMIT_PER_MIN: int = 100

# Burst model constants — Retail catalogue portals (PATH B).
# Source: prompt-engineered solution §10 burst concurrency model.
RETAIL_BURST_LOGGED_IN_RATIO: float   = 0.30   # MAU × 30% = festive logged-in users
RETAIL_BURST_ACTIVE_RATIO:    float   = 0.12   # festive logged-in × 12% = active burst CU

# Festive journey funnel for Retail (campaign-compressed vs steady-state).
# Source: prompt-engineered solution §10 festive funnel.
RETAIL_BURST_JOURNEY_FUNNEL: list = [
    {"name": "Browse",     "split_pct": 35},
    {"name": "Search",     "split_pct": 20},
    {"name": "PDP",        "split_pct": 20},
    {"name": "Cart",       "split_pct": 12},
    {"name": "Checkout",   "split_pct": 10},
    {"name": "Post-Order", "split_pct":  3},
]

# Domain-specific burst journey funnels (campaign-compressed).
# Each domain has a burst funnel that reflects the ACTUAL journeys for that domain.
# Used by _derive_burst_path_b to replace the retail-only RETAIL_BURST_JOURNEY_FUNNEL.
DOMAIN_BURST_JOURNEY_FUNNELS: dict = {
    # ── E-commerce / Retail (festive sale campaign) ────────────────────────
    "ecommerce_retail": RETAIL_BURST_JOURNEY_FUNNEL,
    "manufacturing_supply_chain": RETAIL_BURST_JOURNEY_FUNNEL,

    # ── Financial Services / Insurance (credit card / loan campaign) ───────
    "financial_services": [
        {"name": "New Application",  "split_pct": 50},   # campaign drives apply flow
        {"name": "Pre-Approved",     "split_pct": 30},   # SMS/email pre-approved offers
        {"name": "Existing Upgrade", "split_pct": 15},   # upgrade offers
        {"name": "Status Tracking",  "split_pct":  5},   # applicants checking status
    ],
    "insurance": [
        {"name": "New Application",  "split_pct": 50},
        {"name": "Pre-Approved",     "split_pct": 30},
        {"name": "Existing Upgrade", "split_pct": 15},
        {"name": "Status Tracking",  "split_pct":  5},
    ],

    # ── Banking Core (salary day / budget day / fin-year end) ─────────────
    "banking_core": [
        {"name": "Fund Transfer",    "split_pct": 40},
        {"name": "Bill Payment",     "split_pct": 30},
        {"name": "Account Services", "split_pct": 15},
        {"name": "Investments",      "split_pct": 10},
        {"name": "Balance / Profile","split_pct":  5},
    ],
    "capital_markets_trading": [
        {"name": "Order Placement",  "split_pct": 45},
        {"name": "Order Modify",     "split_pct": 20},
        {"name": "Portfolio View",   "split_pct": 20},
        {"name": "Market Data",      "split_pct": 10},
        {"name": "Settle / Reports", "split_pct":  5},
    ],

    # ── Healthcare (clinic opening / vaccination drive) ────────────────────
    "healthcare": [
        {"name": "Clinical Encounter","split_pct": 30},
        {"name": "Lab Results",       "split_pct": 20},
        {"name": "Registration",      "split_pct": 20},
        {"name": "Pharmacy",          "split_pct": 15},
        {"name": "Billing",           "split_pct": 10},
        {"name": "Appointment",       "split_pct":  5},
    ],

    # ── Government / Public Sector (ITR / filing season) ──────────────────
    "government_public_sector": [
        {"name": "New Application / Filing","split_pct": 55},
        {"name": "Document Upload",         "split_pct": 20},
        {"name": "Certificate",             "split_pct": 15},
        {"name": "Status Tracking",         "split_pct":  7},
        {"name": "Profile",                 "split_pct":  3},
    ],

    # ── Logistics / Transportation (peak dispatch day) ─────────────────────
    "logistics_transportation": [
        {"name": "Order / Dispatch",   "split_pct": 40},
        {"name": "POD",                "split_pct": 25},
        {"name": "Route / Manifest",   "split_pct": 20},
        {"name": "Exception Handling", "split_pct": 10},
        {"name": "Shipment Tracking",  "split_pct":  5},
    ],

    # ── Telecom / Media (new plan launch / recharge campaign) ─────────────
    "telecommunications": [
        {"name": "Plan Browse",        "split_pct": 35},
        {"name": "Recharge / Renew",   "split_pct": 30},
        {"name": "Self-Service",       "split_pct": 20},
        {"name": "Support / Complaint","split_pct": 10},
        {"name": "Add-On Purchase",    "split_pct":  5},
    ],

    # ── Identity / IAM (onboarding drive) ─────────────────────────────────
    "identity_access_management": [
        {"name": "Login / SSO",        "split_pct": 50},
        {"name": "MFA Verify",         "split_pct": 25},
        {"name": "Password Reset",     "split_pct": 15},
        {"name": "Provisioning",       "split_pct": 10},
    ],

    # ── Education / EdTech (exam season / admissions) ─────────────────────
    "education_edtech": [
        {"name": "Course Browse",       "split_pct": 35},
        {"name": "Enrol / Register",    "split_pct": 30},
        {"name": "Exam / Assessment",   "split_pct": 20},
        {"name": "Results / Grades",    "split_pct": 10},
        {"name": "Payment",             "split_pct":  5},
    ],
}

# Burst multiplier selection table (when BRD does not state explicit multiplier).
# Source: prompt-engineered solution §10.4.
BURST_MULTIPLIER_TABLE: list = [
    {"scenario": "Moderate campaign",  "multiplier": 2.0, "rationale": "Email/push notification"},
    {"scenario": "Aggressive campaign","multiplier": 3.0, "rationale": "TV + digital marketing"},
    {"scenario": "Flash sale",         "multiplier": 4.0, "rationale": "Time-boxed urgency"},
    {"scenario": "Major event",        "multiplier": 5.0, "rationale": "Big Billion Day, IPO, election filing"},
]
DEFAULT_BURST_MULTIPLIER: float = 3.0  # Diwali / moderate campaign default

# ============================================================
# EXTRACTION CATEGORIES
# ============================================================
EXTRACTION_CATEGORIES = [
    "user_roles",
    "journeys",
    "transactions",
    "dependencies",
    "volumetrics",
    "nfrs",
    "assumptions",
]

# RAG query strings per extraction category (multi-query retrieval)
RAG_QUERIES = {
    "user_roles": [
        "user personas user types customer roles target audience",
        "user behaviour channel preferences mobile desktop",
        "user segments applicant types end users",
    ],
    "journeys": [
        "user journey user flow process steps application flow",
        "screen flow page sequence navigation steps",
        "funnel stages end to end process workflow",
    ],
    "transactions": [
        "business transactions API calls form submission operations",
        "transaction catalogue service calls data exchange",
        "page actions submit upload verify check status",
    ],
    "dependencies": [
        "external integration third party service gateway",
        "system dependencies API integration external system",
        "SMS OTP payment credit bureau core banking",
    ],
    "volumetrics": [
        "monthly users traffic volume daily visitors",
        "conversion rate expected load concurrent users",
        "peak traffic campaign volume growth projection",
    ],
    "nfrs": [
        "response time performance requirement latency",
        "availability uptime SLA throughput",
        "scalability security non-functional requirement",
    ],
    "assumptions": [
        "business assumption planning projection forecast",
        "expected growth target estimate assumption",
        "processing time maintenance window constraint",
    ],
}
