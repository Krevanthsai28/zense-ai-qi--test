import { llmIntegrationService } from "../llm-integration/llm-integration.service.js";
import { sourceIntegrationRepository } from "../source-integration/source-integration.repository.js";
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

function extractConnectorIdFromSyncPath(path: string): string | null {
  const match = path.match(/^\/api\/connectors\/([^/]+)\/sync$/);
  return match?.[1] ?? null;
}

async function resolveAtlassianCredentials(
  tenantId: string,
): Promise<{ server: string; email: string; apiToken: string } | null> {
  const configs = await sourceIntegrationRepository.listConfigsForTenant(tenantId);
  const preferred = configs.find(
    (cfg) => cfg.isEnabled && Boolean(cfg.baseUrl) && Boolean(cfg.email) && Boolean(cfg.apiTokenEncrypted),
  );

  if (!preferred?.baseUrl || !preferred?.email || !preferred.apiTokenEncrypted) {
    return null;
  }

  try {
    const apiToken = decryptSecret(preferred.apiTokenEncrypted);
    if (!apiToken) return null;
    return {
      server: preferred.baseUrl,
      email: preferred.email,
      apiToken,
    };
  } catch (error) {
    logger.warn("[kb] failed to decrypt Atlassian token for sync hydration", { error });
    return null;
  }
}

async function hydrateSyncConnectorCredentials(
  tenantId: string,
  upstreamPath: string,
): Promise<void> {
  const connectorId = extractConnectorIdFromSyncPath(pathBase(upstreamPath));
  if (!connectorId) return;

  const creds = await resolveAtlassianCredentials(tenantId);
  if (!creds) return;

  await callKB(
    `/api/connectors/${encodeURIComponent(connectorId)}`,
    "PUT",
    {
      credentials: {
        server: creds.server,
        baseUrl: creds.server,
        base_url: creds.server,
        email: creds.email,
        apiToken: creds.apiToken,
        api_token: creds.apiToken,
      },
    },
  );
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
   * Also enriches connector GET responses with decrypted credentials from
   * the source integration lookup table.
   *
   * Returns the upstream JSON body unchanged (or enriched for connectors).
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

    if (method === "POST" && /\/api\/connectors\/[^/]+\/sync$/.test(base)) {
      try {
        await hydrateSyncConnectorCredentials(tenantId, upstreamPath);
      } catch (error) {
        logger.warn("[kb] unable to hydrate connector credentials before sync", { error });
      }
    }

    const { data } = await callKB<unknown>(upstreamPath, method, outgoing);

    // Enrich connector GET responses with decrypted credentials
    if (method === "GET" && (base.includes("/connectors") || base === "/api/connectors")) {
      return enrichConnectorsWithCredentials(tenantId, data);
    }

    return data;
  },

  /**
   * Multipart proxy — for the KB upload endpoint. Re-encodes the parsed
   * multipart payload as a fresh FormData with the embedding integration
   * appended as form fields (`embedding_provider`, `google_api_key`, …).
   */
  async forwardMultipart(
    tenantId: string,
    rawPath: string,
    fields: Record<string, unknown>,
    files: { fieldname: string; originalname: string; mimetype: string; buffer: Buffer }[],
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

    const response = await fetch(url, {
      method: "POST",
      headers: { accept: "application/json" },
      body: form,
    });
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
      logger.warn(`[kb] multipart POST ${url} → ${response.status}`, {
        bodyPreview: text.slice(0, 300),
      });
      throw new AppError(
        `Knowledge Base upload returned ${response.status}: ${text.slice(0, 200)}`,
        502,
      );
    }
    return parsed;
  },
};

/**
 * Enrich connector responses with decrypted credentials from source integrations.
 * The KB service returns connectors without apiToken. This function fetches the
 * encrypted credentials from the backend DB and merges them in.
 */
async function enrichConnectorsWithCredentials(tenantId: string, data: unknown): Promise<unknown> {
  if (!data) return data;

  try {
    const configs = await sourceIntegrationRepository.listConfigsForTenant(tenantId);
    const configMap = new Map(configs.map((c) => [c.id, c]));

    // Handle array of connectors
    if (Array.isArray(data)) {
      return data.map((connector) => {
        if (
          connector &&
          typeof connector === "object" &&
          "sourceConfigId" in connector &&
          typeof connector.sourceConfigId === "string"
        ) {
          const config = configMap.get(connector.sourceConfigId);
          if (config) {
            // Merge decrypted credentials into connector
            // The config object has email, baseUrl directly (apiToken is encrypted, stored separately)
            return {
              ...connector,
              credentials: {
                ...connector.credentials,
                email: config.email,
                baseUrl: config.baseUrl,
              },
            };
          }
        }
        return connector;
      });
    }

    // Handle single connector object
    if (
      typeof data === "object" &&
      "sourceConfigId" in data &&
      typeof (data as Record<string, unknown>).sourceConfigId === "string"
    ) {
      const config = configMap.get((data as Record<string, unknown>).sourceConfigId as string);
      if (config) {
        const dataRecord = data as Record<string, unknown>;
        const credentials = (dataRecord.credentials as Record<string, unknown>) || {};
        return {
          ...dataRecord,
          credentials: {
            ...credentials,
            email: config.email,
            baseUrl: config.baseUrl,
          },
        };
      }
    }
  } catch (err) {
    logger.warn("Error enriching connectors with credentials", { error: err });
  }

  return data;
}
