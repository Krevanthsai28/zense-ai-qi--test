# How Azure Foundry Gets Selected When Using Gemini

## The Problem
When you configure **Gemini** as your LLM provider in the frontend, but Azure Foundry models are being selected and called instead. This creates errors like:
```
ModelNotDeployedError: Model 'gemini-2.5-flash' is not deployed to this Azure Foundry endpoint
```

---

## Root Cause Analysis

### ❌ What Was Happening (Before Fix)

```
User selects: Gemini + gemini-2.5-flash
        ↓
Frontend sends: google_api_key, llm_model="gemini-2.5-flash"
        ↓
Backend routes.py receives the request
        ↓
❌ MISSING: set_google_provider() call NOT executed
        ↓
model_adapter.py get_active_provider() checks:
  - Is use_azure set? NO
  - Is use_openai set? NO
  - Is use_google set? ❌ NO (because set_google_provider wasn't called!)
  - Falls back to: LLM_PROVIDER env var
        ↓
LLM_PROVIDER=azure_foundry (from config/model_config.py default)
        ↓
generate_response() routes to: foundry_generate()
        ↓
❌ Tries to call: /deployments/gemini-2.5-flash on Azure Foundry
        ↓
ERROR: ModelNotDeployedError - Gemini model doesn't exist on Azure Foundry!
```

### ✅ What Happens Now (After Fix)

```
User selects: Gemini + gemini-2.5-flash
        ↓
Frontend sends: google_api_key, llm_model="gemini-2.5-flash"
        ↓
Backend routes.py receives the request
        ↓
✅ NEW: Calls set_google_provider() when google_api_key is provided
        ↓
set_google_provider() sets: _thread_local.use_google = True
        ↓
model_adapter.py get_active_provider() checks (in priority order):
  ① Is use_azure set? NO
  ② Is use_openai set? NO
  ③ Is use_google set? ✅ YES! (set by set_google_provider())
        ↓
Returns: 'google'
        ↓
generate_response() routes to: google_generate()
        ↓
✅ Calls: Google Gemini API with gemini-2.5-flash
        ↓
SUCCESS: Response from Google Gemini!
```

---

## Code Flow Diagram

### Priority Order in `get_active_provider()`

```python
def get_active_provider() -> str:
    """
    Provider selection PRIORITY:
    
    1️⃣  Thread-local use_azure flag      → "azure_foundry" or "azure"
    2️⃣  Thread-local use_openai flag     → "openai"
    3️⃣  Thread-local use_google flag     → "google"  ← SET BY set_google_provider()
    4️⃣  Fallback to LLM_PROVIDER env var → usually "azure_foundry"
    """
    if getattr(_thread_local, 'use_azure', False):
        return getattr(_thread_local, 'azure_provider', 'azure_foundry')
    if getattr(_thread_local, 'use_openai', False):
        return 'openai'
    if getattr(_thread_local, 'use_google', False):  # ← This flag is the key!
        return 'google'
    return LLM_PROVIDER  # Falls back to env var (usually 'azure_foundry')
```

### Where `set_google_provider()` Is Called

**File**: `agents/deepspeci/backend/routes.py` (lines 436-441)

```python
def _run_pipeline_with_progress(..., google_api_key=None, ...):
    """Run the pipeline in a thread."""
    from llm.model_adapter import set_google_provider
    from llm.google_client import set_google_api_key

    # ── When user has selected Gemini provider ──
    if google_api_key:                        # ← Frontend passes this when Gemini selected
        set_google_api_key(google_api_key)
        set_google_provider()                 # ← ✅ This tells backend: "Use Google!"
        print(f"[DeepSpeci] Pipeline using Google Gemini provider")
```

### Thread-Local Storage Pattern

```
┌─────────────────────────────────────────────────────┐
│  threading.local() — Per-Request Context Storage    │
├─────────────────────────────────────────────────────┤
│                                                     │
│  Request 1 (Thread A):                              │
│  ├─ use_google = True                               │
│  ├─ frontend_model = "gemini-2.5-flash"             │
│  └─ frontend_temperature = 0.7                      │
│                                                     │
│  Request 2 (Thread B):                              │
│  ├─ use_azure = True                                │
│  ├─ azure_provider = "azure_foundry"                │
│  └─ frontend_model = "gpt-4o"                       │
│                                                     │
│  Request 3 (Thread C):                              │
│  ├─ use_openai = True                               │
│  └─ frontend_model = "gpt-3.5-turbo"                │
│                                                     │
└─────────────────────────────────────────────────────┘
  ↓
Each thread has its own isolated storage
No interference between concurrent requests
```

---

## Why Thread-Local Storage?

### Problem It Solves
Multiple concurrent requests to DeepSpeci backend must each:
- Use different LLM providers (Gemini vs Azure vs OpenAI)
- Use different models and API keys
- Not interfere with each other

**Without thread-local**: Global variables would conflict between requests ❌

**With thread-local**: Each request gets isolated context ✅

### Example
```
User 1 (Thread A):     User 2 (Thread B):      User 3 (Thread C):
  Google Gemini          Azure Foundry         OpenAI
     ↓                        ↓                      ↓
 Thread A               Thread B                 Thread C
 _thread_local         _thread_local            _thread_local
   use_google=T         use_azure=T             use_openai=T
   use_azure=F          use_openai=F            use_google=F
   use_openai=F         use_google=F            use_azure=F
     ↓                        ↓                      ↓
 Isolated                 Isolated              Isolated
 Storage                  Storage               Storage
```

---

## Provider Detection at Runtime

When `generate_response()` is called:

1. **Calls `get_active_provider()`** to determine which provider to use
2. **Checks thread-local flags in this order:**
   - ① `use_azure` → Route to Azure Foundry or Azure OpenAI
   - ② `use_openai` → Route to OpenAI
   - ③ `use_google` → Route to Google Gemini ✅
   - ④ Fallback → Use `LLM_PROVIDER` env var

3. **Routes to correct client:**
   ```python
   if active_provider == "azure_foundry":
       response = foundry_generate(...)     # Azure Foundry
   elif active_provider == "azure":
       response = azure_generate(...)       # Azure OpenAI
   elif active_provider == "openai":
       response = openai_generate(...)      # OpenAI
   elif active_provider == "google":
       response = google_generate(...)      # Google Gemini ✅
   else:
       response = ollama_generate(...)      # Local Ollama
   ```

---

## Key Implementation Details

### 1. **Model Normalization**
Frontend sends: `"gemini 2.5 flash"` (display name)
↓ Normalized to: `"gemini-2.5-flash"` (API model ID)

```python
def _normalize_model_name(name: str) -> str:
    _MODEL_MAP = {
        "gemini 2.5 flash": "gemini-2.5-flash",
        "gemini-2.5-pro": "gemini-2.5-pro",
        ...
    }
    return _MODEL_MAP.get(name.lower().strip(), name.strip())
```

### 2. **API Key Per-Thread**
```python
if google_api_key:
    set_google_api_key(google_api_key)      # Set Google API key
    set_google_provider()                   # Set provider flag
```

### 3. **Model Resolution**
```python
def get_active_model() -> str:
    # Priority:
    return (
        get_frontend_model()                # ✅ User's selected model
        or GOOGLE_MODEL                     # Fallback to config
        or OLLAMA_MODEL                     # Final fallback
    )
```

---

## LLM Configuration Flow Diagram

```
┌─────────────────────────────────────────────────────────┐
│           Frontend (React/Next.js)                      │
│  User selects: Gemini + gemini-2.5-flash               │
│  Sets temperature: 0.7                                 │
│  Provides API key                                      │
└────────────────────┬────────────────────────────────────┘
                     │
                     ↓ POST /process/stream
┌─────────────────────────────────────────────────────────┐
│        Backend Routes (routes.py)                       │
│  Extracts:                                              │
│  ├─ google_api_key (from request)                       │
│  ├─ llm_model (from request)                            │
│  ├─ llm_temperature (from request)                      │
│  └─ eval_llm_model (from request)                       │
└────────────────────┬────────────────────────────────────┘
                     │
                     ↓ Calls _run_pipeline_with_progress()
┌─────────────────────────────────────────────────────────┐
│        Model Adapter Configuration                      │
│  (llm/model_adapter.py)                                 │
│                                                         │
│  set_google_api_key(key)  → Store key for Google API   │
│  set_google_provider()    → Set use_google flag ✅      │
│  set_frontend_model(model) → Store model name          │
└────────────────────┬────────────────────────────────────┘
                     │
                     ↓ Agent nodes call generate_response()
┌─────────────────────────────────────────────────────────┐
│        Provider & Model Resolution                      │
│  (llm/model_adapter.py)                                 │
│                                                         │
│  active_provider = get_active_provider()                │
│    → Checks: use_google flag ✅ → Returns "google"      │
│                                                         │
│  primary_model = get_active_model()                     │
│    → Returns: "gemini-2.5-flash"                        │
│                                                         │
│  temperature = get_frontend_temperature()               │
│    → Returns: 0.7                                       │
└────────────────────┬────────────────────────────────────┘
                     │
                     ↓ if active_provider == "google":
┌─────────────────────────────────────────────────────────┐
│        Google Gemini API Call                           │
│  (llm/google_client.py)                                 │
│                                                         │
│  google_generate(                                       │
│    prompt = "...",                                      │
│    model = "gemini-2.5-flash",    ✅ Correct model      │
│    api_key = stored_google_key,   ✅ Correct key        │
│    temperature = 0.7              ✅ Correct temp       │
│  )                                                      │
│  → Returns response from Google Gemini                  │
└────────────────────┬────────────────────────────────────┘
                     │
                     ↓
┌─────────────────────────────────────────────────────────┐
│        Frontend Receives Results                        │
│  User sees refined stories + quality gates             │
│  ✅ Success!                                            │
└─────────────────────────────────────────────────────────┘
```

---

## Summary: The Fix

| Aspect | Before Fix ❌ | After Fix ✅ |
|--------|---------------|------------|
| **Problem** | User selects Gemini but request routed to Azure | User selects Gemini, request routed to Google |
| **Root Cause** | `set_google_provider()` not called | `set_google_provider()` called when Gemini selected |
| **Provider Resolution** | Falls to `LLM_PROVIDER` env var (azure_foundry) | Checks thread-local `use_google` flag first |
| **Error** | ModelNotDeployedError: Gemini not on Azure | ✅ Works! Response from Google Gemini |
| **Thread Safety** | Per-request context using thread-local storage | ✅ Multiple concurrent requests work correctly |
| **Code Location** | `/agents/deepspeci/backend/routes.py` line 440 | ✅ `set_google_provider()` call added |

---

## Testing the Fix

1. **Frontend Selection**: Choose "Gemini" provider + "gemini-2.5-flash" model
2. **Backend Logs**: Should see:
   ```
   [DeepSpeci] Pipeline using Google Gemini provider
   [LLM CONFIG] provider=google, model=gemini-2.5-flash, temperature=...
   ```
3. **API Call**: Should make request to `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`
4. **Success**: Get response from Google, not Azure error!

---

## Why This Matters

- **Per-Request Configuration**: Each API call can use different provider/model/key
- **Atomic Transactions**: One user's Gemini request doesn't interfere with another's Azure request
- **Clean Fallbacks**: Explicit provider selection > Environment defaults
- **Multi-Provider Support**: Single backend handles Gemini, Azure, OpenAI, Ollama seamlessly
