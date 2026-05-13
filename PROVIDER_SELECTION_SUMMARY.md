# Why Azure Foundry LLM Is Selected When Using Gemini

## Quick Answer

**When you select Gemini in the frontend but Azure Foundry models are being called, it's because the backend isn't being told "use Google provider."**

The fix: Call `set_google_provider()` in `routes.py` when the frontend passes a `google_api_key`.

---

## The Problem Flow (Before Fix)

```
User selects: Gemini provider + gemini-2.5-flash model
                    ↓
Frontend sends request with:
  - google_api_key: "AIzaSyD..."
  - llm_model: "gemini-2.5-flash"
                    ↓
Backend receives request in routes.py
                    ↓
❌ MISSING: set_google_provider() is NOT called
                    ↓
When generate_response() executes:
  - Calls get_active_provider()
  - Checks: use_google flag? → NO (was never set!)
  - Checks: use_azure flag? → NO
  - Checks: use_openai flag? → NO
  - Falls back to: LLM_PROVIDER env var
                    ↓
LLM_PROVIDER defaults to "azure_foundry"
                    ↓
Tries to call foundry_generate() with model="gemini-2.5-flash"
                    ↓
Azure Foundry returns: ModelNotDeployedError!
"gemini-2.5-flash is not deployed to this Azure Foundry endpoint"
```

---

## The Solution (After Fix)

```
User selects: Gemini provider + gemini-2.5-flash model
                    ↓
Frontend sends request with:
  - google_api_key: "AIzaSyD..."
  - llm_model: "gemini-2.5-flash"
                    ↓
Backend receives request in routes.py
                    ↓
✅ NEW: Calls set_google_provider() when google_api_key is provided
                    ↓
set_google_provider() sets: _thread_local.use_google = True
                    ↓
When generate_response() executes:
  - Calls get_active_provider()
  - Checks: use_google flag? → YES! ✅
  - Returns: "google"
                    ↓
Calls google_generate() with:
  - model: "gemini-2.5-flash"
  - api_key: google_api_key (from thread storage)
  - temperature: 0.7
                    ↓
Google Gemini API responds with result ✅
```

---

## Code Changes Made

### File: `/agents/deepspeci/backend/routes.py` (lines 436-441)

```python
def _run_pipeline_with_progress(
    ...
    google_api_key: str = None,
    ...
):
    from llm.model_adapter import set_google_provider
    from llm.google_client import set_google_api_key

    # ── When user has selected Gemini provider ──
    if google_api_key:
        set_google_api_key(google_api_key)
        set_google_provider()  # ← ✅ THIS IS THE KEY LINE
        print(f"[DeepSpeci] Pipeline using Google Gemini provider")
```

### File: `/agents/deepspeci/llm/model_adapter.py` (lines 93-96)

```python
def set_google_provider() -> None:
    """Set the thread-local provider to Google.
    
    Called from routes.py when Google is selected.
    """
    _thread_local.use_google = True
```

### File: `/agents/deepspeci/llm/model_adapter.py` (lines 221-237)

```python
def get_active_provider() -> str:
    """Return the active LLM provider.
    
    Priority order:
      1️⃣  use_azure flag      → "azure_foundry" or "azure"
      2️⃣  use_openai flag     → "openai"  
      3️⃣  use_google flag     → "google"  ← Set by set_google_provider()
      4️⃣  LLM_PROVIDER env var → Default fallback
    """
    if getattr(_thread_local, 'use_azure', False):
        return getattr(_thread_local, 'azure_provider', 'azure_foundry')
    if getattr(_thread_local, 'use_openai', False):
        return 'openai'
    if getattr(_thread_local, 'use_google', False):  # ← THIS FLAG IS KEY
        return 'google'
    return LLM_PROVIDER  # Falls back to env (usually 'azure_foundry')
```

---

## Why Thread-Local Storage?

Thread-local storage allows each concurrent request to have its own isolated context:

```
Request 1 (Thread A):        Request 2 (Thread B):        Request 3 (Thread C):
User selects Gemini          User selects Azure           User selects OpenAI
    ↓                            ↓                              ↓
_thread_local:               _thread_local:               _thread_local:
  use_google = True            use_azure = True             use_openai = True
  use_azure = False            use_openai = False           use_google = False
  use_openai = False           use_google = False           use_azure = False
    ↓                            ↓                              ↓
Isolated                     Isolated                     Isolated
No interference              No interference              No interference
```

Without thread-local storage, global variables would conflict between concurrent requests.

---

## Provider Resolution Order

When `generate_response()` is called:

**Step 1: Get active provider**
```python
active_provider = get_active_provider()  # Checks flags in priority order
```

**Step 2: Route to correct client**
```python
if active_provider == "google":
    response = google_generate(
        prompt=prompt,
        model=primary_model,           # "gemini-2.5-flash"
        api_key=google_api_key,        # From thread storage
        temperature=0.7                # From thread storage
    )
elif active_provider == "azure_foundry":
    response = foundry_generate(...)
elif active_provider == "azure":
    response = azure_generate(...)
elif active_provider == "openai":
    response = openai_generate(...)
```

---

## Configuration Setters (Called from routes.py)

| When Provided | Call | Effect |
|---|---|---|
| `google_api_key` | `set_google_provider()` | `use_google = True` → Routes to Google Gemini |
| `azure_endpoint` | `set_azure_config(...)` | `use_azure = True` → Routes to Azure Foundry |
| `openai_api_key` | `set_openai_config(...)` | `use_openai = True` → Routes to OpenAI |
| `llm_model` | `set_frontend_model(...)` | Sets model for all agents to use |
| `llm_temperature` | Stored in `set_frontend_model()` | Temperature for all agents |

---

## What Changed in Summary

### Before Fix ❌
- User selects Gemini
- Backend never calls `set_google_provider()`
- `use_google` flag remains False
- `get_active_provider()` falls back to `LLM_PROVIDER` env var
- Routes to Azure Foundry (wrong!)
- Error: ModelNotDeployedError

### After Fix ✅
- User selects Gemini
- Backend calls `set_google_provider()` when `google_api_key` provided
- `use_google` flag set to True
- `get_active_provider()` checks flags first, finds `use_google = True`
- Returns "google" (correct!)
- Routes to Google Gemini API
- Success! ✅

---

## Test Your Fix

1. **Frontend**: Select Gemini provider + gemini-2.5-flash
2. **Run Pipeline**: Click "Analyze"
3. **Check Backend Logs**:
   ```
   [DeepSpeci] Pipeline using Google Gemini provider
   [LLM CONFIG] provider=google, model=gemini-2.5-flash, temperature=0.7
   ```
4. **Expected Result**: Response from Google Gemini (no Azure error!)

---

## All Supported Providers

| Provider | Trigger | Route | Client Function |
|---|---|---|---|
| **Google Gemini** | `google_api_key` provided | `set_google_provider()` | `google_generate()` |
| **Azure Foundry** | `azure_endpoint` provided | `set_azure_config()` | `foundry_generate()` |
| **Azure OpenAI** | `azure_endpoint` + provider type | `set_azure_config()` | `azure_generate()` |
| **OpenAI** | `openai_api_key` provided | `set_openai_config()` | `openai_generate()` |
| **Ollama** | None provided (local) | Default | `ollama_generate()` |

