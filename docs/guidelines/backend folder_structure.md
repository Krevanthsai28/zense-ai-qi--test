# ✅ Backend Structure (Enterprise + Pluggable + Future-proof)

> **Status:** This structure is **implemented** in `backend/` (Node 22 +
> Express 5 + Prisma 7 + PostgreSQL, ESM, `tsx watch` in dev). The
> annotations marked 🔥/🚀 in this doc are aspirational — what's currently
> wired is called out in **Implementation Notes** at the bottom.

```bash
backend/
├── src/
│   ├── server.ts
│   ├── app.ts
│
│   ├── config/
│   │   ├── index.ts
│   │   ├── database.config.ts
│   │   ├── redis.config.ts
│   │   ├── jwt.config.ts
│   │   └── app.config.ts                 # 🔥 add (feature flags, limits)
│
│   ├── core/                             # 🔥 NEW (clean separation)
│   │   ├── middleware/
│   │   ├── errors/
│   │   ├── logger/
│   │   ├── utils/
│   │   └── constants/
│
│   ├── modules/                          # 🔥 DOMAIN MODULES
│   │
│   │   ├── auth/
│   │   ├── tenant/
│   │   ├── project/
│   │   ├── pipeline/
│   │   ├── execution/
│   │   ├── report/
│   │
│   │   ├── agent/                        # 🔥 CONTROL LAYER (IMPORTANT)
│   │   │   ├── agent.controller.ts
│   │   │   ├── agent.service.ts
│   │   │   ├── agent.repository.ts
│   │   │   ├── agent.routes.ts
│   │   │   ├── agent.types.ts
│   │   │   ├── agent.constants.ts
│   │   │
│   │   │   ├── registry/                 # 🔥 CORE OF PLUGGABLE SYSTEM
│   │   │   │   ├── agent-registry.service.ts
│   │   │   │   ├── agent-factory.ts
│   │   │   │   └── agent.interface.ts
│   │   │
│   │   │   ├── implementations/          # 🔌 EACH AGENT AS MODULE
│   │   │   │   ├── deepspeci.agent.ts
│   │   │   │   ├── casegeni.agent.ts
│   │   │   │   ├── datageni.agent.ts
│   │   │   │   ├── auto-playpilot.agent.ts
│   │   │   │   ├── insights360.agent.ts
│   │   │   │   ├── perf-xi.agent.ts
│   │   │   │   └── secure-xi.agent.ts
│   │
│   ├── orchestrator/                    # 🔥 HEART OF SYSTEM
│   │   ├── orchestrator.service.ts
│   │   ├── step-runner.ts
│   │   ├── pipeline-executor.ts         # 🔥 add
│   │   └── orchestrator.types.ts
│
│   ├── integrations/                   # 🔥 RENAMED (cleaner than agent-integrations)
│   │   ├── ai/
│   │   │   ├── base-agent.client.ts
│   │   │   ├── deepspeci.client.ts
│   │   │   ├── casegeni.client.ts
│   │   │   ├── datageni.client.ts
│   │   │   ├── auto-playpilot.client.ts
│   │   │   ├── insights360.client.ts
│   │   │   ├── perf-xi.client.ts
│   │   │   └── secure-xi.client.ts
│   │   │
│   │   ├── storage/
│   │   │   └── s3.service.ts
│
│   ├── queues/
│   │   ├── queue.config.ts
│   │   ├── pipeline.queue.ts
│   │   ├── agent.queue.ts              # 🔥 add (generic agent execution)
│   │   │
│   │   ├── workers/
│   │   │   ├── worker.bootstrap.ts
│   │   │   ├── pipeline.worker.ts
│   │   │   ├── agent.worker.ts         # 🔥 add
│   │   │   ├── auto-playpilot.worker.ts
│   │   │   ├── perf-xi.worker.ts
│   │   │   └── secure-xi.worker.ts
│   │   │
│   │   └── jobs/
│   │       ├── pipeline-run.job.ts
│   │       └── agent-execution.job.ts  # 🔥 add
│
│   ├── database/
│   │   ├── db.ts
│   │   ├── migrations/
│   │   ├── seeds/
│   │   │   └── seed-agents-master.ts
│
│   ├── middlewares/                    # (keep global only)
│   │   ├── auth.middleware.ts
│   │   ├── tenant.middleware.ts
│   │   ├── error.middleware.ts
│   │   ├── validate.middleware.ts
│   │   ├── rate-limit.middleware.ts
│   │   └── logger.middleware.ts
│
│   ├── shared/
│   │   ├── helpers/
│   │   ├── pagination/
│   │   └── constants/
│
│   ├── types/
│   │   ├── express.d.ts
│   │   └── global.types.ts
│
│   └── routes/
│       └── index.ts
│
├── tests/
├── .env
├── tsconfig.json
├── package.json
```

---

# 🔥 Most Important part: Pluggable Agent Architecture

This is where your system becomes **enterprise-grade**

---

## 🧩 1. Agent Interface (MANDATORY)

```ts
export interface IAgent {
  execute(input: any, context: AgentContext): Promise<AgentResult>;
}
```

---

## 🏭 2. Agent Factory

```ts
getAgent(agentCode: string): IAgent
```

- Maps agent code → implementation
- Used by orchestrator

---

## 📦 3. Agent Registry (DB + Runtime)

Handles:

- Which agents exist
- Which agents are enabled per tenant
- Metadata (input/output types)

---

## 🔌 4. Agent Implementations

Each agent:

```ts
class CaseGeniAgent implements IAgent {
  async execute(input, context) {
    return casegeniClient.generate(input);
  }
}
```

---

## 🧠 5. Orchestrator Flow (Final)

```text
Load pipeline
 → For each step:
     → Get agent from registry
     → Execute agent (sync/async)
     → Store result
     → Move to next step
```

---

# 🔥 Key Improvements from Your Version

## ✅ 1. agents/ → split into 3 layers

| Layer           | Purpose       |
| --------------- | ------------- |
| registry        | configuration |
| implementations | logic         |
| module (agent/) | API + DB      |

---

## ✅ 2. agent-integrations → renamed to integrations/

👉 Cleaner for future:

- AI
- S3
- external APIs

---

## ✅ 3. Added Generic Agent Queue

Instead of hardcoding:

- playwright queue ❌
- performance queue ❌

👉 Use:

```text
agent.queue → dynamic execution
```

---

## ✅ 4. Added pipeline-executor.ts

Separates:

- Orchestrator logic
- Execution flow logic

---

## ✅ 5. Introduced core/ folder

Prepares for:

- Microservices extraction later
- Clean separation

---

# ⚠️ Critical Rules (Follow Strictly)

## ❌ NEVER:

- Call agent client directly in controller
- Hardcode agent logic in orchestrator
- Mix DB + business logic

---

## ✅ ALWAYS:

- Use **agent registry**
- Use **factory pattern**
- Use **interfaces**
- Keep orchestrator generic

---

# 🔥 VERY IMPORTANT: Separate Entry Points

## 1. API Server

```ts id="m25p7c"
// server.ts
startExpressServer();
```

## 2. Worker Process

```ts id="fs2xb9"
// worker.bootstrap.ts
startWorkers();
```

---

# 🧠 How You Will Run It

In production:

```bash id="b0rr8f"
# API
node dist/server.js

# Workers
node dist/queues/workers/worker.bootstrap.js
```

👉 Same codebase
👉 Different processes

---

# 🚀 When You SHOULD Move to Separate Workers Service

Later, when:

- Heavy load (many executions)
- Auto-PlayPilot runs frequently
- Perf-Xi/Secure-Xi tests are CPU-heavy
- You need horizontal scaling

👉 Then move to:

```bash id="y24w1j"
/backend
/workers   ← separate service
```

---

# 🧭 Implementation Notes — what's actually in `backend/` today

| Area | Implemented | Notes |
|------|------------|-------|
| Modules | ✅ `auth`, `tenant`, `sector`, `project`, `pipeline`, `pipeline-run`, `agent`, `agent-output`, `execution`, `activity`, `report`, `llm-integration`, `llm`, `kb`, `ria`, `source-integration` | One concrete `<name>.agent.ts` impl per agent in `agent/registry/` |
| Agent registry/factory | ✅ `agent/registry/agent-factory.ts`, `agent.interface.ts` | Factory powers JSON `executeAgent`; SSE / multipart routes use the generic `step-runner` directly |
| Orchestrator | ✅ `orchestrator/step-runner.ts` exposes `runStep`, `runMultipartStep`, `streamStep` | `pipeline-executor.ts` is a follow-up |
| Integrations | ✅ `integrations/ai/{upstream-http,upstream-sse,upstream-multipart,llm-injection,agent-routing}.ts` and `integrations/llm-completion/{openai,google,anthropic,azure-foundry}.client.ts` | `storage/` is a placeholder |
| Queues / workers | ❌ Not yet — Bull + Redis is a planned upgrade. Today the API process performs the SSE relay synchronously | Will move under `queues/workers/` per this doc when added |
| Database | ✅ Prisma 7 + PostgreSQL; migrations in `backend/prisma/migrations/`; seeds in `backend/src/database/seeds/seed-agents-master.ts` | snake_case columns via `@map`; generated client emitted to `src/generated/prisma` |
| Middlewares | ✅ `auth`, `validate`, error handler | `tenant.middleware` is folded into `auth.middleware`; `rate-limit` and `logger` are deferred |
| Crypto | ✅ AES-256-GCM helper in `shared/utils/crypto.util.ts` | All integration secrets encrypted at rest |
| Server entry | ✅ `server.ts` only — single-process for now | Worker `worker.bootstrap.ts` will land with the queue work |
