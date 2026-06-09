import type { Response as ExpressResponse } from "express";
import { llmIntegrationService } from "../llm-integration/llm-integration.service.js";
import { resolveBaseUrl, callUpstream } from "../../integrations/ai/upstream-http.client.js";
import { assertAllowedUpstreamUrl } from "../../integrations/ai/ssrf-guard.js";
import { relaySSE } from "../../integrations/ai/upstream-sse.client.js";
import { logger } from "../../core/logger/index.js";
import { AppError } from "../../core/errors/index.js";
import type { ResolvedLLMConfig } from "../llm-integration/llm-integration.types.js";
import type {
  RiaChatInput,
  RiaUpstreamChatRequest,
  RiaUpstreamLLMConfig,
} from "./ria.types.js";

const RIA_BASE_URL_ENV = "RIA_URL";

/**
 * Build the RIA upstream `llm_config` block from the tenant's stored LLM
 * integration. Returns `null` when no LLM is configured — the upstream service
 * will fall back to its own KB lookup (or surface a "not configured" message).
 */
function buildRiaLLMConfig(
  llm: ResolvedLLMConfig,
  kbDomains: string[],
  lightModel?: string,
): RiaUpstreamLLMConfig {
  const cfg: RiaUpstreamLLMConfig = {
    provider_id: llm.providerCode,
    api_key: llm.apiKey,
    model: llm.model,
    kb_domains: kbDomains,
  };
  if (lightModel) cfg.light_model = lightModel;
  if (llm.endpoint) cfg.endpoint = llm.endpoint;

  // Embedding config — keeps RAG retrieval in the same vector space items were stored under.
  if (llm.providerCode === "google") {
    cfg.embedding_provider = "google";
    cfg.embedding_api_key = llm.apiKey;
    cfg.embedding_model = llm.embeddingModel ?? "models/gemini-embedding-001";
  } else if (llm.providerCode === "azure-foundry" && llm.embeddingModel) {
    cfg.embedding_provider = "azure";
    cfg.embedding_api_key = llm.apiKey;
    cfg.embedding_model = llm.embeddingModel;
    if (llm.embeddingEndpoint ?? llm.endpoint) {
      cfg.embedding_endpoint = llm.embeddingEndpoint ?? llm.endpoint!;
    }
  }
  return cfg;
}

function toUpstreamRequest(
  input: RiaChatInput,
  llm: ResolvedLLMConfig | null,
): RiaUpstreamChatRequest {
  const body: RiaUpstreamChatRequest = {
    message: input.message,
    history: input.history ?? [],
  };
  if (input.pageContext !== undefined) body.page_context = input.pageContext;
  if (input.projectId !== undefined) body.project_id = input.projectId;
  if (input.projectContext !== undefined) body.project_context = input.projectContext;
  if (input.model !== undefined) body.model = input.model;
  if (input.ragMode !== undefined) body.rag_mode = input.ragMode;

  if (llm) {
    body.llm_config = buildRiaLLMConfig(llm, input.kbDomains ?? [], input.lightModel);
  }
  return body;
}

export const riaService = {
  /** Non-streaming chat — returns the full response. */
  async chat(tenantId: string, input: RiaChatInput): Promise<unknown> {
    const llm = await llmIntegrationService.getDefaultConfigWithKey(tenantId);
    const body = toUpstreamRequest(input, llm);
    const result = await callUpstream({
      baseUrlEnv: RIA_BASE_URL_ENV,
      path: "/api/ria/chat",
      method: "POST",
      body,
      label: "ria",
    });
    return result.data;
  },

  /**
   * Stream RIA chat upstream → caller's response. Client disconnects propagate
   * via AbortController. Caller MUST NOT write to `res` after this returns.
   */
  async streamChat(
    tenantId: string,
    input: RiaChatInput,
    res: ExpressResponse,
  ): Promise<void> {
    const llm = await llmIntegrationService.getDefaultConfigWithKey(tenantId);
    const body = toUpstreamRequest(input, llm);

    const outcome = await relaySSE({
      baseUrlEnv: RIA_BASE_URL_ENV,
      path: "/api/ria/chat/stream",
      body,
      res,
      label: "ria",
    });

    if (outcome.kind === "error" && !res.headersSent) {
      // relaySSE already throws when headers haven't been sent and upstream
      // failed before opening; this path is defensive.
      logger.warn("[ria] stream ended with error before client received headers", {
        message: outcome.errorMessage,
      });
      throw new AppError(outcome.errorMessage ?? "RIA stream failed", 502);
    }
  },

  /** Health passthrough — useful for the frontend "is RIA up?" indicator. */
  async health(): Promise<unknown> {
    const baseUrl = resolveBaseUrl(RIA_BASE_URL_ENV);
    const url = `${baseUrl}/health`;
    assertAllowedUpstreamUrl(url);
    const response = await fetch(url);
    if (!response.ok) {
      throw new AppError(`RIA health check returned ${response.status}`, 502);
    }
    return response.json();
  },
};
