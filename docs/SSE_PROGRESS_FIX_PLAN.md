# SSE Progress Streaming Fix — Plan

## Problem

SSE (Server-Sent Events) progress updates don't reach the browser in real-time when the app is deployed on the Azure VM. The progress bar stays at 0% and then jumps to showing the final result.

**Works locally, broken on VM.**

## Root Cause (Confirmed)

The corporate network between the user's browser and the Azure VM **buffers the entire HTTP response** before delivering it. This is typical of corporate HTTP proxies / firewalls doing content inspection (store-and-forward).

### Evidence

| Layer | Status |
|-------|--------|
| Nginx `proxy_buffering off` | Correct |
| No gzip compression | Correct |
| Backend `relaySSE()` sends events in real-time | Confirmed via chunk timing logs |
| Agent (FastAPI) emits progress events correctly | Confirmed |
| Browser receives ALL events in a single burst | **Confirmed via console logs** |

**Console log proof** — chunk#1 (12,594 bytes) contained all 14 progress events at once:
```
[SSE] chunk#1 len=12594  ← all progress events bundled
[SSE] event#1: started
[SSE] event#2: progress   (0%)
[SSE] event#3: progress   (10%)
...
[SSE] event#14: progress  (100%)
[SSE] event#15: complete   ← result data
```

The backend sent these events over ~30 seconds. The browser received them all at once.

## Fix: Server-Side Progress Store + HTTP Polling

Since the SSE stream is buffered by the network and arrives as a single burst, we add a parallel **polling mechanism** that uses normal HTTP request-response cycles (which the proxy delivers immediately since they're complete responses).

### Architecture

```
                          ┌─────────────────────────────┐
                          │      Express Backend         │
                          │                              │
  Browser ──SSE POST──────►  relaySSE() ──fetch──► Agent │
     │                    │    │                         │
     │                    │    ├─► stores progress       │
     │                    │    │   in-memory Map         │
     │                    │    │                         │
     └──GET /progress─────►    └─► returns from Map     │
         (every 1.5s)     │                              │
                          └─────────────────────────────┘
```

### Changes Required

#### 1. Backend: Progress store (`backend/src/integrations/ai/upstream-sse.client.ts`)

- Add module-level `Map<string, {stage: string, percent: number, updatedAt: number}>` called `activeStreamProgress`
- Export `getStreamProgress(key)` and `clearStreamProgress(key)` functions
- Add optional `progressKey?: string` to `SSERelayArgs`
- In the relay loop, when parsing events: if the data contains `"event": "progress"`, store `{stage, percent, updatedAt}` in the map keyed by `progressKey`
- Clean up the map entry when the stream ends (success, error, and abort paths)

#### 2. Backend: Polling endpoint (`backend/src/modules/agent/agent.routes.ts`)

- Add `GET /api/agents/:agentCode/progress/:progressKey`
- Simple map lookup — returns `{stage, percent}` or `{stage: "", percent: -1}` if not found
- No auth required for this endpoint (or use same auth as other routes)

#### 3. Backend: Pass progressKey from step-runner (`backend/src/orchestrator/step-runner.ts`)

- In `streamStep()`, generate `progressKey = runId + "-" + agentCode`
- Pass it to `relaySSE()` in the args

#### 4. Backend: Support one-off streams (`backend/src/modules/execution/execution.controller.ts`)

- In the one-off `streamAgent` handler, read `x-progress-key` header from the request
- Pass it to `relaySSE()` when present

#### 5. Frontend: Poll for progress (`frontend/src/lib/agentClient.ts`)

- In `streamAgent()`, before starting the fetch:
  - Generate `progressKey`: `runId-agentCode` (pipeline) or `crypto.randomUUID()` (one-off)
  - For one-off streams, send key as `x-progress-key` request header
  - Start `setInterval(1500ms)` polling `GET /api/agents/:agentCode/progress/:progressKey`
  - When poll returns `percent >= 0`, call `args.onEvent()` with a synthetic progress event
  - Stop polling in a `finally` block when the SSE fetch completes

### Files to Modify

| File | Change |
|------|--------|
| `backend/src/integrations/ai/upstream-sse.client.ts` | Add progress map + store logic |
| `backend/src/modules/agent/agent.routes.ts` | Add GET progress endpoint |
| `backend/src/orchestrator/step-runner.ts` | Generate & pass progressKey |
| `backend/src/modules/execution/execution.controller.ts` | Read x-progress-key header |
| `frontend/src/lib/agentClient.ts` | Add polling alongside SSE |

### What NOT to Change

- Agent Python code (progress emission is correct)
- Nginx configuration (already optimal)
- ProgressDisplay component (works correctly when events arrive)
- `use-deepspeci.ts` hook (state management is correct)

## Alternative Approaches Considered

| Approach | Why Not |
|----------|---------|
| HTTPS (TLS) | Would bypass proxy inspection but requires certificate setup on Azure VM |
| WebSockets | Different protocol, proxies usually don't buffer — but requires rewriting SSE to WS across all agents |
| Larger SSE padding | Tried 2KB padding — didn't help; proxy uses store-and-forward, not buffer-size-based |
| `setTimeout(0)` yield in reader loop | Tried — all events still arrive simultaneously; React can't render in between |
| `requestAnimationFrame` yield | Same issue — no data to render until the entire burst arrives |

## Cleanup After Fix

Remove these debug additions (added during investigation):
- Console.log lines in `agentClient.ts` (the `[SSE]` prefixed logs)
- Console.log in `use-deepspeci.ts` hook
- Timing logs in `upstream-sse.client.ts` and `step-runner.ts`
- The 2KB SSE padding comment in `upstream-sse.client.ts`
