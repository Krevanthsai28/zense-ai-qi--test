import { llmIntegrationService } from "../llm-integration/llm-integration.service.js";
import { llmIntegrationRepository } from "../llm-integration/llm-integration.repository.js";
import { decryptSecret } from "../../shared/utils/crypto.util.js";
import { resolveBaseUrl } from "../../integrations/ai/upstream-http.client.js";
import { assertAllowedUpstreamUrl } from "../../integrations/ai/ssrf-guard.js";
import { AppError } from "../../core/errors/index.js";
import { logger } from "../../core/logger/index.js";
import type {
  KBProjectDTO,
  KBCreateProjectInput,
  KBBulkSaveInput,
  KBBulkSaveResponse,
} from "./kb.types.js";

const KB_BASE_URL_ENV = "KNOWLEDGE_BASE_URL";

/** Upstream paths that need the embedding integration injected into the body. */
const INTEGRATION_BODY_PATHS = new Set([
  "/api/search",
  "/api/retrieve",
  "/api/smart-retrieve",
  "/api/ingest",
]);

interface EmbeddingIntegration {
  embedding_provider: string;
  google_api_key?: string;
  google_model?: string;
  azure_api_key?: string;
  azure_endpoint?: string;
  azure_model?: string;
}

/**
 * Build the KB embedding-integration block from the tenant's LLM config.
 * Mirrors what the frontend used to do via `buildEmbeddingIntegration()`,
 * except the raw API key never leaves the server.
 */
async function buildEmbeddingIntegration(
  tenantId: string,
): Promise<EmbeddingIntegration | null> {
  const llm = await llmIntegrationService.getDefaultConfigWithKey(tenantId);
  if (!llm) return null;

  if (llm.providerCode === "google") {
    return {
      embedding_provider: "google",
      google_api_key: llm.apiKey,
      google_model: llm.embeddingModel ?? "models/gemini-embedding-001",
    };
  }
  if (llm.providerCode === "azure-foundry") {
    if (!llm.embeddingModel) return null; // Azure needs an explicit deployment
    return {
      embedding_provider: "azure",
      azure_api_key: llm.apiKey,
      azure_endpoint: llm.embeddingEndpoint ?? llm.endpoint ?? "",
      azure_model: llm.embeddingModel,
    };
  }
  return null;
}

/**
 * Resolve document-understanding LLM credentials for the specified provider.
 * The caller sends only the provider code + model name; no raw key ever
 * crosses the browser ↔ backend boundary.
 */
async function buildDocumentLlmConfig(
  tenantId: string,
  providerCode: string,
  model: string,
): Promise<Record<string, string> | null> {
  // Normalise frontend IDs (e.g. "gemini" → "google", "claude" → "anthropic")
  // to the backend DB codes stored in llm_providers.code.
  const FRONTEND_TO_BACKEND: Record<string, string> = {
    gemini: "google",
    claude: "anthropic",
    llama: "meta-llama",
  };
  const raw = providerCode.toLowerCase();
  const code = FRONTEND_TO_BACKEND[raw] ?? raw;
  const provider = await llmIntegrationRepository.findProviderByCode(code);
  if (!provider) return null;
  const row = await llmIntegrationRepository.findConfigForTenantAndProvider(
    tenantId,
    provider.id,
  );
  if (!row) return null;
  const apiKey = decryptSecret(row.apiKeyEncrypted);
  const out: Record<string, string> = {
    document_llm_provider: code,
    document_llm_model: model,
    document_llm_api_key: apiKey,
  };
  if (row.endpoint) out.document_llm_endpoint = row.endpoint;
  return out;
}

async function callKB<T>(
  path: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  body?: unknown,
): Promise<{ status: number; data: T }> {
  const url = `${resolveBaseUrl(KB_BASE_URL_ENV)}${path}`;
  assertAllowedUpstreamUrl(url);
  const init: RequestInit = {
    method,
    headers: { "content-type": "application/json", accept: "application/json" },
  };
  if (body !== undefined) init.body = JSON.stringify(body);

  const response = await fetch(url, init);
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
    logger.warn(`[kb] ${method} ${url} → ${response.status}`, {
      bodyPreview: text.slice(0, 300),
    });
    // Return the raw status+body for callers that handle specific non-2xx codes
    // (e.g. 409 Conflict for idempotent creates). Callers that don't check will
    // typically throw themselves; all others propagate via AppError below.
    if (response.status === 409) {
      return { status: response.status, data: parsed as T };
    }
    throw new AppError(
      `Knowledge Base ${method} ${path} returned ${response.status}: ${text.slice(0, 200)}`,
      502,
    );
  }
  return { status: response.status, data: parsed as T };
}

function normalizePath(rawPath: string): string {
  if (!rawPath.startsWith("/")) rawPath = `/${rawPath}`;
  // The upstream KB uses `/api/...` paths everywhere. The frontend strips its
  // own `/api/` prefix when targeting our backend, then we re-add it here.
  if (!rawPath.startsWith("/api/")) rawPath = `/api${rawPath}`;
  return rawPath;
}

function pathBase(path: string): string {
  // Strip query string for whitelist matching.
  const q = path.indexOf("?");
  return q === -1 ? path : path.slice(0, q);
}

export const kbService = {
  async listProjects(): Promise<KBProjectDTO[]> {
    const { data } = await callKB<KBProjectDTO[] | { projects: KBProjectDTO[] }>(
      "/api/projects/",
      "GET",
    );
    if (Array.isArray(data)) return data;
    return data.projects ?? [];
  },

  async createProject(input: KBCreateProjectInput): Promise<KBProjectDTO> {
    const { status, data } = await callKB<KBProjectDTO | { project: KBProjectDTO }>(
      "/api/projects/",
      "POST",
      input,
    );
    if (status === 409) {
      // Project already exists — treat as success
      logger.info(`[kb] createProject: project '${input.name}' already exists (409), skipping`);
      return { name: input.name } as KBProjectDTO;
    }
    return "project" in (data as object) ? (data as { project: KBProjectDTO }).project : (data as KBProjectDTO);
  },

  /**
   * Forward a bulk-save to the KB, injecting the tenant's resolved embedding
   * integration server-side so the browser never has to pass raw keys.
   */
  async bulkSaveItems(
    tenantId: string,
    input: KBBulkSaveInput,
  ): Promise<KBBulkSaveResponse> {
    const integration = await buildEmbeddingIntegration(tenantId);
    const body: Record<string, unknown> = {
      project_id: input.project_id,
      agent_source: input.agent_source ?? "default",
      items: input.items,
      skip_duplicates: input.skip_duplicates ?? true,
    };
    if (integration) body.integration = integration;
    const { data } = await callKB<KBBulkSaveResponse>(
      `/api/projects/${encodeURIComponent(input.project_id)}/items/bulk`,
      "POST",
      body,
    );
    return data;
  },

  /**
   * Generic JSON proxy. Forwards the (path, method, body) verbatim to the
   * upstream KB, with one twist: bodies destined for retrieval/search/ingest
   * paths get the tenant's embedding integration injected so the upstream
   * generates embeddings in the same vector space items were stored under.
   *
   * Returns the upstream JSON body unchanged.
   */
  async forwardJson(
    tenantId: string,
    rawPath: string,
    method: "GET" | "POST" | "PUT" | "DELETE",
    body: unknown,
  ): Promise<unknown> {
    const upstreamPath = normalizePath(rawPath);
    const base = pathBase(upstreamPath);

    let outgoing = body;
    if (
      INTEGRATION_BODY_PATHS.has(base) &&
      method !== "GET" &&
      method !== "DELETE" &&
      typeof body === "object" &&
      body !== null
    ) {
      const integration = await buildEmbeddingIntegration(tenantId);
      if (integration) {
        outgoing = { ...(body as Record<string, unknown>), integration };
      }
    }

    const { data } = await callKB<unknown>(upstreamPath, method, outgoing);
    return data;
  },

  /**
   * Multipart proxy — for the KB upload endpoint. Re-encodes the parsed
   * multipart payload as a fresh FormData with the embedding integration
   * appended as form fields (`embedding_provider`, `google_api_key`, …).
   * When `documentLlmProvider` + `documentLlmModel` are supplied by the
   * frontend, the corresponding provider credentials are resolved server-side
   * and forwarded as `document_llm_*` fields — no secrets ever reach the
   * browser.
   */
  async forwardMultipart(
    tenantId: string,
    rawPath: string,
    fields: Record<string, unknown>,
    files: { fieldname: string; originalname: string; mimetype: string; buffer: Buffer }[],
    documentLlmProvider?: string,
    documentLlmModel?: string,
  ): Promise<unknown> {
    const upstreamPath = normalizePath(rawPath);
    const url = `${resolveBaseUrl(KB_BASE_URL_ENV)}${upstreamPath}`;
    assertAllowedUpstreamUrl(url);

    const form = new FormData();
    for (const [key, raw] of Object.entries(fields)) {
      if (raw === undefined || raw === null) continue;
      if (Array.isArray(raw)) {
        for (const v of raw) form.append(key, String(v));
      } else {
        form.append(key, String(raw));
      }
    }
    for (const file of files) {
      const blob = new Blob([new Uint8Array(file.buffer)], { type: file.mimetype });
      form.append(file.fieldname, blob, file.originalname);
    }
    const integration = await buildEmbeddingIntegration(tenantId);
    if (integration) {
      for (const [k, v] of Object.entries(integration)) {
        if (v !== undefined) form.append(k, v);
      }
    }

    // Resolve document-understanding LLM credentials server-side.
    if (documentLlmProvider && documentLlmModel) {
      const docLlm = await buildDocumentLlmConfig(
        tenantId,
        documentLlmProvider,
        documentLlmModel,
      );
      if (docLlm) {
        for (const [k, v] of Object.entries(docLlm)) {
          if (v !== undefined) form.append(k, v);
        }
      }
    }

    // 20-minute ceiling — LLM normalisation on large files can take 7-10 min.
    // The global undici dispatcher (set in server.ts) has bodyTimeout: 0 so
    // the AbortController here is the only timeout that matters.
    const KB_UPLOAD_TIMEOUT_MS = 20 * 60 * 1000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), KB_UPLOAD_TIMEOUT_MS);

    let response: Response;
    let text: string;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { accept: "application/json" },
        body: form,
        signal: controller.signal,
      });
      text = await response.text();
    } finally {
      clearTimeout(timer);
    }
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { raw: text };
      }
    }
    if (!response!.ok) {
      logger.warn(`[kb] multipart POST ${url} → ${response!.status}`, {
        bodyPreview: text.slice(0, 300),
      });
      throw new AppError(
        `Knowledge Base upload returned ${response!.status}: ${text.slice(0, 200)}`,
        502,
      );
    }
    return parsed;
  },
};
