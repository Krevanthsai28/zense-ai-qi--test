# ZenseAI.QI — Application Blueprint Prompt

> **Purpose**: Feed this prompt into GitHub Copilot (or any AI coding assistant) to scaffold a similar AI-powered Quality Intelligence platform. Customize the agent list, sectors, and tech stack as needed.

---

## 🎯 What to Build

Build a **multi-service monorepo** called **ZenseAI.QI** — an AI-powered Quality Intelligence platform that automates the entire Software Testing Life Cycle (STLC). The platform consists of:

1. A **Next.js frontend** (single UI) that orchestrates 10+ independent AI agent backends
2. **Independent backend agents** — each a separate microservice (Python/FastAPI or Node/Express)
3. A **pipeline builder** that chains agents together (e.g., Requirements → Test Cases → Automation)
4. **Sector-based landing** (BFSI, MCS, HLS, TMT) that filters agents, samples, and knowledge bases by industry
5. All frontend state stored in **localStorage** (no shared backend database for the frontend)

---

## 🏗️ Architecture Overview

```
┌─────────────────────────────────────────────────────┐
│                  FRONTEND (Next.js 16)              │
│                    Port 3000                        │
│  ┌──────────┐  ┌──────────┐  ┌──────────────────┐  │
│  │ Sector   │  │ Agent    │  │ Pipeline Builder  │  │
│  │ Landing  │  │ Pages    │  │ (Drag & Drop)     │  │
│  └──────────┘  └──────────┘  └──────────────────┘  │
│  ┌──────────┐  ┌──────────┐  ┌──────────────────┐  │
│  │ Projects │  │ Knowledge│  │ Integrations     │  │
│  │ (CRUD)   │  │ Base     │  │ (LLM Keys)       │  │
│  └──────────┘  └──────────┘  └──────────────────┘  │
│            All state in localStorage                │
└────────┬────────┬────────┬────────┬────────┬────────┘
         │ HTTP   │ SSE    │        │        │
    ┌────▼──┐ ┌───▼──┐ ┌──▼───┐ ┌──▼──┐ ┌───▼───┐
    │DeepS. │ │CaseG.│ │AutoPP│ │SecXi│ │PerfXi │  ...
    │:8000  │ │:8001 │ │:8002 │ │:8004│ │:8008  │
    │FastAPI│ │FastAPI│ │Express││FastAPI│FastAPI│
    └───────┘ └──────┘ └──────┘ └─────┘ └──────┘
```

---

## 📦 Tech Stack

### Frontend
- **Framework**: Next.js 16 with React 19, React Compiler enabled
- **Styling**: Tailwind CSS 4.x with `@tailwindcss/postcss`
- **UI Components**: Radix UI primitives (Dialog, Dropdown, Select, Alert Dialog, Tabs)
- **Component Variants**: CVA (class-variance-authority) + `clsx` + `tailwind-merge` via `cn()` helper
- **Icons**: Lucide React
- **State**: React Context + localStorage only (no Redux, no Zustand)
- **API Calls**: Native `fetch` + SSE (`EventSource` / manual ReadableStream parsing)
- **Code Highlighting**: prism-react-renderer
- **Excel Export**: xlsx
- **Pipeline Visualization**: @xyflow/react + dagre layout

### Backend Agents (Python)
- **Framework**: FastAPI with CORS `*`
- **Streaming**: Server-Sent Events (SSE) for real-time progress
- **LLM**: LangChain / direct API calls (provider-agnostic — OpenAI, Gemini, Claude, Azure)
- **Environment**: Per-agent virtual environments (`agents/<name>/.venv`)
- **Shared Config**: `agents/.env` for API keys

### Backend Agents (Node)
- **Framework**: Express.js
- **Testing**: Playwright for browser automation
- **Architecture**: MCP (Model Context Protocol) pattern for Auto-PlayPilot

---

## 🗂️ Project Structure

```
zenseai-qi/
├── frontend/                          # Next.js 16 app
│   ├── src/
│   │   ├── app/                       # Routes (thin wrappers)
│   │   │   ├── layout.tsx             # Root: AuthProvider + SectorProvider
│   │   │   ├── (auth)/login/          # Login page
│   │   │   └── (dashboard)/           # All authenticated routes
│   │   │       ├── layout.tsx         # RouteGuard + DashboardLayout
│   │   │       ├── page.tsx           # / → SectorLanding or OnboardingHome
│   │   │       ├── projects/          # Project CRUD + pipeline builder
│   │   │       ├── agents/            # One page per agent
│   │   │       │   ├── deepspeci/
│   │   │       │   ├── casegeni/
│   │   │       │   ├── auto-playpilot/
│   │   │       │   ├── secure-xi/
│   │   │       │   ├── perf-xi/
│   │   │       │   ├── accessibility-intelligence/
│   │   │       │   ├── defect-intelligence/
│   │   │       │   ├── predictive-intelligence/
│   │   │       │   ├── test-optimization/
│   │   │       │   ├── knowledge-graph/
│   │   │       │   └── game-xi/
│   │   │       ├── knowledge/         # Knowledge Base explorer
│   │   │       ├── analytics/
│   │   │       ├── integrations/      # LLM key management
│   │   │       └── settings/
│   │   ├── modules/                   # Domain-driven modules
│   │   │   ├── sector/                # Sector selection (BFSI/MCS/HLS/TMT)
│   │   │   │   ├── types.ts
│   │   │   │   ├── config.ts          # Sector → agents/domains/KB mapping
│   │   │   │   ├── service.ts         # localStorage read/write
│   │   │   │   ├── context.tsx        # SectorProvider + useSector()
│   │   │   │   └── components/
│   │   │   ├── agent/                 # Agent registry, icons, per-agent modules
│   │   │   │   ├── types/index.ts     # Agent[] registry (14 agents)
│   │   │   │   ├── agent-icons.tsx    # Icon + gradient config per agent
│   │   │   │   ├── components/        # OnboardingHome, AgentCard, DomainSamplePicker
│   │   │   │   ├── deepspeci/         # Hooks, services, types, components
│   │   │   │   ├── casegeni/
│   │   │   │   ├── auto-playpilot/
│   │   │   │   └── ... (one sub-module per agent)
│   │   │   ├── auth/                  # Mock auth context + RouteGuard
│   │   │   ├── integrations/          # LLM provider management
│   │   │   └── project/               # Projects, pipelines, pipeline-data
│   │   ├── components/
│   │   │   ├── layout/                # DashboardLayout, Sidebar, TopNav
│   │   │   └── ui/                    # 21 shared Radix-based components
│   │   ├── constants/navigation.ts
│   │   └── lib/utils.ts               # cn() helper
│   └── package.json
│
├── agents/                            # Independent backend services
│   ├── .env                           # Shared env (LLM keys)
│   ├── deepspeci/                     # Port 8000 — Python/FastAPI
│   ├── casegeni/                      # Port 8001 — Python/FastAPI
│   ├── auto-playpilot/                # Port 8002 — Node/Express
│   ├── secure-xi/                     # Port 8004 — Python/FastAPI
│   ├── Accessibility/                 # Port 8005 — Node/Express
│   ├── game-xi/                       # Port 8006 — Python/FastAPI
│   ├── perf-xi/                       # Port 8008 — Python/FastAPI
│   ├── knowledge/                     # Port 8009 — Python/FastAPI + pgvector
│   └── other-agents/                  # Port 8003 — Next.js 14 (4 agents bundled)
│
├── dev.sh                             # Start all services
├── kill.sh                            # Stop all services
├── install.sh                         # First-time setup
├── podman-compose.yml                 # PostgreSQL + pgvector (Podman)
└── Makefile                           # `make dev`, `make kill`
```

---

## 🏭 Sector System

The app opens with a **sector landing page** (full screen, no sidebar). User picks one of 4 sectors:

| Sector | Label | Description |
|--------|-------|-------------|
| **BFSI** | Banking, Financial Services & Insurance | Digital banking, payments, compliance |
| **MCS** | Manufacturing, Consumer & Services | E-commerce, food delivery, supply chain |
| **HLS** | Healthcare & Life Sciences | Patient portals, clinical workflows |
| **TMT** | Technology, Media & Telecom | SaaS, streaming, EdTech, gaming |

Each sector defines:
- **Which agents are visible** on the homepage and pipeline builder
- **Which sample stories** appear in the domain picker (e.g., BFSI → banking stories)
- **Which knowledge bases** are shown (filtered by domain)
- **Projects are scoped** to the selected sector

Sector is stored in `localStorage` key `zenseai_sector`. A `SectorProvider` React context provides `useSector()` app-wide.

---

## 🤖 Agent Registry

Each agent has: `id`, `name`, `description`, `personas[]`, `icon`, `gradient`, `category`.

### Agent List

| Agent | ID | Category | Port | Stack | Description |
|-------|----|----------|------|-------|-------------|
| DeepSpeci | `deepspeci` | generation | 8000 | Python/FastAPI + LangGraph | Requirement refinement with quality gates |
| CaseGeni | `casegeni` | generation | 8001 | Python/FastAPI | Test case generation from user stories |
| Auto-PlayPilot | `auto-playpilot` | execution | 8002 | Node/Express + Playwright | Test automation script generation |
| DataGeni | `datageni` | generation | — | Coming Soon | Context-aware test data generation |
| Insights360 | `insights360` | analysis | — | Coming Soon | Quality analytics dashboard |
| Defect Intelligence | `defect-intelligence` | analysis | 8003 | Next.js API | Root cause analysis from test reports |
| Predictive Intelligence | `predictive-intelligence` | analysis | 8003 | Next.js API | Pass/fail prediction before execution |
| Test Optimization | `test-optimization` | optimization | 8003 | Next.js API | Redundancy detection, suite optimization |
| Knowledge Graph | `knowledge-graph` | analysis | 8003 | Next.js API | Concept maps from docs |
| Perf-Xi | `perf-xi` | execution | 8008 | Python/FastAPI | Performance testing |
| Secure-Xi | `secure-xi` | execution | 8004 | Python/FastAPI | Security vulnerability analysis |
| Accessibility | `accessibility-intelligence` | execution | 8005 | Node/Express + axe-core | WCAG compliance auditing |
| Game-Xi | `game-xi` | execution | 8006 | Python/FastAPI | Game accessibility validation |

### Pipeline Dependency Chain
```
DeepSpeci → CaseGeni → Auto-PlayPilot → Defect Intelligence
                                       ↘ Predictive Intelligence (parallel)
                                       ↘ Test Optimization (parallel)
                                       ↘ Knowledge Graph (parallel)
```
Secure-Xi, Accessibility, and Perf-Xi run independently.

---

## 📐 Frontend Module Pattern

### Rules
1. **Route files are thin wrappers** — `app/(dashboard)/agents/deepspeci/page.tsx` just renders `<DeepSpeciWorkspace />`
2. **Business logic lives in `modules/<name>/services/`** — never in components
3. **API calls ONLY in service files** — pattern: `modules/<name>/services/<name>.service.ts`
4. **All state is localStorage-backed** — keys prefixed `zenseai_` (e.g., `zenseai_projects`, `zenseai_sector`)
5. **Auth is mocked** — roles: admin | manager | tester | viewer
6. **Path alias**: `@/*` maps to `src/*`
7. **Module names are singular**: `project`, `agent`, `sector`

### Agent Module Structure (per agent)
```
modules/agent/<agent-name>/
├── types/index.ts              # Request/response types
├── services/<name>.service.ts  # API calls (fetch + SSE)
├── hooks/use-<name>.ts         # React hook wrapping the service
├── components/
│   ├── <Name>Workspace.tsx     # Main workspace (full page)
│   ├── InputPanel.tsx          # User input form
│   └── ResultPanel.tsx         # Output display
└── sample-stories.ts           # Domain-specific sample data (optional)
```

---

## 🔌 Backend Agent API Pattern

Every Python agent follows this pattern:

### FastAPI Setup
```python
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="AgentName")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

# Mount routes at both / and /api/v1
app.include_router(router)
app.include_router(router, prefix="/api/v1")
```

### SSE Streaming Endpoint
```python
@router.post("/process/stream")  # or /generate/stream
async def process_stream(request: ProcessRequest):
    async def event_generator():
        yield f"data: {json.dumps({'type': 'started'})}\n\n"
        yield f"data: {json.dumps({'type': 'progress', 'stage': '...', 'percent': 30})}\n\n"
        # ... processing ...
        yield f"data: {json.dumps({'type': 'complete', 'result': {...}})}\n\n"
    return StreamingResponse(event_generator(), media_type="text/event-stream")
```

### Frontend SSE Consumption
```typescript
const response = await fetch(`${BASE_URL}/process/stream`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(payload),
});
const reader = response.body!.getReader();
const decoder = new TextDecoder();
// Read chunks, split by "data: ", JSON.parse each event
// Dispatch to callbacks: onStarted, onProgress, onComplete, onError
```

---

## 🧩 Key Frontend Components

### 1. SectorLanding
Full-screen page with 4 sector cards. No sidebar/header. On click → sets sector in localStorage → shows dashboard.

### 2. OnboardingHome
Shows filtered agent cards in two sections: "Core Intelligence" and "Specialized Capabilities". Has a persona picker popup (card-based dialog with icons).

### 3. PipelineBuilder
Drag-and-drop pipeline builder. Shows agent picker modal (filterable by category). Agents rendered as connected cards with arrow connectors.

### 4. DomainSamplePicker
Dialog with domain cards (Banking, E-commerce, Healthcare, etc.) filtered by sector. Loads sample user stories into agent input panels.

### 5. KnowledgeBaseSelector
Dropdown grouped by domain. Creates/deletes KBs. Filtered by sector's `kbDomains`.

### 6. Agent Workspace Pattern
Each agent page follows: `InputPanel` (left) → processing → `ResultPanel` (right). Uses a custom hook (`useDeepSpeci`, `useCaseGeni`, etc.) that manages SSE state.

---

## 💾 localStorage Keys

| Key | Purpose |
|-----|---------|
| `zenseai_sector` | Currently selected sector ID |
| `zenseai_projects` | Array of Project objects (with sectorId) |
| `zenseai_pipeline_data` | Pipeline execution state and agent outputs |
| `zenseai_llm_api_keys` | LLM provider API keys |
| `zenseai_llm_integrations` | LLM provider configurations (masked) |
| `zenseai_source_integrations` | External tool integrations (Jira, etc.) |
| `zenseai_auth_user` | Mock authenticated user |

---

## 🎨 Styling Conventions

- **Color system**: CSS custom properties in `globals.css` for light/dark themes
- **Base font**: 18px via `--font-size` CSS variable
- **Component pattern**: Radix primitive → styled with CVA variants → composed with `cn()`
- **Gradients**: Each agent/sector has a unique Tailwind gradient (e.g., `from-emerald-500 to-teal-600`)
- **Cards**: `rounded-xl border border-border bg-card` with hover states
- **Dark mode**: Supported via `.dark` class variant

---

## 🔐 LLM Integration Pattern

Frontend stores API keys in localStorage. Each agent request includes:
```typescript
{
  llm_config: {
    provider: "gemini" | "openai" | "claude" | "azure" | ...,
    api_key: "...",
    model: "gemini-2.0-flash",
    // Azure-specific:
    endpoint?: "https://...",
    selected_models?: [...],
    api_version?: "2024-02-01"
  },
  // ... agent-specific payload
}
```

`getDefaultLLMConfig()` returns the first configured provider (prefers Gemini → OpenAI → Claude).

---

## 🚀 How to Generate This Application

### Step 1: Scaffold the frontend
```
Create a Next.js 16 app with React 19, Tailwind CSS 4, and Radix UI.
Set up the module structure under src/modules/ with: sector, agent, auth, project, integrations.
Create 21 shared UI components using Radix primitives + CVA.
```

### Step 2: Build the sector system
```
Create SectorProvider context, sector config (4 sectors), and SectorLanding page.
Wire sector filtering into the dashboard layout, agent listing, and pipeline builder.
```

### Step 3: Create the agent registry
```
Define the agent types, icons, and registry.
Build OnboardingHome with filtered agent cards and persona picker.
Create the AgentCard and DomainSamplePicker shared components.
```

### Step 4: Build agent workspaces
```
For each agent, create: types → service (SSE) → hook → Workspace + InputPanel + ResultPanel.
Follow the module pattern: thin route page → workspace component → service for API calls.
```

### Step 5: Build the project & pipeline system
```
Create Project CRUD with localStorage persistence.
Build PipelineBuilder with drag-and-drop, agent picker, and pipeline execution.
Implement pipeline-data service for tracking runs and passing data between agents.
```

### Step 6: Create backend agents
```
For each Python agent: FastAPI app with CORS, SSE streaming endpoint.
For Node agents: Express server with Playwright integration.
Each agent has its own directory, venv, and requirements.txt.
```

### Step 7: Add knowledge base & integrations
```
Build Knowledge Base page with domain-filtered selector and tabs (Explorer, Traceability, Coverage, Connectors).
Build Integrations page for LLM API key management (7 providers).
```

---

## 📋 Customization Points

When generating for a new customer, modify:

1. **Sectors** — Change from BFSI/MCS/HLS/TMT to customer's industry verticals
2. **Agents** — Add/remove agents based on customer needs
3. **Sample stories** — Replace with customer-domain-specific examples
4. **Knowledge base domains** — Map to customer's organizational structure
5. **LLM providers** — Include only the providers the customer uses
6. **Branding** — Replace Zensar logo, colors, and product name
7. **Auth** — Replace mock auth with real identity provider (Azure AD, Auth0, etc.)
8. **Storage** — Optionally replace localStorage with a backend database

---

*Generated from ZenseAI.QI codebase — April 2026*
