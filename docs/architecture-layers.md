# ZenseAIQI Architecture Layers

## Architecture Overview

| Layer | Components | Technologies | Key Paths | Status |
|-------|------------|--------------|-----------|--------|
| **API Gateway / Common Backend** | Auth (bcryptjs + JWT), tenant-aware CRUD, sectors, projects, pipelines, pipeline runs, agent-output persistence, generic agent execution proxy (JSON / SSE / multipart), encrypted LLM-config storage (AES-256-GCM), `/api/llm/complete` dispatcher, KB & RIA proxies with embedding/LLM injection | Node 22, Express 5, TypeScript (ESM, tsx), Prisma 7.8, PostgreSQL, zod, multer, jsonwebtoken | `backend/src/server.ts`, `backend/src/routes/index.ts`, `backend/src/modules/*`, `backend/src/orchestrator/step-runner.ts`, `backend/src/integrations/ai/*`, `backend/prisma/schema.prisma` | ✅ Implemented |
| **AI Orchestration Layer** | LangGraph Workflow Engine, DeepSpeci Pipeline (BRD/TechSpec/UserStory), CaseGeni 10-Agent Pipeline, Parallel Quality Analysis, Refinement Loop with Threshold Check | LangGraph StateGraph, ThreadPoolExecutor, Conditional Routing | `agents/deepspeci/graph/workflow.py`, `agents/casegeni/src/pipeline.py` | ✅ Implemented |
| **Test Intelligence Layer** | DeepSpeci (24+ agents), CaseGeni Test Generation, Auto-PlayPilot Script Generation, Story Parser, Feature Extraction, Document Classification, Domain Detection, Scenario Derivation, Traceability Mapping | Python, Node.js, LLM (Gemini/Ollama/OpenAI), Rule-based + LLM hybrid | `agents/deepspeci/agents/`, `agents/casegeni/src/`, `agents/auto-playpilot/autopilot-ui/src/` | ✅ Implemented |
| **Validation & Quality Layer** | 9 Quality Gates (6Cs, Regulatory, MoSCoW, OKR, Feasibility, Security, Duplicate, Test Readiness, Risk), INVEST Compliance, Ambiguity/Conflict Detection, Testability Analysis, CaseGeni Reviewer (15 dimensions), Schema Guardrail | Python, Pydantic, Deterministic Scoring, YAML Config | `agents/deepspeci/agents/gate_*.py`, `agents/deepspeci/agents/quality_gate_orchestrator.py`, `agents/casegeni/src/reviewer.py` | ✅ Implemented |
| **Knowledge & Retrieval Layer** | FAISS Vector Store, Ollama/Sentence-Transformers Embeddings, RAG Retriever, Document Processing (PDF/DOCX/TXT/Images), Content Hashing, Chunking Strategy | FAISS, LangChain, PyMuPDF, pdfplumber, python-docx, pytesseract, SHA-256 | `agents/deepspeci/vector/`, `agents/casegeni/src/rag/` | ✅ Implemented |
| **Automation Layer** | Playwright Framework Scaffolding, Selenium + TestNG, Selenium + Cucumber, Cypress Config, WebdriverIO Support, LLM Script Generator, Test Case File Parser | TypeScript, Java, Playwright, Selenium, Cucumber, xlsx | `agents/auto-playpilot/autopilot-ui/src/llm.js`, `agents/auto-playpilot/autopilot-ui/generated-projects/` | ✅ Implemented |
| **Integration Layer** | Jira REST API + MCP Fallback, MCP Server/Client/Tools, DeepSpeci FastAPI Backend, CaseGeni FastAPI Backend, Auto-PlayPilot Express Backend, SSE Streaming | Python (FastAPI), Node.js (Express), httpx, MCP Protocol | `agents/deepspeci/backend/`, `agents/casegeni/backend/`, `agents/auto-playpilot/autopilot-ui/src/server.js`, `agents/auto-playpilot/mcp/` | ✅ Implemented |
| **Data Layer** | PostgreSQL via Prisma (tenants, users, projects, pipelines, pipeline runs, tenant LLM configs encrypted), in-memory frontend caches (LLM display + pipeline mirror), small localStorage set (auth token, projects, activity logs), Pydantic models, Pipeline state management, Config JSON | PostgreSQL (×2: backend + KB pgvector), Prisma 7.8, AES-256-GCM, Pydantic, TypedDict, Pandas | `backend/prisma/schema.prisma`, `backend/src/database/`, `frontend/src/modules/*/services/`, `agents/casegeni/src/models.py`, `agents/deepspeci/graph/nodes.py` | ✅ Implemented |
| **Cloud & Deployment Layer** | Podman Containers, Environment Configuration, Python Virtual Environments, Multi-Service Architecture (5 services) | Podman, dotenv, venv | `agents/auto-playpilot/autopilot-ui/Dockerfile`, `agents/.env`, `.venv/` | ✅ Implemented |
| **DevOps Layer** | Makefile, Install Script, Dev Script, Kill Script, Hot Reload (`tsx watch` for backend, `uvicorn --reload` for Python), Prisma migrations + seed, Service Ports (3000/3001/8000–8011/5432/5433) | GNU Make, Bash, tsx, uvicorn, prisma, pytest | `Makefile`, `install.sh`, `dev.sh`, `kill.sh`, `backend/prisma/`, `agents/deepspeci/tests/` | ✅ Implemented |
| **Security & Governance Layer** | AI Policy (no hardcoded creds), JWT auth (bcryptjs hashing, refresh-token table), tenant-scoped row-access, AES-256-GCM encryption of LLM keys + source tokens at rest, API Key Masking (only `apiKeyHint` ever returned), DSL Schema Validation, Env Variable Security, Jira Token Auth, Regulatory Rules (HIPAA/PCI-DSS/GDPR/SOX), Security Gate | jsonwebtoken, bcryptjs, AES-256-GCM (Node `crypto`), zod, JSON Schema, dotenv | `backend/src/modules/auth/`, `backend/src/middlewares/auth.middleware.ts`, `backend/src/shared/utils/crypto.util.ts`, `agents/auto-playpilot/governance/`, `agents/deepspeci/agents/gate_security_compliance.py` | ✅ Implemented |

---

## Detailed Breakdown

### 1. AI Orchestration Layer

| Component | Technology | Description |
|-----------|------------|-------------|
| LangGraph Workflow Engine | LangGraph StateGraph | State machine-based pipeline orchestration with conditional routing |
| DeepSpeci 3-Pipeline System | LangGraph | BRD Pipeline, Tech Spec Pipeline, User Story Pipeline |
| CaseGeni Sequential Pipeline | Python | 11 agents (A0-A10) for test case generation |
| Parallel Quality Analysis | ThreadPoolExecutor | Concurrent execution of ambiguity, conflict, testability analysis |
| Refinement Loop | Conditional Edges | Iterative refinement until gate compliance threshold met |

### 2. Test Intelligence Layer

| Component | Agent Count | Purpose |
|-----------|-------------|---------|
| DeepSpeci | 24+ agents | Requirement analysis, story generation, domain detection |
| CaseGeni | 11 stages | Test case generation, scenario derivation, traceability |
| Auto-PlayPilot | 1 agent | Automation script scaffolding for multiple frameworks |

### 3. Validation & Quality Layer

| Quality Gate | Score Type | Focus Area |
|--------------|------------|------------|
| Gate 1: 6Cs | 0-100 | Clarity, Completeness, Consistency, Correctness, Checkable, Context |
| Gate 2: Regulatory | Pass/Fail | HIPAA, PCI-DSS, GDPR, SOX, GLBA, FDA, ISO compliance |
| Gate 3: MoSCoW | 0-100 | Must/Should/Could/Won't prioritization clarity |
| Gate 4: OKR | 0-100 | Business objective alignment |
| Gate 5: Feasibility | 0-100 | Technical feasibility assessment |
| Gate 6: Security | 0-100 | Vulnerability pattern detection |
| Gate 7: Duplicate | 0-100 | Duplicate/overlap resolution |
| Gate 8: Test Readiness | 0-100 | Testability criteria |
| Gate 9: Risk | 0-100 | Risk assessment coverage |

### 4. Knowledge & Retrieval Layer (RAG)

| Component | Technology | Purpose |
|-----------|------------|---------|
| Vector Store | FAISS | Similarity search for document retrieval |
| Embeddings | Ollama / Sentence-Transformers | Text vectorization |
| Document Parser | PyMuPDF, pdfplumber, pytesseract | PDF, DOCX, image extraction |
| Content Cache | SHA-256 hashing | Avoid re-processing unchanged documents |

### 5. Automation Layer - Supported Frameworks

| Framework | Language | Config Type | Status |
|-----------|----------|-------------|--------|
| Playwright | TypeScript/JavaScript | playwright.config.ts | ✅ Full Support |
| Selenium + TestNG | Java | testng.xml | ✅ Full Support |
| Selenium + Cucumber | Java | cucumber.properties | ✅ Full Support |
| Cypress | JavaScript | cypress.config.js | 🟡 Partial |
| WebdriverIO | TypeScript | wdio.conf.ts | 🟡 Partial |

### 6. Integration Layer - Service Endpoints

| Service | Port | Technology | Endpoint |
|---------|------|------------|----------|
| Frontend | 3000 | Next.js 16 | http://localhost:3000 |
| Common Backend | 3001 | Express 5 + Prisma 7 | http://localhost:3001 |
| DeepSpeci | 8000 | FastAPI | http://localhost:8000 |
| CaseGeni | 8001 | FastAPI | http://localhost:8001 |
| Auto-PlayPilot | 8002 | Express | http://localhost:8002 |
| Other Agents (legacy) | 8003 | Next.js 14 | http://localhost:8003 |
| Secure-Xi | 8004 | FastAPI | http://localhost:8004 |
| Accessibility | 8005 | Express | http://localhost:8005 |
| Game-Xi | 8006 | FastAPI | http://localhost:8006 |
| Perf-Xi | 8008 | FastAPI | http://localhost:8008 |
| Knowledge Base | 8009 | FastAPI + pgvector | http://localhost:8009 |
| RIA | 8010 | FastAPI | http://localhost:8010 |
| Defect Intelligence | 8011 | FastAPI | http://localhost:8011 |

### 7. Data Layer - Storage Mechanisms

| Storage Type | Technology | Data Stored |
|--------------|------------|-------------|
| **Backend Postgres** (port 5432) | Prisma 7.8 + PostgreSQL | Tenants, users, sectors, projects, pipelines, pipeline runs, agent outputs, encrypted tenant LLM configs, refresh tokens, source integrations, activity log |
| **KB Postgres** (port 5433) | Podman + pgvector | Knowledge Base items, embeddings, traceability links, feedback |
| Browser localStorage | localStorage API | Bearer JWT, projects mirror, activity logs, source-integration UI prefs, RIA UI prefs |
| Session Storage | sessionStorage API | Active pipeline-run UUID (`pipelineContext.pipelineRunId`) |
| Frontend in-memory | Module closures | Masked LLM provider list, pipeline-run mirror (hydrated from backend) |
| File System | JSON/YAML | Generated projects, configs, artifacts |
| In-Memory | Python dict / TypedDict | Pipeline state during agent execution |

### 8. LLM Providers Supported

| Provider | Models | Configuration |
|----------|--------|---------------|
| Google Gemini | gemini-2.5-flash, gemini-2.5-pro, gemini-2.0-flash | GOOGLE_API_KEY |
| Ollama (Local) | llama3, codellama, mistral | OLLAMA_MODEL |
| OpenAI | gpt-4, gpt-3.5-turbo | OPENAI_API_KEY |
| Azure OpenAI | Configurable | AZURE_OPENAI_* |
| LM Studio | OpenAI-compatible | Local endpoint |

---

## Frontend Module Architecture

| Module | Path | Purpose |
|--------|------|---------|
| DeepSpeci | `frontend/src/modules/agent/deepspeci/` | Requirement analysis workspace |
| CaseGeni | `frontend/src/modules/agent/casegeni/` | Test case generation workspace |
| Auto-PlayPilot | `frontend/src/modules/agent/auto-playpilot/` | Automation script generation |
| Projects | `frontend/src/modules/project/` | Project & pipeline management |
| Integrations | `frontend/src/modules/integrations/` | LLM & external service config |
| Execution | `frontend/src/modules/execution/` | Test execution management |
| Report | `frontend/src/modules/report/` | Dashboards & reporting |

---

## Summary Statistics

| Metric | Value |
|--------|-------|
| Total AI Agents | 12+ (DeepSpeci, CaseGeni, Auto-PlayPilot, Defect Intelligence, Predictive Intelligence, Test Optimization, Knowledge Graph, Secure-Xi, Accessibility Intelligence, Game-Xi, Perf-Xi, Knowledge Base, RIA) |
| DeepSpeci Sub-Agents | 24+ specialized agents |
| CaseGeni Pipeline Stages | 11 (A0-A10) |
| Quality Gates | 9 deterministic gates |
| 6Cs Dimensions | 6 |
| Reviewer Dimensions | 15 |
| Automation Frameworks | 4+ |
| LLM Providers (frontend integration) | 7 (Google Gemini, OpenAI, Anthropic, Azure Foundry, Meta Llama, Mistral, Cohere) + Ollama |
| LLM Providers (backend `/api/llm/complete`) | 4 (Google, OpenAI, Anthropic, Azure Foundry) |
| Backend Services | 13 (Common Backend + 12 agents) |
| Sectors | 4 (BFSI, MCS, HLS, TMT) |
| Regulatory Standards | 8+ (HIPAA, PCI-DSS, GDPR, SOX, etc.) |
