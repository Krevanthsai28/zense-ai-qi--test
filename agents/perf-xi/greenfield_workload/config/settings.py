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
