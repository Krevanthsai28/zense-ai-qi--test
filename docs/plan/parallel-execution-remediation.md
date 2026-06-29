# Parallel-Execution Remediation Plan

**Status:** Draft — 2026-06-11 · Amended 2026-06-19 (added **Part II** — execution lifecycle, SSE resume & background processing, §10)
**Owner:** Lokesh T
**Companion file:** [`docs/parallel_execution_safety_report.xlsx`](../parallel_execution_safety_report.xlsx) (the audit that produced this plan)

> **Scope note.** §1–§9 (**Part I**) make each agent safe to run *concurrently* (internal-state isolation). §10 (**Part II**) covers the orchestration layer above the agents — surviving a dropped SSE connection, running pipeline executions in the background, and notifying the user on completion — plus the auth/token-refresh work already shipped. Read Part II before implementing parallel + background pipeline execution.

---

## 1. Why this plan exists

The ZenseAI.QI platform is deployed on a single Azure VM (`ze-az-qilabs1`, `10.3.9.4`) and is about to be opened up to a wider Zensar audience. An audit of all 15 agents (see companion Excel) found that **9 of them are not safe to run concurrently** — two users hitting the same agent at the same time will collide on shared files, leak API keys across requests, or silently overwrite each other's results.

This document is the engineering plan to fix that. It is sequenced so that you can ship the cheapest, highest-impact wins first.

### Status snapshot

| Verdict | Count | Agents |
|---|---|---|
| SAFE — ship as-is | 5 | `deepspeci`, `casegeni`, `knowledge`, `defect-intelligence`, `pdf-validator` |
| CONDITIONAL — defensive locks (~2d) | 1 | `game-xi` |
| UNSAFE — fix required | 9 | `auto-playpilot`, `other-agents`, `secure-xi`, `accessibility`, `datageni`, `perf-xi`, `ria`, `payments-rail`, `visual-detector` |

**Total effort:** 53 engineer-days (≈ 3 weeks with 4 engineers, ≈ 6 weeks with 2).

---

## 2. Prerequisites — do these first

These are NOT in scope of this plan, but the plan assumes they are done. If they are not, the parallel-safety fixes won't help, because there is no per-user identity to scope state by.

1. **Authentication / session management** must already be merged and enforced — every request must carry a verified `userId` and `tenantId` derived from the JWT. (User's separate workstream.)
2. **`tenant_id` and `user_id` columns** must exist on every domain table the agents read/write (pipeline runs, projects, KB items, baselines, etc.). Many already do — verify before starting Wave 1.
3. **Backend must forward `tenantId` and `userId`** to every agent call. Most agents accept them in their request schema today but the backend doesn't always populate them. Audit `backend/src/modules/agent/implementations/` before Wave 1.

If any of (1)–(3) are not in place, stop and fix them first. Otherwise the rest of this plan is a waste of effort.

---

## 3. Cross-cutting patterns

Three defect patterns repeat across multiple agents. Solving them once and applying the pattern is cheaper than fixing each agent individually.

### Pattern A — "Per-request config stored in a module global"

Affects: `auto-playpilot/llm.js`, `Accessibility/llm.js`, `ria/main.py:_llm_cache`, `perf-xi/api_server.py:_apply_llm_env`.

The shape of the bug:

```js
// llm.js — BAD
let runtimeConfig = null;
function configure(cfg) { runtimeConfig = cfg; }
function generate(prompt) { return call(runtimeConfig.apiKey, prompt); }
```

Two requests racing through `configure() → generate()` will see each other's `runtimeConfig`. Under load, User-A's call can execute with User-B's API key.

**Fix pattern — thread the config through the call stack:**

```js
// llm.js — GOOD
function generate(prompt, cfg) {
  return call(cfg.apiKey, prompt);
}
// callers:
const cfg = buildConfigFromRequest(req);
await llm.generate(prompt, cfg);
```

For Python equivalents, use `contextvars.ContextVar` (async-safe — see `knowledge/embeddings.py` for a working example) instead of module-level vars. Do **not** use `threading.local()` for FastAPI async handlers — context doesn't propagate across `await`.

**Do not** use `os.environ` to pass per-request config to library code (this is `perf-xi`'s mistake). `os.environ` is process-wide; concurrent requests will see each other's keys.

### Pattern B — "Fixed/timestamped output directory"

Affects: `perf-xi` (greenfield output, per-second timestamp), `accessibility` (projectId derived from name + sec-precision timestamp), `other-agents` (Date.now() collision), `visual-detector` (baseline cache).

The shape of the bug:

```python
# perf-xi/api_server.py — BAD
run_dir = OUTPUT_DIR / datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
os.makedirs(run_dir, exist_ok=True)  # two requests in the same second → same dir
```

**Fix pattern — UUID-scoped paths, optionally tenant-prefixed:**

```python
import uuid
run_id = uuid.uuid4().hex
run_dir = OUTPUT_DIR / tenant_id / run_id  # tenant prefix gives ownership; UUID gives uniqueness
run_dir.mkdir(parents=True, exist_ok=True)
```

When the path holds long-lived state (baselines, snapshots), the tenant prefix is mandatory — otherwise tenants can read or overwrite each other's data. When it's ephemeral (per-run output), the UUID alone is enough.

### Pattern C — "Module-level dict mutated without a lock"

Affects: most agents (`_active_tasks`, `_uploads`, `_ephemeral_store`, `_db_config_cache`).

CPython's GIL makes single `dict[key] = val` and `dict.pop(key)` operations atomic, so most of these are safe **in practice today** but are landmines for future refactors. Fix them defensively while you're already in the file.

**Fix pattern — explicit lock around the read-modify-write sequence:**

```python
import asyncio
_uploads: dict[str, dict] = {}
_uploads_lock = asyncio.Lock()  # use threading.Lock for sync handlers, asyncio.Lock for async

async def store_upload(upload_id, payload):
    async with _uploads_lock:
        _uploads[upload_id] = payload
```

For cross-worker visibility (uvicorn `--workers 2` runs separate processes — dicts are NOT shared across them), move the state to Postgres or Redis. Today most agents accept this limitation: a cancel request may land on the wrong worker. If that becomes a problem, the fix is process-shared state, not locks.

---

## 4. Per-agent remediation

Agents are ordered by the implementation wave they belong to (§5). Each block lists the bugs to fix with file:line references, the fix to apply, and the verification step.

### 4.1 visual-detector — P0 — Small (2 days) — Wave 1

This is the agent that prompted the audit. Baseline images today are stored at a tenant-blind path, so a second user accepting a baseline for the same Figma `file_key` overwrites the first user's reference image.

**Bugs and fixes:**

| Bug | File:Line | Fix |
|---|---|---|
| `shared_baseline_dir(file_key, node_id)` lacks `tenant_id` | `agents/visual-detector/backend/.../baseline_service.py:21–62`, `paths.py:12, 44–46` | Add `tenant_id` as first segment: `BASELINES_DIR / tenant_id / file_key / safe_node`. Update all callers. |
| `_fetch_image()` writes the cached image non-atomically | `agents/visual-detector/backend/.../baseline_service.py:77–81` | Write to `dest.with_suffix('.tmp')` then `os.replace()` to final path. Wrap in `filelock.FileLock` keyed on `(tenant_id, file_key, node_id)`. |
| `_snapshot_dir()` also lacks `tenant_id` | `agents/visual-detector/backend/.../baseline_management_service.py:30–36` | Same tenant-prefix change. Migrate existing snapshots: on first read, lazily move `/snapshots/{key}` → `/snapshots/{tenant_id}/{key}` if a `tenant_id` is provided. |
| `_ephemeral_store: dict` mutated without lock | `agents/visual-detector/backend/.../run_repository.py:36` | Wrap `register_ephemeral` / `evict_ephemeral` / `list_ephemeral_ids` in a `threading.Lock`. |
| `/api/analysis/{run_id}` returns analysis cache keyed only by `run_id` | `agents/visual-detector/backend/.../run_service.py:301–307` | Before serving, look up the run in the DB and assert `run.tenant_id == request.tenant_id`. |

**Schema check:** confirm the `runs` table already has `tenant_id` (it does — added in the visual-detector integration migration). If not, add it before touching code.

**Verification:**
1. Two concurrent users (different tenants) compare against the same Figma file/node. Each should see their own baseline; neither should overwrite the other's.
2. After the change, browse `storage/baselines/` and confirm the top-level entries are tenant IDs, not file keys.

---

### 4.2 secure-xi — P1 — Small (2 days) — Wave 1

The agent is architecturally clean (per-request orchestrator, tenant-prefixed report dirs). Three small bugs.

**Bugs and fixes:**

| Bug | File:Line | Fix |
|---|---|---|
| Module-global `_CORRELATION_ID` overwritten across requests | `agents/secure-xi/security_framework/internal_logging.py:17, 21–22` | Replace with `contextvars.ContextVar('correlation_id', default='')`. Set per request; the var auto-propagates across `await`. |
| `run_id` built from timestamp can collide within the same second | `agents/secure-xi/.../orchestrator.py:81–85` | `def _new_run_id(self, tenant_id): return f"RUN_{uuid.uuid4().hex[:16].upper()}"`. |
| `_LOGGING_CONFIGURED` check-then-set not atomic; duplicate handlers under multi-worker startup | `agents/secure-xi/security_framework/internal_logging.py:16, 78–91` | Wrap the configure body in the existing `_LOCK`. |

**Verification:**
- Fire 5 concurrent `/run` requests. Inspect logs — every line should carry the correct `RUN_xxxxxxxx` ID corresponding to its own request. Today they cross-talk.

---

### 4.3 game-xi — P2 — Small (2 days) — Wave 1

Three defensive locks. No data-corruption risk today (GIL holds up under uvicorn `--workers 2`), but cheap to harden.

**Bugs and fixes:**

| Bug | File:Line | Fix |
|---|---|---|
| `KnowledgeBaseClient.get_instance()` double-checked without lock | `agents/game-xi/src/knowledge_client.py:24–36` | Add `_lock = threading.Lock()` class var; wrap the inner branch in `with cls._lock:`. |
| `_rule_engine` lazy init race | `agents/game-xi/backend/routes.py:42–46, 49–53` | Same double-checked-locking pattern. |
| `_active_tasks` dict ops | `agents/game-xi/backend/routes.py:46` | `_active_tasks_lock = threading.Lock()`; wrap insert/get/pop. |

Alternative for `_rule_engine`: eager-init at app startup using FastAPI's `lifespan` so the race never fires. Cleaner; recommended.

**Verification:** static review only; no observable behavior change.

---

### 4.4 payments-rail — P2 — Small (2 days) — Wave 1

Locks + cleanup. Memory-leak fix matters because uploads are kept forever today.

**Bugs and fixes:**

| Bug | File:Line | Fix |
|---|---|---|
| `_uploads: dict` mutated without lock; never expires (memory leak) | `agents/payments-rail/backend/main.py:114` | `_uploads_lock = asyncio.Lock()`. Add background `asyncio.create_task` started in `lifespan` that prunes entries older than 1h. |
| `_active_tasks` cancel race | `agents/payments-rail/backend/main.py:113` | `_active_tasks_lock = asyncio.Lock()`; wrap insert/get/pop. |

**Verification:** upload a file, wait > 1h, GET `/attachments/{upload_id}` returns 404 (not 200).

---

### 4.5 accessibility — P0 — Medium (5 days) — Wave 2

Two issues. The LLM-config leak (Pattern A above) is the same bug as `auto-playpilot/llm.js` — fixing one establishes the template for the other.

**Bugs and fixes:**

| Bug | File:Line | Fix |
|---|---|---|
| `llm.js` `runtimeConfig` and `kbContext` module globals leak across requests | `agents/Accessibility/llm.js:93, 96` | Apply **Pattern A** — refactor `configure()` / `generate()` / `setKBContext()` to accept config as a parameter. Remove module globals. |
| `projectId = generateProjectId(projectName)` based on name + sec-precision timestamp; same name + same second → directory collision | `agents/Accessibility/server.js:53–62, 320–325` | Use `auditId` (UUID) as the directory key instead of derived `projectId`. Keep `projectId` as a display label only. |
| Sync `fs.writeFileSync` in async handlers; `mkdir` race | `agents/Accessibility/server.js:324–325, 442–447` | Use `fs.promises.mkdir(path, { recursive: true })` (idempotent, no race). For atomic report writes, write to `report.json.tmp` then `fs.rename()`. |

**Verification:**
- Concurrent `/api/accessibility/audit` calls with different LLM providers (User-A Google, User-B Azure). Inspect outbound LLM calls in logs/proxy — each request must call the provider it specified.
- Two concurrent audits of "My Site" within the same second produce two distinct `auditId` directories, not one overwriting the other.

---

### 4.6 ria — P0 — Medium (5 days) — Wave 2

`_llm_cache` is the highest-risk bug in the platform — User-A's API key actively bleeds into User-B's request. Token-theft risk if users have different paid LLM accounts.

**Bugs and fixes:**

| Bug | File:Line | Fix |
|---|---|---|
| Module-level `_llm_cache: dict` mutated per request — API key cross-user leak | `agents/ria/main.py:51, 54–68, 462–464, 545–548` | **Delete `_llm_cache` entirely.** Stop calling `update_llm_cache_from_request()`. Pass `req.llm_config` directly as a parameter to every helper (`_lightweight_llm_call`, RAG helpers, etc.). |
| `_kb_projects_cache` + `_kb_projects_ts` unlocked; cache stampede | `agents/ria/rag_pipeline.py:96–119` | Wrap reload in `asyncio.Lock`. Simpler alternative: raise TTL from current value to 1h — stampede window becomes negligible. |
| `_lightweight_llm_call` creates a new httpx client per call (inefficient, not a bug) | `agents/ria/main.py:111–157` | Optional: hoist a singleton `httpx.AsyncClient` lifecycle managed by FastAPI's `lifespan`. |

**Required test (gate for shipping):**
```python
# tests/test_concurrent_llm_config.py
async def test_two_concurrent_chats_use_their_own_llm_config():
    cfg_a = {"provider": "google", "api_key": "KEY_A"}
    cfg_b = {"provider": "azure",  "api_key": "KEY_B"}
    # Run /chat for both, intercept the outbound LLM call,
    # assert each request used its own key/provider.
```

If that test passes, the bug is fixed. If it can't pass (because the LLM is real and slow), mock the LLM SDK and assert on the call args.

---

### 4.7 datageni — P1 — Medium (5 days) — Wave 2

**Bugs and fixes:**

| Bug | File:Line | Fix |
|---|---|---|
| `Faker.seed(seed)` mutates CLASS-level Faker PRNG; concurrent requests cross-contaminate | `agents/datageni/backend/generator.py:230–235`, `main.py:321` | Replace with `f = Faker(); f.seed_instance(seed)` (per-instance seeding). Seed Python's `random.Random(seed)` separately for the locally-held RNG. |
| `_active_tasks` not protected across uvicorn workers | `agents/datageni/backend/main.py:207` | For cross-worker correctness, move cancel registry to Redis. For within-worker safety, add `threading.Lock`. |

**Verification:** generate two datasets with the same seed concurrently; assert their first 100 rows are byte-identical. Without the fix, results vary because Faker's class state has been clobbered by the parallel request.

---

### 4.8 auto-playpilot — P0 — Large (10 days) — Wave 3

Biggest single refactor. Six issues; the LLM-config one is the same defect family as accessibility (do it once, copy to the other).

**Bugs and fixes:**

| Bug | File:Line | Fix |
|---|---|---|
| `llm.js` module globals leak per request | `agents/auto-playpilot/autopilot-ui/src/llm.js:37, 48–61` | Apply **Pattern A** — same refactor as accessibility/llm.js. |
| `/api/save-config` clears global uploads dir mid-generation | `agents/auto-playpilot/autopilot-ui/src/server.js:256–283` | Move per-config uploads under `uploads/{configId}/`. `save-config` only touches its own subtree. |
| Test executor uses shared `projectDir` → playwright-report corruption | `agents/auto-playpilot/autopilot-ui/src/server.js:1884–1886` | Before `spawn`, copy the project tree to `/tmp/auto-playpilot-exec-{uuid}/`, run there, capture outputs back. |
| Config JSON write-read race | `agents/auto-playpilot/autopilot-ui/src/server.js:452–459` | Use `proper-lockfile` or move config storage to the backend DB (preferred — backend already owns project state). |
| DSL files not request-scoped | `agents/auto-playpilot/autopilot-ui/src/server.js:880, 904` | Nest DSL under `dsl/{configId}/`. Verify config ownership before serving. |
| No cap on Playwright `browser.launch()` concurrency | `agents/auto-playpilot/autopilot-ui/src/flow-preview.js:266` | Add a `p-limit`-backed semaphore (max 3–5). Return 429 or queue if over. |

**Verification:** start two parallel `/api/preview/:configId` calls with different `configId`s. Both should complete; neither should see the other's screenshots or traces.

---

### 4.9 perf-xi — P0 — Large (10 days) — Wave 3

Hardest agent to fix because it has *process-wide* state mutations (`os.environ`, `sys.path`, `os.chdir`), not just module-level. These cannot be made safe with locks — they need a structural refactor.

**Bugs and fixes:**

| Bug | File:Line | Fix |
|---|---|---|
| Greenfield run dir uses per-second timestamp | `agents/perf-xi/api_server.py:252–254` | `run_id = uuid.uuid4().hex; run_dir = OUTPUT_DIR / tenant_id / run_id`. |
| `_apply_llm_env()` writes process-wide `os.environ` (API keys leak) | `agents/perf-xi/api_server.py:1295–1319` | **Delete `_apply_llm_env()`.** Refactor `LLMClient` to accept config as constructor arg and never read from `os.environ` at runtime. Thread `llm_config` dict through each layer (1–5). |
| `sys.path.insert()` mutates shared interpreter state | `agents/perf-xi/api_server.py:73–76, 652–655`; `script_automation_engine.py:39–41` | Convert relative imports inside `greenfield_workload/` / `brownfield_workload/` to absolute. Remove all `sys.path.insert()`. |
| `os.chdir()` inside request handlers — process-wide cwd | `agents/perf-xi/api_server.py:190–204, 681–682, 858–859, 1004–1012, 1094–1100, 1129–1132, 1180–1190` | Eliminate every `os.chdir()`. Refactor downstream functions to accept `base_dir` as a parameter and use absolute `pathlib.Path` everywhere. |
| Same `journey_id` reused → `shutil.rmtree` races concurrent writer | `agents/perf-xi/script_automation_engine.py:515–518, 1223–1227` | Server-side: refuse duplicate in-flight `journey_id`s (409). Additionally wrap workspace ops in `filelock.FileLock` per journey. |

**Note:** if eliminating `os.chdir`/`os.environ` proves too risky, the alternative is to run each request in a fresh subprocess with isolated env and cwd (`subprocess.run(..., env=request_env, cwd=request_dir)`). Heavier on the VM, but enforces isolation by OS-level boundary instead of code discipline.

**Verification:**
- Two simultaneous `/greenfield/run` requests with different LLM keys: each must use its own key (check outbound LLM calls).
- Two `/script-automation/generate` requests with different `journey_id`s: each writes to its own workspace; neither blocks the other.

---

### 4.10 other-agents (legacy) — P1 — Large (10 days) — Wave 3

Consider retiring this bundle. Only three endpoints are actually called by the platform (`/api/predictive-intelligence`, `/api/test-case-optimization`, `/api/knowledge-graph`). The rest of `src/app/` is unused legacy UI. The fix-vs-retire decision should happen at the start of Wave 3.

**Option A — Fix in place:**

| Bug | File:Line | Fix |
|---|---|---|
| Fixed output dirs `src/data/Output_*` shared across users | All 3 route.ts files | Per-request workspace under `src/data/requests/{tenant_id}/{uuid}/`. Add TTL cleanup. |
| `Date.now()` millisecond collision | All 3 route.ts files | `crypto.randomUUID()` in filenames. |
| Module-level `GoogleGenerativeAI` singleton | `agents/other-agents/src/infrastructure/llm/gemini.ts:26` | The Google SDK is thread-safe; document this and keep the singleton. Bug only if SDK ever buffers state per-call. |

**Option B — Retire (recommended):** migrate the three endpoints into the core backend or into one of the existing Python agents. The Next.js process exists today only to serve these three endpoints; collapsing them removes 10 engineer-days of cleanup and one fewer process to deploy.

---

## 5. Implementation waves (sequencing)

| Wave | When | Agents | Effort | Gating |
|---|---|---|---|---|
| **Wave 1** | Week 1 | visual-detector, secure-xi, game-xi, payments-rail | 8 eng-days | None — start immediately after prereqs (§2). |
| **Wave 2** | Weeks 2–3 | accessibility, ria, datageni | 15 eng-days | Wave 1 merged. Pattern A established by Accessibility fix. |
| **Wave 3** | Weeks 4–6 | auto-playpilot, perf-xi, other-agents | 30 eng-days | Wave 2 merged. perf-xi may need a subprocess-isolation discussion before starting. |

With 4 engineers in parallel, the calendar collapses to ≈ 3 weeks. With 2 engineers, ≈ 6 weeks.

**Rule of thumb:** an engineer should own one agent end-to-end (code + tests + verification) rather than splitting an agent across people. The fixes are coupled within an agent, decoupled across them.

---

## 6. Testing strategy

### 6.1 Per-agent concurrency test

Every fixed agent gets one new test that simulates two concurrent users. The exact shape varies but the contract is the same:

> Two concurrent requests with different `tenant_id` / `llm_config` / `project_id` must each produce results derived from **their own inputs only** — no state from the other request bleeds in.

Examples:

- **visual-detector**: two tenants compare the same Figma file/node; each gets their own baseline image (verify via byte-comparison).
- **ria**: two `/chat` calls with different API keys; intercept outbound HTTPS and assert each call used its own key.
- **accessibility / auto-playpilot**: same as ria.
- **perf-xi**: two `/greenfield/run` calls; output folders are distinct UUIDs and no environment variables leak between them.
- **datageni**: two generate calls with the same seed; outputs are byte-identical (Faker isolation works).

These tests can live next to each agent under `agents/<name>/tests/test_concurrency.py` (Python) or `__tests__/concurrency.test.js` (Node).

### 6.2 Platform-level smoke test

After all waves merge, a single end-to-end test runs two browser sessions against `app.zenseai-qi.com` simultaneously, executes a full pipeline (DeepSpeci → CaseGeni → Auto-PlayPilot → Defect-Intelligence) for each, and asserts that each session's pipeline run shows only its own data.

### 6.3 Local-only verification before rolling out to prod

For each agent, after fixing locally and before merging:

```bash
# in agents/<name>/
PM2_HOME=/data/pm2 pm2 restart <name>
# run the concurrency test
pytest tests/test_concurrency.py -v   # or npm test
```

For agents that need multi-process testing (anything dealing with `os.environ` / `sys.path` like perf-xi), run with `uvicorn --workers 4` locally and re-run the test — defects masked by `--workers 1` reappear under `--workers 4`.

---

## 7. Rollout

The deploy automation (`deploy.sh` + GitHub Actions on `main`) already restarts only the agents whose code changed. Per-agent rollout is therefore the natural unit.

For each agent fix:

1. Develop on a feature branch off `development`.
2. Land the test from §6.1 first; it should **fail** against current `main`. (If it passes against current `main`, the bug isn't actually there — re-check the analysis.)
3. Apply the fix; test now passes.
4. Open PR → review → merge to `development`.
5. After the wave is fully merged, `git checkout main && git merge development && git push origin main` triggers the deploy workflow.
6. Verify on the VM:
   ```bash
   ssh aztimsadm@10.3.9.4
   PM2_HOME=/data/pm2 pm2 status
   PM2_HOME=/data/pm2 pm2 logs <agent> --lines 100
   ```

If the fix introduces a regression, `pm2 restart <agent>` on the prior commit gives an immediate rollback. The deploy script tracks `.last-deployed-commit` so reverting in git and pushing re-applies the previous state.

---

## 8. Open questions

These need a decision before Wave 3 starts:

1. **perf-xi**: do we refactor in-place (eliminate `os.chdir`/`os.environ`/`sys.path`) or wrap each request in a subprocess? The latter is mechanically simpler but adds process spawn overhead per request.
2. **other-agents**: fix in place (Option A) or migrate the three live endpoints into the core backend and retire the bundle (Option B)?
3. **Cross-worker cancel registry**: today `_active_tasks` lives in each uvicorn worker's memory, so a cancel request can land on the wrong worker. Worth fixing now (move to Redis) or accept the limitation?

Defer these to the start of Wave 3; they don't block Waves 1 and 2.

---

## 9. Reference — what is already safe and why

These 5 agents need no changes. Documented here so you don't accidentally "fix" them and break their existing isolation.

| Agent | Why it's safe |
|---|---|
| `deepspeci` | UUID-scoped `task_id`; **thread-local** LLM config (`model_adapter._thread_local`) cleared in `finally`; per-request state dict; no fixed-path file writes. |
| `casegeni` | `tempfile.mkdtemp(prefix='casegeni_')` per request; nested timestamp dir; fresh `LLMClient` per request; all 11 sub-agents (A0–A10) re-instantiated per call. |
| `knowledge` | All data FK-scoped by `project_id`; embedding config via `contextvars.ContextVar` (async-safe); per-handler `tempfile.mkdtemp`; NullPool async DB sessions. |
| `defect-intelligence` | Per-request UUID + queue + LLMClient + KB client; entire pipeline is in-memory BytesIO — no disk writes during a request. |
| `pdf-validator` | Uploads read into in-memory bytes (no temp file); per-request `httpx.AsyncClient`; per-request async generator; no module-level mutable state. |

The pattern these share: **per-request UUID, per-request clients, no module-mutable state, no fixed-path writes.** That's the target every other agent should converge to.

---

# Part II — Execution lifecycle, SSE resilience & background processing

> **Added 2026-06-19.** Part I (§1–§9) makes each agent safe to run *concurrently*. Part II covers the layer above: how a **pipeline** execution survives a dropped connection, runs in the background, and notifies the user — plus the auth/token-refresh work already shipped to keep long streams alive. **Nothing here is implemented yet except where marked [DONE].** This is the reference to attach when building parallel + background pipeline execution.

## 10. Two execution modes — and why they get different treatment

Every agent can be invoked two ways, with different durability guarantees, so they get different resilience treatment.

| Mode | Stream endpoint | Persistence | On disconnect (target behavior) |
|---|---|---|---|
| **Standalone** (one-off) | `POST /api/agents/:code/stream` (also `/execute`, `/execute-multipart`, `/api/executions`) | **None.** Output lives only in the browser tab. Navigate away or reload → it's gone. | **No resume.** Show **"Something went wrong."** in the UI and offer a **Rerun** button. Deliberately simple. |
| **Pipeline-under-project** | `POST /api/pipeline-runs/:runId/agents/:agentCode/stream` | **Per-agent output persisted** as an `AgentOutput` row under the pipeline run. | **True resume** + background continuation (rest of Part II). |

**Decision (owner: Lokesh T):** true resume and background workers are **pipeline-mode only**. Standalone stays connection-bound. Rationale: standalone runs are ephemeral by design — no DB record, so there is nothing durable to resume *to*; adding resume there is complexity for no payoff. Pipeline runs already persist each edge agent's output, so they're worth making fully recoverable.

> Routing today: standalone streams hit `executionController.streamAgent`; pipeline streams hit `pipelineRunController.streamAgent`. Both are thin wrappers over `relaySSE()` (§10.1) — the difference is that the pipeline path persists an `AgentOutput`, the standalone path does not.

## 10.1 Current SSE architecture — why resume is not free (as of 2026-06-19)

Findings from `backend/src/integrations/ai/upstream-sse.client.ts` and the auth middleware:

- **Pass-through relay.** `relaySSE()` fetches the upstream agent's SSE and forwards raw bytes to the Express response (`:109–132`). It is a pipe, not a store.
- **Client disconnect KILLS the run.** `res.on("close") → controller.abort()` (`:54–58`) aborts the upstream fetch the instant the browser connection drops. There is no detached run still producing events to rejoin.
- **Nothing is buffered for replay.** Only the *final* event is tracked (`finalEventName` / `rawFinalData`, `:128–129`) for persistence as the `AgentOutput`. Every intermediate event is forwarded and discarded.
- **No event IDs.** Upstream events carry no `id:`; `parseEventBlock` reads only `event:` and `data:` (relay `:198–212`; the frontend `agentClient.parseEventBlock` likewise ignores `id:`). SSE resume needs IDs.
- **No `Last-Event-ID` / replay** support anywhere in the backend (grep-confirmed).
- **20-minute upstream timeout** (`DEFAULT_TIMEOUT_MS`, `:6`) — cloud device runs can take 15+ min.
- **Auth is a one-time check at connection time.** `requireAuth` runs as middleware *before* the handler; once `flushHeaders()` fires, the token is never re-checked. **An in-flight stream is therefore immune to access-token expiry** — only the *initial* connection can 401.

**Implication:** with today's architecture a dropped connection ends the run with no way back, in *both* modes. Real resume is an architectural change, not a frontend retry — which is exactly why it's scoped to pipeline mode where a durable substrate can exist.

## 10.2 Auth / token refresh — already shipped [DONE]

Implemented in this workstream (frontend working tree). Documented here so it is **not re-done**, and so its invariants are respected by the parallel-execution work.

- **`frontend/src/lib/apiClient.ts`** — on `401`, `rawRequest()` calls `refreshSession()` once and replays the request (guarded by an internal `allowRefresh` flag so it can't loop). `refreshSession()` is **exported**; a single module-level `refreshInFlight` promise dedupes concurrent refreshes.
- **`frontend/src/lib/agentClient.ts`** — `fetchWithRefresh()` wraps the initial `fetch` of `streamAgent`, `streamUrl`, and `executeAgentMultipart` with the same 401-refresh-retry. It reuses the **same** exported `refreshSession` singleton (not its own copy).
- **Backend** already exposes `POST /api/auth/refresh` (cookie-based, `auth.controller.ts`) which **rotates** the refresh token (`auth.service.ts:123`).
- **`backend/.env.example`** — added `BYPASS_AUTH=false` (documented dev-only escape hatch) and a note that the short `JWT_ACCESS_TTL` (15m) is silently renewed against the 30d refresh token. (Dev `.env` historically used 30d/90d + `BYPASS_AUTH=true`, which is why long-lived local sessions masked the missing refresh on fresh installs.)

**Invariant the parallel work MUST preserve:** the refresh token rotates on every call, so there must be **exactly one in-flight refresh shared across all transports.** When parallel executions land, many concurrent streams may 401 at once — they must all await the single `refreshInFlight` promise. Do **not** add a second refresh path (per-worker, per-stream, etc.); two concurrent refreshes make the second fail with a now-stale token and log the user out.

## 10.3 The unifying insight — decouple the run from the connection

The three asks — **true resume, background workers, completion notifications** — are **one architectural change**: move a pipeline execution off the client's SSE connection into a **server-side worker that writes a durable, ordered event log per execution.** Once that store exists, all three fall out of it:

- **Resume** = client re-subscribes and replays events with `seq > lastSeen`, then tails live.
- **Background** = client need not stay connected at all; the worker runs regardless.
- **Notification** = the worker writes a terminal event; a notification channel the frontend subscribes to surfaces it.

So the build order is: **(1) event store + decoupled worker → (2) resume + notifications as thin consumers of it.** Don't build resume as a special case; build the store, and resume becomes a query against it.

## 10.4 Target design — true SSE resume (pipeline mode only)

1. **Stop aborting upstream on client `close` for pipeline runs.** Let the worker run to completion regardless of the browser connection (also required for background mode). Standalone keeps today's abort-on-close behavior.
2. **Persist every event.** New table (or extend the `AgentOutput` model), e.g. `agent_execution_event(pipeline_run_id, agent_code, seq BIGINT, event_name, data JSONB, created_at)`, with a **monotonic `seq` per execution**. Scope by `tenant_id` / `user_id` per §2.
3. **Emit `id: <seq>`** on each SSE event, and **update both `parseEventBlock`s** (backend relay + frontend `agentClient`) to read `id:` — they currently ignore it.
4. **Reconnect endpoint** honors the standard `Last-Event-ID` header: replay stored events with `seq > Last-Event-ID`, then attach to the live tail (or, if the run already finished, replay to completion from the store).
5. **Frontend**: on a stream drop that is *not* a clean end, reconnect with exponential backoff, sending `Last-Event-ID = lastSeq`. Dedup defensively by `seq`. Cap retries; after N failures show an error + Rerun.
6. **Standalone**: unchanged — surface "Something went wrong." + Rerun (§10).

## 10.5 Target design — background workers + notifications

- **Trigger**: `POST` enqueues a job and returns `202` with a `jobId` immediately; the run executes in a worker.
- **Parallel**: multiple pipeline-agent executions run concurrently — but only **after** the agents involved are parallel-safe (§4). Apply per-agent concurrency caps (e.g. the Playwright limits in §4.1 / §4.8).
- **Navigate away**: the frontend holds no connection; progress is read from the event store on demand.
- **Notification on completion**: the worker writes a terminal event; the frontend learns of it via a notification channel (dedicated SSE channel, WebSocket, or polling — see §10.7). Show a toast/badge.
- **Click notification / open pipeline page**: load the persisted `AgentOutput` + replay the event log → render the real output (same replay path as resume).

## 10.6 Ordering & dependencies (critical)

- **Agent parallel-safety first.** Enabling parallel/background execution **before** the §4 fixes ships the exact corruption/key-leak bugs Part I exists to fix. Gate background/parallel orchestration behind the safety waves for every agent that can appear in a pipeline (minimum: the DeepSpeci → CaseGeni → Auto-PlayPilot → Defect-Intelligence chain).
- **Auth/tenant prereqs (§2) are mandatory.** A background worker has no live browser cookie, so it **cannot** rely on the refresh-token cycle of §10.2. The worker must carry `tenantId` / `userId` from the **persisted job record** and inject upstream creds server-side (already the model). Upside: a server-side worker is **not bound to browser token expiry at all** — so §10.2's refresh matters for foreground/interactive streams, not background runs.

## 10.7 Open questions (extends §8)

4. **Event store**: new `agent_execution_event` table vs extend `AgentOutput` with an events column? Retention / cleanup policy (logs can be large for chatty agents)?
5. **Queue / worker tech**: Redis + BullMQ vs Postgres-backed queue (`LISTEN/NOTIFY`) vs in-process task pool. Single VM today (§1); §8.3 already flags possibly needing Redis for the cross-worker cancel registry — one Redis could serve both.
6. **Notification transport**: dedicated SSE channel vs WebSocket vs short-poll.
7. **Abandonment window**: how long is a disconnected pipeline run resumable before it's considered abandoned / garbage-collected?
