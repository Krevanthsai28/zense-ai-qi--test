# ZensaAI.QI - Project Rules & Context

Read this file completely before writing any code. This is the single source of truth for project architecture, conventions, and rules.

## Project Overview

ZensaAI.QI is an **AI-Powered QA Workflow Platform** that automates the entire QA lifecycle. It integrates 10+ independent AI agents into a single unified product with a dynamic pipeline builder.

**Full context:** [docs/guidelines/ZensaAI.md](docs/guidelines/ZensaAI.md)

### Architecture at a Glance

```
┌─────────────────────────────────────────────────────────────────────┐
│  FRONTEND (Next.js 16, port 3000)                                   │
│  - All UI components, routing, state management                     │
│  - localStorage-based project/pipeline/auth/integration storage     │
│  - Calls backend agents via HTTP / SSE streaming                    │
└──────┬──────────┬──────────┬────────────┬──────────┬───────┬────────┘
       │          │          │            │          │       │
 ┌─────▼─────┐ ┌──▼──────┐ ┌▼────────────┐ ┌───▼──────┐ ┌──▼────┐ ┌─▼──────────┐
 │ DeepSpeci  │ │CaseGeni │ │Auto-PlayPilot│ │ Other    │ │Secure │ │Accessibility│
 │ Python/    │ │Python/  │ │ Node/Express │ │ Agents   │ │ -Xi   │ │ Node/Express│
 │ FastAPI    │ │FastAPI  │ │ + MCP        │ │ Next.js14│ │Py/    │ │ port 8005   │
 │ port 8000  │ │port 8001│ │ port 8002    │ │ port 8003│ │FastAPI│ └─────────────┘
 └────────────┘ └─────────┘ └──────────────┘ └──────────┘ │ 8004  │
                                                            └───────┘
                                               ┌────────────────────┐
                                               │      Perf-Xi       │
                                               │   Python/FastAPI   │
                                               │     port 8008      │
                                               └────────────────────┘
```

### The AI Agents

| Agent                          | Backend                  | Port | Purpose                                                                  |
| ------------------------------ | ------------------------ | ---- | ------------------------------------------------------------------------ |
| **DeepSpeci**                  | `agents/deepspeci`       | 8000 | AI-driven requirement analysis — gap, ambiguity, inconsistency detection |
| **CaseGeni**                   | `agents/casegeni`        | 8001 | Transforms requirements into structured, execution-ready test cases      |
| **Auto-PlayPilot**             | `agents/auto-playpilot`  | 8002 | Accelerates test automation with guided script creation                  |
| **Defect Intelligence**        | `agents/other-agents`    | 8003 | Test failure root cause analysis                                         |
| **Predictive Intelligence**    | `agents/other-agents`    | 8003 | Test outcome prediction and recommendations                              |
| **Test Optimization**          | `agents/other-agents`    | 8003 | Test suite optimization and redundancy removal                           |
| **Knowledge Graph**            | `agents/other-agents`    | 8003 | Knowledge extraction from documentation                                  |
| **Secure-Xi**                  | `agents/secure-xi`       | 8004 | Security vulnerability detection and threat analysis                     |
| **Accessibility-Intelligence** | `agents/Accessibility`   | 8005 | WCAG accessibility auditing and AI-powered remediation                   |
| **Game-Xi**                    | `agents/game-xi`         | 8006 | Gamification testing — player journeys, progression, game balance        |
| **Perf-Xi**                    | `agents/perf-xi`         | 8008 | Performance bottleneck detection — greenfield, brownfield, script automation |
| **Knowledge Base**             | `agents/knowledge`       | 8009 | RAG service — document ingestion, vector search, domain knowledge        |
| **Insights360**                | N/A (placeholder route)  | —    | Quality insights, trends, and observability                              |
| **DataGeni**                   | N/A (placeholder route)  | —    | Data generation and management                                           |

### Pipeline Data Flow

```
Requirements Input → DeepSpeci (refine stories) → CaseGeni (generate test cases)
  → Auto-PlayPilot (generate automation scripts) → Defect Intelligence (analyze failures)
                                                  → Predictive Intelligence (parallel)
                                                  → Test Optimization (parallel)
                                                  → Knowledge Graph (parallel)
```

Agent dependencies (defined in `frontend/src/modules/project/services/pipeline-data.service.ts`):
- `casegeni` requires validated `deepspeci` output
- `auto-playpilot` requires validated `casegeni` output
- `defect-intelligence` requires validated `auto-playpilot` output
- All other agents (secure-xi, accessibility-intelligence, perf-xi, predictive-intelligence, test-optimization, knowledge-graph) run independently

---

## What to Ignore

- **Agent-specific UIs**: Each agent has its own Streamlit/React UI (`agents/*/frontend/`, `agents/auto-playpilot/autopilot-ui/`, `agents/other-agents/src/app/`, `agents/other-agents/src/components/`). **Ignore these completely** — we only use our `frontend/` folder for UI.
- **Agent-specific UI routes/components in other-agents**: `src/app/agents/`, `src/app/pipeline/`, `src/components/` in other-agents are their standalone UI. Only the `src/app/api/` routes and `src/agents/` logic matter to us.

---

## Prerequisites

Before running ZenseAI.QI, ensure you have the following installed:

### Required
| Tool | Version | Installation |
|------|---------|--------------|
| **Python** | 3.10+ | `brew install python` (macOS) or [python.org](https://python.org) |
| **Node.js** | 18+ | `brew install node` (macOS) or [nodejs.org](https://nodejs.org) |
| **npm** | 9+ | Included with Node.js |
| **Podman** | 4.0+ | `brew install podman` (macOS) or [podman.io](https://podman.io/docs/installation) |

### Optional
| Tool | Purpose | Installation |
|------|---------|--------------|
| **Tesseract OCR** | DeepSpeci document parsing | `brew install tesseract` (macOS) |
| **Ollama** | Local LLM inference | [ollama.ai](https://ollama.ai) |

### API Keys (choose one LLM provider)
- **Google Gemini**: Get key at [aistudio.google.com](https://aistudio.google.com/app/apikey)
- **Azure OpenAI**: Your Azure OpenAI resource endpoint + key
- **Ollama**: No API key needed (runs locally)

---

## Quick Start

```bash
# 1. Clone and enter the project
git clone <repo-url>
cd zense_ai_qi_v33

# 2. Install all dependencies (creates Python venvs + npm packages)
./install.sh

# 3. Configure environment
cp agents/deepspeci/.env.example agents/.env
# Edit agents/.env with your API keys

# 4. Start all services (includes Podman PostgreSQL for Knowledge Base)
./dev.sh

# 5. Open browser
open http://localhost:3000
```

---

## Starting All Services

```bash
make dev          # or: bash dev.sh
# Starts:
#   Frontend                  → http://localhost:3000
#   DeepSpeci                 → http://localhost:8000
#   CaseGeni                  → http://localhost:8001
#   Auto-PlayPilot            → http://localhost:8002
#   Other Agents              → http://localhost:8003
#   Secure-Xi                 → http://localhost:8004
#   Accessibility             → http://localhost:8005
#   Game-Xi                   → http://localhost:8006
#   Perf-Xi API               → http://localhost:8008
#   Knowledge Base (RAG)      → http://localhost:8009
#   PostgreSQL (pgvector)     → localhost:5433 (Podman)
```

---

## Frontend — Technical Details

### Tech Stack

- **Next.js 16.2.1** (App Router, React Compiler enabled) — **CAUTION**: Breaking changes from earlier Next.js. Read `node_modules/next/dist/docs/` before writing code.
- **React 19.2.4** + TypeScript 5.x
- **Tailwind CSS 4.x** + `@tailwindcss/postcss` 4.x + `tw-animate-css` for animations
- **Radix UI** (dialog, dropdown-menu, label, select, slot)
- **CVA** (class-variance-authority) for component variants
- **clsx** + **tailwind-merge** for className utilities
- **Lucide React** for icons
- **xlsx** for Excel file handling
- **No external state management** — React Context + localStorage
- **No API client library** — native Fetch + SSE (EventSource)

### Folder Layout

```
frontend/src/
├── app/                        # Next.js App Router (ROUTING ONLY — keep thin)
│   ├── (auth)/                 # Login, register
│   │   └── login/              # Mock auth with role selector
│   ├── (dashboard)/            # Main app pages
│   │   ├── dashboard/          # Stats overview
│   │   ├── projects/           # CRUD + [id]/pipeline builder
│   │   ├── agents/             # 12 agent workspace routes
│   │   │   ├── deepspeci/
│   │   │   ├── casegeni/
│   │   │   ├── auto-playpilot/
│   │   │   ├── defect-intelligence/
│   │   │   ├── predictive-intelligence/
│   │   │   ├── test-optimization/
│   │   │   ├── knowledge-graph/
│   │   │   ├── secure-xi/
│   │   │   ├── accessibility-intelligence/
│   │   │   ├── perf-xi/
│   │   │   ├── insights360/    # Under Construction
│   │   │   └── datageni/       # Under Construction
│   │   ├── integrations/       # LLM + external source config
│   │   ├── analytics/          # Under construction
│   │   ├── settings/           # Under construction
│   │   ├── executions/         # Under construction
│   │   └── reports/            # Under construction
│   └── api/                    # BFF layer (auth only, keep minimal)
├── modules/                    # Domain-driven feature modules
│   ├── auth/                   # Mock auth (context, localStorage, role-based)
│   ├── project/                # Project CRUD, pipeline builder, pipeline data storage
│   ├── pipeline/               # Pipeline types and configuration
│   ├── agent/                  # All agent UI modules (see below)
│   ├── execution/              # Placeholder
│   ├── report/                 # Placeholder
│   ├── integrations/           # LLM API keys + external source connections
│   └── tenant/                 # Placeholder
├── components/                 # Shared: ui/, layout/ (Sidebar, TopNav, DashboardLayout), charts/, feedback/
├── hooks/                      # Global hooks only
├── lib/                        # utils.ts (cn helper)
├── store/                      # Global state only
├── types/                      # Global types
├── constants/                  # navigation.ts
├── config/                     # (empty — env vars used inline)
├── assets/                     # Static assets
└── styles/                     # Global styles
```

### Agent Module Structure

```
modules/agent/
├── components/                 # Shared agent components (AgentCard, OnboardingHome)
├── hooks/                      # Shared agent hooks
├── services/                   # Shared agent services
├── types/                      # Agent registry (12 agents), agent-icons
├── deepspeci/                  # InputPanel, ResultsDashboard, QualityGateDashboard, ExportPanel
├── casegeni/                   # CaseGeniWorkspace, DashboardPanel, ResultsDashboard, TestCasesTable, ExportPanel
├── auto-playpilot/             # AutoPlayPilotWorkspace, ConfigForm, GenerationProgress, GenerationResult
├── defect-intelligence/        # DefectIntelligenceWorkspace, InputPanel, ReportViewer, ResultsDashboard
├── predictive-intelligence/    # PredictiveIntelligenceWorkspace, InputPanel
├── test-optimization/          # TestOptimizationWorkspace, InputPanel
├── knowledge-graph/            # KnowledgeGraphWorkspace, InputPanel
├── secure-xi/                  # SecureXiWorkspace, InputPanel, ProgressDisplay, AgentResultsPanel,
│                               # FindingsTable, RiskOverview, RemediationBacklog, StrategyTab, ReviewConfirm
├── accessibility-intelligence/ # AccessibilityWorkspace, AuditDashboard, AuthPanel, ConfigPanel, ReviewPanel
└── perf-xi/                    # PerfXiWorkspace, ModePicker, StepperBar, WorkloadFlowPicker
    ├── greenfield/             # GreenfieldInputPanel, GreenfieldResults
    ├── brownfield/             # BrownfieldInputPanel, BrownfieldResults
    └── script-automation/      # ScriptInputPanel, ScriptLogicReview, ScriptResults
```

### Frontend Golden Rules

1. **App folder is THIN** — pages import module components, they don't contain logic
2. **Business logic stays in modules** — in `services/` and `hooks/`, never in components or pages
3. **API calls ONLY in services** — `modules/<name>/services/<name>.service.ts`
4. **UI is dumb, logic is smart** — components display, hooks/services handle logic
5. **Module names are singular** — `project` not `projects`, matching backend modules
6. **BFF layer (app/api/) is restricted** — only NextAuth, no business logic or orchestration

### Data Storage (All localStorage, No Backend DB)

| Key                              | Content                                              |
| -------------------------------- | ---------------------------------------------------- |
| `zenseai_mock_auth`              | Current user session (role, name, email)             |
| `zenseai_projects`               | All projects array (id, name, status, pipelines)     |
| `zenseai_pipeline_data`          | Agent outputs + run history by projectId             |
| `zenseai_llm_integrations`       | Connected LLM providers (masked keys)                |
| `zenseai_llm_api_keys`           | Actual LLM API keys                                  |
| `zenseai_source_integrations`    | Connected external sources (Jira, GitHub, etc.)      |
| `zenseai_activities_${projectId}`| Per-project activity logs (activity.service.ts)      |

### Pipeline Data Storage Structure

```typescript
// zenseai_pipeline_data[projectId]:
{
  projectId: string,
  currentPipelineRunId: string | null,
  nextPipelineRunNumber: number,          // increments → PIP001, PIP002, …
  outputs: Record<string, AgentOutput>,
  runHistory?: Record<string, AgentRunHistory>,
  pipelineRuns: PipelineRun[]
}
```

### Auth System

Mock authentication — no real credentials:
- User selects role: `admin` | `manager` | `tester` | `viewer`
- Stored in localStorage, auto-login as admin on first visit
- `AuthProvider` context wraps app, `useAuth()` hook, `RouteGuard` component

### Environment Variables (Frontend)

No `.env` files exist in `frontend/`. URLs are hardcoded defaults; override with these vars:

```
NEXT_PUBLIC_DEEPSPECI_URL       (default: http://localhost:8000)
NEXT_PUBLIC_CASEGENI_URL        (default: http://localhost:8001)
NEXT_PUBLIC_AUTOPLAYPILOT_URL   (default: http://localhost:8002)
NEXT_PUBLIC_OTHER_AGENTS_URL    (default: http://localhost:8003)
```

### Integrations Module

**LLM Providers** — 7 providers, stored with API keys in localStorage:
- **Google Gemini** (default/preferred): gemini-2.5-flash, gemini-2.5-pro, gemini-2.0-flash
- **OpenAI**: gpt-4o, gpt-4-turbo, gpt-3.5-turbo
- **Anthropic Claude**: claude-sonnet-4-6, claude-opus-4-6, claude-haiku-4-5
- **Meta Llama**: llama-3.3-70b, llama-3.1-8b
- **Mistral AI**: mistral-large-latest, mistral-medium-latest
- **Cohere**: command-r-plus, command-r
- **Azure AI Foundry**: gpt-5.4-mini, gpt-5.4-nano, claude-sonnet/opus variants, Llama-3.3-70B-Instruct

**External Sources** (connection config in localStorage):
- Project Planners: Jira, Azure DevOps, Monday.com, Asana, Trello, ClickUp
- Testing Tools: TestRail, Zephyr Scale, qTest, Testmo, Xray
- CI/CD: Jenkins, GitHub Actions, GitLab CI, CircleCI, Azure Pipelines
- Version Control: GitHub, GitLab, Bitbucket

`getDefaultLLMConfig()` returns the first configured LLM (prefers Gemini). All agent services pull from this for API keys/models.

---

## Backend — Agent Details

### Shared Environment (agents/.env)

```
LLM_PROVIDER=google
GOOGLE_API_KEY=<key>
GOOGLE_MODEL=gemini-2.5-flash
OLLAMA_MODEL=llama3:8b

AZURE_OPENAI_ENDPOINT=https://qi-labs-eastus2-resource.openai.azure.com/openai/v1/
AZURE_OPENAI_API_KEY=<key>
AZURE_OPENAI_DEPLOYMENT=Llama-3.3-70B-Instruct
AZURE_OPENAI_MODEL=Llama-3.3-70B-Instruct
AZURE_OPENAI_API_VERSION=2024-12-01-preview

JIRA_SERVER=https://zenseai-qi.atlassian.net/
JIRA_EMAIL=<email>
JIRA_API_TOKEN=<token>
MCP_SERVER_URL=https://mcp.atlassian.com/v1/mcp
```

### 1. DeepSpeci (Python/FastAPI + LangGraph, port 8000)

**Location:** `agents/deepspeci/`

**API Endpoints:**
- `POST /process/stream` — SSE streaming requirements analysis (main endpoint)
- `POST /process/cancel?task_id=` — Cancel ongoing analysis
- `POST /process` — Synchronous processing (blocking)
- `GET /health` — Health check with LLM status
- `GET /models` — Available models and task routing
- `GET /jira/status` — Jira integration status
- `POST /jira/fetch` — Fetch Jira issue by key
- `POST /jira/push` — Push/update stories to Jira
- `POST /jira/create` — Create new Jira issue

**LangGraph Workflow Pipeline:**
1. `classify_and_detect` → document type (BRD/TechSpec/UserStory) + domain
2. `store_embeddings` → FAISS vector storage (docs >4000 chars)
3. `retrieve_context` → RAG context retrieval
4. Branch: BRD→extract_features→generate_stories / TechSpec→extract_capabilities→generate_stories / UserStory→load_existing
5. `nlp_preprocess` → tokenization, entities, dependencies
6. `parallel_quality` → ambiguity + conflict + testability (parallel)
7. `pre_refinement_gates` → 9 quality gates (6Cs, Regulatory, MoSCoW, OKR, Feasibility, Security, Duplicate, Test Readiness, Risk)
8. `acceptance_criteria` → generate AC from stories
9. `critique_and_refine` → LLM critique + refinement + validation
10. `post_refinement_gates` → re-run quality gates
11. `check_threshold` → if score < threshold AND attempts < max, loop back to step 9

**Request Model:** `{ text, llm_model, llm_temperature, gate_compliance_threshold, max_refinement_attempts }`

**Key Sub-Agents:** ambiguity_agent, conflict_agent, testability_agent, quality_gate_orchestrator (9 gates), story_generator, story_refiner, acceptance_criteria_agent, critique_agent, doc_classifier, domain_detector, feature_extractor, capability_extractor

**LLM Routing:** Tier 1 (fast, flash) for classification → Tier 3 (pro) for generation

### 2. CaseGeni (Python/FastAPI, port 8001)

**Location:** `agents/casegeni/`

**API Endpoints:**
- `POST /generate/stream` — SSE streaming test case generation
- `POST /generate/cancel?task_id=` — Cancel generation
- `GET /health` — Health check
- `GET /config` — Available layers, test types, defaults

**10-Agent Sequential Pipeline (A0-A10):**
1. A0: Orchestrator (init context)
2. A1: Project State (maturity, team, tech stack)
3. A2: Domain & App (domain, app type, modules)
4. A3: Requirements (parse requirements, AC, summaries)
5. A4: Scenario Derivation (generate test scenarios)
6. A5: Test Generation (create test cases across layers/types)
7. A6: Prioritization (business impact + risk ranking)
8. A7: Optimization (remove redundancy, enforce max_test_count)
9. A8: Traceability (requirement-to-test mapping matrix)
10. A9: Reviewer (quality review)
11. A10: Dashboard (visualization data)

**Request Model:** `{ text, execution_mode: "offline"|"online", reviewer_mode, layers[], test_types[], max_test_count, use_llm, llm_model, llm_temperature }`

**Test Layers:** UI, API, Database, ETL Integration, E2E
**Test Types:** Functional, Smoke, Sanity, Regression, Performance, Security, Accessibility, Compatibility

**Modes:** Offline (rule-based, no LLM) | Online (Google Gemini via OpenAI-compatible endpoint)

### 3. Auto-PlayPilot (Node/Express + MCP, port 8002)

**Location:** `agents/auto-playpilot/autopilot-ui/` (the Node/Express server the frontend calls)

**API Endpoints:**
- `GET /api/health` — Health check
- `POST /api/save-config` — Save test automation config (FormData)
- `POST /api/generate` — Generate test automation project
- `GET /api/configs` — List saved configs
- `GET /api/projects` — List generated projects

**MCP Integration** (`agents/auto-playpilot/mcp/`):
- MCP server on port 4001 with Playwright-based tools
- Tools: execute-test, capture-dom, capture-screenshot, get-console-logs, extract-locators
- Used for browser automation and test execution

**Supported Frameworks:** Playwright, Cypress, Selenium, WebdriverIO
**Supported Languages:** TypeScript, JavaScript, Python, Java, C#
**Modes:** test-script, framework, code-conversion

### 4. Other Agents (Next.js 14, port 8003)

**Location:** `agents/other-agents/`

**API Endpoints (all POST):**
- `/api/defect-intelligence` — Analyze test failures, RCA
- `/api/test-case-optimization` — Optimize test suites
- `/api/knowledge-graph` — Generate knowledge graph from docs
- `/api/predictive-intelligence` — Predict test outcomes
- `/api/health` — Health check

**Also has pipeline orchestration** (`src/orchestration/pipelineEngine.ts`) with its own phase endpoints (`/api/phase1`, `/api/phase2`, `/api/phase3`) — these are internal to the other-agents package and mirror DeepSpeci/CaseGeni/AutoPlayPilot functionality for standalone use. **Our frontend does NOT use these phase endpoints.**

**Infrastructure:**
- LLM: Google Gemini (primary), OpenAI (fallback), Claude (alternative) — in `src/infrastructure/llm/`
- File Processing: PDF, DOCX, XLSX, CSV, HTML, JSON, images — in `src/infrastructure/fileProcessing/`
- Storage: session store, file watcher — in `src/infrastructure/storage/`

### 5. Secure-Xi (Python/FastAPI, port 8004)

**Location:** `agents/secure-xi/`

**Key Files:** `api_server.py`, `app.py`, `orchestrator.py`

**API Endpoints:**
- `GET /health` — Health check
- `GET /agents` — List agents + prompt registry
- `GET /prompts` — Global + agent prompts
- `GET /llm/config` — LLM configuration
- `POST /run` — Run security analysis pipeline on payload
- `POST /run/source/local-file` — Run from uploaded file
- `POST /run/source/jira` — Run from Jira issue

**Supported LLM Providers:** copilot_cli, ollama_cli, claude, openai, grok, azure

**Structure:**
- `security_framework/` — Core security logic (10 subdirectories)
- `input_schema/`, `output_schema/` — Data models
- `tests/` — Unit tests

### 6. Accessibility-Intelligence (Node/Express, port 8005)

**Location:** `agents/Accessibility/`

**Key Files:** `server.js`, `audit-engine.js`, `ai-remediation.js`, `generate-report.js`

**API Endpoints:**
- `POST /audit` — Run accessibility audit
- `GET /projects` — List projects
- `POST /projects/:projectId/run` — Rerun audit on project
- `GET /projects/:projectId` — Get project details
- `GET /reports` — List reports
- `GET /projects/:projectId/reports/:reportId` — Get specific report
- `POST /remediations/:reportId` — Generate AI-powered remediations

**Features:**
- WCAG 2A / 2AA / 2AAA compliance levels
- axe-core integration for automated auditing
- Multi-page crawling support
- AI-powered remediation (Google Gemini / Claude)
- HTML report generation
- Storage: `projects/` and `reports/` directories on disk

### 7. Perf-Xi (Python/FastAPI, port 8008)

**Location:** `agents/perf-xi/`

**Key Files:** `api_server.py`, `script_automation_engine.py`

**API Endpoints:**
- `GET /health` — Health check
- `POST /greenfield/run` — Greenfield performance test design (Layers 1–5)
- `POST /brownfield/run` — Brownfield workload analysis of existing tests
- `POST /script-automation/run` — Script automation engine

**Greenfield Workflow (5 Layers):**
1. Document reading & chunking
2. LLM extraction engine
3. Pattern mapping
4. Workload generation
5. Test strategy + explainability

**Brownfield Workflow:** Existing test analysis → metrics extraction → gap identification

**Script Automation Engine (3 Agents):**
1. Test logic generation
2. Parameterization & bundling
3. Code generation

**Sub-projects:**
- `greenfield_workload/` — Layers 1–5 implementation
- `brownfield_workload/` — Legacy test analysis
- `script_automation/` — Script generation logic

---

## Naming Conventions

- Domain modules use **singular names**: `project`, `agent`, `pipeline`, `execution`, `report`, `tenant`
- Frontend and backend module names **must match**
- Agent implementations: `<name>.agent.ts` (backend), `<name>.client.ts` (integration layer)
- Agent route names use kebab-case: `deepspeci`, `casegeni`, `auto-playpilot`, `defect-intelligence`, `predictive-intelligence`, `test-optimization`, `knowledge-graph`, `secure-xi`, `accessibility-intelligence`, `perf-xi`

---

## Key File Locations Quick Reference

| What                            | Where                                                                   |
| ------------------------------- | ----------------------------------------------------------------------- |
| Frontend package.json           | `frontend/package.json`                                                 |
| Next.js config                  | `frontend/next.config.ts`                                               |
| App routes                      | `frontend/src/app/(dashboard)/`                                         |
| Agent services                  | `frontend/src/modules/agent/<name>/services/<name>.service.ts`          |
| Project CRUD                    | `frontend/src/modules/project/services/project.service.ts`              |
| Pipeline data storage           | `frontend/src/modules/project/services/pipeline-data.service.ts`        |
| Activity logs service           | `frontend/src/modules/project/services/activity.service.ts`             |
| Pipeline builder UI             | `frontend/src/modules/project/components/PipelineBuilder.tsx`           |
| Auth context                    | `frontend/src/modules/auth/store/auth-context.tsx`                      |
| Integration service             | `frontend/src/modules/integrations/services/integration.service.ts`     |
| Integration data                | `frontend/src/modules/integrations/data.ts`                             |
| Navigation constants            | `frontend/src/constants/navigation.ts`                                  |
| Layout components               | `frontend/src/components/layout/` (Sidebar, TopNav, DashboardLayout)    |
| UI components                   | `frontend/src/components/ui/`                                           |
| Agent type registry (12 agents) | `frontend/src/modules/agent/types/index.ts`                             |
| Agent icons/colors              | `frontend/src/modules/agent/types/agent-icons.tsx`                      |
| DeepSpeci backend               | `agents/deepspeci/backend/routes.py`                                    |
| DeepSpeci workflow              | `agents/deepspeci/graph/workflow.py`                                     |
| DeepSpeci quality gates         | `agents/deepspeci/config/settings.py`                                   |
| CaseGeni backend                | `agents/casegeni/backend/routes.py`                                     |
| CaseGeni agents                 | `agents/casegeni/src/agents/`                                           |
| Other-agents API routes         | `agents/other-agents/src/app/api/`                                      |
| Other-agents agent logic        | `agents/other-agents/src/agents/`                                       |
| Secure-Xi API server            | `agents/secure-xi/api_server.py`                                        |
| Secure-Xi orchestrator          | `agents/secure-xi/orchestrator.py`                                      |
| Accessibility server            | `agents/Accessibility/server.js`                                        |
| Accessibility audit engine      | `agents/Accessibility/audit-engine.js`                                  |
| Perf-Xi API server              | `agents/perf-xi/api_server.py`                                          |
| Perf-Xi script engine           | `agents/perf-xi/script_automation_engine.py`                            |
| Shared env vars                 | `agents/.env`                                                           |
| Dev startup script              | `dev.sh`                                                                |

---

## TSConfig & Path Aliases

- `@/*` → `./src/*` (frontend)
- Strict mode enabled, ES2017 target
