/**
 * Agent execution via the Node/Express backend.
 *
 * The backend routes the call to the right upstream Python/Node agent,
 * injects the tenant's LLM credentials server-side, and persists the result
 * as an `AgentOutput` (when run-scoped) or `Execution` (when one-off).
 *
 * - `executeAgent(...)` — synchronous HTTP. Returns the final output.
 * - `streamAgent(...)`  — SSE pass-through. Forwards every upstream event to
 *   the caller via `onEvent`, then resolves with the final event's data.
 *
 * The frontend never sees raw LLM API keys. They live encrypted in the backend
 * and are decrypted just-in-time for each upstream call.
 */

import { apiPost, apiClient, ApiRequestError, refreshSession } from "./apiClient";

/**
 * Issue a `fetch`, and if the access token has expired (HTTP 401) silently
 * refresh once and retry. The streaming + multipart endpoints below build their
 * own `fetch` instead of going through apiClient's `rawRequest`, so they need
 * this to get the same refresh-and-retry behavior.
 *
 * Scope: this guards the INITIAL connection only. Once an SSE response is
 * flowing, the backend has already authenticated the request and never
 * re-checks the token (auth is one-time middleware, validated before the stream
 * starts), so an in-progress stream is NOT interrupted by token expiry — only a
 * brand-new connection attempt can 401. Reuses `init`; its `body` (a JSON string
 * or FormData) is safely re-sendable on the retry.
 *
 * Exported so call sites that legitimately need a bespoke `fetch` — multipart
 * + SSE (pdf-validator), or a custom SSE chunk format (RIA chat) — still get
 * the same refresh-and-retry as the standard `apiClient`/`agentClient` paths.
 */
export async function fetchWithRefresh(url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status !== 401) return response;
  const renewed = await refreshSession();
  if (!renewed) return response;
  return fetch(url, init);
}

// ─── Generic agent passthrough ───────────────────────────────────────────────

export interface AgentProxyOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Extra headers (merged on top of the auto-attached pipeline-scope headers). */
  headers?: Record<string, string>;
}

/**
 * Call a simple agent endpoint (CRUD / config / health / kb / jira) THROUGH the
 * backend's generic passthrough proxy at `/api/agents/:code/proxy/<subPath>`.
 *
 * The frontend must never hit an agent (:800x) directly — going through the
 * backend means the call carries the auth cookie and gets refresh-on-401 like
 * every other `apiClient` call, and the backend SSRF-guards the upstream URL.
 *
 * For multipart uploads, binary downloads, or SSE streams use the dedicated
 * helpers/endpoints instead — this passthrough is JSON/text only.
 *
 * @param agentCode registry code, e.g. "perf-xi", "deepspeci"
 * @param subPath   agent sub-path WITHOUT a leading slash, e.g. "kb/projects"
 */
export async function agentProxy<T = unknown>(
  agentCode: string,
  subPath: string,
  opts: AgentProxyOptions = {},
): Promise<T> {
  const clean = subPath.replace(/^\/+/, "");
  // Auto-attach pipeline-scope headers (empty when there's no active run) so
  // scoped agents (e.g. auto-playpilot) partition artifacts correctly.
  const headers = { ...getScopeHeaders(), ...opts.headers };
  return apiClient.request<T>(`/agents/${agentCode}/proxy/${clean}`, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    ...(opts.body !== undefined && { body: opts.body }),
    ...(opts.query && { query: opts.query }),
    ...(Object.keys(headers).length > 0 && { headers }),
  });
}

/**
 * Build an absolute URL to the backend agent passthrough, for cases the browser
 * loads directly (`<img>`/`<a download>`/`<iframe>`) or via EventSource — i.e.
 * where going through `apiClient` isn't possible. Still hits the backend
 * (cookie-authenticated, SSRF-guarded), never the agent (:800x).
 *
 * @param opts.stream when true, targets the SSE passthrough (`proxy-sse`) for EventSource.
 */
export function agentProxyUrl(
  agentCode: string,
  subPath: string,
  opts: {
    query?: Record<string, string | number | boolean | undefined | null>;
    stream?: boolean;
  } = {},
): string {
  const clean = subPath.replace(/^\/+/, "");
  const base = apiClient.baseUrl().replace(/\/$/, "");
  const segment = opts.stream ? "proxy-sse" : "proxy";
  let url = `${base}/agents/${agentCode}/${segment}/${clean}`;
  if (opts.query) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query)) {
      if (v === undefined || v === null) continue;
      params.append(k, String(v));
    }
    const qs = params.toString();
    if (qs) url += `?${qs}`;
  }
  return url;
}

/**
 * Forward a multipart payload (file uploads) to a non-credentialed agent
 * endpoint through the backend's multipart passthrough. Unlike
 * `executeAgentMultipart` this does NOT inject LLM creds or persist output —
 * it's for plain uploads (framework folders, attachments). Refresh-aware.
 */
export async function agentProxyMultipart<T = unknown>(
  agentCode: string,
  subPath: string,
  formData: FormData,
): Promise<T> {
  const clean = subPath.replace(/^\/+/, "");
  const url = `${apiClient.baseUrl().replace(/\/$/, "")}/agents/${agentCode}/proxy-multipart/${clean}`;
  const headers: Record<string, string> = { accept: "application/json", ...getScopeHeaders() };
  const resp = await fetchWithRefresh(url, {
    method: "POST",
    headers, // do NOT set content-type — fetch sets the multipart boundary
    body: formData,
    credentials: "include",
  });
  const text = await resp.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }
  if (!resp.ok) {
    throw new ApiRequestError(
      (parsed as { message?: string })?.message ?? `Multipart proxy failed (${resp.status})`,
      resp.status,
      parsed,
    );
  }
  return parsed as T;
}

export interface AgentSseHandle {
  /** Abort the stream and stop reading. Safe to call multiple times. */
  close: () => void;
}

/**
 * Subscribe to an agent SSE endpoint THROUGH the backend's streaming
 * passthrough (`/api/agents/:code/proxy-sse/...`), using a `fetch`-based reader
 * instead of `EventSource`.
 *
 * Why not EventSource: it's GET-only, can't carry auth/refresh logic, and on a
 * 401 it silently reconnects with the same stale cookie — so an expired access
 * token kills the stream with no recovery. This helper routes the initial
 * connection through `fetchWithRefresh`, so a 401 triggers one silent token
 * refresh and a reconnect, exactly like every other authenticated call.
 *
 * `onEvent` receives each event's parsed `data:` payload (JSON when parseable,
 * else the raw string). Returns a handle whose `close()` aborts the stream.
 */
export function streamAgentSse(
  agentCode: string,
  subPath: string,
  opts: {
    query?: Record<string, string | number | boolean | undefined | null>;
    onEvent: (data: unknown) => void;
    onError?: (err: unknown) => void;
  },
): AgentSseHandle {
  const url = agentProxyUrl(agentCode, subPath, { query: opts.query, stream: true });
  const controller = new AbortController();

  (async () => {
    let response: Response;
    try {
      response = await fetchWithRefresh(url, {
        method: "GET",
        headers: { accept: "text/event-stream", ...getScopeHeaders() },
        credentials: "include",
        signal: controller.signal,
      });
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") opts.onError?.(err);
      return;
    }

    if (!response.ok || !response.body) {
      opts.onError?.(
        new ApiRequestError(`SSE connect failed (${response.status})`, response.status, null),
      );
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";
        for (const block of blocks) {
          const dataLines: string[] = [];
          for (const line of block.split("\n")) {
            if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
          }
          if (dataLines.length === 0) continue;
          opts.onEvent(tryJSON(dataLines.join("\n")));
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") opts.onError?.(err);
    }
  })();

  return {
    close: () => {
      try {
        controller.abort();
      } catch {
        /* noop */
      }
    },
  };
}

export interface ExecuteAgentArgs {
  agentCode: string;
  input: unknown;
  /** When set, persists output under this pipeline run. Required for streaming. */
  runId?: string;
  /**
   * Optional alt-path key — selects from the agent's `altPaths` registry on
   * the backend (e.g. perf-xi: greenfield/brownfield/script-logic/script-generate).
   */
  subPath?: string;
  /** Forwarded as `x-correlation-id` upstream for log correlation. */
  correlationId?: string;
}

export interface AgentExecutionResult<T = unknown> {
  /** The upstream agent's response payload. */
  data: T;
  durationMs: number | null;
  /** Run-scoped: AgentOutput row id. One-off: Execution row id. */
  recordId: string;
}

interface RunScopedExecuteResponse {
  id: string;
  data: unknown;
  durationMs: number;
}

interface OneOffExecuteResponse {
  executionId: string;
  data: unknown;
  durationMs: number | null;
}

/**
 * Execute an agent via the backend. If `runId` is provided, the result is
 * persisted as an AgentOutput under that pipeline run (with full activity
 * logging). Otherwise the call uses `/api/executions` for one-off invocations.
 */
export async function executeAgent<T = unknown>(
  args: ExecuteAgentArgs,
): Promise<AgentExecutionResult<T>> {
  const qs = args.subPath ? `?subPath=${encodeURIComponent(args.subPath)}` : "";
  if (args.runId) {
    const out = await apiPost<RunScopedExecuteResponse>(
      `/pipeline-runs/${args.runId}/agents/${args.agentCode}/execute${qs}`,
      { input: args.input },
    );
    return {
      data: out.data as T,
      durationMs: out.durationMs,
      recordId: out.id,
    };
  }

  const out = await apiPost<OneOffExecuteResponse>(
    `/agents/${args.agentCode}/execute${qs}`,
    { input: args.input },
  );
  return {
    data: out.data as T,
    durationMs: out.durationMs,
    recordId: out.executionId,
  };
}

// ─── Multipart execute ─────────────────────────────────────────────────────

export interface ExecuteMultipartAgentArgs {
  agentCode: string;
  /** Caller-built FormData. Files + text fields. LLM creds are injected server-side. */
  formData: FormData;
  /** When set, persists output under this pipeline run. When omitted, uses one-off multipart. */
  runId?: string;
  subPath?: string;
  correlationId?: string;
}

/**
 * Execute an agent with a multipart payload (file uploads + form fields).
 * The backend parses the multipart, injects LLM credentials as form fields,
 * then forwards to the upstream agent. Returns the upstream response.
 *
 * When `runId` is provided, output is persisted as an AgentOutput.
 * When omitted, uses the one-off `/api/agents/:code/execute-multipart` endpoint.
 */
export async function executeAgentMultipart<T = unknown>(
  args: ExecuteMultipartAgentArgs,
): Promise<AgentExecutionResult<T>> {
  const baseUrl = apiClient.baseUrl();
  const qs = args.subPath ? `?subPath=${encodeURIComponent(args.subPath)}` : "";
  const url = args.runId
    ? `${baseUrl}/pipeline-runs/${args.runId}/agents/${args.agentCode}/execute-multipart${qs}`
    : `${baseUrl}/agents/${args.agentCode}/execute-multipart${qs}`;

  const headers: Record<string, string> = { accept: "application/json" };
  if (args.correlationId) headers["x-correlation-id"] = args.correlationId;

  const init: RequestInit = {
    method: "POST",
    headers, // do NOT set content-type — fetch sets the multipart boundary
    body: args.formData,
    credentials: "include",
  };
  const response = await fetchWithRefresh(url, init);

  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }
  if (!response.ok) {
    throw new ApiRequestError(
      (parsed as { message?: string })?.message ?? `Multipart execute failed (${response.status})`,
      response.status,
      parsed,
    );
  }

  const env = parsed as {
    success: boolean;
    data?: { id?: string; data: unknown; durationMs?: number };
  };
  const out = env.data;
  if (!env.success || !out) {
    throw new ApiRequestError("Multipart execute returned no output", response.status, parsed);
  }
  return {
    data: out.data as T,
    durationMs: out.durationMs ?? null,
    recordId: out.id ?? "",
  };
}

// ─── Streaming (SSE) ────────────────────────────────────────────────────────

export interface StreamEvent {
  /** SSE `event:` field, or null when the event has no name. */
  name: string | null;
  /** Parsed JSON payload, or the raw string when not JSON. */
  data: unknown;
  /** Original event raw text (for debug/passthrough). */
  raw: string;
}

export interface StreamAgentArgs {
  agentCode: string;
  input: unknown;
  /** When set, persists output under this pipeline run. When omitted, uses one-off streaming. */
  runId?: string;
  /**
   * Optional alt-path key — selects from the agent's `altPaths` registry on
   * the backend (e.g. payments-rail:chat → /chat/stream). Only honored by the
   * one-off streaming endpoint.
   */
  subPath?: string;
  /** Called for every SSE event the upstream emits, in order. */
  onEvent?: (event: StreamEvent) => void;
  /** Optional abort signal — closing it aborts the upstream call. */
  signal?: AbortSignal;
  correlationId?: string;
}

/**
 * Stream an agent's SSE output through the backend. Resolves with the
 * final `data` event's payload once the upstream stream ends cleanly.
 * Throws on upstream error or aborted client.
 *
 * When `runId` is provided, output is persisted as an AgentOutput.
 * When omitted, uses the one-off `/api/agents/:code/stream` endpoint
 * (no persistence — for individual agent execution).
 */
export async function streamAgent<T = unknown>(args: StreamAgentArgs): Promise<T | null> {
  const baseUrl = apiClient.baseUrl();
  const qs = args.subPath ? `?subPath=${encodeURIComponent(args.subPath)}` : "";
  const url = args.runId
    ? `${baseUrl}/pipeline-runs/${args.runId}/agents/${args.agentCode}/stream${qs}`
    : `${baseUrl}/agents/${args.agentCode}/stream${qs}`;
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "text/event-stream",
  };

  if (args.correlationId) headers["x-correlation-id"] = args.correlationId;

  // Generate a progress key the backend will use to store intermediate
  // progress events. The frontend polls this key for real-time updates when
  // corporate proxies buffer the SSE connection.
  const progressKey = args.runId
    ? `${args.runId}-${args.agentCode}`
    : crypto.randomUUID();
  // For one-off streams (no runId), pass the key via header so the backend
  // can correlate without a pipeline-run context.
  if (!args.runId) {
    headers["x-progress-key"] = progressKey;
  }

  const init: RequestInit = {
    method: "POST",
    headers,
    body: JSON.stringify({ input: args.input }),
    credentials: "include",
  };
  if (args.signal) init.signal = args.signal;

  // Start progress polling — the backend stores progress events server-side
  // and this interval fetches them, allowing the UI to show real-time progress
  // even when the SSE connection itself is fully buffered by a proxy.
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  const progressUrl = `${baseUrl}/agents/${args.agentCode}/progress/${progressKey}`;
  const authHeaders: Record<string, string> = {
    accept: "application/json",
    "cache-control": "no-cache",
    pragma: "no-cache",
  };

  pollTimer = setInterval(async () => {
    try {
      const resp = await fetch(progressUrl, {
        headers: authHeaders,
        credentials: "include",
        cache: "no-store",
      });
      if (!resp.ok) return;
      const body = (await resp.json()) as { stage: string; percent: number };
      if (body.percent >= 0 && args.onEvent) {
        args.onEvent({
          name: "progress",
          data: { event: "progress", stage: body.stage, percent: body.percent },
          raw: `event: progress\ndata: ${JSON.stringify(body)}`,
        });
      }
    } catch {
      // Poll failures are non-fatal — the SSE stream is the source of truth.
    }
  }, 1500);

  let response: Response;
  try {
    response = await fetchWithRefresh(url, init);
  } catch (err) {
    if (pollTimer) clearInterval(pollTimer);
    throw err;
  }
  if (!response.ok || !response.body) {
    if (pollTimer) clearInterval(pollTimer);
    const text = await response.text().catch(() => "");
    throw new ApiRequestError(
      `Stream failed (${response.status}): ${text.slice(0, 200)}`,
      response.status,
      text,
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let lastEvent: StreamEvent | null = null;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const raw = decoder.decode(value, { stream: true });
      buffer += raw;
      const events = buffer.split("\n\n");
      buffer = events.pop() ?? "";
      for (const block of events) {
        const ev = parseEventBlock(block);
        if (ev.data === null && ev.name === null) continue;
        const parsed: StreamEvent = {
          name: ev.name,
          data: tryJSON(ev.data),
          raw: block,
        };
        lastEvent = parsed;
        args.onEvent?.(parsed);

        // Yield to the browser event loop between SSE events so React can
        // re-render the UI (progress bar, stage indicators) before processing
        // the next event. Without this, when all events arrive in a single
        // network burst (common behind corporate proxies or load-balancers),
        // React batches every state update into one render and the user sees
        // the progress jump from 0% straight to the final result.
        await new Promise<void>((r) => setTimeout(r, 0));
      }
    }
  } finally {
    // Stop progress polling once the SSE stream finishes (success or error).
    if (pollTimer) clearInterval(pollTimer);
  }

  if (!lastEvent) return null;
  return lastEvent.data as T;
}

function parseEventBlock(block: string): { name: string | null; data: string | null } {
  let name: string | null = null;
  const dataLines: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) {
      name = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trim());
    }
  }
  return {
    name,
    data: dataLines.length > 0 ? dataLines.join("\n") : null,
  };
}

function tryJSON(s: string | null): unknown {
  if (s === null) return null;
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

// ─── Pipeline-context helper ────────────────────────────────────────────────

interface StoredPipelineContext {
  pipelineRunId?: string | null;
  pipelineId?: string;
  projectId?: string;
}

/**
 * Read the active pipeline run id from sessionStorage. Frontend workspaces
 * stash this via `sessionStorage.setItem("pipelineContext", ...)` before
 * navigating into an agent page.
 */
export function getCurrentPipelineRunId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem("pipelineContext");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPipelineContext;
    return parsed.pipelineRunId ?? null;
  } catch {
    return null;
  }
}

/**
 * Read the active project id from sessionStorage. Used together with the
 * pipeline-run id to scope per-pipeline artifacts on agent backends so a
 * standalone agent run never collides with the same agent's pipeline run.
 */
export function getCurrentProjectId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem("pipelineContext");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPipelineContext;
    return parsed.projectId ?? null;
  } catch {
    return null;
  }
}

/**
 * Build the standard scope headers (`x-project-id`, `x-pipeline-run-id`)
 * agent backends use to partition artifacts. Returns an empty object when
 * no pipeline context is present — agents should treat the absence of these
 * headers as the "standalone" scope.
 */
export function getScopeHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const projectId = getCurrentProjectId();
  const runId = getCurrentPipelineRunId();
  if (projectId) headers["x-project-id"] = projectId;
  if (runId) headers["x-pipeline-run-id"] = runId;
  return headers;
}
