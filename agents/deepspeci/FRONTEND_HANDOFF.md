# DeepSpeci — API Reference

**ZenseAI.QI** | DeepSpeci Agent | Port `8000`

---

## Overview

DeepSpeci is an AI-powered requirements analysis agent built with Python, FastAPI, and LangGraph. It accepts raw requirement text (BRD, Tech Spec, or User Stories) and runs it through a multi-stage LangGraph pipeline that classifies the document, extracts and generates structured user stories, runs 9 quality gates, refines stories using LLM critique, and returns a comprehensive analysis report.

**Pipeline stages (in order):**
1. Document classification + domain detection
2. FAISS vector storage (RAG for documents >4000 chars)
3. Feature/capability extraction (branched by doc type)
4. NLP preprocessing (tokenization, entities, dependencies)
5. Parallel quality analysis — ambiguity, conflict, testability
6. Pre-refinement quality gates (9 gates)
7. Acceptance criteria generation
8. LLM critique + story refinement (loops up to `max_refinement_attempts`)
9. Post-refinement quality gates
10. Threshold check → re-loop or finalize

**Base URL:** `http://localhost:8000`
All routes are available at both `/` and `/api/v1/` prefixes.

---

## Endpoints

### 1. `GET /health`

Health check. Reports the active LLM provider and connectivity status.

**Response**

```json
{
  "status": "ok",
  "provider": "google",
  "google": "configured"
}
```

For Ollama provider:
```json
{
  "status": "ok",
  "provider": "ollama",
  "ollama": "connected",
  "ollama_models_loaded": 3
}
```

For Azure provider:
```json
{
  "status": "ok",
  "provider": "azure",
  "azure": "configured"
}
```

---

### 2. `GET /models`

Lists available models and routing config for the active LLM provider.

**Response (Google)**

```json
{
  "provider": "google",
  "default_model": "gemini-2.5-flash",
  "installed": ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
  "supported": ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
  "task_routing": {}
}
```

**Response (Azure)**

```json
{
  "provider": "azure",
  "default_model": "Llama-3.3-70B-Instruct",
  "installed": ["Llama-3.3-70B-Instruct"],
  "supported": ["Llama-3.3-70B-Instruct", "claude-sonnet-4-6"],
  "task_routing": {}
}
```

---

### 3. `POST /process/stream` ⭐ Primary Endpoint

Runs the full analysis pipeline and streams progress + results via **Server-Sent Events (SSE)**.

**Request Body**

```json
{
  "text": "As a registered user, I want to reset my password via email...",
  "llm_model": "gemini-2.5-flash",
  "llm_temperature": 1.0,
  "gate_compliance_threshold": 80,
  "max_refinement_attempts": 2,
  "llm_provider": null,
  "llm_api_key": null,
  "llm_endpoint": null
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `text` | string | required | Raw requirement text (BRD / Tech Spec / User Stories) |
| `llm_model` | string | `"gemini-2.5-flash"` | Model name from the integrations config |
| `llm_temperature` | float | `1.0` | LLM sampling temperature (0.0–2.0) |
| `gate_compliance_threshold` | int | `80` | Minimum score (0–100) to pass quality gates |
| `max_refinement_attempts` | int | `2` | Max LLM refinement loops before finalizing |
| `llm_provider` | string \| null | `null` | Set to `"azure_foundry"` when using Azure AI Foundry |
| `llm_api_key` | string \| null | `null` | API key override (used with `llm_provider`) |
| `llm_endpoint` | string \| null | `null` | Azure endpoint override (e.g. `https://...openai.azure.com/...`) |

**SSE Event Stream**

Each line is `data: <json>\n\n`. Event types:

**`started`** — first event; provides the `task_id` for cancellation
```json
{ "event": "started", "task_id": "a1b2c3d4-..." }
```

**`progress`** — pipeline stage updates (0–100%)
```json
{ "event": "progress", "stage": "Running quality gates", "percent": 55 }
```

Key stage labels (in order):
- `"Document uploaded"` (0%)
- `"Classifying document"`
- `"Storing embeddings"`
- `"Extracting features"`
- `"NLP preprocessing"`
- `"Running quality analysis"`
- `"Running pre-refinement gates"`
- `"Generating acceptance criteria"`
- `"Critiquing and refining stories"`
- `"Running post-refinement gates"`
- `"Pipeline complete"` (100%)

**`complete`** — final result payload
```json
{
  "event": "complete",
  "result": { ... }
}
```
See [Result Object](#result-object) below.

**`cancelled`** — pipeline was cancelled via `/process/cancel`
```json
{ "event": "cancelled" }
```

**`error`** — pipeline threw an exception
```json
{ "event": "error", "detail": "LLM request timed out" }
```

---

### 4. `POST /process/cancel`

Cancels a running pipeline by task ID. The `task_id` comes from the `started` SSE event.

**Query Parameter:** `task_id` (string, required)

```
POST /process/cancel?task_id=a1b2c3d4-e5f6-...
```

**Response**

```json
{ "status": "cancelling", "task_id": "a1b2c3d4-..." }
```

**Error (404):** Task not found or already finished.

---

### 5. `POST /process`

Synchronous (blocking) version of the pipeline. Same request body as `/process/stream`. Returns the same [Result Object](#result-object) directly. Not recommended for production — use the streaming endpoint instead.

**Request Body:** Same as `POST /process/stream`

**Response:** [Result Object](#result-object)

---

### 6. `GET /pipeline/test`

Runs a built-in sample user story through the full pipeline. Used to verify the service is healthy and all stages execute correctly.

**Response**

```json
{
  "status": "ok",
  "error": null,
  "total_time_seconds": 38.4,
  "stages_executed": [
    { "stage": "Classifying document", "time_seconds": 1.2 },
    { "stage": "Running quality gates", "time_seconds": 8.6 }
  ],
  "model_used": "gemini-2.5-flash",
  "document_type": "UserStory",
  "domain": "generic",
  "stories_count": 1,
  "validation_score": 84,
  "validation_passed": true,
  "improvement_score": 18.0,
  "improvement_percentage": 27.3
}
```

---

### 7. `GET /jira/status`

Checks whether Jira is configured (via `.env`) and tests the connection.

**Response (configured + connected)**

```json
{
  "configured": true,
  "connected": true,
  "server": "https://yourorg.atlassian.net/",
  "user": "user@example.com",
  "error": ""
}
```

**Response (not configured)**

```json
{
  "configured": false,
  "server": "(not set)",
  "message": "Set JIRA_SERVER, JIRA_EMAIL, and JIRA_API_TOKEN in .env"
}
```

---

### 8. `POST /jira/fetch`

Fetches a Jira issue by key and returns its summary + description for use as pipeline input.

**Request Body**

```json
{ "issue_key": "PROJ-123" }
```

**Response**

```json
{
  "key": "PROJ-123",
  "summary": "Automate password reset via email",
  "description": "As a registered user, I want to reset my password...",
  "status": "To Do",
  "issue_type": "Story",
  "source": "jira"
}
```

**Error (502):** Jira API unreachable or issue not found.

---

### 9. `POST /jira/create`

Creates a new Jira issue from a refined story.

**Request Body**

```json
{
  "project_key": "PROJ",
  "summary": "Enable password reset via email link",
  "description": "As a registered user, I want to reset my password via a secure email link...\n\nAC1: Given I click Forgot Password, When I enter my email, Then I receive a reset link within 2 minutes.",
  "issue_type": "Story"
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `project_key` | string | required | Jira project key (e.g. `"PROJ"`) |
| `summary` | string | required | Issue title |
| `description` | string | required | Full story text with acceptance criteria |
| `issue_type` | string | `"Story"` | Jira issue type |

**Response**

```json
{
  "key": "PROJ-124",
  "status": "created",
  "url": "https://yourorg.atlassian.net/browse/PROJ-124"
}
```

---

### 10. `POST /jira/push`

Updates an existing Jira issue or creates a new one. Mode is inferred from `issue_id` presence if `mode` is omitted.

**Request Body**

```json
{
  "mode": "UPDATE",
  "issue_id": "PROJ-123",
  "project_key": "PROJ",
  "summary": "Enable password reset via email link",
  "description": "As a registered user...",
  "issue_type": "Story"
}
```

| Field | Type | Description |
|---|---|---|
| `mode` | `"UPDATE"` \| `"CREATE"` \| null | Inferred from `issue_id` if omitted |
| `issue_id` | string \| null | Existing issue key (required for UPDATE) |
| `project_key` | string \| null | Required for CREATE |
| `summary` | string | required |
| `description` | string | required |
| `issue_type` | string | Default `"Story"` |

**Response**

```json
{
  "key": "PROJ-123",
  "status": "updated",
  "url": "https://yourorg.atlassian.net/browse/PROJ-123"
}
```

---

## Result Object

Returned in the `complete` SSE event (`result` field) and as the body of `POST /process`.

### Top-level Fields

```jsonc
{
  // --- Classification ---
  "document_type": "UserStory",        // "BRD" | "TechSpec" | "UserStory"
  "domain": "FinTech",                 // detected business domain

  // --- Timing ---
  "total_time_seconds": 42.3,
  "stage_timings": {
    "Classifying document": 1.2,
    "Running quality gates": 8.6
  },

  // --- Scores (all 0–100) ---
  "llm_pre_score": 62.0,               // blended score before refinement
  "llm_post_score": 81.0,              // blended score after refinement
  "overall_score": 81.0,               // same as llm_post_score (display alias)
  "post_score": 81.0,                  // post-refinement score
  "gate_compliance_score": 87.3,       // weighted average of all gate scores
  "checklist_score": 76.0,             // INVEST/USQS golden checklist score
  "improvement_score": 19.0,           // llm_post_score - llm_pre_score
  "improvement_percentage": 30.6,

  // --- Status ---
  "threshold": 80,                     // gate_compliance_threshold used
  "status": "green",                   // "green" | "amber" | "red"

  // --- Stories ---
  "user_stories": [ /* see Story Object */ ],
  "original_stories": [ /* same shape — before refinement */ ],
  "improvement_notes": [ /* see below */ ],
  "invest_compliance": [ /* see below */ ],

  // --- Quality Gates ---
  "gates": [ /* see Gate Result */ ],
  "pre_gate_results": { /* raw gate output before refinement */ },
  "post_gate_results": { /* raw gate output after refinement */ },
  "gate_comparison": [ /* pre vs post per gate */ ],

  // --- Diagnostics ---
  "ambiguity_report": [],
  "conflict_report": [],
  "testability_report": [],
  "duplication_report": [],
  "critique_feedback": "Story US-001 lacks a clear SLA...",
  "traceability": { /* see Traceability Object */ }
}
```

### Status Logic

| Score relative to threshold | Status |
|---|---|
| `score >= threshold` | `"green"` |
| `score >= threshold - 10` | `"amber"` |
| `score < threshold - 10` | `"red"` |

### Story Object

```jsonc
{
  "story_id": "US-001",
  "title": "Password Reset via Email",
  "description": "As a registered user, I want to reset my password via email, So that I can regain access to my account.",
  "acceptance_criteria": [
    "AC1: Given I click 'Forgot Password', When I enter my registered email, Then I receive a reset link within 2 minutes.",
    "AC2: Given I click the reset link, When I enter a new password, Then my password is updated and the old link is invalidated."
  ]
}
```

### Improvement Notes

```jsonc
[
  {
    "story_id": "US-001",
    "changes": "Removed vague term 'quickly'; added 2-minute SLA. Added edge case AC for link expiry."
  }
]
```

### INVEST Compliance

```jsonc
[
  {
    "story_id": "US-001",
    "independent": true,
    "negotiable": true,
    "valuable": true,
    "estimable": true,
    "small": true,
    "testable": false,
    "issues": ["Acceptance criteria missing edge case for expired token"]
  }
]
```

### Gate Result (in `gates` array)

```jsonc
{
  "name": "6Cs Quality",          // gate display name
  "pre_score": 71.0,              // score before refinement
  "post_score": 88.0,             // score after refinement
  "delta": 17.0,                  // post - pre
  "status": "green",              // "green" | "amber" | "red"
  "reasoning": "Clarity improved after vague terms were removed."
}
```

**9 Gates:**

| ID | Name | Min Score | Weight |
|---|---|---|---|
| `gate_1_6cs` | 6Cs Quality (Clarity, Completeness, Consistency, Correctness, Checkable, Context) | 85 | 15% |
| `gate_2_regulatory` | Regulatory Compliance | 100 | 20% |
| `gate_3_moscow` | MoSCoW Prioritization | 80 | 10% |
| `gate_4_okr` | OKR Alignment | 70 | 5% |
| `gate_5_feasibility` | Feasibility & Effort | 75 | 10% |
| `gate_6_security` | Security & Privacy | 100 | 15% |
| `gate_7_duplicate` | Duplicate Detection | 100 | 0% (pass/fail) |
| `gate_8_test_readiness` | Test Readiness | 80 | 10% |
| `gate_9_risk` | Risk Assessment | 75 | 15% |

### Traceability Object

```jsonc
{
  "improvements": [
    "US-001: Added measurable SLA (2-minute email delivery)"
  ],
  "issues": [
    "US-002: Missing error handling acceptance criterion"
  ],
  "issues_detailed": [ /* extended issue objects */ ],
  "issue_tracker": [ /* all issues with severity */ ],
  "golden_checklist_reasoning": [ /* per-dimension INVEST/USQS reasoning */ ],
  "golden_checklist_adjustment": 3.5,   // score adjustment applied
  "golden_checklist_dimensions": [
    {
      "dimension": "invest",
      "score": 4,
      "max": 6,
      "details": "Estimable criterion failed — story too large for single sprint."
    }
  ],
  "gate_traceability": [ /* gate-to-story mapping */ ],
  "domain_routing": {
    "gate_2_regulatory": "required",
    "gate_6_security": "required"
  },
  "classification": {
    "document_type": "UserStory",
    "domain": "FinTech",
    "confidence": 0.94
  }
}
```

---

## Environment Variables

Configured in `agents/.env` (shared across all agents):

| Variable | Description |
|---|---|
| `LLM_PROVIDER` | `"google"` \| `"azure"` \| `"ollama"` |
| `GOOGLE_API_KEY` | Google Gemini API key |
| `GOOGLE_MODEL` | Default Google model (e.g. `gemini-2.5-flash`) |
| `AZURE_OPENAI_ENDPOINT` | Azure OpenAI endpoint URL |
| `AZURE_OPENAI_API_KEY` | Azure OpenAI API key |
| `AZURE_OPENAI_DEPLOYMENT` | Azure deployment name |
| `JIRA_SERVER` | Jira instance URL (e.g. `https://yourorg.atlassian.net/`) |
| `JIRA_EMAIL` | Jira account email |
| `JIRA_API_TOKEN` | Jira API token |

---

## Starting the Server

```bash
cd agents/deepspeci
python backend/main.py
# Server starts on http://localhost:8000
```

Or via the project root:

```bash
make dev   # starts all agents including DeepSpeci
```
