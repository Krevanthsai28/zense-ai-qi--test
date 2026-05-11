# ✅ Recommended Frontend Structure (Enterprise + Scalable)

> **Status (post common-backend migration):** the layout below is what
> `frontend/` currently follows. The frontend talks **only** to the Common
> Backend at `http://localhost:3001/api/...` — never directly to upstream
> agent services. All credential resolution and tenant scoping happens
> server-side.
>
> The thin clients in `src/lib/` are the only places that make HTTP calls:
>
> | Client | Purpose |
> |--------|---------|
> | `apiClient.ts` | Bearer-JWT-injecting `apiGet/apiPost/apiPut/apiDelete` over `/api/*` |
> | `agentClient.ts` | `executeAgent` (JSON), `streamAgent` (SSE), `executeAgentMultipart` (multer-friendly), `getCurrentPipelineRunId` |
> | `llmClient.ts` | `complete()` against `/api/llm/complete` |
> | `kbClient.ts` | typed helpers around `/api/kb/projects` & `/api/kb/items/bulk` |
>
> The folder structure below is **implemented** — the only deviation from
> the doc is that `app/api/` is reserved for auth callbacks and the
> blueprint generator BFF; all business logic and proxying lives on the
> Common Backend.

```bash
frontend/
├── public/
│   ├── favicon.ico
│   ├── logo.svg
│   └── assets/
│       └── images/
│
├── src/
│   ├── app/                              # 🚀 Next.js App Router (routing only)
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │
│   │   ├── (auth)/
│   │   │   ├── layout.tsx
│   │   │   ├── login/page.tsx
│   │   │   └── register/page.tsx
│   │
│   │   ├── (dashboard)/
│   │   │   ├── layout.tsx                # Sidebar + Topbar wrapper
│   │   │   ├── page.tsx
│   │   │
│   │   │   ├── projects/
│   │   │   │   ├── page.tsx
│   │   │   │   └── [projectId]/
│   │   │   │       ├── page.tsx
│   │   │   │       └── pipelines/
│   │   │   │           ├── page.tsx
│   │   │   │           └── [pipelineId]/page.tsx
│   │   │
│   │   │   ├── agents/
│   │   │   │   ├── page.tsx
│   │   │   │   └── [agentId]/page.tsx
│   │   │
│   │   │   ├── executions/              # 🔥 add (important for your product)
│   │   │   │   └── page.tsx
│   │   │
│   │   │   ├── reports/
│   │   │   │   └── page.tsx
│   │   │
│   │   │   ├── settings/
│   │   │   │   ├── page.tsx
│   │   │   │   ├── billing/page.tsx
│   │   │   │   └── team/page.tsx
│   │   │
│   │   │   └── admin/
│   │   │       ├── page.tsx
│   │   │       └── tenants/page.tsx
│   │
│   │   └── api/                        # ⚠️ BFF layer (keep minimal)
│   │       └── auth/
│   │           └── [...nextauth]/route.ts
│
│   ├── modules/                        # 🔥 DOMAIN-DRIVEN (MOST IMPORTANT)
│   │
│   │   ├── auth/
│   │   │   ├── components/
│   │   │   ├── hooks/
│   │   │   ├── services/
│   │   │   ├── store/
│   │   │   └── types/
│   │
│   │   ├── project/                    # (rename from projects → singular)
│   │   │   ├── components/
│   │   │   ├── hooks/
│   │   │   ├── services/
│   │   │   ├── store/
│   │   │   └── types/
│   │
│   │   ├── pipeline/                   # 🔥 core module
│   │   │   ├── components/
│   │   │   │   ├── PipelineBuilder.tsx
│   │   │   │   ├── PipelineNode.tsx
│   │   │   │   ├── PipelineCanvas.tsx
│   │   │   │   └── ExecutionLog.tsx
│   │   │   ├── hooks/
│   │   │   ├── services/
│   │   │   ├── store/
│   │   │   └── types/
│   │
│   │   ├── agent/                      # (rename from agents → singular)
│   │   │   ├── components/
│   │   │   ├── hooks/
│   │   │   ├── services/
│   │   │   └── types/
│   │
│   │   ├── execution/                  # 🔥 NEW (important)
│   │   │   ├── components/
│   │   │   │   ├── ExecutionStatus.tsx
│   │   │   │   ├── ExecutionTimeline.tsx
│   │   │   │   └── ExecutionLogs.tsx
│   │   │   ├── services/
│   │   │   └── types/
│   │
│   │   ├── report/
│   │   │   ├── components/
│   │   │   │   ├── ReportChart.tsx
│   │   │   │   ├── ReportSummary.tsx
│   │   │   │   └── ReportTabs.tsx
│   │   │   ├── hooks/
│   │   │   ├── services/
│   │   │   └── types/
│   │
│   │   ├── tenant/
│   │   │   ├── components/
│   │   │   ├── services/
│   │   │   └── types/
│
│   ├── components/                     # 🔁 SHARED DESIGN SYSTEM
│   │   ├── ui/
│   │   ├── layout/
│   │   ├── charts/
│   │   └── feedback/                  # 🔥 add (toasts, alerts, loaders)
│
│   ├── hooks/                          # Global hooks only
│   │   ├── useAuth.ts
│   │   ├── useTenant.ts
│   │   └── useDebounce.ts
│
│   ├── lib/                            # Core utilities
│   │   ├── api.ts                      # axios instance
│   │   ├── auth.ts
│   │   ├── queryClient.ts
│   │   ├── utils.ts
│   │   └── logger.ts                  # 🔥 add
│
│   ├── store/                          # GLOBAL store only
│   │   ├── index.ts
│   │   ├── auth.store.ts
│   │   └── tenant.store.ts
│
│   ├── types/                          # Global types
│   │   ├── api.types.ts
│   │   ├── common.types.ts
│   │   └── tenant.types.ts
│
│   ├── constants/
│   │   ├── routes.ts
│   │   ├── config.ts
│   │   └── enums.ts                   # 🔥 add
│
│   ├── config/                         # 🔥 add (cleaner than mixing in lib)
│   │   ├── env.ts
│   │   └── app.config.ts
│
│   └── styles/
│       ├── globals.css
│       └── themes/
│           └── default.css
│
├── .env.local
├── .env.example
├── next.config.ts
├── tailwind.config.ts
├── tsconfig.json
├── eslint.config.mjs
└── package.json
```

---

# 🔥 Key Improvements I Made (Important)

## 1. ✅ Domain Naming Standardized

- `projects` → `project`
- `agents` → `agent`
- `pipelines` → `pipeline`

👉 Matches backend modules → **VERY IMPORTANT for long-term**

---

## 2. ✅ Added `execution` Module (CRITICAL for your product)

Your system needs:

- Execution tracking
- Logs
- Status
- Timeline

👉 This is a **core UX feature**

---

## 3. ✅ `config/` Folder

```bash
config/
  env.ts
  app.config.ts
```

👉 Cleaner + enterprise standard

---

## 4. ✅ BFF Layer Restricted

```bash
app/api/
```

👉 Only for:

- Auth (NextAuth)
- Light aggregation (optional)

❌ NOT for:

- Business logic
- Orchestrator

---

## 5. ✅ Clear Separation

| Folder      | Responsibility    |
| ----------- | ----------------- |
| app/        | Routing only      |
| modules/    | Business features |
| components/ | Reusable UI       |
| lib/        | utilities         |
| config/     | env/config        |
| store/      | global state      |

---

# 🧠 Golden Rules (Follow Strictly)

## ✅ 1. App folder should be THIN

```tsx
// GOOD
page.tsx → imports module component

// BAD
page.tsx → contains full logic
```

---

## ✅ 2. Business logic stays in modules

```ts
modules / pipeline / services / pipeline.service.ts;
```

NOT in:

- components ❌
- pages ❌

---

## ✅ 3. API calls ONLY in services

```ts
modules / project / services / project.service.ts;
```

---

## ✅ 4. Keep UI dumb, logic smart

- Components → display
- Hooks/services → logic
