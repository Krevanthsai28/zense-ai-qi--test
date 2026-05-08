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
│  - In-memory caches + a few localStorage keys (auth token, projects,│
│    activity logs); LLM configs and pipeline-run data live server-   │
│    side and are hydrated in-memory at app boot                      │
│  - Talks ONLY to the Common Backend (Bearer JWT) — never directly   │
│    to Python/Node agent services or Knowledge Base                  │
└─────────────────────────────────┬───────────────────────────────────┘
                                  │ HTTP / SSE / multipart
                                  ▼
┌─────────────────────────────────────────────────────────────────────┐
│  COMMON BACKEND (Node 22 / Express 5 / TS / Prisma 7, port 3001)    │
│  - Auth (bcryptjs + JWT, refresh-token table)                       │
│  - Tenant-scoped CRUD: projects, pipelines, pipeline-runs, agent-   │
│    outputs, sectors, source integrations, activity log              │
│  - Encrypted LLM-config storage (AES-256-GCM, never returned plain) │
│  - Generic agent execution surface: executeAgent (JSON), streamAgent│
│    (SSE relay), executeAgentMultipart (multer + FormData re-encode) │
│  - Tenant-aware proxies: /api/llm/complete · /api/kb/* · /api/ria/* │
│  - Database: PostgreSQL (default port 5432, db `zense_ai_qi`)       │
└──┬───────────┬───────────┬───────────┬──────────┬───────┬───────┬───┘
   │           │           │           │          │       │       │
 ┌─▼────────┐ ┌▼────────┐ ┌▼─────────┐ ┌▼───────┐ ┌▼─────┐ ┌▼────┐ ┌▼─────┐
 │DeepSpeci │ │CaseGeni │ │Auto-Play │ │ Other  │ │Secure│ │Acc. │ │Game- │
 │FastAPI   │ │FastAPI  │ │Pilot     │ │Agents  │ │-Xi   │ │     │ │Xi    │
 │  :8000   │ │  :8001  │ │Node :8002│ │Next.js │ │ :8004│ │:8005│ │:8006 │
 └──────────┘ └─────────┘ └──────────┘ │  :8003 │ └──────┘ └─────┘ └──────┘
                                       └────────┘
   ┌──────────┐  ┌──────────┐  ┌────────────────┐  ┌──────────┐
   │ Perf-Xi  │  │   RIA    │  │ Knowledge Base │  │  Defect  │
   │  :8008   │  │  :8010   │  │  :8009 + pgv.  │  │ Intel.   │
   └──────────┘  └──────────┘  └────────────────┘  │  :8011   │
                                                   └──────────┘
```

### The AI Agents

| Agent                          | Backend                  | Port | Purpose                                                                  |
| ------------------------------ | ------------------------ | ---- | ------------------------------------------------------------------------ |
| **Common Backend**             | `backend/`               | 3001 | Tenant API gateway — auth, CRUD, agent-execution proxy, encrypted LLM cfg |
| **DeepSpeci**                  | `agents/deepspeci`       | 8000 | AI-driven requirement analysis — gap, ambiguity, inconsistency detection |
| **CaseGeni**                   | `agents/casegeni`        | 8001 | Transforms requirements into structured, execution-ready test cases      |
| **Auto-PlayPilot**             | `agents/auto-playpilot`  | 8002 | Accelerates test automation with guided script creation                  |
| **Defect Intelligence (legacy)** | `agents/other-agents`  | 8003 | Legacy bundled defect/predictive/test-opt/knowledge-graph (Next.js 14)   |
| **Predictive Intelligence**    | `agents/other-agents`    | 8003 | Test outcome prediction and recommendations                              |
| **Test Optimization**          | `agents/other-agents`    | 8003 | Test suite optimization and redundancy removal                           |
| **Knowledge Graph**            | `agents/other-agents`    | 8003 | Knowledge extraction from documentation                                  |
| **Secure-Xi**                  | `agents/secure-xi`       | 8004 | Security vulnerability detection and threat analysis                     |
| **Accessibility-Intelligence** | `agents/Accessibility`   | 8005 | WCAG accessibility auditing and AI-powered remediation                   |
| **Game-Xi**                    | `agents/game-xi`         | 8006 | Gamification testing — player journeys, progression, game balance        |
| **Perf-Xi**                    | `agents/perf-xi`         | 8008 | Performance bottleneck detection — greenfield, brownfield, script automation |
| **Knowledge Base**             | `agents/knowledge`       | 8009 | RAG service — document ingestion, vector search, domain knowledge        |
| **RIA Assistant**              | `agents/ria`             | 8010 | In-app conversational helper with dynamic RAG (proxied via backend)      |
| **Defect Intelligence**        | `agents/defect-intelligence` | 8011 | Test failure root cause analysis (current implementation)            |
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

Agent dependencies (currently enforced frontend-side in `frontend/src/modules/project/services/pipeline-data.service.ts`; backend enforcement is a follow-up):
- `casegeni` requires validated `deepspeci` output
- `auto-playpilot` requires validated `casegeni` output
- `defect-intelligence` requires validated `auto-playpilot` output
- All other agents (secure-xi, accessibility-intelligence, perf-xi, predictive-intelligence, test-optimization, knowledge-graph) run independently

### How the frontend reaches an agent

```
Browser (frontend) ──► Common Backend (:3001) ──► Agent service (:8000-:8011)
   bearer JWT          tenant-resolves LLM cfg     receives merged body / SSE
```

- Frontend imports `lib/agentClient.ts` (`executeAgent`, `streamAgent`,
  `executeAgentMultipart`, `getCurrentPipelineRunId`).
- Backend resolves the tenant's encrypted LLM config, decrypts in-process,
  and merges it into the upstream request. Raw keys never reach the browser.
- The pipeline-run UUID returned by `/api/pipeline-runs` is the canonical
  correlator stashed in `sessionStorage.pipelineContext.pipelineRunId`.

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
| **Node.js** | 22+ (backend uses ESM/tsx) | `brew install node` (macOS) or [nodejs.org](https://nodejs.org) |
| **npm** | 9+ | Included with Node.js |
| **Podman** | 4.0+ | `brew install podman` — runs both PostgreSQL containers (`zenseai-backend-db` :5432 and `zenseai-knowledge-db` :5433); `make install` provisions both |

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
cd zense-ai-qi-demo

# 2. (Optional) seed agent env for the Python agents
cp agents/.env.example agents/.env

# 3. Install everything — Podman Postgres × 2, Python venvs, npm packages,
#    auto-generates backend/.env with matching DATABASE_URL + secrets,
#    runs Prisma migrate + seed, starts the KB pgvector container.
./install.sh

# 4. Start all services
./dev.sh

# 5. Open browser
open http://localhost:3000
```

> `backend/.env` is **created and filled in by `install.sh`** when missing
> — DATABASE_URL points at the `zenseai-backend-db` Podman container, and
> `ENCRYPTION_KEY` / `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` are
> generated fresh from `crypto.randomBytes(32)`. If you already have a
> `backend/.env` that file is left untouched.

---

## Starting All Services

```bash
make dev          # or: bash dev.sh
# Starts:
#   Frontend                  → http://localhost:3000
#   Common Backend (API)      → http://localhost:3001  (talks to all agents below)
#   DeepSpeci                 → http://localhost:8000
#   CaseGeni                  → http://localhost:8001
#   Auto-PlayPilot            → http://localhost:8002
#   Other Agents (legacy)     → http://localhost:8003
#   Secure-Xi                 → http://localhost:8004
#   Accessibility             → http://localhost:8005
#   Game-Xi                   → http://localhost:8006
#   Perf-Xi API               → http://localhost:8008
#   Knowledge Base (RAG)      → http://localhost:8009
#   RIA Assistant             → http://localhost:8010
#   Defect Intelligence       → http://localhost:8011
#   Backend Postgres          → localhost:5432 (Podman: `zenseai-backend-db`, db `zense_ai_qi`)
#   KB Postgres (pgvector)    → localhost:5433 (Podman: `zenseai-knowledge-db`)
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
- **No external state management** — React Context + module-level caches
- **No API client library** — native Fetch + SSE (EventSource); thin wrappers in `lib/apiClient.ts` (auth header) and `lib/agentClient.ts` (agent-execution surface)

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
3. **API calls go through `lib/apiClient.ts` or `lib/agentClient.ts`** — they inject the auth token and handle the envelope/SSE protocols
4. **Never call upstream agent services directly** — always go through the Common Backend at `/api/...`. Raw API keys never live in the browser.
5. **UI is dumb, logic is smart** — components display, hooks/services handle logic
6. **Module names are singular** — `project` not `projects`, matching backend modules
7. **BFF layer (app/api/) is restricted** — auth callbacks only; no business logic, no orchestration, no proxying that should be on the Common Backend

### Frontend Storage Map

The Common Backend is the source of truth. The frontend keeps a minimum of
state in the browser:

| Key                              | Layer        | Content                                              |
| -------------------------------- | ------------ | ---------------------------------------------------- |
| `zenseai_api_token`              | localStorage | JWT access token from `/api/auth/login`              |
| `zenseai_mock_auth`              | localStorage | Current UI user object (role, name, email)          |
| `zenseai_projects`               | localStorage | Cached projects (mirrors backend; refreshed on load) |
| `zenseai_source_integrations`    | localStorage | External-source connections (config only — no migration yet) |
| `zenseai_activities_${projectId}`| localStorage | Per-project activity logs (notification UI)         |
| `zenseai_global_llm_provider`    | localStorage | UI default-provider preference                       |
| `zenseai_ria_config`             | localStorage | RIA UI prefs (provider/model/kbDomains — non-secret) |
| `pipelineContext.pipelineRunId`  | sessionStorage | Backend pipeline-run UUID for the active run       |
| Module-memory `connectedLLMsCache` | in-memory  | Masked LLM-provider list (hydrated by `LLMConfigSync`) |
| Module-memory `pipelineDataCache`| in-memory    | Mirror of backend pipeline runs / agent outputs      |

**Removed in the common-backend migration:** `zenseai_llm_api_keys` (raw keys
gone — the backend stores them encrypted), `zenseai_llm_integrations`
(replaced by the in-memory cache), and `zenseai_pipeline_data` (replaced by
the in-memory cache fed from `/api/pipeline-runs/*`).

### Pipeline Data Mirror Shape

The in-memory `pipelineDataCache` mirrors the same per-project shape that
used to live in localStorage so existing readers work unchanged:

```typescript
{
  projectId: string,
  currentPipelineRunId: string | null,        // backend run UUID
  nextPipelineRunNumber: number,              // increments → PIP001, PIP002, …
  outputs: Record<string, AgentOutput>,
  runHistory?: Record<string, AgentRunHistory>,
  pipelineRuns: PipelineRun[]
}
```

### Auth System

Real JWT auth via the Common Backend (`/api/auth/login`). Returned token is
stashed in `zenseai_api_token` and sent on every backend request. The
`zenseai_mock_auth` UI object is kept for role-based UI gating.

The backend runs with `BYPASS_AUTH=true` during development, so an empty or
missing token is accepted as the seeded admin.

### Environment Variables (Frontend)

The frontend's only required variable is the backend URL:

```
NEXT_PUBLIC_API_BASE_URL    (default: http://localhost:3001/api)
NEXT_PUBLIC_API_TOKEN       (optional dev override of the Bearer JWT)
```

Direct upstream-agent URL overrides are no longer used by the frontend —
all traffic flows through the Common Backend.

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

`getConfiguredLLMProviders()` returns the masked list of providers the tenant
has configured (no raw keys). The backend resolves credentials per-request
from its encrypted storage and merges them into upstream agent calls
server-side.

---

## Common Backend (`backend/`)

Tenant-scoped Node/Express API that fronts every agent service. The frontend
talks only to this; the backend fans out to the Python/Node agent services.

### Tech Stack

- **Node 22 + TypeScript** (strict, `exactOptionalPropertyTypes`,
  `noUncheckedIndexedAccess`, ESM, `tsx watch` for dev, `tsc` for build)
- **Express 5**
- **Prisma 7.8** with **PostgreSQL** (snake_case columns via `@map`,
  generated client emitted to `src/generated/prisma`)
- **bcryptjs** + **jsonwebtoken** for auth
- **zod** for request validation
- **multer** (`memoryStorage`) for multipart pass-through
- **AES-256-GCM** (versioned `v1:iv:tag:ct`) for tenant integration secrets

### Folder Layout (matches `docs/guidelines/backend folder_structure.md`)

```
backend/src/
├── server.ts · app.ts
├── core/                       # logger, errors, middleware
├── config/                     # env + app config
├── database/                   # prisma client, seeds
├── middlewares/                # auth, validate, error
├── shared/                     # crypto, params, response helpers
├── modules/
│   ├── auth/                   # login, refresh, password
│   ├── tenant/ · sector/
│   ├── project/ · pipeline/ · pipeline-run/
│   ├── execution/ · agent-output/ · activity/
│   ├── agent/                  # control layer (registry/factory/iface) + .agent.ts impls
│   ├── llm-integration/        # encrypted LLM-config CRUD + validation/discovery
│   ├── llm/                    # generic /api/llm/complete dispatcher
│   ├── kb/                     # Knowledge Base proxy (typed + generic /proxy/* and /upload-proxy/*)
│   ├── ria/                    # RIA chat proxy (JSON + SSE) into agents/ria
│   ├── source-integration/     # connected external sources (Jira, GitHub, …)
│   └── report/                 # placeholder
├── orchestrator/               # step-runner, pipeline-executor, types
├── integrations/
│   ├── ai/                     # upstream-http, upstream-sse, upstream-multipart, agent-routing, llm-injection
│   ├── llm-completion/         # openai · google · anthropic · azure-foundry clients
│   └── storage/                # placeholder (S3 etc.)
└── routes/index.ts
```

### Public API Surface

| Group | Routes | Notes |
|-------|--------|-------|
| Auth | `POST /api/auth/{login,register,refresh,logout}` | JWT issued; refresh tokens persisted |
| Sectors | `GET /api/sectors` | 4 fixed: `bfsi`, `mcs`, `hls`, `tmt`; per-tenant enablement |
| Projects | `GET/POST/PATCH/DELETE /api/projects[/:id]` | sector-scoped CRUD |
| Pipelines | `…/pipelines[/:id]` | nested under project |
| Pipeline Runs | `…/pipeline-runs[/:id]` | UUID returned and mirrored client-side |
| Agent execution | `POST /api/agents/:code/execute` · `POST /api/agents/:code/stream` · `POST /api/agents/:code/execute-multipart` | JSON, SSE relay, multer + FormData re-encode; supports `subPath` for multi-route agents (perf-xi, auto-playpilot) |
| Agent outputs | `GET /api/agent-outputs/...` | persisted from streamed and synchronous runs |
| LLM completion | `POST /api/llm/complete` | tenant-resolved provider; OpenAI / Google / Anthropic / Azure Foundry today |
| LLM integrations | `GET/PUT/DELETE /api/integrations/llm[/:code]` · `POST .../validate` · `POST .../azure/{discover-models,validate-deployments}` · `POST .../google/list-models` | encrypted at rest, never returns plaintext key; `validate` does an in-process 1-token ping (no KB dep) |
| Knowledge Base | `GET/POST /api/kb/projects` · `POST /api/kb/items/bulk` · `* /api/kb/proxy/<upstream>` · `POST /api/kb/upload-proxy/<upstream>` | injects embedding integration server-side for `search/retrieve/ingest/upload` |
| RIA | `POST /api/ria/chat` · `POST /api/ria/chat/stream` | proxies upstream `:8010` with tenant LLM config injected |
| Source integrations | `GET/PUT/DELETE /api/integrations/sources[/:code]` | tenant-scoped |

### Encryption & secret handling

- All integration secrets (LLM keys, source tokens) are AES-256-GCM encrypted
  using `ENCRYPTION_KEY` (32-byte base64) before insert.
- Decryption happens just-in-time inside the request that needs the secret;
  decrypted values never leave the request scope.
- API responses only ever expose `apiKeyHint` masks.

### Backend env (`backend/.env`)

`install.sh` auto-creates this file from `backend/.env.example` when it
doesn't exist, filling in `DATABASE_URL` to match the Podman container it
just started (`zenseai-backend-db`, user `zenseai_backend`) and generating
fresh secrets for `ENCRYPTION_KEY`, `JWT_ACCESS_SECRET`, and
`JWT_REFRESH_SECRET`. Delete the file and re-run `make install` to
regenerate; otherwise edits are preserved across re-runs.

```
DATABASE_URL=postgresql://zenseai_backend:zenseai_backend_password@localhost:5432/zense_ai_qi?schema=public
PORT=3001
NODE_ENV=development
CORS_ORIGIN=http://localhost:3000

JWT_ACCESS_SECRET=...           # 64+ chars
JWT_REFRESH_SECRET=...          # 64+ chars
JWT_ACCESS_TTL=30d
JWT_REFRESH_TTL=90d
BYPASS_AUTH=true                # dev-only convenience

ENCRYPTION_KEY=<base64 32 bytes>
# generate fresh: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

# Bootstrap seeded user
DEFAULT_TENANT_NAME="Default Tenant"
DEFAULT_TENANT_SLUG=default
DEFAULT_ADMIN_EMAIL=admin@local.dev
DEFAULT_ADMIN_NAME="Default Admin"
DEFAULT_ADMIN_PASSWORD=admin

# Upstream agent base URLs
DEEPSPECI_URL=http://localhost:8000
CASEGENI_URL=http://localhost:8001
AUTO_PLAYPILOT_URL=http://localhost:8002
OTHER_AGENTS_URL=http://localhost:8003
SECURE_XI_URL=http://localhost:8004
ACCESSIBILITY_URL=http://localhost:8005
GAME_XI_URL=http://localhost:8006
PERF_XI_URL=http://localhost:8008
KNOWLEDGE_BASE_URL=http://localhost:8009
RIA_URL=http://localhost:8010
```

### Backend npm scripts

| Script | Purpose |
|--------|---------|
| `npm run dev` | `tsx watch src/server.ts` (used by `dev.sh`) |
| `npm run build` | `tsc` to `dist/` |
| `npm run start` | `node dist/server.js` (production) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run prisma:generate` | regenerate the Prisma client |
| `npm run prisma:migrate` | dev migration (interactive when needed) |
| `npm run prisma:reset` | wipe + re-migrate the dev DB |
| `npm run prisma:seed` | seed the agents-master and bootstrap tenant + admin |
| `npm run prisma:studio` | open Prisma Studio |
| `npm run auth:issue-token` | issue a long-lived dev JWT (used by frontend `NEXT_PUBLIC_API_TOKEN`) |

---

## Upstream Agents — Agent-Specific Details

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
- **DB columns**: snake_case (`@map` in Prisma)
- **API URL paths**: kebab-case, plural nouns
- **JSON fields + frontend code**: camelCase

---

## Key File Locations Quick Reference

### Common Backend (`backend/`)

| What                                | Where                                                                |
| ----------------------------------- | -------------------------------------------------------------------- |
| Backend package.json                | `backend/package.json`                                               |
| Server entry                        | `backend/src/server.ts` · `backend/src/app.ts`                       |
| Route mount                         | `backend/src/routes/index.ts`                                        |
| Auth middleware                     | `backend/src/middlewares/auth.middleware.ts`                         |
| Validation middleware (zod)         | `backend/src/middlewares/validate.middleware.ts`                     |
| Crypto helpers (AES-GCM)            | `backend/src/shared/utils/crypto.util.ts`                            |
| Prisma client + db                  | `backend/src/database/db.ts` · `backend/prisma/schema.prisma`        |
| Migrations / seeds                  | `backend/prisma/migrations/` · `backend/src/database/seeds/`         |
| Generic agent execution             | `backend/src/orchestrator/step-runner.ts`                            |
| LLM completion dispatcher           | `backend/src/modules/llm/llm.service.ts`                             |
| LLM-completion provider clients     | `backend/src/integrations/llm-completion/{openai,google,anthropic,azure-foundry}.client.ts` |
| LLM-config CRUD + encryption        | `backend/src/modules/llm-integration/llm-integration.service.ts`     |
| LLM validation/discovery            | `backend/src/modules/llm-integration/llm-validation.service.ts`      |
| KB proxy                            | `backend/src/modules/kb/{kb.service,kb.controller,kb.routes}.ts`     |
| RIA proxy                           | `backend/src/modules/ria/{ria.service,ria.controller,ria.routes}.ts` |
| Upstream relay (HTTP/SSE/multipart) | `backend/src/integrations/ai/{upstream-http,upstream-sse,upstream-multipart,llm-injection,agent-routing}.ts` |
| Backend env                         | `backend/.env`                                                       |

### Frontend (`frontend/`)

| What                            | Where                                                                   |
| ------------------------------- | ----------------------------------------------------------------------- |
| Frontend package.json           | `frontend/package.json`                                                 |
| Next.js config                  | `frontend/next.config.ts`                                               |
| App routes                      | `frontend/src/app/(dashboard)/`                                         |
| Backend API client              | `frontend/src/lib/apiClient.ts`                                         |
| Agent execution client          | `frontend/src/lib/agentClient.ts`                                       |
| LLM-complete client             | `frontend/src/lib/llmClient.ts`                                         |
| KB client                       | `frontend/src/lib/kbClient.ts`                                          |
| Agent module services           | `frontend/src/modules/agent/<name>/services/<name>.service.ts`          |
| Project CRUD                    | `frontend/src/modules/project/services/project.service.ts`              |
| Pipeline data (in-memory cache) | `frontend/src/modules/project/services/pipeline-data.service.ts`        |
| Activity logs service           | `frontend/src/modules/project/services/activity.service.ts`             |
| Pipeline builder UI             | `frontend/src/modules/project/components/PipelineBuilder.tsx`           |
| Auth context                    | `frontend/src/modules/auth/store/auth-context.tsx`                      |
| Integration service             | `frontend/src/modules/integrations/services/integration.service.ts`     |
| Integration catalog             | `frontend/src/modules/integrations/data.ts`                             |
| LLMConfigSync (boot hydrator)   | `frontend/src/modules/integrations/components/LLMConfigSync.tsx`        |
| RIA service (backend-proxied)   | `frontend/src/modules/ria/services/ria.service.ts`                      |
| Knowledge module API            | `frontend/src/app/(dashboard)/knowledge/api.ts`                         |
| Navigation constants            | `frontend/src/constants/navigation.ts`                                  |
| Layout components               | `frontend/src/components/layout/`                                       |
| UI components                   | `frontend/src/components/ui/`                                           |
| Agent type registry             | `frontend/src/modules/agent/types/index.ts`                             |
| Agent icons/colors              | `frontend/src/modules/agent/types/agent-icons.tsx`                      |

### Upstream Agents

| What                            | Where                                                                   |
| ------------------------------- | ----------------------------------------------------------------------- |
| DeepSpeci backend               | `agents/deepspeci/backend/routes.py`                                    |
| DeepSpeci workflow              | `agents/deepspeci/graph/workflow.py`                                    |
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
| RIA service                     | `agents/ria/main.py` · `agents/ria/rag_pipeline.py`                     |
| Defect Intelligence             | `agents/defect-intelligence/backend/main.py`                            |
| Shared agent env                | `agents/.env`                                                           |
| Dev startup                     | `dev.sh` · `install.sh` · `kill.sh` · migration status: `docs/migration-status.md` |

---

## TSConfig & Path Aliases

- `@/*` → `./src/*` (frontend)
- Strict mode enabled, ES2017 target
