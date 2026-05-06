# ZenseAI.QI — Deployment Architecture

> For DevOps team: Azure VM provisioning reference

```mermaid
graph LR
    Users["👤 Users<br/>(Browser)"] -->|"HTTPS"| Frontend

    subgraph Frontend["Frontend"]
        FE["Next.js 16 / React 19<br/>Port 3000<br/>(Node.js)"]
    end

    subgraph Backend["Backend Agents"]
        DS["DeepSpeci<br/>Python · FastAPI<br/>:8000"]
        CG["CaseGeni<br/>Python · FastAPI<br/>:8001"]
        AP["Auto-PlayPilot<br/>Node · Express<br/>:8002"]
        MCP["MCP Server<br/>Node · Playwright<br/>:4001"]
        OA["Other-Agents<br/>Node · Next.js 14<br/>:8003<br/>(Defect / Predictive /<br/>TestOpt / KnowledgeGraph)"]
        SX["Secure-Xi<br/>Python · FastAPI<br/>:8004"]
        AC["Accessibility<br/>Node · Express<br/>:8005"]
        GX["Game-Xi<br/>Python · FastAPI<br/>:8006"]
        PX["Perf-Xi<br/>Python · FastAPI<br/>:8008"]
        KB["Knowledge Base<br/>Python · FastAPI<br/>:8009"]
        RIA["RIA<br/>Python · FastAPI<br/>:8010"]
    end

    subgraph DataStores["Data Stores"]
        PG["PostgreSQL 16<br/>+ pgvector<br/>(Podman · :5433)"]
        FAISS["FAISS<br/>(Local File Index)"]
        Chroma["ChromaDB<br/>(In-memory / Disk)"]
        ES["Elasticsearch 8.x<br/>(Optional)"]
        FS["File Storage<br/>(Reports / Sessions)"]
    end

    subgraph External["External Services"]
        LLM["LLM APIs<br/>Gemini · OpenAI<br/>Azure · Claude · Ollama"]
        JIRA["Jira / Atlassian<br/>REST + MCP"]
    end

    %% Frontend to all agents
    FE -->|":8000"| DS
    FE -->|":8001"| CG
    FE -->|":8002"| AP
    FE -->|":8003"| OA
    FE -->|":8004"| SX
    FE -->|":8005"| AC
    FE -->|":8006"| GX
    FE -->|":8008"| PX
    FE -->|":8010"| RIA

    %% Internal agent links
    AP --> MCP
    DS -->|":8009"| KB
    AC -->|":8009"| KB
    PX -->|":8009"| KB
    RIA -->|":8009"| KB

    %% Backend to Data Stores
    DS --> FAISS
    PX --> Chroma
    PX --> ES
    KB --> PG
    AC --> FS
    OA --> FS

    %% Backend to External
    DS --> LLM
    DS --> JIRA
    CG --> LLM
    SX --> LLM
    GX --> LLM
    PX --> LLM
    OA --> LLM
    AC --> LLM
    KB --> LLM
    RIA --> LLM

    %% Styling
    classDef fe fill:#3b82f6,stroke:#1e40af,color:#fff
    classDef py fill:#306998,stroke:#FFD43B,color:#fff
    classDef nd fill:#68a063,stroke:#3c873a,color:#fff
    classDef ds fill:#f59e0b,stroke:#d97706,color:#000
    classDef ext fill:#8b5cf6,stroke:#6d28d9,color:#fff

    class FE fe
    class DS,CG,SX,GX,PX,KB,RIA py
    class AP,MCP,OA,AC nd
    class PG,FAISS,Chroma,ES,FS ds
    class LLM,JIRA ext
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
