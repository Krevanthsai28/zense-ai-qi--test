# ZenseAI.QI — Deployment Architecture

> For DevOps team: Azure VM provisioning reference

```mermaid
graph LR
    Users["👤 Users<br/>(Browser)"] -->|"HTTPS"| Frontend

    subgraph Frontend["Frontend"]
        FE["Next.js 16 / React 19<br/>Port 3000<br/>(Node.js)"]
    end

    subgraph CommonBackend["Common Backend"]
        BE["Node 22 / Express 5<br/>Prisma 7 / PostgreSQL<br/>Port 3001<br/>(Auth · CRUD · Agent Proxy)"]
    end

    subgraph Backend["Backend Agents"]
        DS["DeepSpeci<br/>Python · FastAPI<br/>:8000"]
        CG["CaseGeni<br/>Python · FastAPI<br/>:8001"]
        AP["Auto-PlayPilot<br/>Node · Express<br/>:8002"]
        MCP["MCP Server<br/>Node · Playwright<br/>:4001"]
        OA["Other-Agents<br/>Node · Next.js 14<br/>:8003<br/>(legacy)"]
        SX["Secure-Xi<br/>Python · FastAPI<br/>:8004"]
        AC["Accessibility<br/>Node · Express<br/>:8005"]
        GX["Game-Xi<br/>Python · FastAPI<br/>:8006"]
        PX["Perf-Xi<br/>Python · FastAPI<br/>:8008"]
        KB["Knowledge Base<br/>Python · FastAPI<br/>:8009"]
        RIA["RIA<br/>Python · FastAPI<br/>:8010"]
        DI["Defect Intel.<br/>Python · FastAPI<br/>:8011"]
    end

    subgraph DataStores["Data Stores"]
        PGAPI["PostgreSQL 16<br/>Backend DB<br/>(Podman · :5432)"]
        PGKB["PostgreSQL 16<br/>+ pgvector<br/>(Podman · :5433)"]
        FAISS["FAISS<br/>(Local File Index)"]
        Chroma["ChromaDB<br/>(In-memory / Disk)"]
        ES["Elasticsearch 8.x<br/>(Optional)"]
        FS["File Storage<br/>(Reports / Sessions)"]
    end

    subgraph External["External Services"]
        LLM["LLM APIs<br/>Gemini · OpenAI<br/>Azure · Claude · Ollama"]
        JIRA["Jira / Atlassian<br/>REST + MCP"]
    end

    %% Frontend → Common Backend (only path)
    FE -->|"HTTPS :3001<br/>Bearer JWT"| BE

    %% Common Backend → Agents
    BE -->|":8000"| DS
    BE -->|":8001"| CG
    BE -->|":8002"| AP
    BE -->|":8003"| OA
    BE -->|":8004"| SX
    BE -->|":8005"| AC
    BE -->|":8006"| GX
    BE -->|":8008"| PX
    BE -->|":8009"| KB
    BE -->|":8010"| RIA
    BE -->|":8011"| DI

    %% Internal agent links
    AP --> MCP
    DS -->|":8009"| KB
    AC -->|":8009"| KB
    PX -->|":8009"| KB

    %% Backend persistence
    BE -->|"Prisma"| PGAPI

    %% Agents to Data Stores
    DS --> FAISS
    PX --> Chroma
    PX --> ES
    KB --> PGKB
    AC --> FS
    OA --> FS

    %% Common Backend → External LLMs (for /api/llm/complete and validate)
    BE -->|"OpenAI compat"| LLM

    %% Backend agents → External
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
    DI --> LLM

    %% Styling
    classDef fe fill:#3b82f6,stroke:#1e40af,color:#fff
    classDef be fill:#22c55e,stroke:#15803d,color:#fff
    classDef py fill:#306998,stroke:#FFD43B,color:#fff
    classDef nd fill:#68a063,stroke:#3c873a,color:#fff
    classDef ds fill:#f59e0b,stroke:#d97706,color:#000
    classDef ext fill:#8b5cf6,stroke:#6d28d9,color:#fff

    class FE fe
    class BE be
    class DS,CG,SX,GX,PX,KB,RIA,DI py
    class AP,MCP,OA,AC nd
    class PGAPI,PGKB,FAISS,Chroma,ES,FS ds
    class LLM,JIRA ext
```

## Port Map

| Service | Port | Runtime | Notes |
|---------|------|---------|-------|
| **Frontend** | 3000 | Node.js 22 | Next.js 16; expose via reverse proxy in production |
| **Common Backend** | 3001 | Node.js 22 | Express 5 + Prisma 7; tsx watch in dev, `node dist/server.js` in prod |
| **DeepSpeci** | 8000 | Python 3.10+ (venv) | Uses FAISS (local file), Jira/MCP outbound |
| **CaseGeni** | 8001 | Python 3.10+ (venv) | Stateless |
| **Auto-PlayPilot** | 8002 | Node.js 18+ | Needs Playwright browsers installed |
| **MCP Server** | 4001 | Node.js (internal) | Only called by Auto-PlayPilot |
| **Other-Agents (legacy)** | 8003 | Node.js 18+ (Next.js 14) | Legacy bundled defect/predictive/test-opt/knowledge-graph |
| **Secure-Xi** | 8004 | Python 3.10+ (venv) | Stateless |
| **Accessibility** | 8005 | Node.js 18+ | Playwright + axe-core, file-based reports |
| **Game-Xi** | 8006 | Python 3.10+ (venv) | Stateless |
| **Perf-Xi** | 8008 | Python 3.10+ (venv) | ChromaDB + optional Elasticsearch |
| **Knowledge Base** | 8009 | Python 3.10+ (venv) | Requires Podman PostgreSQL 16 + pgvector |
| **RIA** | 8010 | Python 3.10+ (venv) | Stateless; proxied via Common Backend |
| **Defect Intelligence** | 8011 | Python 3.10+ (venv) | Current implementation; supersedes the legacy `:8003` defect-intel |
| **PostgreSQL — Backend** | 5432 | Podman container `zenseai-backend-db` | `postgres:16`, DB `zense_ai_qi`, owns tenant/user/project/pipeline/llm_config rows |
| **PostgreSQL — KB** | 5433 | Podman container `zenseai-knowledge-db` | `pgvector/pgvector:pg16`, volume `pgdata`, DB `zenseai_knowledge` |

## Infrastructure Requirements

- **Node.js 22+** — Common Backend (ESM/tsx) + frontend + 3 Node agents
- **Podman 4.0+** — runs both PostgreSQL containers: backend (`postgres:16` at :5432) and Knowledge Base (`pgvector/pgvector:pg16` at :5433)
- **Python 3.10+** — 7 agents, each with isolated `.venv`
- **Playwright browsers** — Auto-PlayPilot & Accessibility (`npx playwright install`)
- **Tesseract OCR** (optional) — DeepSpeci document parsing
- **Outbound HTTPS** — Common Backend + Python agents call external LLM APIs (Gemini, OpenAI, Azure, Anthropic)
- **No message queues yet** — all inter-service communication is HTTP/SSE; Bull + Redis is a planned upgrade
- **Single orchestrator** — the Common Backend at port 3001 fans out to every agent; the frontend never reaches agents directly
