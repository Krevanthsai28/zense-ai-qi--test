# ZenseAI.QI — Deployment Architecture

> For DevOps team: Azure VM provisioning reference

```mermaid
graph TB
    subgraph Users["👤 Users"]
        Browser["Web Browser<br/>(Chrome/Edge/Firefox)"]
    end

    subgraph AzureVM["☁️ Azure VM — Deployment Target"]

        subgraph Frontend["Frontend — Next.js 16 / React 19<br/>Port 3000 (Node.js 18+)"]
            NextApp["Next.js App Router<br/>SSR + Static Assets<br/>localStorage State"]
        end

        subgraph PythonAgents["Python Agents (Python 3.10+, per-agent .venv)"]
            DS["🔍 DeepSpeci<br/>FastAPI + LangGraph<br/>Port 8000"]
            CG["📝 CaseGeni<br/>FastAPI<br/>Port 8001"]
            SX["🔒 Secure-Xi<br/>FastAPI<br/>Port 8004"]
            GX["🎮 Game-Xi<br/>FastAPI<br/>Port 8006"]
            PX["⚡ Perf-Xi<br/>FastAPI<br/>Port 8008"]
            KB["📚 Knowledge Base<br/>FastAPI + pgvector<br/>Port 8009"]
            RIA["💬 RIA<br/>FastAPI<br/>Port 8010"]
        end

        subgraph NodeAgents["Node.js Agents (Node 18+)"]
            AP["🤖 Auto-PlayPilot<br/>Express + Playwright<br/>Port 8002"]
            MCP["MCP Server<br/>(Playwright Tools)<br/>Port 4001"]
            OA["📊 Other-Agents<br/>Next.js 14 (4 agents)<br/>Port 8003"]
            AC["♿ Accessibility<br/>Express + axe-core<br/>Port 8005"]
        end

        subgraph DataStores["Data Stores"]
            subgraph PodmanContainers["Podman Containers"]
                PG["🐘 PostgreSQL 16<br/>+ pgvector extension<br/>Port 5433<br/>DB: zenseai_knowledge"]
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

    %% User to Frontend
    Browser -->|"HTTPS :3000"| NextApp

    %% Frontend to Python Agents (HTTP / SSE)
    NextApp -->|"HTTP/SSE :8000"| DS
    NextApp -->|"HTTP/SSE :8001"| CG
    NextApp -->|"HTTP/SSE :8004"| SX
    NextApp -->|"HTTP :8006"| GX
    NextApp -->|"HTTP/SSE :8008"| PX
    NextApp -->|"HTTP :8002"| AP
    NextApp -->|"HTTP :8003"| OA
    NextApp -->|"HTTP :8005"| AC
    NextApp -->|"HTTP :8010"| RIA

    %% Auto-PlayPilot to MCP
    AP -->|":4001"| MCP

    %% Agent to Data Store connections
    DS -->|"Vector Index"| FAISS
    PX -->|"Greenfield Patterns"| Chroma
    PX -->|"Brownfield Analysis"| ES
    KB -->|"SQL + Vector Search"| PG
    AC -->|"Reports & Projects"| FS
    OA -->|"JSON Sessions"| FS

    %% Agent to Knowledge Base
    DS -->|":8009"| KB
    AC -->|":8009"| KB
    PX -->|":8009"| KB
    RIA -->|":8009"| KB

    %% Agents to External LLM APIs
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

    %% Agents to Atlassian
    DS -->|"REST/MCP"| Jira
    DS -->|"MCP"| MCPAT

    %% Styling
    classDef frontend fill:#3b82f6,stroke:#1e40af,color:#fff
    classDef python fill:#306998,stroke:#FFD43B,color:#fff
    classDef node fill:#68a063,stroke:#3c873a,color:#fff
    classDef datastore fill:#f59e0b,stroke:#d97706,color:#000
    classDef podman fill:#892ca0,stroke:#6b1d80,color:#fff
    classDef external fill:#8b5cf6,stroke:#6d28d9,color:#fff
    classDef user fill:#6b7280,stroke:#374151,color:#fff

    class NextApp frontend
    class DS,CG,SX,GX,PX,KB,RIA python
    class AP,MCP,OA,AC node
    class FAISS,Chroma,ES,FS datastore
    class PG podman
    class Gemini,OpenAI,Azure,Claude,Ollama,Jira,MCPAT external
    class Browser user
```

## Port Map

| Service | Port | Runtime | Notes |
|---------|------|---------|-------|
| **Frontend** | 3000 | Node.js 18+ | Next.js 16, expose via Nginx/reverse proxy |
| **DeepSpeci** | 8000 | Python 3.10+ (venv) | Uses FAISS (local file), Jira/MCP outbound |
| **CaseGeni** | 8001 | Python 3.10+ (venv) | Stateless |
| **Auto-PlayPilot** | 8002 | Node.js 18+ | Needs Playwright browsers installed |
| **MCP Server** | 4001 | Node.js (internal) | Only called by Auto-PlayPilot |
| **Other-Agents** | 8003 | Node.js 18+ (Next.js 14) | 4 agents bundled, file-based sessions |
| **Secure-Xi** | 8004 | Python 3.10+ (venv) | Stateless |
| **Accessibility** | 8005 | Node.js 18+ | Playwright + axe-core, file-based reports |
| **Game-Xi** | 8006 | Python 3.10+ (venv) | Stateless |
| **Perf-Xi** | 8008 | Python 3.10+ (venv) | ChromaDB + optional Elasticsearch |
| **Knowledge Base** | 8009 | Python 3.10+ (venv) | Requires Podman PostgreSQL 16 + pgvector |
| **RIA** | 8010 | Python 3.10+ (venv) | Stateless, calls Knowledge Base |
| **PostgreSQL** | 5433 | Podman container | `pgvector/pgvector:pg16`, volume: `pgdata` |

## Infrastructure Requirements

- **Podman 4.0+** — PostgreSQL + pgvector container
- **Python 3.10+** — 7 agents, each with isolated `.venv`
- **Node.js 18+** — frontend + 3 Node agents
- **Playwright browsers** — Auto-PlayPilot & Accessibility (`npx playwright install`)
- **Tesseract OCR** (optional) — DeepSpeci document parsing
- **Outbound HTTPS** — all agents call external LLM APIs (Gemini, OpenAI, Azure, Anthropic)
- **No message queues** — all inter-service communication is HTTP/SSE
- **No common orchestrator** — frontend calls each agent directly
