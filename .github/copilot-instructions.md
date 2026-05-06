# Copilot Instructions — ZenseAI.QI

## Build, Lint, and Run Commands

### Frontend (Next.js 16 — `frontend/`)

```bash
cd frontend
npm run dev          # Dev server → http://localhost:3000
npm run build        # Production build
npm run lint         # ESLint (flat config, eslint.config.mjs)
```

### All Services at Once

```bash
./install.sh         # First-time setup: creates Python venvs + npm installs + Playwright browsers + PostgreSQL
make dev             # Or: bash dev.sh — starts all 10+ services + Podman PostgreSQL
bash kill.sh         # Kill all running services
```

### Individual Agent Backends

Python agents use per-directory venvs at `agents/<name>/.venv`:

```bash
# DeepSpeci (port 8000)
cd agents/deepspeci && .venv/bin/python backend/main.py

# CaseGeni (port 8001)
cd agents/casegeni && .venv/bin/uvicorn backend.main:app --host 0.0.0.0 --port 8001 --reload

# Secure-Xi (port 8004)
cd agents/secure-xi && .venv/bin/uvicorn api_server:app --host 0.0.0.0 --port 8004 --reload

# Perf-Xi (port 8008)
cd agents/perf-xi && .venv/bin/uvicorn api_server:app --host 0.0.0.0 --port 8008 --reload

# Knowledge Base (port 8009) — requires Podman PostgreSQL with pgvector
cd agents/knowledge && .venv/bin/uvicorn main:app --host 0.0.0.0 --port 8009 --reload
```

Node agents:

```bash
# Auto-PlayPilot (port 8002)
cd agents/auto-playpilot/autopilot-ui && npm run dev

# Other Agents — Defect/Predictive/TestOpt/KnowledgeGraph (port 8003)
cd agents/other-agents && npm run dev

# Accessibility Intelligence (port 8005)
cd agents/Accessibility && npm start
```

### Environment

All Python agents share `agents/.env` (copy from `agents/.env.example`). The frontend has no `.env` by default; agent URLs are hardcoded with overrides via `NEXT_PUBLIC_*` env vars.

## Architecture

This is a **multi-service monorepo**: a Next.js 16 frontend calling 10+ independent AI agent backends over HTTP/SSE. There is no shared backend database for the frontend — all state (projects, pipelines, auth, integrations) lives in **localStorage**.

### Service Map

| Service | Stack | Port | Location |
|---------|-------|------|----------|
| Frontend | Next.js 16, React 19 | 3000 | `frontend/` |
| DeepSpeci | Python/FastAPI + LangGraph | 8000 | `agents/deepspeci/` |
| CaseGeni | Python/FastAPI | 8001 | `agents/casegeni/` |
| Auto-PlayPilot | Node/Express + MCP/Playwright | 8002 | `agents/auto-playpilot/autopilot-ui/` |
| Other Agents | Next.js 14 | 8003 | `agents/other-agents/` |
| Secure-Xi | Python/FastAPI | 8004 | `agents/secure-xi/` |
| Accessibility | Node/Express + axe-core | 8005 | `agents/Accessibility/` |
| Game-Xi | Python/FastAPI | 8006 | `agents/game-xi/` |
| Perf-Xi | Python/FastAPI | 8008 | `agents/perf-xi/` |
| Knowledge Base | Python/FastAPI + pgvector | 8009 | `agents/knowledge/` |

### Pipeline Data Flow

Agents have a dependency chain defined in `frontend/src/modules/project/services/pipeline-data.service.ts`:

```
DeepSpeci → CaseGeni → Auto-PlayPilot → Defect Intelligence
                                       ↘ Predictive Intelligence (parallel)
                                       ↘ Test Optimization (parallel)
                                       ↘ Knowledge Graph (parallel)
```

Secure-Xi, Accessibility, and Perf-Xi run independently (no upstream dependencies).

### Frontend Module Architecture

The frontend follows domain-driven module design under `frontend/src/modules/`:

- **`app/` routes are thin wrappers** — they import components from modules. No business logic in route files.
- **Business logic lives in `modules/<name>/services/`** — never in components or pages.
- **API calls are ONLY in service files** — pattern: `modules/<name>/services/<name>.service.ts`.
- **All frontend data is localStorage-backed** — keys prefixed `zenseai_` (e.g., `zenseai_projects`, `zenseai_pipeline_data`, `zenseai_llm_api_keys`).
- **Auth is mocked** — role-based (`admin`|`manager`|`tester`|`viewer`), stored in localStorage, no real credentials.

### What to Ignore

Each agent ships its own standalone UI (`agents/*/frontend/`, Streamlit apps, `agents/other-agents/src/app/agents/`, `agents/other-agents/src/components/`). **These are unused** — all UI is in `frontend/`. Only the API routes (`agents/other-agents/src/app/api/`) and agent logic (`agents/other-agents/src/agents/`) in other-agents matter.

## Conventions

### Next.js 16 + React 19

The frontend uses **Next.js 16.2.1** with React Compiler enabled (`reactCompiler: true` in `next.config.ts`). This version has breaking changes from earlier Next.js — check `node_modules/next/dist/docs/` before writing Next.js code that relies on older patterns.

### Frontend Tech Stack

- **Tailwind CSS 4.x** with `@tailwindcss/postcss` — not the older `tailwindcss/nesting` setup
- **Radix UI** primitives for dialogs, dropdowns, selects
- **CVA** (class-variance-authority) for component variants
- **`cn()` helper** from `@/lib/utils` — combines `clsx` + `tailwind-merge`
- **Lucide React** for icons
- **No state management library** — React Context + localStorage only
- **No API client library** — native `fetch` + SSE (`EventSource`)

### Naming

- Module names are **singular**: `project`, `agent`, `pipeline` (not `projects`)
- Agent route slugs use **kebab-case**: `auto-playpilot`, `defect-intelligence`, `secure-xi`
- Path alias: `@/*` maps to `frontend/src/*`

### LLM Integration

The frontend stores LLM API keys in localStorage and passes them per-request. `getDefaultLLMConfig()` in the integrations module returns the first configured provider (preferring Google Gemini). Backend agents read from `agents/.env` for server-side LLM calls.

### Agent Backend Patterns

- Python agents use **FastAPI** with SSE streaming (main endpoints are `/process/stream` or `/generate/stream`)
- Each Python agent has its own **`.venv/`** inside its directory
- `agents/.env` is the shared env file — individual agents symlink or load it via `python-dotenv`
- The Other Agents service (port 8003) bundles 4 agents in one Next.js 14 app with separate API routes under `/api/`
