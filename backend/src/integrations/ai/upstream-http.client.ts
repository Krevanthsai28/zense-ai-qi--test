import { AppError } from "../../core/errors/index.js";
import { logger } from "../../core/logger/index.js";
import { assertAllowedUpstreamUrl } from "./ssrf-guard.js";

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes — LLM calls can be slow

export interface UpstreamRequestArgs {
  baseUrlEnv: string;
  path: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** Tag for log correlation (agentCode is a good choice). */
  label?: string;
}

export interface UpstreamResult<T = unknown> {
  status: number;
  data: T;
  durationMs: number;
}

/** Resolve an upstream base URL from an env-var name. Strips trailing slash. */
export function resolveBaseUrl(envName: string): string {
  const value = process.env[envName];
  if (!value || value.length === 0) {
    throw new AppError(`Upstream URL env var '${envName}' is not set`, 503);
  }
  return value.replace(/\/$/, "");
}

/** POST/GET an upstream agent service and return parsed JSON. */
export async function callUpstream<T = unknown>(
  args: UpstreamRequestArgs,
): Promise<UpstreamResult<T>> {
  const baseUrl = resolveBaseUrl(args.baseUrlEnv);
  const url = `${baseUrl}${args.path.startsWith("/") ? args.path : `/${args.path}`}`;
  assertAllowedUpstreamUrl(url);
  const method = args.method ?? (args.body !== undefined ? "POST" : "GET");
  const timeoutMs = args.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const label = args.label ?? "upstream";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    const init: RequestInit = {
      method,
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...args.headers,
      },
      signal: controller.signal,
    };
    if (args.body !== undefined) {
      init.body = JSON.stringify(args.body);
    }
    const response = await fetch(url, init);

    const durationMs = Date.now() - startedAt;
    const text = await response.text();
    let data: unknown = null;
    if (text.length > 0) {
      try {
        data = JSON.parse(text);
      } catch {
        // Non-JSON response — bubble the raw text so callers can decide.
        data = { raw: text };
      }
    }

    if (!response.ok) {
      logger.warn(`[${label}] upstream ${method} ${url} → ${response.status}`, {
        durationMs,
        bodyPreview: text.slice(0, 500),
      });
      throw new AppError(
        `Upstream ${label} returned ${response.status}: ${truncate(text)}`,
        502,
      );
    }

    logger.info(`[${label}] upstream ${method} ${url} → ${response.status}`, { durationMs });
    return { status: response.status, data: data as T, durationMs };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new AppError(`Upstream ${label} timed out after ${timeoutMs}ms`, 504);
    }
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`[${label}] upstream ${method} ${url} failed`, { error: message });
    throw new AppError(`Upstream ${label} failed: ${message}`, 502);
  } finally {
    clearTimeout(timer);
  }
}

function truncate(s: string, max = 200): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}
