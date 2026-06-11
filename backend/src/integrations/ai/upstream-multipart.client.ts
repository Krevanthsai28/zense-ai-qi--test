import { resolveBaseUrl } from "./upstream-http.client.js";
import { assertAllowedUpstreamUrl } from "./ssrf-guard.js";
import { AppError } from "../../core/errors/index.js";
import { logger } from "../../core/logger/index.js";
import type { ResolvedLLMConfig } from "../../modules/llm-integration/llm-integration.types.js";

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000; // 10 min — file uploads can be slow

export interface UpstreamFile {
  fieldname: string;
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

export interface ForwardMultipartArgs {
  baseUrlEnv: string;
  path: string;
  /** Plain-text fields parsed by multer (`req.body`). */
  fields: Record<string, unknown>;
  /** Files parsed by multer (`req.files`). */
  files: UpstreamFile[];
  /** Resolved tenant LLM config — injected as form fields if present. */
  llm?: ResolvedLLMConfig | null;
  /** Tag for log correlation. */
  label?: string;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export interface MultipartUpstreamResult<T = unknown> {
  status: number;
  data: T;
  durationMs: number;
}

/**
 * Forward a parsed multipart payload to an upstream agent, injecting the
 * tenant's LLM credentials as form fields.
 *
 * The caller does the multipart parsing (typically via `multer`) so we can
 * reach into the fields and selectively augment them; we then re-encode as
 * a fresh multipart body using the platform's `FormData` (boundary handled
 * automatically by `fetch`).
 */
export async function forwardMultipartUpstream<T = unknown>(
  args: ForwardMultipartArgs,
): Promise<MultipartUpstreamResult<T>> {
  const baseUrl = resolveBaseUrl(args.baseUrlEnv);
  const url = `${baseUrl}${args.path.startsWith("/") ? args.path : `/${args.path}`}`;
  assertAllowedUpstreamUrl(url);
  const timeoutMs = args.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const label = args.label ?? "upstream-multipart";

  const form = new FormData();

  // Carry through text fields. Multer represents repeated fields as arrays
  // (`testTypes: ["UI", "API"]`) — re-append each value so the upstream sees
  // the same multi-valued field.
  for (const [key, raw] of Object.entries(args.fields)) {
    if (raw === undefined || raw === null) continue;
    if (Array.isArray(raw)) {
      for (const v of raw) form.append(key, String(v));
    } else {
      form.append(key, String(raw));
    }
  }

  // Carry through files as Blobs (Node 18+ provides Blob globally).
  for (const file of args.files) {
    const blob = new Blob([new Uint8Array(file.buffer)], { type: file.mimetype });
    form.append(file.fieldname, blob, file.originalname);
  }

  // Inject LLM credentials as form fields. Mirrors the snake_case names the
  // existing Python upstream agents already accept.
  if (args.llm) {
    form.append("llm_provider", args.llm.providerCode);
    form.append("llm_model", args.llm.model);
    form.append("llm_api_key", args.llm.apiKey);
    if (args.llm.endpoint) form.append("llm_endpoint", args.llm.endpoint);
    if (args.llm.embeddingModel) form.append("llm_embedding_model", args.llm.embeddingModel);
    if (args.llm.embeddingEndpoint)
      form.append("llm_embedding_endpoint", args.llm.embeddingEndpoint);
    if (args.llm.evaluationModel)
      form.append("llm_evaluation_model", args.llm.evaluationModel);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        ...args.headers,
        // Do NOT set content-type — fetch will compute the boundary.
      },
      body: form,
      signal: controller.signal,
    });

    const durationMs = Date.now() - startedAt;
    const text = await response.text();
    let data: unknown = null;
    if (text.length > 0) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }
    }

    if (!response.ok) {
      logger.warn(`[${label}] upstream multipart POST ${url} → ${response.status}`, {
        durationMs,
        bodyPreview: text.slice(0, 500),
      });
      throw new AppError(
        `Upstream ${label} returned ${response.status}: ${text.slice(0, 200)}`,
        502,
      );
    }

    logger.info(`[${label}] upstream multipart POST ${url} → ${response.status}`, { durationMs });
    return { status: response.status, data: data as T, durationMs };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new AppError(`Upstream ${label} timed out after ${timeoutMs}ms`, 504);
    }
    const message = err instanceof Error ? err.message : String(err);
    throw new AppError(`Upstream ${label} failed: ${message}`, 502);
  } finally {
    clearTimeout(timer);
  }
}
