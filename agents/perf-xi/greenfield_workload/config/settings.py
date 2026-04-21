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
COLLECTION_NAME = "brd_documents"
TOP_K_RESULTS = 8               # Number of chunks to retrieve per query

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
