# ZensaAI.QI - Project Rules & Context

ZensaAI.QI is an **AI-Powered QA Workflow Platform** — 10+ independent AI agents unified into a single product with a dynamic pipeline builder. Full context: [docs/guidelines/ZensaAI.md](docs/guidelines/ZensaAI.md)

## Pre-Deploy Build Gate (MANDATORY)

Pushing to `main` triggers an auto-deploy on the production VM via the self-hosted GitHub Actions runner (see `docs/DEPLOYMENT.md`). If the build breaks on the runner, production goes down.

PRs into `development`/`main` are also gated by CI (`.github/workflows/ci.yml` — builds, lockfile sync, Prisma migration drift; see `docs/CI.md`). The local checks below remain the pre-push safety net and the fallback when CI is unavailable.

**Before** the user merges `development` → `main`, pushes to `main`, or publishes to the VM, you MUST run local production builds and confirm zero errors:

```bash
cd frontend && npm run build      # Next.js prod build
cd backend  && npm run build      # tsc
# Plus any agents in agents/* touched by the merge — check each one's build/typecheck cmd
```

Also: a local `npm run build` is NOT proof the VM will succeed. The VM uses `npm ci` (strict lockfile); local `node_modules` may have extraneous packages from past installs. Check with `npm ls --depth=0 2>&1 | grep extraneous` and confirm nothing in `src/` imports an extraneous package. For full confidence, simulate the VM: `rm -rf node_modules && npm ci && npm run build`.

Run builds in parallel where possible. If anything fails, **fix it and commit the fix to `development`** before the user merges. Surface the result in your response ("frontend ✓, backend ✓ — safe to merge") so the gate is visible.

## Architecture Overview

```
Frontend (Next.js 16, :3000) → Common Backend (Express 5, :3001) → Agent services (:8000-:8011)
```

- Frontend talks **ONLY** to the Common Backend (Bearer JWT) — never directly to agents or Knowledge Base
- Backend resolves tenant's encrypted LLM config, decrypts in-process, merges into upstream requests. Raw keys never reach the browser.
- Pipeline-run UUID from `/api/pipeline-runs` is stashed in `sessionStorage.pipelineContext.pipelineRunId`

### Agent Directory & Ports

| Agent | Location | Port |
|-------|----------|------|
| Common Backend | `backend/` | 3001 |
| DeepSpeci | `agents/deepspeci` | 8000 |
| CaseGeni | `agents/casegeni` | 8001 |
| Auto-PlayPilot | `agents/auto-playpilot/autopilot-ui/` | 8002 |
| Other Agents (legacy) | `agents/other-agents` | 8003 |
| Secure-Xi | `agents/secure-xi` | 8004 |
| Accessibility | `agents/Accessibility` | 8005 |
| Game-Xi | `agents/game-xi` | 8006 |
| Perf-Xi | `agents/perf-xi` | 8008 |
| Knowledge Base | `agents/knowledge` | 8009 |
| RIA | `agents/ria` | 8010 |
| Defect Intelligence | `agents/defect-intelligence` | 8011 |

### Pipeline Agent Dependencies

These are enforced frontend-side in `frontend/src/modules/project/services/pipeline-data.service.ts`:
- `casegeni` requires validated `deepspeci` output
- `auto-playpilot` requires validated `casegeni` output
- `defect-intelligence` requires validated `auto-playpilot` output
- All other agents run independently

---

## What to Ignore

- **Agent-specific UIs**: `agents/*/frontend/`, `agents/auto-playpilot/autopilot-ui/` (standalone UI parts), `agents/other-agents/src/app/` (except `api/`), `agents/other-agents/src/components/`. We only use `frontend/` for UI.
- **Other-agents phase endpoints**: `/api/phase1`, `/api/phase2`, `/api/phase3` are internal standalone orchestration — our frontend does NOT use them.

---

## Frontend Rules

### Golden Rules

1. **App folder is THIN** — pages import module components, no logic in pages
2. **Business logic in `modules/*/services/` and `hooks/`** — never in components or pages
3. **API calls through `lib/apiClient.ts` or `lib/agentClient.ts`** — they inject auth token and handle envelope/SSE
4. **Never call agent services directly** — always through Common Backend at `/api/...`
5. **Module names are singular** — `project` not `projects`, matching backend modules
6. **BFF layer (`app/api/`) is auth callbacks only** — no business logic, and no orchestration

### Key Libraries (non-obvious choices)

- **Next.js 16** (App Router, React Compiler) — **CAUTION**: Breaking changes from earlier versions. Check `node_modules/next/dist/docs/` before writing code.
- **Tailwind CSS 4.x** + `tw-animate-css`
- **CVA** (class-variance-authority) for component variants; **clsx** + **tailwind-merge** for className utilities
- **No external state management** — React Context + module-level caches only
- **No API client library** — native Fetch + SSE (EventSource)

### Environment Variables

```
NEXT_PUBLIC_API_BASE_URL    (default: http://localhost:3001/api)
NEXT_PUBLIC_API_TOKEN       (optional dev override of Bearer JWT)
```

### Auth

JWT auth via Common Backend (`/api/auth/login`), token in `zenseai_api_token` localStorage key. Backend runs `BYPASS_AUTH=true` in dev — empty token accepted as seeded admin.

---

## Backend Rules

### Encryption & Secrets

- All integration secrets are **AES-256-GCM encrypted** (`v1:iv:tag:ct` format) using `ENCRYPTION_KEY`
- Decryption is just-in-time per-request; decrypted values never leave request scope
- API responses only expose `apiKeyHint` masks — never plaintext keys

### Setup

`install.sh` auto-creates `backend/.env` from `.env.example` with generated secrets. `make dev` or `bash dev.sh` starts everything.

---

## Naming Conventions

- Domain modules: **singular** (`project`, `agent`, `pipeline`)
- Frontend and backend module names **must match**
- Agent implementations: `<name>.agent.ts` (backend), `<name>.client.ts` (integration)
- Agent route names: kebab-case (`auto-playpilot`, `defect-intelligence`)
- **DB columns**: snake_case (`@map` in Prisma)
- **API URL paths**: kebab-case, plural nouns
- **JSON fields + frontend code**: camelCase
- **Path alias**: `@/*` → `./src/*` (frontend)
