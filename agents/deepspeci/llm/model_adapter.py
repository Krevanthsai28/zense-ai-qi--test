import threading
from typing import Optional
from llm.ollama_client import (
    generate_response as ollama_generate,
    list_available_models,
    pull_model,
)
from llm.google_client import (
    generate_response as google_generate,
    list_available_models as google_list_models,
    GoogleLLMWrapper,
)
from llm.azure_client import (
    generate_response as azure_generate,
    AzureOverloadedError,
)
from llm.foundry_client import (
    generate_response as foundry_generate,
    FoundryOverloadedError,
    ModelNotDeployedError,
)
from llm.openai_client import (
    generate_response as openai_generate,
    OpenAIOverloadedError,
    set_openai_api_key,
)
from llm.anthropic_client import (
    generate_response as anthropic_generate,
    AnthropicOverloadedError,
    set_anthropic_api_key,
)
from config.model_config import (
    LLM_PROVIDER,
    OLLAMA_MODEL,
    GOOGLE_MODEL,
    TASK_MODEL_ROUTING,
    REQUIRED_MODELS,
    TASK_TOKEN_LIMITS,
    TASK_CTX_LIMITS,
    SUPPORTED_GOOGLE_MODELS,
    FALLBACK_MAP,
    AZURE_MODEL_TO_DEPLOYMENT,
    MODEL_CONTEXT_LIMITS,
)

# ── Thread-local storage for frontend-selected model ─────────────
# The pipeline thread sets this so ALL downstream LLM calls honour it
# without needing to modify every agent function signature.
_thread_local = threading.local()


def _normalize_model_name(name: str) -> str:
    """Normalize display-friendly model names to API model IDs."""
    _MODEL_MAP = {
        "gemini 2.5 flash": "gemini-2.5-flash",
        "gemini 2.5 pro": "gemini-2.5-pro",
        "gemini 2.5 flash lite": "gemini-2.5-flash-lite",
        "gemini 2.0 flash": "gemini-2.0-flash",
        "gemini 2.0 flash lite": "gemini-2.0-flash-lite",
        "gemini 1.5 pro": "gemini-1.5-pro",
        "gemini 1.5 flash": "gemini-1.5-flash",
        "gpt-4o": "gpt-4o",
        "gpt-4 turbo": "gpt-4-turbo",
        "gpt-3.5 turbo": "gpt-3.5-turbo",
    }
    key = name.strip().lower()
    return _MODEL_MAP.get(key, name.strip())


def set_frontend_model(model: str, temperature: float = None):
    """Set the frontend-selected model and temperature for the current thread.

    Called once per pipeline run (in routes.py) before invoking the workflow.
    All subsequent generate_response() calls on this thread will use these.
    """
    _thread_local.frontend_model = _normalize_model_name(model)
    if temperature is not None:
        _thread_local.frontend_temperature = temperature
    print(f"   [LLM CONFIG] model={_thread_local.frontend_model}, temperature={temperature}")


def get_frontend_model() -> str:
    """Return the frontend-selected model for the current thread, or None."""
    return getattr(_thread_local, 'frontend_model', None)


def get_frontend_temperature() -> float:
    """Return the frontend-selected temperature for the current thread, or None."""
    return getattr(_thread_local, 'frontend_temperature', None)


def set_openai_config(api_key: str) -> None:
    """Set per-thread OpenAI API key (called from routes.py for each request)."""
    set_openai_api_key(api_key or "")
    _thread_local.use_openai = True


def set_google_provider() -> None:
    """Set the thread-local provider to Google (called from routes.py when Google is selected)."""
    _thread_local.use_google = True


def clear_openai_config() -> None:
    """Clear the thread-local OpenAI config."""
    set_openai_api_key("")
    _thread_local.use_openai = False


def clear_google_provider() -> None:
    """Clear the thread-local Google provider flag."""
    _thread_local.use_google = False


def set_actual_model_used(model: str) -> None:
    """Track which actual model was used (after fallback)."""
    _thread_local.actual_model_used = model


def get_actual_model_used() -> Optional[str]:
    """Return the actual model that was used (after fallback), or None if not set."""
    return getattr(_thread_local, 'actual_model_used', None)




def clear_frontend_model():
    """Clear the thread-local model, temperature, and provider config (for cleanup after pipeline)."""
    _thread_local.frontend_model = None
    _thread_local.frontend_temperature = None
    _thread_local.use_google = False
    _thread_local.use_anthropic = False
    clear_azure_config()
    clear_openai_config()
    _thread_local.frontend_model = None
    _thread_local.frontend_temperature = None
    _thread_local.eval_model = None
    _thread_local.eval_temperature = None
    _thread_local.eval_provider = None
    _thread_local.eval_api_key = None
    _thread_local.eval_endpoint = None
    clear_azure_config()
    clear_openai_config()


# ── Evaluation model (LLM-as-a-Judge for scoring agents) ─────────

def set_eval_model(
    model: str,
    temperature: float = None,
    provider: str = None,
    api_key: str = None,
    endpoint: str = None,
):
    """Set a separate eval model/config for quality-assessment agents.

    If not set, those agents fall back to the regular frontend model.
    """
    _thread_local.eval_model = _normalize_model_name(model)
    if temperature is not None:
        _thread_local.eval_temperature = temperature
    _thread_local.eval_provider = provider
    _thread_local.eval_api_key = api_key or ""
    _thread_local.eval_endpoint = endpoint or ""
    print(
        f"   [EVAL LLM CONFIG] provider={provider or 'same-as-main'}, "
        f"model={_thread_local.eval_model}, temperature={temperature}"
    )


def get_eval_model() -> Optional[str]:
    """Return the eval model for the current thread, or None (falls back to frontend model)."""
    return getattr(_thread_local, 'eval_model', None)


def get_eval_temperature() -> Optional[float]:
    """Return the eval temperature for the current thread, or None."""
    return getattr(_thread_local, 'eval_temperature', None)


def get_eval_provider() -> Optional[str]:
    """Return the eval provider for the current thread, or None."""
    return getattr(_thread_local, 'eval_provider', None)


def get_eval_api_key() -> Optional[str]:
    """Return the eval API key override for the current thread, or None."""
    return getattr(_thread_local, 'eval_api_key', None)


def get_eval_endpoint() -> Optional[str]:
    """Return the eval endpoint override for the current thread, or None."""
    return getattr(_thread_local, 'eval_endpoint', None)


def set_azure_config(endpoint: str = None, api_key: str = None, provider: str = "azure_foundry"):
    """Set per-thread Azure credentials (called from routes.py for each request).

    *provider* distinguishes between:
      - ``"azure_foundry"`` — services.ai.azure.com, routes by model family
      - ``"azure"``         — openai.azure.com/openai/v1, OpenAI-compatible only
    """
    _thread_local.use_azure = True
    _thread_local.azure_endpoint = endpoint or ""
    _thread_local.azure_api_key = api_key or ""
    _thread_local.azure_provider = provider  # "azure" or "azure_foundry"


def get_azure_config() -> dict:
    """Return the current thread's Azure config, or empty dict."""
    if not getattr(_thread_local, 'use_azure', False):
        return {}
    return {
        "endpoint": getattr(_thread_local, 'azure_endpoint', ''),
        "api_key": getattr(_thread_local, 'azure_api_key', ''),
    }


def clear_azure_config():
    """Clear the thread-local Azure config."""
    _thread_local.use_azure = False
    _thread_local.azure_endpoint = None
    _thread_local.azure_api_key = None
    _thread_local.azure_provider = None


def get_active_model(frontend_model: str = None) -> str:
    """Single source of truth for model resolution.

    Priority:
      1. Explicit frontend_model parameter
      2. Thread-local frontend model (set by pipeline entry point)
      3. GOOGLE_MODEL / OLLAMA_MODEL env var fallback
    """
    if frontend_model:
        return frontend_model
    thread_model = get_frontend_model()
    if thread_model:
        return thread_model
    return GOOGLE_MODEL if LLM_PROVIDER == "google" else OLLAMA_MODEL


def is_valid_response(response: str) -> bool:
    """Validate that an LLM response is usable (not empty, not an error).

    Checks:
      - Not empty/null/whitespace
      - Not an error message from the client
      - Not a "model unavailable" fallback text
    """
    if not response or not response.strip():
        return False
    lower = response.strip().lower()
    if lower.startswith("error"):
        return False
    # Detect known "unavailable" patterns from API
    _bad_patterns = [
        "model unavailable",
        "model not found",
        "model is not available",
        "resource has been exhausted",
        "rate limit",
        "quota exceeded",
    ]
    for pat in _bad_patterns:
        if pat in lower:
            return False
    return True


def get_active_provider() -> str:
    """Return the active LLM provider: 'azure_foundry', 'azure', 'openai', 'google', or 'ollama'.
    
    Priority:
      1. use_azure flag → azure_foundry or azure
      2. use_openai flag → openai
      3. use_google flag → google
      4. LLM_PROVIDER env var (fallback)
    """
    if getattr(_thread_local, 'use_azure', False):
        return getattr(_thread_local, 'azure_provider', 'azure_foundry')
    if getattr(_thread_local, 'use_anthropic', False):
        return 'claude'
    if getattr(_thread_local, 'use_openai', False):
        return 'openai'
    if getattr(_thread_local, 'use_google', False):
        return 'google'
    return LLM_PROVIDER

# ── Safe prompt preparation ──────────────────────────────────────
# Rough char-to-token ratio for Ollama models (~3.5 chars per token)
_CHARS_PER_TOKEN = 3.5


def get_model_context_limit(model: str) -> int:
    """Get the context window limit for a model.
    
    Tries to match by exact name first, then by prefix/family name.
    Falls back to conservative default (8192) if no match found.
    """
    model_lower = model.lower()
    
    # Try exact match first
    if model_lower in MODEL_CONTEXT_LIMITS:
        return MODEL_CONTEXT_LIMITS[model_lower]
    
    # Try prefix matching (e.g., "gpt-5.4-mini-preview" → "gpt-5.4-mini")
    for key, limit in MODEL_CONTEXT_LIMITS.items():
        if key != "default" and model_lower.startswith(key):
            return limit
    
    # Try partial matching for model families (e.g., "claude-sonnet-4-5" → "claude-sonnet-4")
    for key, limit in MODEL_CONTEXT_LIMITS.items():
        if key != "default" and key in model_lower:
            return limit
    
    return MODEL_CONTEXT_LIMITS.get("default", 8_192)


def estimate_input_tokens(prompt: str) -> int:
    """Estimate the number of tokens in a prompt.
    
    Uses a simple character-to-token ratio. This is a rough estimate;
    actual tokenization varies by model. GPT models use ~4 chars/token,
    while some models use ~3.5. We use 4.0 for a conservative estimate.
    """
    return int(len(prompt) / 4.0)


def calculate_dynamic_max_tokens(
    prompt: str,
    model: str,
    task: str = None,
    min_tokens: int = 256,
    safety_buffer: int = 512,
) -> int:
    """Calculate optimal max_tokens dynamically based on input size and model.
    
    Formula:
        available_output = context_limit - estimated_input - safety_buffer
        dynamic_max = max(min_tokens, min(available_output, task_default))
    
    This ensures:
    - Small inputs: Use task default (efficient, avoids over-generation)
    - Large inputs: Scale up to use available context space
    - Never exceed model limits or go below minimum
    
    Args:
        prompt: The input prompt text
        model: Model name (for context limit lookup)
        task: Optional task name (for task-specific defaults)
        min_tokens: Minimum output tokens to request (default: 256)
        safety_buffer: Reserved tokens for system overhead (default: 512)
    
    Returns:
        Optimal max_tokens value for this request
    """
    # Get model's context window limit
    context_limit = get_model_context_limit(model)
    
    # Estimate input token count
    input_tokens = estimate_input_tokens(prompt)
    
    # Calculate available space for output
    available_output = context_limit - input_tokens - safety_buffer
    
    # Get task-specific default (or 4096 as general default)
    task_default = TASK_TOKEN_LIMITS.get(task, 4096) if task else 4096
    
    # For generation tasks, allow scaling up significantly
    if task in ("story_generation", "story_refinement", "ac_rewrite"):
        # Scale factor based on input size: larger inputs → more stories → need more output
        # For every 10K input tokens, allow 50% more output (up to 3x)
        scale_factor = min(3.0, 1.0 + (input_tokens / 10_000) * 0.5)
        task_default = int(task_default * scale_factor)
    
    # Clamp to [min_tokens, available_output] but also respect task_default as soft cap
    # unless there's plenty of room in the context window
    if available_output > task_default * 1.5:
        # Plenty of room — use scaled task default
        dynamic_max = task_default
    elif available_output > min_tokens:
        # Limited room — use what's available
        dynamic_max = available_output
    else:
        # Very tight — use minimum
        dynamic_max = min_tokens
    
    # Final bounds: at least min_tokens, at most 32K (API limits)
    dynamic_max = max(min_tokens, min(dynamic_max, 32_768))
    
    # Log significant adjustments
    if dynamic_max != TASK_TOKEN_LIMITS.get(task, 4096):
        print(f"   [DYNAMIC TOKENS] input~{input_tokens}, context={context_limit}, "
              f"task_default={TASK_TOKEN_LIMITS.get(task, 4096)}, dynamic_max={dynamic_max}")
    
    return dynamic_max


# ══════════════════════════════════════════════════════════════════════════════
# INPUT CHUNKING UTILITIES
# ══════════════════════════════════════════════════════════════════════════════

def estimate_output_tokens(input_tokens: int, task: str = None) -> int:
    """Dynamically estimate required output tokens based on input size and task.
    
    Different tasks have different input:output ratios:
    - Classification: Small output regardless of input (1:0.1)
    - Analysis: Moderate output proportional to input (1:0.5)
    - Generation: Large output, often exceeds input (1:2 to 1:3)
    
    Returns estimated output tokens needed.
    """
    # Task-specific multipliers (input tokens → output tokens ratio)
    TASK_OUTPUT_RATIOS = {
        # Tier 1 — Classification (output is small JSON regardless of input)
        "domain_detection": 0.05,
        "classification": 0.05,
        "classify_and_detect": 0.1,
        # Tier 2 — Analysis (output proportional to input)
        "feature_extraction": 0.3,
        "capability_extraction": 0.3,
        "ambiguity_detection": 0.4,
        "conflict_detection": 0.4,
        "testability_analysis": 0.4,
        "critique": 0.5,
        # Tier 3 — Generation (output often exceeds input)
        "story_generation": 2.5,
        "story_refinement": 2.0,
        "ac_rewrite": 1.5,
        "validation": 0.3,
    }
    
    ratio = TASK_OUTPUT_RATIOS.get(task, 1.0)
    
    # Base calculation with minimum floor
    estimated = int(input_tokens * ratio)
    
    # Apply task-specific minimums (some tasks need minimum output regardless of input)
    MIN_OUTPUT_BY_TASK = {
        "story_generation": 2048,
        "story_refinement": 2048,
        "ac_rewrite": 1024,
        "critique": 512,
    }
    min_output = MIN_OUTPUT_BY_TASK.get(task, 256)
    
    # Cap at reasonable maximum (32K is typical API limit)
    max_output = 32_768
    
    return max(min_output, min(estimated, max_output))


def calculate_optimal_chunk_size(
    total_items: int,
    items_per_chunk_estimate: int,
    model: str,
    task: str = None,
    target_utilization: float = 0.7,
) -> int:
    """Calculate optimal chunk size for batched processing.
    
    Balances:
    - Not too small (too many API calls, overhead)
    - Not too large (risk of truncation, memory issues)
    
    Args:
        total_items: Total number of items to process
        items_per_chunk_estimate: Estimated tokens per item
        model: Model name for context limit lookup
        task: Task name for output estimation
        target_utilization: Target context window usage (default 70%)
    
    Returns:
        Optimal number of items per chunk
    """
    context_limit = get_model_context_limit(model)
    
    # Reserve space: prompt instructions (~1000 tokens) + safety buffer
    usable_context = int(context_limit * target_utilization) - 1500
    
    # Estimate output per item
    output_per_item = estimate_output_tokens(items_per_chunk_estimate, task) / max(1, total_items)
    
    # Calculate items that fit
    total_per_item = items_per_chunk_estimate + output_per_item
    max_items = max(1, int(usable_context / total_per_item))
    
    # Reasonable bounds: 1 to 10 items per chunk
    chunk_size = max(1, min(max_items, 10, total_items))
    
    return chunk_size


def chunk_items_for_processing(
    items: list,
    model: str,
    task: str = None,
    item_token_estimator=None,
) -> list[list]:
    """Split a list of items into optimally-sized chunks for LLM processing.
    
    Dynamically calculates chunk size based on:
    - Model's context window
    - Estimated tokens per item
    - Task's expected output ratio
    
    Args:
        items: List of items to chunk (e.g., user stories, requirements)
        model: Model name for context limit lookup
        task: Task name for output estimation
        item_token_estimator: Optional function to estimate tokens per item.
                              Default uses len(str(item)) / 4.
    
    Returns:
        List of chunks, where each chunk is a list of items.
    
    Example:
        stories = [{"id": "US-001", ...}, {"id": "US-002", ...}, ...]
        chunks = chunk_items_for_processing(stories, "gemini-2.5-flash", "story_refinement")
        for chunk in chunks:
            result = process_chunk(chunk)
    """
    if not items:
        return []
    
    # Default token estimator
    if item_token_estimator is None:
        item_token_estimator = lambda item: len(str(item)) / 4.0
    
    # Estimate average tokens per item
    sample_size = min(len(items), 5)
    avg_tokens = sum(item_token_estimator(items[i]) for i in range(sample_size)) / sample_size
    
    # Calculate optimal chunk size
    chunk_size = calculate_optimal_chunk_size(
        total_items=len(items),
        items_per_chunk_estimate=int(avg_tokens),
        model=model,
        task=task,
    )
    
    # Split into chunks
    chunks = []
    for i in range(0, len(items), chunk_size):
        chunks.append(items[i:i + chunk_size])
    
    print(f"   [CHUNKING] {len(items)} items → {len(chunks)} chunks of ~{chunk_size} items "
          f"(avg {int(avg_tokens)} tokens/item, task={task})")
    
    return chunks


def process_items_in_chunks(
    items: list,
    processor_fn,
    model: str,
    task: str = None,
    merge_fn=None,
    max_parallel: int = 1,
) -> list:
    """Process items in optimally-sized chunks and merge results.
    
    This is the main entry point for chunked processing.
    
    Args:
        items: List of items to process
        processor_fn: Function that takes a chunk and returns processed items.
                      Signature: processor_fn(chunk: list) -> list
        model: Model name for context limit lookup
        task: Task name for output estimation
        merge_fn: Optional function to merge chunk results. Default: concatenate lists.
        max_parallel: Maximum parallel chunks (default 1 = sequential)
    
    Returns:
        Merged results from all chunks.
    
    Example:
        def refine_stories(chunk):
            return call_llm_for_refinement(chunk)
        
        all_refined = process_items_in_chunks(
            items=stories,
            processor_fn=refine_stories,
            model="gemini-2.5-flash",
            task="story_refinement"
        )
    """
    import logging
    _logger = logging.getLogger(__name__)
    
    if not items:
        return []
    
    # Chunk the items
    chunks = chunk_items_for_processing(items, model, task)
    
    if len(chunks) == 1:
        # Single chunk — no chunking overhead
        return processor_fn(chunks[0])
    
    _logger.info("[CHUNKED PROCESSING] Processing %d items in %d chunks", len(items), len(chunks))
    
    results = []
    for i, chunk in enumerate(chunks):
        _logger.info("[CHUNK %d/%d] Processing %d items", i + 1, len(chunks), len(chunk))
        print(f"   [CHUNK {i+1}/{len(chunks)}] Processing {len(chunk)} items...")
        
        try:
            chunk_result = processor_fn(chunk)
            if isinstance(chunk_result, list):
                results.extend(chunk_result)
            else:
                results.append(chunk_result)
        except Exception as e:
            _logger.warning("[CHUNK %d/%d] Failed: %s", i + 1, len(chunks), e)
            print(f"   [CHUNK {i+1}/{len(chunks)}] Failed: {e}")
            # Continue with other chunks
            continue
    
    # Apply custom merge function if provided
    if merge_fn:
        results = merge_fn(results)
    
    _logger.info("[CHUNKED PROCESSING] Completed: %d results from %d chunks", len(results), len(chunks))
    return results


def safe_prepare_prompt(prompt: str, max_context_tokens: int = 4096,
                        reserved_output_tokens: int = 1024) -> str:
    """Trim a prompt to fit within the model's context window.

    Instead of blind truncation, this preserves the instruction header
    (first ~20% of the prompt) and the data tail (last ~60%) while
    trimming the middle content that is least likely to affect output.
    """
    safe_input_chars = int((max_context_tokens - reserved_output_tokens) * _CHARS_PER_TOKEN)

    if len(prompt) <= safe_input_chars:
        return prompt

    print(f"   [safe_prepare] Prompt too long ({len(prompt)} chars, limit ~{safe_input_chars} chars). Trimming intelligently.")

    # Keep instruction header (first 20%) and data tail (last 60%)
    header_len = int(safe_input_chars * 0.20)
    tail_len = int(safe_input_chars * 0.60)
    mid_budget = safe_input_chars - header_len - tail_len - 50  # 50 chars for separator

    header = prompt[:header_len]
    tail = prompt[-tail_len:]

    if mid_budget > 100:
        # Take a sample from the middle
        mid_start = header_len
        mid_text = prompt[mid_start:mid_start + mid_budget]
        trimmed = header + "\n\n[... content trimmed for context limit ...]\n\n" + mid_text + "\n\n" + tail
    else:
        trimmed = header + "\n\n[... content trimmed for context limit ...]\n\n" + tail

    print(f"   [safe_prepare] Trimmed to {len(trimmed)} chars (header={header_len}, tail={tail_len})")
    return trimmed

# ── Model availability cache ────────────────────────────────────
_available_models: set = set()
_models_checked: bool = False
_install_lock = threading.Lock()


def _refresh_available_models():
    """Refresh the cache of available Ollama models."""
    global _available_models, _models_checked
    raw = list_available_models()
    _available_models = set()
    for m in raw:
        _available_models.add(m)
        # Also register the base name (e.g. "llama3" from "llama3:8b")
        base = m.split(":")[0]
        _available_models.add(base)
    _models_checked = True


def _is_model_available(model: str) -> bool:
    """Check whether a model (or its base name) is installed locally."""
    if not _models_checked:
        _refresh_available_models()
    if model in _available_models:
        return True
    base = model.split(":")[0]
    return any(avail.startswith(base) for avail in _available_models)


def ensure_models_available():
    """Check and auto-install required Ollama models via ``ollama pull``.

    Only runs when provider is 'ollama'. Azure/Google models are always available
    once the API key is valid — no local installation needed.
    """
    # Use dynamic provider detection, not static LLM_PROVIDER
    active_provider = get_active_provider()
    if active_provider != "ollama":
        # Don't log this - it's expected when using cloud providers
        return
    with _install_lock:
        _refresh_available_models()
        for model in REQUIRED_MODELS:
            if not _is_model_available(model):
                print(f"[DeepSpeci] Model '{model}' not found locally — auto-installing …")
                if pull_model(model):
                    _available_models.add(model)
                else:
                    print(f"[DeepSpeci] Could not install '{model}'; using fallback '{OLLAMA_MODEL}'.")
        _refresh_available_models()


def _start_background_model_check():
    """Kick off model availability check in a daemon thread (Ollama only)."""
    t = threading.Thread(target=ensure_models_available, daemon=True)
    t.start()


# Trigger background check on module import
_start_background_model_check()


def _resolve_model(task: str = None) -> str:
    """Resolve which model to use — frontend model is the single source of truth.

    Resolution order:
      1. Thread-local frontend model (set by pipeline entry point)
      2. Default model from env var (GOOGLE_MODEL / OLLAMA_MODEL)
    
    No task-based routing — the frontend-selected model handles all tasks.
    """
    return get_active_model()


def _resolve_ollama_model(task: str = None) -> str:
    """Resolve which Ollama model to use for *task*, falling back gracefully."""
    if not _models_checked:
        _refresh_available_models()
    if task and task in TASK_MODEL_ROUTING:
        preferred = TASK_MODEL_ROUTING[task]
        if _is_model_available(preferred):
            return preferred
        # Silent fallback — background install may still be running
    return OLLAMA_MODEL


def _resolve_google_model(task: str = None) -> str:
    """Resolve which Google Gemini model to use — returns default model.
    
    No task-based routing. Frontend model (via get_active_model) is the
    single source of truth for all tasks.
    """
    return GOOGLE_MODEL


def extract_json_from_response(text: str) -> str:
    """Extract JSON object or array from LLM response text that may contain surrounding prose.
    
    Returns '{}' for empty/invalid input, allowing caller to handle gracefully.
    """
    # Handle None, empty, or whitespace-only input
    if not text or not text.strip():
        print("   [extract_json] ⚠️ Empty input - returning {}")
        return "{}"
    
    # Handle LLM error responses - these start with "Error:"
    text_stripped = text.strip()
    if text_stripped.startswith("Error:"):
        print(f"   [extract_json] ⚠️ LLM error response detected: {text_stripped[:100]}")
        return "{}"
    
    # Try ```json blocks first
    if "```json" in text:
        return text.split("```json")[1].split("```")[0].strip()
    if "```" in text:
        parts = text.split("```")
        if len(parts) >= 3:
            candidate = parts[1].strip()
            # Skip language identifiers like 'json\n'
            if candidate.startswith(("json", "JSON")):
                candidate = candidate[4:].strip()
            return candidate
    
    # Find the first { or [ and extract to the last matching } or ]
    # This is more robust than bracket counting for malformed JSON
    first_brace = text.find('{')
    first_bracket = text.find('[')
    
    if first_brace == -1 and first_bracket == -1:
        return text.strip()
    
    # Determine which comes first
    if first_brace == -1:
        start = first_bracket
        open_ch, close_ch = '[', ']'
    elif first_bracket == -1:
        start = first_brace
        open_ch, close_ch = '{', '}'
    elif first_brace < first_bracket:
        start = first_brace
        open_ch, close_ch = '{', '}'
    else:
        start = first_bracket
        open_ch, close_ch = '[', ']'
    
    # Find the LAST matching closing bracket (more robust for truncated JSON)
    last_close = text.rfind(close_ch)
    if last_close > start:
        extracted = text[start:last_close+1]
        # Validate it looks like JSON (starts and ends correctly)
        if extracted.strip().startswith(open_ch) and extracted.strip().endswith(close_ch):
            return extracted
    
    # Fallback: try bracket counting (original method)
    depth = 0
    in_string = False
    escape_next = False
    for i in range(start, len(text)):
        ch = text[i]
        if escape_next:
            escape_next = False
            continue
        if ch == '\\':
            escape_next = True
            continue
        if ch == '"':
            in_string = not in_string
            continue
        if in_string:
            continue
        if ch == open_ch:
            depth += 1
        elif ch == close_ch:
            depth -= 1
            if depth == 0:
                return text[start:i+1]
    
    # If bracket counting failed, return from start to last close bracket
    if last_close > start:
        return text[start:last_close+1]
    
    return text.strip()


def _clean_json_string(text: str) -> str:
    """Fix common JSON syntax issues from LLM output before parsing."""
    import re as _re
    import json as _json
    
    # ── First: Replace smart/curly quotes with straight quotes ──
    # Claude often produces these instead of standard ASCII quotes
    text = text.replace('"', '"').replace('"', '"')  # Smart double quotes
    text = text.replace(''', "'").replace(''', "'")  # Smart single quotes
    text = text.replace('„', '"').replace('‟', '"')  # Other quote variants
    text = text.replace('«', '"').replace('»', '"')  # Guillemets
    
    # Remove trailing commas before } or ]
    text = _re.sub(r',\s*([}\]])', r'\1', text)
    # Remove single-line JS-style comments — use negative lookbehind for ':' so that
    # URL protocol separators like https:// and http:// are NOT stripped.
    text = _re.sub(r'(?<!:)//[^\n]*', '', text)
    
    # Convert single quotes to double quotes for JSON compatibility
    # Handle property names with single quotes: {'key': -> {"key":
    text = _re.sub(r"([{,]\s*)\'([^']+)\'(\s*:)", r'\1"\2"\3', text)
    # Handle string values with single quotes: : 'value' -> : "value"
    text = _re.sub(r"(:\s*)\'([^']*?)\'(\s*[,}\]])", r'\1"\2"\3', text)
    
    # Fix unescaped newlines inside string values (common LLM error).
    #
    # IMPORTANT: do NOT use re.DOTALL here. JSON strings cannot legally
    # contain raw newlines, so when the LLM emits an unterminated string
    # (e.g. `"AC1: … 5 seconds.` then newline → more text), a DOTALL match
    # will hop across the newline to the next `"` many lines later — which
    # may belong to a completely different field. The regex would then
    # cheerfully collapse the entire skipped region (often the rest of the
    # JSON document, including subsequent stories) into a single "string"
    # value, producing syntactically valid but semantically garbage output.
    #
    # By omitting DOTALL we only fix the much narrower case of a string
    # whose closing quote is on the SAME line; broken multi-line strings
    # are left for the downstream incremental-repair pass to detect.
    def fix_multiline_strings(match):
        s = match.group(0)
        s = s.replace('\n', '\\n').replace('\r', '\\r').replace('\t', '\\t')
        return s

    # Match JSON strings WITHIN a single line only — no DOTALL.
    text = _re.sub(r'"(?:[^"\\\n]|\\.)*"', fix_multiline_strings, text)
    
    # Fix unterminated strings at end of JSON (truncated output)
    lines = text.split('\n')
    fixed_lines = []
    for i, line in enumerate(lines):
        clean_line = _re.sub(r'\\"', '', line)
        quote_count = clean_line.count('"')
        if quote_count % 2 == 1:
            if i == len(lines) - 1 or all(l.strip() in ['', '}', ']', '},', '],'] for l in lines[i+1:]):
                line = line.rstrip() + '"'
        fixed_lines.append(line)
    text = '\n'.join(fixed_lines)
    
    # Fix missing commas - more comprehensive patterns
    # "value" followed by "key" (missing comma)
    text = _re.sub(r'"\s*\n\s*"', '",\n"', text)
    # "value" followed by { (missing comma before object)
    text = _re.sub(r'"\s*\n\s*\{', '",\n{', text)
    # } followed by " (missing comma after object)
    text = _re.sub(r'\}\s*\n\s*"', '},\n"', text)
    # } followed by { (missing comma between objects)
    text = _re.sub(r'\}\s*\n\s*\{', '},\n{', text)
    # ] followed by " (missing comma after array)
    text = _re.sub(r'\]\s*\n\s*"', '],\n"', text)
    # ] followed by { (missing comma)
    text = _re.sub(r'\]\s*\n\s*\{', '],\n{', text)
    # true/false/null/number followed by " without comma
    text = _re.sub(r'(true|false|null|\d+)\s*\n\s*"', r'\1,\n"', text)
    
    # Fix unescaped quotes inside JSON string values
    # This is tricky - we need to find strings and escape internal quotes
    def fix_internal_quotes(text):
        """Escape unescaped double quotes inside JSON string values."""
        result = []
        i = 0
        in_string = False
        while i < len(text):
            ch = text[i]
            if ch == '\\' and i + 1 < len(text):
                # Escape sequence - keep as-is
                result.append(ch)
                result.append(text[i + 1])
                i += 2
                continue
            if ch == '"':
                if not in_string:
                    # Opening quote
                    in_string = True
                    result.append(ch)
                else:
                    # Could be closing quote or unescaped internal quote
                    # Look ahead to see if this makes sense as a closing quote
                    rest = text[i + 1:].lstrip()
                    if rest and rest[0] in ',}]:':
                        # This is a proper closing quote
                        in_string = False
                        result.append(ch)
                    elif rest and rest[0] == '"':
                        # Next char is also a quote - this is likely closing then opening
                        in_string = False
                        result.append(ch)
                    elif not rest:
                        # End of text - this is closing quote
                        in_string = False
                        result.append(ch)
                    else:
                        # This might be an unescaped internal quote - escape it
                        result.append('\\')
                        result.append(ch)
            else:
                result.append(ch)
            i += 1
        return ''.join(result)
    
    text = fix_internal_quotes(text)
    
    # Fix control characters inside JSON strings
    def escape_control_chars(match):
        s = match.group(0)
        result = []
        for char in s:
            if ord(char) < 32:
                if char == '\n':
                    result.append('\\n')
                elif char == '\r':
                    result.append('\\r')
                elif char == '\t':
                    result.append('\\t')
                else:
                    result.append(f'\\u{ord(char):04x}')
            else:
                result.append(char)
        return ''.join(result)
    
    text = _re.sub(r'"([^"\\]|\\.)*"', escape_control_chars, text)
    
    # Try to parse - if it fails, attempt incremental fixes
    try:
        _json.loads(text)
        return text
    except _json.JSONDecodeError as e:
        # Get the error position and try to fix locally
        pos = e.pos
        msg = str(e)
        
        # "Expecting ',' delimiter" - insert comma at error position
        if "Expecting ',' delimiter" in msg and pos < len(text):
            # Find the position just before the current element
            # Usually the comma should go right after the previous value
            before = text[:pos].rstrip()
            after = text[pos:].lstrip()
            # Check if we need a comma
            if before and before[-1] in '"}]' and after and after[0] in '"{[':
                text = before + ',' + after
        
        # "Expecting ':' delimiter" - likely a missing colon after key
        elif "Expecting ':' delimiter" in msg and pos < len(text):
            before = text[:pos].rstrip()
            after = text[pos:].lstrip()
            if before and before[-1] == '"' and after:
                text = before + ':' + after
    
    return text


def _fix_json_at_position(text: str, error: Exception) -> str:
    """Try to fix JSON at the specific error position."""
    pos = error.pos
    msg = str(error)
    
    if pos >= len(text):
        # Truncated JSON - try to close it
        # Count open braces/brackets
        open_braces = text.count('{') - text.count('}')
        open_brackets = text.count('[') - text.count(']')
        suffix = ''
        if open_brackets > 0:
            suffix += ']' * open_brackets
        if open_braces > 0:
            suffix += '}' * open_braces
        if suffix:
            return text + suffix
        return text
    
    # Get context around error
    before = text[:pos]
    after = text[pos:]
    before_stripped = before.rstrip()
    after_stripped = after.lstrip()
    
    # Note: No logging here - only log on final failure to avoid noise when repair succeeds
    
    # "Expecting ',' delimiter" - insert comma
    if "Expecting ',' delimiter" in msg:
        # Find the right place to insert comma
        if before_stripped and before_stripped[-1] in '"}]0123456789elsu' and after_stripped and after_stripped[0] in '"{[':
            return before_stripped + ',' + after
        # Also handle: "value" \n "key" (newline without comma)
        if before_stripped and before_stripped[-1] == '"':
            return before_stripped + ',' + after
    
    # "Expecting ':' delimiter" - insert colon
    elif "Expecting ':' delimiter" in msg:
        if before_stripped and before_stripped[-1] == '"' and after_stripped:
            return before_stripped + ':' + after
    
    # "Expecting value" - multiple possible causes
    elif "Expecting value" in msg:
        # Case 1: Trailing comma before } or ]
        if before_stripped and before_stripped[-1] == ',' and after_stripped and after_stripped[0] in '}]':
            return before_stripped[:-1] + after
        
        # Case 2: Empty value after colon - "key": ,  or "key": }
        if before_stripped and before_stripped[-1] == ':' and after_stripped and after_stripped[0] in ',}]':
            return before_stripped + ' ""' + after
        
        # Case 3: Missing value entirely - "key": followed by newline then next key
        if before_stripped and before_stripped[-1] == ':':
            # Check what comes next
            if after_stripped.startswith('"'):
                # Might be: "key": \n "next_key" - insert empty string
                return before_stripped + ' "",' + after
            elif after_stripped.startswith('{'):
                # Nested object is fine, but might need comma before
                return text
            elif after_stripped.startswith('['):
                # Array is fine
                return text
            else:
                # Insert null for missing value
                return before_stripped + ' null' + after
        
        # Case 4: Truncated at end of string - value was cut off
        # Look for incomplete string like: "key": "val
        if before_stripped.endswith('"') and not after_stripped:
            # JSON ended mid-string, close it
            return text + '"}'
        
        # Case 5: Double comma - "value",, 
        if before_stripped and before_stripped[-1] == ',' and after_stripped and after_stripped[0] == ',':
            return before_stripped + after_stripped[1:]
        
        # Case 6: Broken/truncated string in middle - common in long ACs
        # Look for unclosed string before this position
        # Find the last opening quote that might not be closed
        last_quote = before.rfind('"')
        if last_quote >= 0:
            # Check if we're inside a string that got broken
            pre_quote = before[:last_quote]
            in_string = pre_quote.count('"') % 2 == 0  # Even means the last quote opened a string
            if in_string:
                # We're inside an unclosed string - close it and continue
                # Find a safe place to close (end of line or before structural char)
                close_at = pos
                for i, ch in enumerate(after):
                    if ch in '\n,}]':
                        close_at = i
                        break
                if close_at > 0:
                    return before + after[:close_at].rstrip() + '"' + after[close_at:]
                else:
                    return before + '"' + after
    
    # "Unterminated string" - close the string
    elif "Unterminated string" in msg:
        # Find the last unclosed quote
        quote_pos = before.rfind('"')
        if quote_pos >= 0:
            # Close the string at end of line or before next structural char
            newline_pos = after.find('\n')
            if newline_pos >= 0:
                return before + after[:newline_pos] + '"' + after[newline_pos:]
            else:
                return text + '"'
    
    # "Expecting property name enclosed in double quotes" - typically trailing comma or single quotes
    elif "Expecting property name" in msg or "property name enclosed" in msg:
        # Case 1: Trailing comma before } - {"key": "value",}
        if before_stripped and before_stripped[-1] == ',' and after_stripped and after_stripped[0] == '}':
            return before_stripped[:-1] + after
        
        # Case 2: Single quote used for property name - {'key': ...}
        if after_stripped and after_stripped[0] == "'":
            # Replace single quote with double quote
            return before + '"' + after_stripped[1:]
        
        # Case 3: Unquoted property name - {key: "value"}
        # Find the property name and quote it
        if after_stripped and after_stripped[0].isalpha():
            # Find where the property name ends (at : or space)
            match_end = 0
            for i, ch in enumerate(after_stripped):
                if ch in ':, \t\n':
                    match_end = i
                    break
            if match_end > 0:
                prop_name = after_stripped[:match_end]
                rest = after_stripped[match_end:]
                return before + '"' + prop_name + '"' + rest
    
    return text


def parse_json_response(response_text: str) -> dict:
    """Parse LLM response text as JSON with automatic cleaning and repair.
    
    This is the RECOMMENDED function for all agents to use instead of:
        json.loads(extract_json_from_response(response_text))
    
    It applies:
      1. JSON extraction from markdown/prose
      2. Syntax cleaning (trailing commas, control chars, etc.)
      3. Incremental repair for common LLM errors
      4. Truncation recovery as last resort
    
    Returns:
        Parsed dict/list from the JSON
        
    Raises:
        ValueError: If JSON cannot be parsed after all repair attempts
    """
    import json
    
    # Handle empty/error responses
    if not response_text or not response_text.strip():
        raise ValueError("Empty response", "")
    
    if response_text.strip().startswith("Error:"):
        raise ValueError(f"LLM error: {response_text[:200]}", response_text)
    
    # Extract and clean
    json_str = extract_json_from_response(response_text)
    json_str = _clean_json_string(json_str)
    
    if json_str == "{}":
        raise ValueError("Could not extract JSON from response", response_text)
    
    # Try parsing with incremental fixes
    last_error = None
    for attempt in range(5):
        try:
            parsed = json.loads(json_str)
            if attempt > 0:
                print(f"   [parse_json] [OK] Fixed after {attempt} repair(s)")
            return parsed
        except json.JSONDecodeError as parse_err:
            last_error = parse_err
            fixed = _fix_json_at_position(json_str, parse_err)
            if fixed == json_str:
                break
            json_str = fixed
    
    # Last resort: truncate at error position
    if last_error and hasattr(last_error, 'pos'):
        err_pos = last_error.pos
        truncated = json_str[:err_pos].rstrip().rstrip(',')
        open_braces = truncated.count('{') - truncated.count('}')
        open_brackets = truncated.count('[') - truncated.count(']')
        quote_count = truncated.count('"') - truncated.count('\\"')
        if quote_count % 2 == 1:
            truncated += '"'
        truncated += ']' * open_brackets + '}' * open_braces
        try:
            parsed = json.loads(truncated)
            print(f"   [parse_json] [OK] Recovered by truncating at error position")
            return parsed
        except json.JSONDecodeError:
            pass
    
    raise ValueError(f"Failed to parse JSON: {last_error}", response_text)


def generate_response_with_json_retry(
    prompt: str,
    model_config: dict = None,
    max_retries: int = 1,
) -> dict:
    """Generate an LLM response and parse it as JSON.

    Streamlined flow (single-pass, no repair calls):
      1. Call LLM with json_mode=True (forces structured JSON at API level)
      2. Validate response is not empty/error
      3. Extract JSON, clean syntax, parse once
      4. If still failed → raises ValueError with raw text attached

    The caller is responsible for fallback handling.
    """
    import json
    import logging
    _logger = logging.getLogger(__name__)

    config = model_config or {}
    # Enable JSON mode at the API level — Gemini returns structured JSON directly
    config["json_mode"] = True
    response_text = generate_response(prompt, model_config=config)

    _logger.info("[json_parse] Raw LLM output (%d chars): %.300s...", len(response_text), response_text)
    
    # ── Early validation: catch empty/error responses before parsing ──
    if not response_text or not response_text.strip():
        print(f"   [json_parse] ⚠️ LLM returned EMPTY response!")
        raise ValueError("LLM returned empty response", "")
    
    if response_text.strip().startswith("Error:"):
        print(f"   [json_parse] ⚠️ LLM returned ERROR: {response_text[:200]}")
        raise ValueError(f"LLM returned error: {response_text[:200]}", response_text)
    
    if not is_valid_response(response_text):
        print(f"   [json_parse] ⚠️ LLM response failed validation: {response_text[:200]}")
        raise ValueError("LLM response failed validation", response_text)
    
    # Log response preview for debugging
    preview = response_text[:150].replace('\n', ' ')
    print(f"   [json_parse] Raw LLM output ({len(response_text)} chars): {preview}...")

    json_str = extract_json_from_response(response_text)
    json_str = _clean_json_string(json_str)
    
    # Check if extraction returned empty JSON (means original was unusable)
    if json_str == "{}":
        print(f"   [json_parse] ⚠️ JSON extraction returned empty object")
        raise ValueError("Could not extract JSON from LLM response", response_text)

    # Try parsing with incremental fixes
    last_error = None
    for attempt in range(5):  # Try up to 5 incremental fixes
        try:
            parsed = json.loads(json_str)
            # Validate we got a non-empty result
            if not parsed:
                raise ValueError("Parsed JSON is empty", response_text)
            if attempt > 0:
                print(f"   [json_parse] [OK] Fixed after {attempt} repair(s)")
            return parsed
        except json.JSONDecodeError as parse_err:
            last_error = parse_err
            # Try to fix the specific error
            fixed = _fix_json_at_position(json_str, parse_err)
            if fixed == json_str:
                # No fix applied, stop trying
                break
            json_str = fixed
    
    # Last resort: try to truncate and close at error position
    if last_error and hasattr(last_error, 'pos'):
        err_pos = last_error.pos
        truncated = json_str[:err_pos].rstrip().rstrip(',')
        # Close any open structures
        open_braces = truncated.count('{') - truncated.count('}')
        open_brackets = truncated.count('[') - truncated.count(']')
        # Check if we're inside a string
        quote_count = truncated.count('"') - truncated.count('\\"')
        if quote_count % 2 == 1:
            truncated += '"'
        truncated += ']' * open_brackets + '}' * open_braces
        try:
            parsed = json.loads(truncated)
            if parsed:
                print(f"   [json_parse] [OK] Recovered by truncating at error position")
                return parsed
        except json.JSONDecodeError:
            pass  # Truncation didn't help
    
    # Final failure - log context around error position for debugging
    # Note: Only log here when all repair attempts failed AND we're about to raise
    _logger.warning("[json_parse] Parse failed after all repair attempts: %s", last_error)

    # No repair call — raise immediately with raw text for caller to handle
    raise ValueError(
        "Failed to parse JSON from LLM response",
        response_text,  # Attach raw text so caller can attempt text-based parsing
    )


def parse_refinement_text_fallback(raw_text: str, original_stories: list) -> dict:
    """Parse LLM refinement output using text markers when JSON parsing fails.

    Looks for patterns like:
      - "User Story:" / "Story:" headings
      - "Acceptance Criteria:" sections
      - "AC1:", "AC2:" numbered criteria
      - "Given...When...Then" patterns

    Falls back to preserving original stories with whatever improvements
    can be extracted from the raw text.

    Returns a dict matching the expected JSON schema.
    """
    import re as _re
    import logging
    _logger = logging.getLogger(__name__)

    _logger.info("[text_fallback] Attempting text-based parse on %d chars", len(raw_text))
    print(f"   [text_fallback] Parsing raw text ({len(raw_text)} chars) using markers...")

    refined_stories = []

    # Split by story markers
    story_blocks = _re.split(
        r'(?i)(?:^|\n)(?:User Story|Story|Story ID)\s*[:#\-]?\s*',
        raw_text,
    )
    # Filter empty blocks
    story_blocks = [b.strip() for b in story_blocks if b.strip()]

    # Try to match each block to original stories
    for i, orig in enumerate(original_stories):
        if not isinstance(orig, dict):
            refined_stories.append(orig)
            continue

        story = dict(orig)  # Start from original

        # Try to find a matching block from the LLM output
        sid = orig.get("story_id", "")
        matched_block = None

        # First try: find a block that mentions the story_id
        for block in story_blocks:
            if sid and sid in block:
                matched_block = block
                break

        # Second try: use positional matching
        if not matched_block and i < len(story_blocks):
            matched_block = block if len(story_blocks) == 1 else story_blocks[i]

        if matched_block:
            # Extract description — look for "As a..." pattern
            desc_match = _re.search(
                r'(?i)(As\s+(?:a|an)\s+.+?,\s*I\s+want\s+.+?(?:,\s*So\s+that\s+.+?)?)[.\n]',
                matched_block,
            )
            if desc_match:
                story["description"] = desc_match.group(1).strip().rstrip(".")

            # Extract acceptance criteria — look for "AC<N>:" or "Given...When...Then"
            ac_patterns = _re.findall(
                r'(?i)(?:AC\d+\s*[:\-]\s*)?(?:Given\s+.+?,?\s*When\s+.+?,?\s*Then\s+.+?)(?:\n|$)',
                matched_block,
            )
            if ac_patterns:
                # Strip JSON field markers that bleed in when the raw text is an unparsed
                # JSON document (text fallback fires because JSON parsing failed).
                _json_tail_re = _re.compile(
                    r'"(?:story_id|acceptance_criteria|improvement_notes|invest_compliance|'
                    r'duplication_report|user_stories|changes)"\s*:',
                    _re.IGNORECASE,
                )
                new_acs = []
                for j, ac in enumerate(ac_patterns, 1):
                    ac_clean = _re.sub(r'(?i)^AC\d+\s*[:\-]\s*', '', ac.strip())
                    # Truncate at the first JSON field marker if present
                    _tail = _json_tail_re.search(ac_clean)
                    if _tail:
                        ac_clean = ac_clean[:_tail.start()].rstrip(' ,"\']\\')
                    if len(ac_clean) > 15:  # skip near-empty fragments
                        new_acs.append(f"AC{j}: {ac_clean}")
                if new_acs:
                    story["acceptance_criteria"] = new_acs

        refined_stories.append(story)

    return {
        "user_stories": refined_stories,
        "improvement_notes": [{"story_id": "ALL", "changes": "Parsed from text fallback — JSON was malformed"}],
        "invest_compliance": [],
        "duplication_report": [],
    }

class OllamaLLMWrapper:
    """LangChain-compatible wrapper for the local Ollama REST client."""

    def __init__(self, model_name=None):
        self.model_name = model_name or OLLAMA_MODEL

    def invoke(self, prompt: str) -> str:
        return ollama_generate(prompt, self.model_name)

    def __call__(self, prompt: str) -> str:
        return self.invoke(prompt)


def get_llm_wrapper(model_name: str = None):
    """Return the appropriate LLM wrapper for the active provider.

    Usage::

        llm = get_llm_wrapper()
        response = llm.invoke("Your prompt here")

    Returns OllamaLLMWrapper or GoogleLLMWrapper depending on LLM_PROVIDER.
    """
    if LLM_PROVIDER == "google":
        return GoogleLLMWrapper(model_name=model_name or GOOGLE_MODEL)
    return OllamaLLMWrapper(model_name=model_name or OLLAMA_MODEL)

def generate_eval_response(prompt: str, model_config: dict = None) -> str:
    """LLM call using the evaluation model (for quality-assessment agents).

    If an eval model is configured (via set_eval_model), temporarily swaps
    the thread-local model, makes the call, then restores the original.
    Falls back to the regular generate_response if no eval model is set.
    """
    eval_model = get_eval_model()
    if not eval_model:
        return generate_response(prompt, model_config)

    # Save current thread-local state
    saved_model = getattr(_thread_local, 'frontend_model', None)
    saved_temp = getattr(_thread_local, 'frontend_temperature', None)
    saved_use_google = getattr(_thread_local, 'use_google', False)
    saved_use_openai = getattr(_thread_local, 'use_openai', False)
    saved_use_azure = getattr(_thread_local, 'use_azure', False)
    saved_use_anthropic = getattr(_thread_local, 'use_anthropic', False)
    saved_azure_endpoint = getattr(_thread_local, 'azure_endpoint', None)
    saved_azure_api_key = getattr(_thread_local, 'azure_api_key', None)
    saved_azure_provider = getattr(_thread_local, 'azure_provider', None)

    from llm.google_client import set_google_api_key
    eval_temp = get_eval_temperature()
    eval_provider = get_eval_provider()
    eval_api_key = get_eval_api_key()
    eval_endpoint = get_eval_endpoint()

    try:
        # Swap to eval model
        _thread_local.frontend_model = eval_model
        if eval_temp is not None:
            _thread_local.frontend_temperature = eval_temp
        if eval_provider == 'google':
            clear_azure_config()
            clear_openai_config()
            set_google_provider()
            if eval_api_key:
                set_google_api_key(eval_api_key)
        elif eval_provider == 'openai':
            clear_azure_config()
            clear_google_provider()
            set_openai_config(eval_api_key or "")
        elif eval_provider in {'azure', 'azure_foundry'}:
            clear_google_provider()
            clear_openai_config()
            set_azure_config(
                endpoint=eval_endpoint,
                api_key=eval_api_key,
                provider=eval_provider,
            )
        elif eval_provider in {'claude', 'anthropic'}:
            clear_google_provider()
            clear_openai_config()
            clear_azure_config()
            _thread_local.use_anthropic = True
            if eval_api_key:
                set_anthropic_api_key(eval_api_key)
        print(f"   [EVAL LLM] Switching to eval model: {eval_model}")
        return generate_response(prompt, model_config)
    finally:
        # Restore original model
        _thread_local.frontend_model = saved_model
        _thread_local.frontend_temperature = saved_temp
        _thread_local.use_google = saved_use_google
        _thread_local.use_openai = saved_use_openai
        _thread_local.use_azure = saved_use_azure
        _thread_local.use_anthropic = saved_use_anthropic
        _thread_local.azure_endpoint = saved_azure_endpoint
        _thread_local.azure_api_key = saved_azure_api_key
        _thread_local.azure_provider = saved_azure_provider


def generate_response(prompt: str, model_config: dict = None) -> str:
    """Unified LLM interface used by all DeepSpeci agents.

    Routes to Google Gemini or Ollama based on the LLM_PROVIDER env var.
    Uses the frontend-selected model + temperature as primary.
    Implements fast failover: on 503/overload, immediately switches model
    (no retry on the same model).

    Provider selection:
        LLM_PROVIDER=ollama  (default) → Ollama local inference
        LLM_PROVIDER=google            → Google Gemini API
    """
    from llm.google_client import ModelOverloadedError

    if not model_config:
        model_config = {}

    active_provider = get_active_provider()
    task = model_config.get("task")
    json_mode = model_config.get("json_mode", False)
    # Model resolution: thread-local frontend > env var default
    # No task-based routing — frontend selection controls everything
    primary_model = get_active_model()
    # Temperature: frontend thread-local overrides per-call config
    frontend_temp = get_frontend_temperature()
    temperature = frontend_temp if frontend_temp is not None else model_config.get("temperature", 0.1)
    num_predict = model_config.get("num_predict")
    num_ctx = model_config.get("num_ctx")

    print(f"   [LLM CONFIG] provider={active_provider}, model={primary_model}, temperature={temperature}, task={task or '-'}")

    # ── Azure AI Foundry dispatch (services.ai.azure.com, routes by model family) ──
    if active_provider == "azure_foundry":
        azure_cfg = get_azure_config()
        
        # Use dynamic token calculation based on input size
        if num_predict:
            effective_predict = num_predict
        else:
            effective_predict = calculate_dynamic_max_tokens(
                prompt=prompt,
                model=primary_model,
                task=task,
            )

        prompt = safe_prepare_prompt(
            prompt,
            max_context_tokens=get_model_context_limit(primary_model),
            reserved_output_tokens=effective_predict,
        )

        try:
            response = foundry_generate(
                prompt,
                model=primary_model,
                endpoint=azure_cfg.get("endpoint"),
                api_key=azure_cfg.get("api_key"),
                temperature=temperature,
                num_predict=effective_predict,
            )
            if is_valid_response(response):
                print(f"   [SUCCESS] Task={task or '-'} completed with Azure Foundry ({primary_model})")
                return response
            err_preview = response[:120] if response else "(empty)"
            return f"Error: Invalid Azure Foundry response — {err_preview}"
        except ModelNotDeployedError as e:
            print(f"   [NOT DEPLOYED] Task={task or '-'} Model not deployed: {e}")
            return f"Error: {e}"
        except FoundryOverloadedError as e:
            print(f"   [OVERLOAD] Task={task or '-'} Azure Foundry overloaded: {e}")
            return f"Error: Azure Foundry overloaded — {e}"
        except Exception as e:
            print(f"   [FAILURE] Task={task or '-'} Azure Foundry error: {e}")
            return f"Error: Azure Foundry request failed — {e}"

    # ── Azure OpenAI dispatch (openai.azure.com, OpenAI-compatible only) ──
    if active_provider == "azure":
        azure_cfg = get_azure_config()
        
        # Use dynamic token calculation based on input size
        if num_predict:
            effective_predict = num_predict
        else:
            effective_predict = calculate_dynamic_max_tokens(
                prompt=prompt,
                model=primary_model,
                task=task,
            )

        prompt = safe_prepare_prompt(
            prompt,
            max_context_tokens=get_model_context_limit(primary_model),
            reserved_output_tokens=effective_predict,
        )

        try:
            response = azure_generate(
                prompt,
                model=primary_model,
                endpoint=azure_cfg.get("endpoint"),
                deployment=AZURE_MODEL_TO_DEPLOYMENT.get(primary_model, primary_model),
                api_key=azure_cfg.get("api_key"),
                temperature=temperature,
                num_predict=effective_predict,
            )
            if is_valid_response(response):
                print(f"   [SUCCESS] Task={task or '-'} completed with Azure ({primary_model})")
                return response
            err_preview = response[:120] if response else "(empty)"
            return f"Error: Invalid Azure response — {err_preview}"
        except AzureOverloadedError as e:
            print(f"   [OVERLOAD] Task={task or '-'} Azure overloaded: {e}")
            return f"Error: Azure overloaded — {e}"
        except Exception as e:
            print(f"   [FAILURE] Task={task or '-'} Azure error: {e}")
            return f"Error: Azure request failed — {e}"

    # ── OpenAI dispatch ──────────────────────────────────────────────────
    if active_provider == "openai":
        effective_predict = num_predict or calculate_dynamic_max_tokens(
            prompt=prompt,
            model=primary_model,
            task=task,
        )
        prompt = safe_prepare_prompt(
            prompt,
            max_context_tokens=get_model_context_limit(primary_model),
            reserved_output_tokens=effective_predict,
        )
        try:
            response = openai_generate(
                prompt,
                model=primary_model,
                temperature=temperature,
                num_predict=effective_predict,
            )
            if is_valid_response(response):
                print(f"   [SUCCESS] Task={task or '-'} completed with OpenAI ({primary_model})")
                return response
            err_preview = response[:120] if response else "(empty)"
            return f"Error: Invalid OpenAI response — {err_preview}"
        except OpenAIOverloadedError as e:
            print(f"   [OVERLOAD] Task={task or '-'} OpenAI rate-limited: {e}")
            return f"Error: OpenAI rate-limited — {e}"
        except Exception as e:
            print(f"   [FAILURE] Task={task or '-'} OpenAI error: {e}")
            return f"Error: OpenAI request failed — {e}"

    # ── Anthropic (Claude) dispatch ───────────────────────────────────────────
    if active_provider in ('claude', 'anthropic'):
        effective_predict = num_predict or calculate_dynamic_max_tokens(
            prompt=prompt,
            model=primary_model,
            task=task,
        )
        prompt = safe_prepare_prompt(
            prompt,
            max_context_tokens=get_model_context_limit(primary_model),
            reserved_output_tokens=effective_predict,
        )
        try:
            response = anthropic_generate(
                prompt,
                model=primary_model,
                temperature=temperature,
                num_predict=effective_predict,
            )
            if is_valid_response(response):
                print(f"   [SUCCESS] Task={task or '-'} completed with Anthropic ({primary_model})")
                return response
            err_preview = response[:120] if response else "(empty)"
            return f"Error: Invalid Anthropic response — {err_preview}"
        except AnthropicOverloadedError as e:
            print(f"   [OVERLOAD] Task={task or '-'} Anthropic rate-limited: {e}")
            return f"Error: Anthropic rate-limited — {e}"
        except Exception as e:
            print(f"   [FAILURE] Task={task or '-'} Anthropic error: {e}")
            return f"Error: Anthropic request failed — {e}"

    # ── Google / Ollama dispatch with fallback chain ──────────────

    # Apply dynamic token calculation (overrides task-specific limits when input is large)
    if task and not num_predict:
        num_predict = calculate_dynamic_max_tokens(
            prompt=prompt,
            model=primary_model,
            task=task,
        )
    if task and not num_ctx:
        num_ctx = TASK_CTX_LIMITS.get(task)

    # Safe prompt trimming based on provider context windows.
    # Dynamic token calculation ensures output tokens scale with input size.
    if active_provider == "google":
        effective_ctx = get_model_context_limit(primary_model) or 128_000
        # Use dynamically calculated tokens, with generous minimum for Google
        effective_predict = num_predict or calculate_dynamic_max_tokens(
            prompt=prompt, model=primary_model, task=task, min_tokens=2048
        )
    else:
        # Ollama: smaller context windows, but still use dynamic calculation
        effective_ctx = num_ctx or 8192
        effective_predict = num_predict or calculate_dynamic_max_tokens(
            prompt=prompt, model=primary_model, task=task, min_tokens=1024
        )

    prompt = safe_prepare_prompt(
        prompt,
        max_context_tokens=effective_ctx,
        reserved_output_tokens=effective_predict,
    )

    # Build fallback chain: primary model + configured fallbacks
    if active_provider == "google":
        fallbacks = FALLBACK_MAP.get(primary_model, [])
    else:
        fallbacks = []  # Ollama doesn't support cross-model fallback
    models_to_try = [primary_model] + [fb for fb in fallbacks if fb != primary_model]

    last_error = None
    for attempt_idx, model in enumerate(models_to_try):
        is_fallback = attempt_idx > 0

        if is_fallback:
            print(f"   [FALLBACK] Task={task or '-'}: {models_to_try[attempt_idx - 1]} → {model} (fast failover)")

        try:
            # ── Dispatch to active provider ──────────────────────
            if active_provider == "google":
                response = google_generate(
                    prompt,
                    model=model,
                    temperature=temperature,
                    num_predict=effective_predict,
                    task=task,
                    json_mode=json_mode,
                )
            else:
                response = ollama_generate(
                    prompt,
                    model=model,
                    temperature=temperature,
                    num_predict=num_predict,
                    num_ctx=num_ctx,
                )

            # Validate response
            if is_valid_response(response):
                print(f"   [SUCCESS] Task={task or '-'} completed with {model}")
                set_actual_model_used(model)
                return response
            else:
                err_preview = response[:120] if response else "(empty)"
                print(f"   [FAILURE] Task={task or '-'} invalid response from {model}: {err_preview}")
                last_error = ValueError(f"Invalid response from {model}: {err_preview}")

        except ModelOverloadedError:
            # Fast failover: immediately try next model, no retry on same
            print(f"   [OVERLOAD] Task={task or '-'} model {model} overloaded — immediate failover")
            last_error = ModelOverloadedError(f"{model} overloaded")
            continue

        except Exception as e:
            print(f"   [FAILURE] Task={task or '-'} error with {model}: {e}")
            last_error = e

    # All models exhausted — return the last error response or raise
    if last_error:
        print(f"   [ERROR] All model attempts failed for task={task or '-'}")
        return f"Error: All model attempts failed — {last_error}"
    return "Error: No models available"
