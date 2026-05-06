# ZenseAI.QI — AI-Powered QA Workflow Platform

ZenseAI.QI automates the entire QA lifecycle by integrating 10+ independent AI agents into a single unified product with a dynamic pipeline builder. From requirement analysis to test case generation, automation scripting, security auditing, and performance testing — all orchestrated through a modern web interface.

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│  FRONTEND (Next.js 16, React 19, port 3000)                        │
│  All UI · localStorage state · HTTP/SSE to agents                   │
└──────┬──────────┬──────────┬────────────┬──────────┬───────┬────────┘
       │          │          │            │          │       │
 ┌─────▼─────┐ ┌──▼──────┐ ┌▼────────────┐ ┌───▼──────┐ ┌──▼────┐ ┌─▼──────────┐
 │ DeepSpeci  │ │CaseGeni │ │Auto-PlayPilot│ │ Other    │ │Secure │ │Accessibility│
 │ :8000      │ │ :8001   │ │ :8002        │ │ Agents   │ │ -Xi   │ │ :8005       │
 └────────────┘ └─────────┘ └──────────────┘ │ :8003    │ │ :8004 │ └─────────────┘
                                              └──────────┘ └───────┘
              ┌────────────┐  ┌────────────┐  ┌──────────────────────┐
              │  Game-Xi    │  │  Perf-Xi   │  │  Knowledge Base (RAG)│
              │  :8006      │  │  :8008     │  │  :8009 + PostgreSQL  │
              └────────────┘  └────────────┘  └──────────────────────┘
```

## AI Agents

| Agent | Port | Stack | Purpose |
|-------|------|-------|---------|
| **DeepSpeci** | 8000 | Python / FastAPI + LangGraph | AI-driven requirement analysis — gap, ambiguity, and inconsistency detection |
| **CaseGeni** | 8001 | Python / FastAPI | Transforms requirements into structured, execution-ready test cases |
| **Auto-PlayPilot** | 8002 | Node / Express + MCP / Playwright | Accelerates test automation with guided script creation |
| **Defect Intelligence** | 8003 | Next.js 14 | Test failure root cause analysis |
| **Predictive Intelligence** | 8003 | Next.js 14 | Test outcome prediction and recommendations |
| **Test Optimization** | 8003 | Next.js 14 | Test suite optimization and redundancy removal |
| **Knowledge Graph** | 8003 | Next.js 14 | Knowledge extraction from documentation |
| **Secure-Xi** | 8004 | Python / FastAPI | Security vulnerability detection and threat analysis |
| **Accessibility Intelligence** | 8005 | Node / Express + axe-core | WCAG accessibility auditing and AI-powered remediation |
| **Game-Xi** | 8006 | Python / FastAPI | Gamification testing — player journeys, progression, game balance |
| **Perf-Xi** | 8008 | Python / FastAPI | Performance bottleneck detection — greenfield, brownfield, script automation |
| **Knowledge Base** | 8009 | Python / FastAPI + pgvector | RAG service — document ingestion, vector search, domain knowledge |

### Pipeline Data Flow

```
Requirements → DeepSpeci → CaseGeni → Auto-PlayPilot → Defect Intelligence
                                                      → Predictive Intelligence (parallel)
                                                      → Test Optimization (parallel)
                                                      → Knowledge Graph (parallel)
```

Secure-Xi, Accessibility Intelligence, and Perf-Xi run independently with no upstream dependencies.

## Prerequisites

### Required

| Tool | Version | Installation |
|------|---------|--------------|
| **Python** | 3.10+ | `brew install python` (macOS) · [python.org](https://python.org) |
| **Node.js** | 18+ | `brew install node` (macOS) · [nodejs.org](https://nodejs.org) |
| **npm** | 9+ | Included with Node.js |
| **Podman** | 4.0+ | `brew install podman` (macOS) · [podman.io](https://podman.io/docs/installation) |

> **Note:** Podman is required for the Knowledge Base (RAG) feature, which uses PostgreSQL with the pgvector extension for vector storage.

### Optional

| Tool | Purpose | Installation |
|------|---------|--------------|
| **Tesseract OCR** | DeepSpeci document parsing (PDF/image OCR) | `brew install tesseract` (macOS) · `sudo apt install tesseract-ocr` (Linux) |
| **Ollama** | Local LLM inference (no API key needed) | [ollama.ai](https://ollama.ai) |

### LLM API Key (at least one provider)

| Provider | Where to get a key |
|----------|--------------------|
| **Google Gemini** (recommended) | [aistudio.google.com](https://aistudio.google.com/app/apikey) |
| **Azure OpenAI** | Your Azure OpenAI resource endpoint + key |
| **Ollama** | No key required (runs locally) |

## Getting Started

### 1. Clone the repository

```bash
git clone <repo-url>
cd zense-ai-qi-demo
```

### 2. Configure environment variables

Copy the example environment file and add your API keys:

```bash
cp agents/.env.example agents/.env
```

Open `agents/.env` and fill in your LLM provider credentials (at minimum, set `GOOGLE_API_KEY` or your preferred provider). This shared env file is loaded by all Python-based agents.

> **Important:** This step must be completed before installation and running the services. The `agents/.env` file is required for all AI agent backends to function.

### 3. Install all dependencies

```bash
make install
```

This will:
- Install Node.js dependencies for the frontend and Node-based agents
- Create Python virtual environments (`.venv/`) for each Python agent and install their packages
- Install Playwright browser binaries (Chromium)
- Start the PostgreSQL Podman container for the Knowledge Base
- Restore the Knowledge Base database if needed

### 4. Start all services

```bash
make dev
```

This starts all 10+ services in the foreground. You'll see prefixed log output from each service:

| Service | URL |
|---------|-----|
| Frontend | http://localhost:3000 |
| DeepSpeci | http://localhost:8000 |
| CaseGeni | http://localhost:8001 |
| Auto-PlayPilot | http://localhost:8002 |
| Other Agents | http://localhost:8003 |
| Secure-Xi | http://localhost:8004 |
| Accessibility | http://localhost:8005 |
| Game-Xi | http://localhost:8006 |
| Perf-Xi | http://localhost:8008 |
| Knowledge Base | http://localhost:8009 |
| PostgreSQL (pgvector) | localhost:5433 (Podman) |

Press `Ctrl+C` to stop all services.

### 5. Kill background services

If any services are still running in the background (e.g., from a previous session), use:

```bash
make kill
```

This kills all processes on the agent ports (3000, 8000–8009) and stops the PostgreSQL Podman container.

## Project Structure

```
├── frontend/               # Next.js 16 frontend (all UI lives here)
│   └── src/
│       ├── app/            # App Router routes (thin wrappers)
│       ├── modules/        # Domain-driven feature modules
│       ├── components/     # Shared UI components
│       └── lib/            # Utilities
├── agents/
│   ├── .env.example        # Environment template — copy to .env
│   ├── deepspeci/          # Python/FastAPI + LangGraph
│   ├── casegeni/           # Python/FastAPI
│   ├── auto-playpilot/     # Node/Express + MCP/Playwright
│   ├── other-agents/       # Next.js 14 (4 agents in one service)
│   ├── secure-xi/          # Python/FastAPI
│   ├── Accessibility/      # Node/Express + axe-core
│   ├── game-xi/            # Python/FastAPI
│   ├── perf-xi/            # Python/FastAPI
│   └── knowledge/          # Python/FastAPI + pgvector
├── docs/                   # Architecture & guideline docs
├── install.sh              # Dependency installer (make install)
├── dev.sh                  # Service launcher (make dev)
├── kill.sh                 # Service killer (make kill)
├── Makefile                # Convenience commands
└── podman-compose.yml      # Podman services
```

## Tech Stack

**Frontend:** Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · Radix UI · Lucide Icons

**Backend Agents:** FastAPI (Python) · Express (Node.js) · Next.js 14 · LangGraph · axe-core · Playwright

**LLM Providers:** Google Gemini · OpenAI · Anthropic Claude · Azure AI Foundry · Meta Llama · Mistral · Cohere · Ollama

**Infrastructure:** PostgreSQL + pgvector · Podman · FAISS

## Make Commands

| Command | Description |
|---------|-------------|
| `make install` | Install all dependencies (Python venvs, npm packages, Playwright, Podman DB) |
| `make dev` | Start all services (frontend + all agents + PostgreSQL) |
| `make kill` | Kill all running services and stop Podman containers |

## License

Proprietary — All rights reserved.
