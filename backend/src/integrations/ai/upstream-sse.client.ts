import type { Response as ExpressResponse } from "express";
import { resolveBaseUrl } from "./upstream-http.client.js";
import { logger } from "../../core/logger/index.js";
import { AppError } from "../../core/errors/index.js";

const DEFAULT_TIMEOUT_MS = 20 * 60 * 1000; // 20 min — cloud device runs (Visual Detector + LambdaTest) can take 15+ min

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
  const timeoutMs = args.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const label = args.label ?? "sse-upstream";
  const startedAt = Date.now();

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

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "text/event-stream",
        ...args.headers,
      },
      body: JSON.stringify(args.body),
      signal: controller.signal,
    });

    // Set SSE response headers (only if upstream is OK so callers can return JSON errors otherwise).
    if (response.ok && response.body) {
      args.res.setHeader("Content-Type", "text/event-stream");
      args.res.setHeader("Cache-Control", "no-cache, no-transform");
      args.res.setHeader("Connection", "keep-alive");
      args.res.setHeader("X-Accel-Buffering", "no"); // disable nginx buffering
      args.res.flushHeaders?.();
    } else {
      const text = await response.text();
      logger.warn(`[${label}] upstream returned ${response.status}`, { body: text.slice(0, 500) });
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
      const chunk = decoder.decode(value, { stream: true });

      // Forward raw chunk to the client and flush immediately for SSE
      args.res.write(chunk);
      if (typeof (args.res as unknown as { flush?: () => void }).flush === "function") {
        (args.res as unknown as { flush: () => void }).flush();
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
        }
      }
    }

    // End of stream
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
