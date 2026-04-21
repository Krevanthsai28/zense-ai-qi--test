"""Game-Xi configuration — risk weights, severity mapping, accessibility status."""
from pathlib import Path

# ── AI execution policy ───────────────────────────────────────────
# When True, every pipeline stage that produces analysis/test cases
# MUST go through an LLM. If the LLM call fails the pipeline FAILS.
AI_REQUIRED: bool = True

# ── AI-only / Strict mode ────────────────────────────────────────
# When True, **disables** all predefined rule-set fallbacks entirely.
# Only LLM-generated violations are emitted.  Missing evidence is
# marked "insufficient_data" instead of a violation.
AI_ONLY_MODE: bool = True

# ── Provider base URLs ────────────────────────────────────────────
PROVIDER_BASE_URLS: dict[str, str] = {
    "google": "https://generativelanguage.googleapis.com/v1beta/openai",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
    "openai": "https://api.openai.com/v1",
    "claude": "https://api.anthropic.com/v1",
    "llama": "https://api.together.xyz/v1",
    "mistral": "https://api.mistral.ai/v1",
    "cohere": "https://api.cohere.ai/v1",
    # azure-foundry: uses per-deployment endpoint from frontend config
}

# ── Provider auth styles ──────────────────────────────────────────
PROVIDER_AUTH: dict[str, dict[str, str]] = {
    "google":  {"header": "Authorization", "prefix": "Bearer "},
    "gemini":  {"header": "Authorization", "prefix": "Bearer "},
    "openai":  {"header": "Authorization", "prefix": "Bearer "},
    "claude":  {"header": "x-api-key",     "prefix": ""},
    "llama":   {"header": "Authorization", "prefix": "Bearer "},
    "mistral": {"header": "Authorization", "prefix": "Bearer "},
    "cohere":  {"header": "Authorization", "prefix": "Bearer "},
    "azure-foundry": {"header": "api-key", "prefix": ""},
}

# ── Provider token-limit key ─────────────────────────────────────
PROVIDER_TOKEN_KEY: dict[str, str] = {
    "claude": "max_tokens",
    "azure-foundry": "max_tokens",
}  # default is "max_tokens" for all

# ── Risk scoring weights (must sum to 1.0) ────────────────────────
DEFAULT_RISK_WEIGHTS = {
    "player_impact": 0.35,
    "gameplay_impact": 0.25,
    "compliance_risk": 0.25,
    "discoverability_risk": 0.15,
}

# ── Severity → priority mapping ───────────────────────────────────
SEVERITY_PRIORITY_MAP = {
    "critical": "P0",
    "serious": "P1",
    "moderate": "P2",
    "minor": "P3",
}

# ── CI gate defaults ──────────────────────────────────────────────
# REMOVED: CI gate concept replaced by accessibility status.
# These are now computed in A7 — no config needed.

# ── Accessibility status thresholds ───────────────────────────────
# Score >= GOOD_THRESHOLD → "good"
# Score >= MODERATE_THRESHOLD → "moderate_risk"
# Score < MODERATE_THRESHOLD → "needs_attention"
ACCESSIBILITY_STATUS_GOOD_THRESHOLD = 80
ACCESSIBILITY_STATUS_MODERATE_THRESHOLD = 50

# ── Automation classification thresholds ──────────────────────────
AUTOMATABLE_METHODS = {"config_check", "metadata_check"}
PARTIAL_METHODS = {"cv_analysis", "log_analysis", "audio_analysis"}
MANUAL_METHODS = {"llm_assessment", "human_required", "gameplay_review"}

# ── Supported standards ───────────────────────────────────────────
SUPPORTED_STANDARDS = ["XAG", "GAG", "ESA"]
SUPPORTED_CATEGORIES = ["visual", "audio", "motor", "cognitive"]

# ── Rule library path ─────────────────────────────────────────────
RULES_DIR = Path(__file__).resolve().parent.parent / "rules"
