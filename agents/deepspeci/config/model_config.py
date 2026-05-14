import os
from pathlib import Path
from dotenv import load_dotenv

# Load shared agents/.env (two levels up from this config/ directory)
load_dotenv(Path(__file__).resolve().parent.parent.parent / ".env")

# ── Provider selection ────────────────────────────────────────────
# Set LLM_PROVIDER=google to use Google Gemini.
# Set LLM_PROVIDER=azure to use Azure AI Foundry / Azure OpenAI.
# Defaults to "ollama" (local inference).
LLM_PROVIDER = os.getenv("LLM_PROVIDER", "ollama").lower()

# ── Azure AI Foundry / Azure OpenAI configuration ────────────────
AZURE_OPENAI_ENDPOINT = os.getenv("AZURE_OPENAI_ENDPOINT", "")
AZURE_OPENAI_API_KEY = os.getenv("AZURE_OPENAI_API_KEY", "")
AZURE_OPENAI_DEPLOYMENT = os.getenv("AZURE_OPENAI_DEPLOYMENT", "gpt-4o")
AZURE_OPENAI_MODEL = os.getenv("AZURE_OPENAI_MODEL", "")
AZURE_OPENAI_API_VERSION = os.getenv("AZURE_OPENAI_API_VERSION", "2024-12-01-preview")

# Maps frontend model display names to Azure deployment names.
# Used when the frontend sends a model name that differs from the deployment ID.
AZURE_MODEL_TO_DEPLOYMENT = {
    "Llama-3.3-70B-Instruct": "Llama-3.3-70B-Instruct",
    "gpt-5.4":     "gpt-5.4",
    "gpt-5.4-pro": "gpt-5.4-pro",
    "gpt-5.4-mini": "gpt-5.4-mini",
    "gpt-5.4-nano": "gpt-5.4-nano",
    "claude-sonnet-4-5": "claude-sonnet-4-5",
    "claude-sonnet-4-6": "claude-sonnet-4-6",
    "claude-opus-4-6": "claude-opus-4-6",
}

# ── Ollama configuration ──────────────────────────────────────────
# The Ollama model to use for inference (default / fallback)
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3:8b")

# Supported Ollama models
SUPPORTED_MODELS = [
    "llama3:8b",
    "qwen2.5:7b",
    "mistral:7b",
    "qwen2.5:3b",
    "llama3.2-vision:11b",
]

# ── Google Gemini configuration ───────────────────────────────────
# Validated against live API (2026-04-02).
# Default is gemini-2.5-flash: production-stable, 1M ctx, 65K output.
GOOGLE_MODEL = os.getenv("GOOGLE_MODEL", "gemini-2.5-flash")

# Production-stable models (confirmed via list_models() API call)
# ctx = input token limit, out = max output tokens
SUPPORTED_GOOGLE_MODELS = [
    # ── Gemini 2.5 series (latest stable) ────────────────────────
    "gemini-2.5-pro",           # Most capable; 1M ctx, 65K out
    "gemini-2.5-flash",         # Best price/performance; 1M ctx, 65K out  ← DEFAULT
    "gemini-2.5-flash-lite",    # Fastest & cheapest; 1M ctx, 65K out
    # ── Gemini 2.0 series (stable, slightly older) ────────────────
    "gemini-2.0-flash",         # 1M ctx, 8K out
    "gemini-2.0-flash-lite",    # 1M ctx, 8K out
    # ── Preview / experimental (subject to change) ─────────────────
    "gemini-3.1-pro-preview",   # Newest generation; 1M ctx, 65K out
    "gemini-3-flash-preview",   # 1M ctx, 65K out
    "gemini-3.1-flash-lite-preview",  # 1M ctx, 65K out
]

# ── Fallback model chains ────────────────────────────────────────
# When the primary model fails (API error, quota, invalid response),
# the adapter tries models from this chain left-to-right.
FALLBACK_MAP = {
    # Flash variants stay within the flash family — never escalate to pro
    "gemini-2.5-flash":             ["gemini-2.5-flash-lite", "gemini-2.0-flash"],
    "gemini-2.5-flash-lite":        ["gemini-2.5-flash", "gemini-2.0-flash"],
    "gemini-2.0-flash":             ["gemini-2.5-flash", "gemini-2.5-flash-lite"],
    "gemini-2.0-flash-lite":        ["gemini-2.0-flash", "gemini-2.5-flash"],
    # Pro variants fall back within their tier first
    "gemini-2.5-pro":               ["gemini-2.5-flash", "gemini-2.5-flash-lite"],
    "gemini-3.1-pro-preview":       ["gemini-2.5-pro", "gemini-2.5-flash"],
    "gemini-3-flash-preview":       ["gemini-2.5-flash", "gemini-2.5-flash-lite"],
    "gemini-3.1-flash-lite-preview":["gemini-2.5-flash-lite", "gemini-2.5-flash"],
}

# ── Legacy task→model routing removed ──────────────────────────
# Frontend model selection is the single source of truth for all tasks.
# No task-specific model routing — the frontend-selected model handles everything.
# Kept as empty dict for backward compatibility with any code that references it.
GOOGLE_TASK_MODEL_ROUTING = {}

# ── Task-specific model routing ──────────────────────────────────
# Tier 1 (fast)       : Simple classification — small, fast models
# Tier 2 (analysis)   : Analytical tasks     — balanced models
# Tier 3 (generation) : Complex generation   — most capable models
TASK_MODEL_ROUTING = {
    # Tier 1 — fast
    "domain_detection":      "qwen2.5:3b",
    "classification":        "qwen2.5:3b",
    "classify_and_detect":   "qwen2.5:3b",
    # Tier 2 — analysis (use fast model for quality checks)
    "feature_extraction":    "mistral:7b",
    "capability_extraction": "mistral:7b",
    "ambiguity_detection":   "qwen2.5:3b",
    "conflict_detection":    "qwen2.5:3b",
    "testability_analysis":  "qwen2.5:3b",
    "critique":              "mistral:7b",
    # Tier 3 — generation
    "story_generation":      "llama3:8b",
    "story_refinement":      "llama3:8b",
    "validation":            "llama3:8b",
}

# ── Model context window limits ──────────────────────────────────
# Maximum context tokens for each model family (input + output combined).
# These are conservative estimates; actual limits may vary by deployment.
MODEL_CONTEXT_LIMITS = {
    # GPT-5.4 series (OpenAI + Azure AI Foundry)
    "gpt-5.4":          1_050_000,
    "gpt-5.4-pro":      1_050_000,
    "gpt-5.4-mini":     400_000,
    "gpt-5.4-nano":     128_000,
    "gpt-5":            128_000,
    # GPT-4 series
    "gpt-4o":           128_000,
    "gpt-4o-mini":      128_000,
    "gpt-4-turbo":      128_000,
    "gpt-4":            8_192,
    # Claude series (Azure AI Foundry)
    "claude-sonnet-4":  200_000,
    "claude-opus-4":    200_000,
    "claude-3.5-sonnet":200_000,
    # Llama series
    "llama-3.3-70b":    128_000,
    "llama3:8b":        8_192,
    "llama3.2":         128_000,
    # Gemini series
    "gemini-2.5":       1_000_000,
    "gemini-2.0":       1_000_000,
    "gemini-3":         1_000_000,
    # Ollama local models (conservative limits)
    "mistral:7b":       32_000,
    "qwen2.5:7b":       32_000,
    "qwen2.5:3b":       32_000,
    # Default fallback
    "default":          8_192,
}

# ── Per-task token limits (num_predict) ──────────────────────────
# Keeps responses compact and inference fast.
# Tier 3 tasks (story_generation, story_refinement) need high limits
# to avoid truncation when generating multiple stories with detailed ACs.
TASK_TOKEN_LIMITS = {
    # Tier 1 — fast classification (short JSON output)
    "domain_detection":      256,
    "classification":        256,
    "classify_and_detect":   256,
    # Tier 2 — analysis (medium JSON output)
    # NOTE: bumped from 512 → 4096 because Claude Opus (used as eval model)
    # returns multi-story analyses ~2000+ chars and was being truncated
    # mid-string, breaking JSON parsing for ambiguity & testability reports.
    "feature_extraction":    512,
    "capability_extraction": 512,
    "ambiguity_detection":   4096,
    "conflict_detection":    4096,
    "testability_analysis":  4096,
    "critique":              768,
    # Tier 3 — generation (large JSON output — multiple stories with full ACs)
    # NOTE: bumped 8192 -> 16384 to prevent mid-token JSON truncation observed
    # with refined stories that include 10+ ACs per story.
    "story_generation":      16384,
    "story_refinement":      16384,
    "ac_rewrite":            2048,
    "validation":            768,
}

# Context window per task (num_ctx) — smaller = faster KV-cache setup
TASK_CTX_LIMITS = {
    "domain_detection":      2048,
    "classification":        2048,
    "classify_and_detect":   2048,
    "feature_extraction":    4096,
    "capability_extraction": 4096,
    "ambiguity_detection":   4096,
    "conflict_detection":    4096,
    "testability_analysis":  4096,
    "critique":              4096,
    "story_generation":      4096,
    "story_refinement":      4096,
    "ac_rewrite":            4096,
    "validation":            4096,
}

# Models to auto-install (in priority order)
REQUIRED_MODELS = ["llama3:8b", "mistral:7b", "qwen2.5:3b"]
