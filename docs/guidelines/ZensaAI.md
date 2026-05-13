# ZensaAI.QI – Project Context & Architecture Overview

## 🧑‍💻 Role & Responsibility

I am working as a **Full Stack Developer** responsible for:

- Integrating multiple independent AI agent systems
- Designing a unified product architecture
- Building a scalable, enterprise-ready QA automation platform
- Creating modern UI/UX (Figma + implementation)

---

## 🧠 Product Vision

ZensaAI.QI is an **AI-powered QA Automation Platform** that automates the entire QA lifecycle:

```

DeepSpeci → User Stories → CaseGeni → DataGeni → Auto-PlayPilot → Execution → Insights360 → Perf-Xi → Secure-Xi

```

The goal is to provide:

- End-to-end QA automation
- AI-driven insights
- Customizable workflows for enterprise clients

---

## 🧩 Existing System (Before Integration)

There are **7 independent teams**, each building their own AI agent:

1. **DeepSpeci**
   - Input: Requirement documents
   - Output: User stories + insights

2. **CaseGeni**
   - Input: User stories
   - Output: Test cases with steps

3. **DataGeni**
   - Generates required test data

4. **Auto-PlayPilot**
   - Generates automation scripts

5. **Insights360**
   - Collects execution results
   - Provides dashboards & insights

6. **Perf-Xi**
   - Runs performance testing
   - Outputs metrics and analysis

7. **Secure-Xi**
   - Performs vulnerability analysis
   - Generates security reports

Each team currently has:

- Their own AI agent (mostly Python)
- A basic standalone UI

---

## 🎯 Product Requirement

We are building a **single unified product** by:

- Integrating all agents
- Providing a single UI
- Enabling workflow automation
- Making it enterprise-ready

---

## 🏢 Business Model

The product will be sold in multiple ways:

### 1. SaaS Model

- Hosted on our infrastructure
- Multi-tenant
- Client-specific configuration

### 2. On-Premise Deployment

- Deployed on client infrastructure
- Single-tenant mode

### 3. Custom Solutions

- Clients can:
  - Choose specific agents (e.g., only 4 out of 7)
  - Customize pipelines
  - Request UI customizations

---

## 🔄 Key Functional Requirement

### Dynamic Pipeline Builder

Clients should be able to:

- Create unlimited pipelines
- Select only enabled agents
- Define workflow order

Example:

```

[DeepSpeci] → [CaseGeni] → [Auto-PlayPilot] → [Insights360]

```

---

## 🏗️ Architecture Decision

### ✅ Phase 1: Modular Monolith — **implemented**

We use a **Modular Monolith Architecture** with:

- Single backend (Node 22 / Express 5 / TypeScript / Prisma 7 / PostgreSQL) — see `backend/`
- Clear module separation (auth, tenant, sector, project, pipeline, pipeline-run, agent, agent-output, llm-integration, llm, kb, ria, …)
- Central orchestrator (`backend/src/orchestrator/step-runner.ts` — runs JSON, SSE-streamed, or multipart agent calls)
- Pluggable agent system (registry + factory + per-agent `<name>.agent.ts` implementation)
- Tenant-scoped, encrypted credentials (AES-256-GCM) so the browser never sees raw API keys

The frontend (Next.js 16) speaks **only** to this backend over Bearer-JWT —
agent credentials, KB calls, and RIA chat all flow through the backend
which fans out to the Python/Node agent services.

---

## 🧠 Core Architecture Components

### 1. Frontend

- Next.js (React-based)
- Unified UI
- Dashboard + Pipeline builder + Agent views

---

### 2. Backend (Node.js – Modular Monolith)

#### Core Modules

- Auth (tenant-aware)
- Project management
- Pipeline management
- Orchestrator (core logic)

#### Agent Modules

- DeepSpeci
- CaseGeni
- DataGeni
- Auto-PlayPilot
- Insights360
- Perf-Xi
- Secure-Xi

---

### 3. Orchestrator

Responsible for:

- Executing pipeline steps
- Managing workflow
- Calling agents
- Handling failures & retries

---

### 4. Agent Integration

- External Python services
- Called via API or worker jobs
- Standardized input/output contracts

---

### 5. Async Processing

- Bull + Redis (queue system) — **planned, not yet wired**
- Worker services for:
  - Auto-PlayPilot execution
  - Perf-Xi testing
  - Secure-Xi scans

> Today the Common Backend performs SSE relay synchronously inside the API
> process. Moving long-running work behind a queue is captured under "open
> follow-ups" in [docs/migration-status.md](../migration-status.md).

---

### 6. Database

#### Primary DB: PostgreSQL — `zense_ai_qi` (port 5432)

Used by the Common Backend for:

- Tenants, users, refresh tokens
- Sectors (per-tenant enablement)
- Projects, pipelines, pipeline runs, agent outputs
- Encrypted tenant LLM configs (AES-256-GCM)
- Source integrations, activity log

#### Knowledge Base DB: PostgreSQL + pgvector — `zenseai_knowledge` (port 5433, Podman)

Used by the Knowledge Base agent for:

- Indexed knowledge items + embeddings
- Traceability links + coverage metrics
- RAG feedback

#### Optional (Future): MongoDB

Used for:

- Logs
- Raw AI outputs
- Debug traces

---

## 🔌 Pluggable Agent Architecture

Agents are not hardcoded.

### Agent Master

```

agents_master

* id
* code
* name
* input_type
* output_type

```

### Tenant Agent Config

```

tenant_agents

* tenant_id
* agent_id
* is_enabled
* config (JSON)

```

---

## 🔄 Dynamic Pipeline Design

```

pipelines

* id
* tenant_id
* name

pipeline_steps

* pipeline_id
* step_order
* agent_id
* config

```

---

## 🏢 Multi-Tenancy

All data is tenant-aware:

```

tenant_id → required in all major tables

```

Supports:

- SaaS model
- On-prem deployment
- Client isolation

---

## 🎛️ Configuration-Driven System

System behavior is controlled via config:

```json
{
  "enabled_agents": ["REQ", "TEST_CASE", "REPORT"],
  "features": {
    "pipeline_builder": true
  }
}
```

---

## 🚀 Future Vision (Phase 2)

Move to **Microservices Architecture** gradually:

- Extract:
  - Orchestrator
  - Heavy agents (performance, security)

- Introduce:
  - API Gateway
  - Event-driven communication

- Use **Strangler Pattern**

---

## ⚠️ Why NOT Microservices Initially

- Domain still evolving
- Faster delivery required
- Avoid:
  - Distributed complexity
  - Debugging challenges
  - Over-engineering

---

## 🧠 Key Architectural Principles

- Modular design
- Pluggable agents
- Config-driven workflows
- Tenant-aware system
- Orchestrator-based execution
- Future-ready for microservices

---

## 🛠️ Tech Stack

### Frontend

- Next.js (React)

### Backend

- Node.js (Express)

### Queue

- Bull + Redis

### Database

- PostgreSQL

### AI Agents

- Python services

### Infrastructure

- AWS (EC2, S3)

---

## 🔥 Final Product Identity

ZensaAI.QI is not just a QA tool.

It is a:

# 👉 AI-Powered QA Workflow Platform
