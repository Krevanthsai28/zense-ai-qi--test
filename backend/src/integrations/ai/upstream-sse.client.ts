import type { Response as ExpressResponse } from "express";
// Use undici's own fetch (not Node's global fetch) so the Agent dispatcher
// below shares the same module instance — mixing Node's bundled undici with
// the npm `undici` package throws "InvalidArgumentError: invalid onRequestStart method".
import { Agent, fetch } from "undici";
import { resolveBaseUrl } from "./upstream-http.client.js";
import { assertAllowedUpstreamUrl } from "./ssrf-guard.js";
import { logger } from "../../core/logger/index.js";
import { AppError } from "../../core/errors/index.js";

const DEFAULT_TIMEOUT_MS = 20 * 60 * 1000; // 20 min — cloud device runs (Visual Detector + LambdaTest) can take 15+ min

// undici's default bodyTimeout (5 min) and headersTimeout kill SSE streams
// during long quiet phases (e.g. CaseGeni A4/A5 running multi-minute LLM calls
// without emitting events). Disable both so the relay only ends when the
// upstream closes the stream, the client disconnects, or DEFAULT_TIMEOUT_MS
// elapses via the AbortController.
const sseDispatcher = new Agent({
  bodyTimeout: 0,
  headersTimeout: 0,
  keepAliveTimeout: 60_000,
});

// ─── In-memory progress store for SSE streams ─────────────────────────────
// Allows the frontend to poll for progress while SSE data is buffered by
// corporate proxies / load-balancers and hasn't reached the browser yet.

export interface StreamProgressEntry {
  stage: string;
  percent: number;
  updatedAt: number;
}

const activeStreamProgress = new Map<string, StreamProgressEntry>();

/** Read current progress for a stream. Returns `undefined` when no entry exists. */
export function getStreamProgress(id: string): StreamProgressEntry | undefined {
  return activeStreamProgress.get(id);
}

/** Remove a stream's progress entry (called when the stream ends). */
export function clearStreamProgress(id: string): void {
  activeStreamProgress.delete(id);
}

export interface SSERelayArgs {
  baseUrlEnv: string;
  path: string;
  body: unknown;
  res: ExpressResponse;
  /** Tag for log correlation. */
  label?: string;
  timeoutMs?: number;
  /** Forwarded as upstream HTTP headers. */
  headers?: Record<string, string>;
  /**
   * When provided, progress events from the upstream stream are stored in the
   * in-memory progress map under this key. The frontend can poll
   * `GET /api/agents/:code/progress/:progressKey` to read them even when
   * corporate proxies buffer the SSE connection.
   */
  progressKey?: string;
}

export interface SSERelayOutcome {
  /**
   * The kind of termination: `complete` = upstream stream ended cleanly,
   * `aborted` = client disconnected, `error` = upstream failure.
   */
  kind: "complete" | "aborted" | "error";
  /** The most recent successfully-parsed `data:` payload. */
  finalEventName: string | null;
  finalData: unknown;
  rawFinalData: string | null;
  durationMs: number;
  errorMessage?: string;
  upstreamStatus?: number;
}

/**
 * Proxies upstream SSE events to the Express response.
 *
 * - Forwards raw bytes verbatim so the browser sees the same event stream.
 * - Parses events client-side (in JS) and tracks the last `event:`/`data:` pair
 *   so the caller can persist a final result.
 * - On client disconnect, aborts the upstream fetch via AbortController.
 */
export async function relaySSE(args: SSERelayArgs): Promise<SSERelayOutcome> {
  const baseUrl = resolveBaseUrl(args.baseUrlEnv);
  const url = `${baseUrl}${args.path.startsWith("/") ? args.path : `/${args.path}`}`;
  assertAllowedUpstreamUrl(url);
  const timeoutMs = args.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const label = args.label ?? "sse-upstream";
  const startedAt = Date.now();

  logger.info(`[${label}] SSE relay start → ${url}`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let clientDisconnected = false;
  const onClose = () => {
    clientDisconnected = true;
    controller.abort();
  };
  args.res.on("close", onClose);

  // Tracker state
  let finalEventName: string | null = null;
  let rawFinalData: string | null = null;
  let buffer = "";
  let chunkCount = 0;

  try {
    const fetchStarted = Date.now();
    const bodyString = JSON.stringify(args.body);
    if (typeof args.body === "object" && args.body !== null && "embedding_integration" in args.body) {
      logger.info(`[${label}] Request includes embedding_integration in body`);
    }
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "text/event-stream",
        ...args.headers,
      },
      body: bodyString,
      signal: controller.signal,
      dispatcher: sseDispatcher,
    });
    logger.info(`[${label}] upstream responded ${response.status} in ${Date.now() - fetchStarted}ms`);

    // Set SSE response headers (only if upstream is OK so callers can return JSON errors otherwise).
    if (response.ok && response.body) {
      args.res.setHeader("Content-Type", "text/event-stream");
      args.res.setHeader("Cache-Control", "no-cache, no-transform");
      args.res.setHeader("Connection", "keep-alive");
      args.res.setHeader("X-Accel-Buffering", "no"); // disable nginx buffering
      args.res.flushHeaders?.();

      // Disable Nagle's algorithm for real-time SSE delivery
      const socket = args.res.socket;
      if (socket && "setNoDelay" in socket) {
        (socket as import("net").Socket).setNoDelay(true);
      }

      // Send a large SSE comment to flush corporate proxy / load-balancer
      // buffers that hold small responses before forwarding.  The ":" prefix
      // is an SSE comment — browsers ignore it, but the 2 KB of padding
      // exceeds typical proxy buffer thresholds and forces them to start
      // streaming.
      const padding = ": " + "x".repeat(2048) + "\n\n";
      args.res.write(padding);
    } else {
      const text = await response.text();
      logger.warn(`[${label}] upstream returned ${response.status}`, { body: text.slice(0, 500) });
      if (args.progressKey) clearStreamProgress(args.progressKey);
      return {
        kind: "error",
        finalEventName: null,
        finalData: null,
        rawFinalData: null,
        durationMs: Date.now() - startedAt,
        errorMessage: `Upstream returned ${response.status}: ${text.slice(0, 200)}`,
        upstreamStatus: response.status,
      };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunkCount++;
      const chunk = decoder.decode(value, { stream: true });

      // Forward raw chunk to the client and flush immediately for SSE
      args.res.write(chunk);
      if (typeof (args.res as unknown as { flush?: () => void }).flush === "function") {
        (args.res as unknown as { flush: () => void }).flush();
      }

      // Log first few chunks and milestones for SSE timing diagnostics
      if (chunkCount <= 3 || chunkCount % 5 === 0) {
        const elapsed = Date.now() - startedAt;
        const preview = chunk.replace(/\n/g, "\\n").slice(0, 120);
        logger.info(`[${label}] chunk#${chunkCount} +${elapsed}ms len=${chunk.length} ${preview}`);
      }

      // Track events for persistence
      buffer += chunk;
      const events = buffer.split("\n\n");
      // Last segment might be partial — keep it in the buffer.
      buffer = events.pop() ?? "";
      for (const event of events) {
        const parsed = parseEventBlock(event);
        if (parsed.data !== null) {
          if (parsed.event !== null) finalEventName = parsed.event;
          rawFinalData = parsed.data;

          // Store progress events in the in-memory map so the frontend can
          // poll for them when the SSE connection is buffered by a proxy.
          if (args.progressKey) {
            try {
              const payload = JSON.parse(parsed.data) as Record<string, unknown>;
              const payloadType = typeof payload.type === "string" ? payload.type : null;
              const payloadEvent = typeof payload.event === "string" ? payload.event : null;
              const isProgress =
                parsed.event === "progress" || payloadType === "progress" || payloadEvent === "progress";
              if (isProgress) {
                activeStreamProgress.set(args.progressKey, {
                  stage: typeof payload.stage === "string" ? payload.stage : "",
                  percent: typeof payload.percent === "number" ? payload.percent : 0,
                  updatedAt: Date.now(),
                });
              }
            } catch {
              // Non-JSON progress event — ignore.
            }
          }
        }
      }
    }

    // End of stream — clean up progress entry.
    if (args.progressKey) clearStreamProgress(args.progressKey);
    args.res.end();
    return {
      kind: "complete",
      finalEventName,
      finalData: tryJson(rawFinalData),
      rawFinalData,
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    if (args.progressKey) clearStreamProgress(args.progressKey);

    if (clientDisconnected) {
      logger.info(`[${label}] client disconnected; upstream aborted`);
      return {
        kind: "aborted",
        finalEventName,
        finalData: tryJson(rawFinalData),
        rawFinalData,
        durationMs: Date.now() - startedAt,
        errorMessage: "Client disconnected",
      };
    }

    const cause =
      err && typeof err === "object" && "cause" in err
        ? String((err as { cause: unknown }).cause)
        : null;
    logger.error(`[${label}] SSE relay failed`, { error: errorMessage, cause });

    // Attempt to surface a structured error event if headers haven't been sent yet
    if (!args.res.headersSent) {
      throw new AppError(`Upstream ${label} stream failed: ${errorMessage}`, 502);
    }
    // Headers already streamed — emit an error event then close.
    try {
      args.res.write(`event: error\ndata: ${JSON.stringify({ error: errorMessage })}\n\n`);
      args.res.end();
    } catch {
      // ignore
    }
    return {
      kind: "error",
      finalEventName,
      finalData: tryJson(rawFinalData),
      rawFinalData,
      durationMs: Date.now() - startedAt,
      errorMessage,
    };
  } finally {
    clearTimeout(timer);
    args.res.off("close", onClose);
  }
}

interface ParsedEvent {
  event: string | null;
  data: string | null;
}

/**
 * Parse a single SSE event block (lines separated by \n, blocks by \n\n).
 * Concatenates multi-line `data:` fields per spec.
 */
function parseEventBlock(block: string): ParsedEvent {
  let event: string | null = null;
  const dataLines: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trim());
    }
  }
  return {
    event,
    data: dataLines.length > 0 ? dataLines.join("\n") : null,
  };
}

function tryJson(s: string | null): unknown {
  if (s === null) return null;
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}
