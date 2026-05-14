# ZenseAI.QI — Deployment Architecture

> For DevOps team: Azure VM provisioning reference

```mermaid
graph TB
    subgraph Users["👤 Users"]
        Browser["Web Browser<br/>(Chrome/Edge/Firefox)"]
    end

    subgraph AzureVM["☁️ Azure VM — Deployment Target"]

        subgraph Frontend["Frontend — Next.js 16 / React 19<br/>Port 3000 (Node.js 22+)"]
            NextApp["Next.js App Router<br/>SSR + Static Assets<br/>In-memory caches"]
        end

        subgraph CommonBackend["Common Backend — Node 22 / Express 5 / Prisma 7<br/>Port 3001"]
            BE["Auth · Tenants · Sectors · Projects<br/>Pipelines · Pipeline Runs · Agent Outputs<br/>Encrypted LLM Config (AES-256-GCM)<br/>Agent execution proxy (JSON · SSE · Multipart)<br/>/api/llm/complete · /api/kb/* · /api/ria/*"]
        end

        subgraph PythonAgents["Python Agents (Python 3.10+, per-agent .venv)"]
            DS["🔍 DeepSpeci<br/>FastAPI + LangGraph<br/>Port 8000"]
            CG["📝 CaseGeni<br/>FastAPI<br/>Port 8001"]
            SX["🔒 Secure-Xi<br/>FastAPI<br/>Port 8004"]
            GX["🎮 Game-Xi<br/>FastAPI<br/>Port 8006"]
            PX["⚡ Perf-Xi<br/>FastAPI<br/>Port 8008"]
            KB["📚 Knowledge Base<br/>FastAPI + pgvector<br/>Port 8009"]
            RIA["💬 RIA<br/>FastAPI<br/>Port 8010"]
            DI["🐞 Defect Intelligence<br/>FastAPI<br/>Port 8011"]
        end

        subgraph NodeAgents["Node.js Agents (Node 18+)"]
            AP["🤖 Auto-PlayPilot<br/>Express + Playwright<br/>Port 8002"]
            MCP["MCP Server<br/>(Playwright Tools)<br/>Port 4001"]
            OA["📊 Other-Agents (legacy)<br/>Next.js 14<br/>Port 8003"]
            AC["♿ Accessibility<br/>Express + axe-core<br/>Port 8005"]
        end

        subgraph DataStores["Data Stores"]
            subgraph PodmanContainers["Podman Containers"]
                PGAPI["🐘 PostgreSQL 16<br/>Port 5432<br/>Container: zenseai-backend-db<br/>DB: zense_ai_qi<br/>(tenants · users · projects ·<br/>pipelines · pipeline_runs ·<br/>tenant_llm_config)"]
                PGKB["🐘 PostgreSQL 16<br/>+ pgvector extension<br/>Port 5433<br/>Container: zenseai-knowledge-db<br/>DB: zenseai_knowledge"]
            end
            FAISS["📂 FAISS<br/>(Local File Index)"]
            Chroma["🟣 ChromaDB<br/>(In-memory / Persistent)"]
            ES["🔎 Elasticsearch 8.x<br/>(Optional)"]
            FS["📁 File Storage<br/>(Reports, Sessions,<br/>Temp Files)"]
        end
    end

    subgraph ExternalAPIs["☁️ External APIs & Services"]
        subgraph LLMProviders["LLM Providers"]
            Gemini["Google Gemini<br/>2.5-flash / 2.5-pro"]
            OpenAI["OpenAI<br/>gpt-4o / gpt-4-turbo"]
            Azure["Azure AI Foundry<br/>GPT / Claude / Llama"]
            Claude["Anthropic Claude<br/>sonnet / opus"]
            Ollama["Ollama (Local)<br/>llama3:8b"]
        end
        subgraph Atlassian["Atlassian"]
            Jira["Jira REST API"]
            MCPAT["Atlassian MCP Server"]
        end
    end

    %% User → Frontend
    Browser -->|"HTTPS :3000"| NextApp

    %% Frontend → Common Backend (only path)
    NextApp -->|"HTTPS :3001<br/>Bearer JWT"| BE

    %% Common Backend → Python agents
    BE -->|"HTTP/SSE :8000"| DS
    BE -->|"HTTP/SSE :8001"| CG
    BE -->|"HTTP/SSE :8004"| SX
    BE -->|"HTTP :8006"| GX
    BE -->|"HTTP/SSE :8008"| PX
    BE -->|"HTTP :8009"| KB
    BE -->|"HTTP/SSE :8010"| RIA
    BE -->|"HTTP/SSE :8011"| DI

    %% Common Backend → Node agents
    BE -->|"HTTP :8002"| AP
    BE -->|"HTTP :8003"| OA
    BE -->|"HTTP :8005"| AC

    %% Auto-PlayPilot → MCP
    AP -->|":4001"| MCP

    %% Common Backend persistence
    BE -->|"Prisma"| PGAPI

    %% Agent → Data Store
    DS -->|"Vector Index"| FAISS
    PX -->|"Greenfield Patterns"| Chroma
    PX -->|"Brownfield Analysis"| ES
    KB -->|"SQL + Vector Search"| PGKB
    AC -->|"Reports & Projects"| FS
    OA -->|"JSON Sessions"| FS

    %% Agents internally call Knowledge Base
    DS -->|":8009"| KB
    AC -->|":8009"| KB
    PX -->|":8009"| KB

    %% Common Backend → External LLM APIs (for /api/llm/complete and validate)
    BE -->|"OpenAI-compatible"| Gemini
    BE -->|"API"| OpenAI
    BE -->|"API"| Claude
    BE -->|"API"| Azure

    %% Agents → External LLM APIs
    DS -->|"API"| Gemini
    DS -->|"API"| Azure
    CG -->|"API"| Gemini
    SX -->|"API"| Gemini
    SX -->|"API"| OpenAI
    SX -->|"API"| Claude
    PX -->|"API"| Gemini
    OA -->|"API"| Gemini
    OA -->|"API"| OpenAI
    KB -->|"Embeddings"| Gemini
    KB -->|"Embeddings"| Azure
    GX -->|"API"| Gemini
    AC -->|"API"| Gemini
    RIA -->|"API"| Azure
    DI -->|"API"| Gemini

    %% Agents → Atlassian
    DS -->|"REST/MCP"| Jira
    DS -->|"MCP"| MCPAT

    %% Styling
    classDef frontend fill:#3b82f6,stroke:#1e40af,color:#fff
    classDef backend fill:#22c55e,stroke:#15803d,color:#fff
    classDef python fill:#306998,stroke:#FFD43B,color:#fff
    classDef node fill:#68a063,stroke:#3c873a,color:#fff
    classDef datastore fill:#f59e0b,stroke:#d97706,color:#000
    classDef podman fill:#892ca0,stroke:#6b1d80,color:#fff
    classDef external fill:#8b5cf6,stroke:#6d28d9,color:#fff
    classDef user fill:#6b7280,stroke:#374151,color:#fff

    class NextApp frontend
    class BE backend
    class DS,CG,SX,GX,PX,KB,RIA,DI python
    class AP,MCP,OA,AC node
    class FAISS,Chroma,ES,FS datastore
    class PGAPI,PGKB podman
    class Gemini,OpenAI,Azure,Claude,Ollama,Jira,MCPAT external
    class Browser user
```

## Port Map

| Service | Port | Runtime | Notes |
|---------|------|---------|-------|
| **Frontend** | 3000 | Node.js 22 | Next.js 16, expose via reverse proxy |
| **Common Backend** | 3001 | Node.js 22 | Express 5 + Prisma 7; tsx watch in dev |
| **DeepSpeci** | 8000 | Python 3.10+ (venv) | Uses FAISS (local file), Jira/MCP outbound |
| **CaseGeni** | 8001 | Python 3.10+ (venv) | Stateless |
| **Auto-PlayPilot** | 8002 | Node.js 18+ | Needs Playwright browsers installed |
| **MCP Server** | 4001 | Node.js (internal) | Only called by Auto-PlayPilot |
| **Other-Agents (legacy)** | 8003 | Node.js 18+ (Next.js 14) | Legacy bundle of 4 agents |
| **Secure-Xi** | 8004 | Python 3.10+ (venv) | Stateless |
| **Accessibility** | 8005 | Node.js 18+ | Playwright + axe-core, file-based reports |
| **Game-Xi** | 8006 | Python 3.10+ (venv) | Stateless |
| **Perf-Xi** | 8008 | Python 3.10+ (venv) | ChromaDB + optional Elasticsearch |
| **Knowledge Base** | 8009 | Python 3.10+ (venv) | Requires Podman PostgreSQL 16 + pgvector |
| **RIA** | 8010 | Python 3.10+ (venv) | Stateless; proxied via Common Backend |
| **Defect Intelligence** | 8011 | Python 3.10+ (venv) | Current impl (supersedes legacy `:8003`) |
| **PostgreSQL — Backend** | 5432 | Podman container `zenseai-backend-db` | `postgres:16`, DB `zense_ai_qi` |
| **PostgreSQL — KB** | 5433 | Podman container `zenseai-knowledge-db` | `pgvector/pgvector:pg16`, volume `pgdata`, DB `zenseai_knowledge` |

## Infrastructure Requirements

- **Node.js 22+** — Common Backend, frontend, and 3 Node agents
- **Podman 4.0+** — runs both PostgreSQL containers (backend `postgres:16` at :5432 and Knowledge Base `pgvector/pgvector:pg16` at :5433)
- **Python 3.10+** — 8 Python agents, each with isolated `.venv`
- **Playwright browsers** — Auto-PlayPilot & Accessibility (`npx playwright install`)
- **Tesseract OCR** (optional) — DeepSpeci document parsing
- **Outbound HTTPS** — Common Backend + Python agents call external LLM APIs
- **No message queues yet** — all inter-service communication is HTTP/SSE (Bull + Redis is a planned upgrade)
- **Single orchestrator** — Common Backend (port 3001) fans out to every agent; frontend never reaches agents directly

## Encryption & secret handling

- All integration secrets (LLM API keys, source tokens) are AES-256-GCM
  encrypted using `ENCRYPTION_KEY` (32-byte base64) before persisting.
- Decryption happens just-in-time inside the request that needs the secret;
  decrypted values are never returned in HTTP responses.
- API responses only ever expose `apiKeyHint` masks for display.
- The browser sends bearer JWT to the Common Backend; the backend issues the
  JWT after `bcryptjs` password verification on `/api/auth/login`.
