# Backend Migration — Status & Punch List

**Last updated:** 2026-05-08
**Branch:** `migrate/common-backend`

This file captures the state of the migration from the frontend-only ZensaAI.QI app
to a Node/Express/TypeScript/Prisma/Postgres backend. It is meant as a working
reference, not a polished design doc — items move between sections as the work
progresses.

---

## 🟢 Done

1. **Backend skeleton** — Node 22, Express 5, TS strict + `exactOptionalPropertyTypes` + `noUncheckedIndexedAccess`, ESM, tsx for dev.
2. **Prisma schema + migrations** — snake_case columns via `@map`; PostgreSQL; custom output to `src/generated/prisma`.
3. **Auth** — bcryptjs + JWT; tenant-scoped users; `requireAuth` middleware; refresh tokens persisted in DB.
4. **Sectors** — 4 fixed (`bfsi`, `mcs`, `hls`, `tmt`); per-tenant enablement; resolved via `assertEnabledForTenant`.
5. **Projects + Pipelines + PipelineRuns** — full CRUD; UUIDs end-to-end; frontend caches mirror DB.
6. **Agent execution surface** — `executeAgent` (JSON), `streamAgent` (SSE), `executeAgentMultipart` (multer + native FormData re-encode); `altPaths` whitelist for multi-route agents.
7. **Pipeline-run UUID flow** — `PipelineDetailPage` stashes the backend UUID in `sessionStorage.pipelineContext.pipelineRunId`.
8. **SSE persistence** — last `data:` event tracked, persisted as `AgentOutput` on natural stream end; client disconnects don't persist.
9. **Tenant-scoped LLM integration** — encrypted at rest (AES-256-GCM, `v1:iv:tag:ct`); decrypted just-in-time; never returned in API; first config auto-marked default.
10. **Generic `POST /api/llm/complete`** — provider clients for OpenAI, Google, Anthropic.
11. **Knowledge Base proxy** — typed endpoints + generic JSON forwarder (`/api/kb/proxy/*`) + multipart upload forwarder (`/api/kb/upload-proxy/*`); embedding integration injected server-side.
12. **Frontend agent client** — `executeAgent`, `streamAgent`, `executeAgentMultipart`, `getCurrentPipelineRunId`; `apiClient.ts` injects auth header.

### Cutover items completed (this pass)

13. **RIA migration** — backend `/api/ria/chat` + `/api/ria/chat/stream` proxies inject the tenant LLM config server-side. Frontend `streamRiaChat` calls the backend; `RiaLLMPayload` and `buildRiaLLMPayload` removed; raw keys no longer cross the browser for RIA.
14. **Knowledge module migration** — frontend `knowledge/api.ts`, `KnowledgeContextPanel.tsx`, `KBHealthAnalytics.tsx`, `analytics.service.ts` all route through `/api/kb/proxy/*`. Embedding integration injected on the backend for `search/retrieve/ingest/upload`. Direct calls to KB port 8009 removed from these surfaces.
15. **Provider validation / discovery to backend** — new `llm-validation.service.ts` exposes `/api/integrations/llm/validate`, `/azure/discover-models`, `/azure/validate-deployments`, `/google/list-models`. Frontend `validateLLMProvider` uses stored credentials; the discovery endpoints accept transit credentials (pre-save UX) but never persist them.
16. **`zenseai_llm_api_keys` localStorage drop** — `saveLLMApiKey` writes only to the Node backend; `update*Model` helpers push to the backend; `loadLLMConfigsFromDB`/`syncLLMConfigsToDB` deleted; `LLMApiKeyEntry` and the storage-key constant removed; `getLLMModel`/`getLLMExtraConfig`/`hasLLMConfigured` derive from the masked-display cache (`zenseai_llm_integrations`).
17. **Deprecated helpers + proxy-upload deleted** — `getLLMApiKey`, `getDefaultLLMConfig`, `getEvaluationLLMConfig`, `getLLMConfigForProvider`, `KB_API_URL` removed from `integration.service.ts`. `ConfiguredProvider.apiKey` field dropped. `lib/proxy-upload.ts` and `app/api/proxy-upload/route.ts` deleted along with the file-path-mode UI in `ConnectorManager.tsx` (regular file uploads still work). Blueprint wizard's `polishWithLLM` no longer ships keys (BFF must resolve server-side now).

### Resolved in this pass

- **`prompt-hub/page.tsx`** — all KB direct calls now route through `/api/kb/proxy/*`. The playground's LLM call already used `/api/llm/complete`. ✅
- **`defect-intelligence.service.ts:submitKBFeedback`** — single `${KB_URL}/api/feedback/` call swapped to `/api/kb/proxy/feedback/`. ✅

---

## 🟡 Functional gaps (still affect real-world use)

### Open follow-ups

1. **More LLM providers** — backend completion currently supports OpenAI / Google / Anthropic. Frontend integrations module exposes 7 providers (+ Azure Foundry, Mistral, Cohere, Meta Llama). Add when needed.
2. **Dependency validation** — pipeline-run start should enforce `casegeni → deepspeci`, `auto-playpilot → casegeni`, `defect-intelligence → auto-playpilot`. Frontend currently does this; backend should too.
3. **Blueprint polish** — `BlueprintWizard.tsx` still calls a local Next.js BFF (`/api/blueprint/generate`) for the polish step. The BFF used to receive `llmApiKey` from the browser; we stopped passing it. The BFF needs to resolve credentials server-side via the backend instead, or the polish feature is effectively disabled.
4. **`fetchGeminiModels` auto-fetch on page load** — removed because raw keys aren't in the browser. Backend's `listGoogleModels` could fall back to the stored config (like `validate` does) to restore the UX.

---

## 🟠 Scaling / operational gaps (deferred per "no production hardening")

- Job queue (Bull + Redis) for long-running agent calls.
- SSE variant of `/api/llm/complete` for chat-style UIs.
- Worker process for queue consumers.
- Object storage (S3 or compatible) for agent outputs and uploads.
- MCP integration for Auto-PlayPilot (port 4001) — backend currently doesn't reach it.

---

## 🔴 Production hardening (deferred per user instruction)

- Rate limiting (express-rate-limit or upstream).
- Structured logging (pino + request IDs).
- RBAC enforcement on routes.
- Refresh-token expiry cron / cleanup.
- CORS allowlist tightening.
- Health probes (`/livez`, `/readyz`) with DB ping.

---

## 📋 Known design deferrals

- **Tests** — no backend test suite yet. Manual smoke testing only.
- **Sector visibility for non-admins** — currently any authed user sees all sectors enabled for the tenant; refine if RBAC lands.
