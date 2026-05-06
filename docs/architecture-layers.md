# ZenseAIQI Architecture Layers

## Architecture Overview

| Layer | Components | Technologies | Key Paths | Status |
|-------|------------|--------------|-----------|--------|
| **AI Orchestration Layer** | LangGraph Workflow Engine, DeepSpeci Pipeline (BRD/TechSpec/UserStory), CaseGeni 10-Agent Pipeline, Parallel Quality Analysis, Refinement Loop with Threshold Check | LangGraph StateGraph, ThreadPoolExecutor, Conditional Routing | `agents/deepspeci/graph/workflow.py`, `agents/casegeni/src/pipeline.py` | ✅ Implemented |
| **Test Intelligence Layer** | DeepSpeci (24+ agents), CaseGeni Test Generation, Auto-PlayPilot Script Generation, Story Parser, Feature Extraction, Document Classification, Domain Detection, Scenario Derivation, Traceability Mapping | Python, Node.js, LLM (Gemini/Ollama/OpenAI), Rule-based + LLM hybrid | `agents/deepspeci/agents/`, `agents/casegeni/src/`, `agents/auto-playpilot/autopilot-ui/src/` | ✅ Implemented |
| **Validation & Quality Layer** | 9 Quality Gates (6Cs, Regulatory, MoSCoW, OKR, Feasibility, Security, Duplicate, Test Readiness, Risk), INVEST Compliance, Ambiguity/Conflict Detection, Testability Analysis, CaseGeni Reviewer (15 dimensions), Schema Guardrail | Python, Pydantic, Deterministic Scoring, YAML Config | `agents/deepspeci/agents/gate_*.py`, `agents/deepspeci/agents/quality_gate_orchestrator.py`, `agents/casegeni/src/reviewer.py` | ✅ Implemented |
| **Knowledge & Retrieval Layer** | FAISS Vector Store, Ollama/Sentence-Transformers Embeddings, RAG Retriever, Document Processing (PDF/DOCX/TXT/Images), Content Hashing, Chunking Strategy | FAISS, LangChain, PyMuPDF, pdfplumber, python-docx, pytesseract, SHA-256 | `agents/deepspeci/vector/`, `agents/casegeni/src/rag/` | ✅ Implemented |
| **Automation Layer** | Playwright Framework Scaffolding, Selenium + TestNG, Selenium + Cucumber, Cypress Config, WebdriverIO Support, LLM Script Generator, Test Case File Parser | TypeScript, Java, Playwright, Selenium, Cucumber, xlsx | `agents/auto-playpilot/autopilot-ui/src/llm.js`, `agents/auto-playpilot/autopilot-ui/generated-projects/` | ✅ Implemented |
| **Integration Layer** | Jira REST API + MCP Fallback, MCP Server/Client/Tools, DeepSpeci FastAPI Backend, CaseGeni FastAPI Backend, Auto-PlayPilot Express Backend, SSE Streaming | Python (FastAPI), Node.js (Express), httpx, MCP Protocol | `agents/deepspeci/backend/`, `agents/casegeni/backend/`, `agents/auto-playpilot/autopilot-ui/src/server.js`, `agents/auto-playpilot/mcp/` | ✅ Implemented |
| **Data Layer** | localStorage Persistence, Pydantic Models, Pipeline State Management, Artifact Registry, DataFrame Utils, Config JSON | localStorage, Pydantic, TypedDict, Pandas, JSON | `frontend/src/modules/*/services/`, `agents/casegeni/src/models.py`, `agents/deepspeci/graph/nodes.py` | ✅ Implemented |
| **Cloud & Deployment Layer** | Podman Containers, Environment Configuration, Python Virtual Environments, Multi-Service Architecture (5 services) | Podman, dotenv, venv | `agents/auto-playpilot/autopilot-ui/Dockerfile`, `agents/.env`, `.venv/` | ✅ Implemented |
| **DevOps Layer** | Makefile, Install Script, Dev Script, Hot Reload, Unit Tests, Service Ports (3000/8000/8001/8002/8003) | GNU Make, Bash, uvicorn --reload, pytest | `Makefile`, `install.sh`, `dev.sh`, `agents/deepspeci/tests/` | ✅ Implemented |
| **Security & Governance Layer** | AI Policy (no hardcoded creds), DSL Schema Validation, API Key Masking, Secure Key Storage, Env Variable Security, Jira Token Auth, Regulatory Rules (HIPAA/PCI-DSS/GDPR/SOX), Security Gate | JSON Schema, localStorage, dotenv, Basic Auth | `agents/auto-playpilot/governance/`, `frontend/src/modules/integrations/services/`, `agents/deepspeci/agents/gate_security_compliance.py` | ✅ Implemented |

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
| Frontend | 3000 | Next.js | http://localhost:3000 |
| DeepSpeci | 8000 | FastAPI | http://localhost:8000 |
| CaseGeni | 8001 | FastAPI | http://localhost:8001 |
| Auto-PlayPilot | 8002 | Express | http://localhost:8002 |
| Other Agents | 8003 | Next.js | http://localhost:8003 |

### 7. Data Layer - Storage Mechanisms

| Storage Type | Technology | Data Stored |
|--------------|------------|-------------|
| Browser localStorage | localStorage API | LLM keys, integrations, projects, pipeline data |
| Session Storage | sessionStorage API | Pipeline context, current session state |
| File System | JSON/YAML | Generated projects, configs, artifacts |
| In-Memory | Python dict / TypedDict | Pipeline state during execution |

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
| Total AI Agents | 3 main agents (DeepSpeci, CaseGeni, Auto-PlayPilot) |
| DeepSpeci Sub-Agents | 24+ specialized agents |
| CaseGeni Pipeline Stages | 11 (A0-A10) |
| Quality Gates | 9 deterministic gates |
| 6Cs Dimensions | 6 |
| Reviewer Dimensions | 15 |
| Automation Frameworks | 4+ |
| LLM Providers | 4+ |
| Backend Services | 5 |
| Regulatory Standards | 8+ (HIPAA, PCI-DSS, GDPR, SOX, etc.) |
