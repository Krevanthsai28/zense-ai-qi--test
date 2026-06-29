import type { ResolvedLLMConfig } from "../../modules/llm-integration/llm-integration.types.js";
import { llmIntegrationService } from "../../modules/llm-integration/llm-integration.service.js";
import { logger } from "../../core/logger/index.js";

/**
 * Embedding integration config for Knowledge Base requests.
 * Passed in agent request bodies so agents can search KB with correct provider.
 */
export interface EmbeddingIntegration {
  embedding_provider: "google" | "azure";
  google_api_key?: string;
  google_model?: string;
  azure_api_key?: string;
  azure_endpoint?: string;
  azure_model?: string;
}

/**
 * Build the KB embedding-integration block from the tenant's LLM config.
 * Raw API key never leaves the server — it's encrypted in transit to agents.
 */
export async function buildEmbeddingIntegration(
  tenantId: string,
): Promise<EmbeddingIntegration | null> {
  const llm = await llmIntegrationService.getDefaultConfigWithKey(tenantId);
  if (!llm) {
    logger.warn(`[Embedding Integration] No LLM config for tenant ${tenantId}`);
    return null;
  }

  if (llm.providerCode === "google") {
    return {
      embedding_provider: "google",
      google_api_key: llm.apiKey,
      google_model: llm.embeddingModel ?? "models/gemini-embedding-001",
    };
  }
  if (llm.providerCode === "azure-foundry") {
    // Use the configured embedding model, or fall back to Azure's standard model
    const embeddingModel = llm.embeddingModel ?? "text-embedding-3-large-demo";
    const result: EmbeddingIntegration = {
      embedding_provider: "azure",
      azure_api_key: llm.apiKey,
      azure_endpoint: llm.embeddingEndpoint ?? llm.endpoint ?? "",
      azure_model: embeddingModel,
    };
    logger.info(`[buildEmbeddingIntegration] Azure embedding config: model=${embeddingModel}, endpoint=${result.azure_endpoint}, provider=${llm.providerCode}`);
    return result;
  }
  logger.warn(`[Embedding Integration] Unknown provider ${llm.providerCode} for tenant ${tenantId}`);
  return null;
}

/**
 * Merge a tenant's resolved LLM config into an agent request body.
 *
 * Different agents accept LLM config under slightly different field names
 * (snake_case is most common because agents are mostly Python/FastAPI). We
 * include both the canonical snake_case fields and an `llm` object so each
 * agent can pick its preferred shape.
 *
 * `body` is shallow-merged; the caller's fields take precedence over injected
 * defaults so an explicit `llm_model` override always wins.
 */
export function mergeLLMConfigIntoBody(
  body: Record<string, unknown> | null | undefined,
  llm: ResolvedLLMConfig,
  evalLlm?: ResolvedLLMConfig | null,
): Record<string, unknown> {
  const inputBody = body ?? {};

  // Snake-case top-level fields (matches what the existing Python agents accept).
  const injected: Record<string, unknown> = {
    llm_provider: llm.providerCode,
    llm_model: llm.model,
    llm_api_key: llm.apiKey,
  };
  logger.info(`[LLM Injection] Provider=${llm.providerCode}, Model=${llm.model} (from tenant DB, NOT frontend override)`);
  if (llm.endpoint) injected["llm_endpoint"] = llm.endpoint;
  if (llm.embeddingModel) injected["llm_embedding_model"] = llm.embeddingModel;
  if (llm.embeddingEndpoint) injected["llm_embedding_endpoint"] = llm.embeddingEndpoint;
  if (llm.evaluationModel) injected["llm_evaluation_model"] = llm.evaluationModel;

  // Evaluation LLM — if a dedicated evaluation provider exists, use its
  // credentials; otherwise fall back to the default provider's credentials
  // with the evaluationModel override.
  if (evalLlm) {
    injected["eval_llm_provider"] = evalLlm.providerCode;
    injected["eval_llm_model"] = evalLlm.model;
    injected["eval_llm_api_key"] = evalLlm.apiKey;
    if (evalLlm.endpoint) injected["eval_llm_endpoint"] = evalLlm.endpoint;
  } else if (llm.evaluationModel) {
    // No separate eval provider — reuse the default provider's credentials
    // but swap in the evaluation model name.
    injected["eval_llm_provider"] = llm.providerCode;
    injected["eval_llm_model"] = llm.evaluationModel;
    injected["eval_llm_api_key"] = llm.apiKey;
    if (llm.endpoint) injected["eval_llm_endpoint"] = llm.endpoint;
  }

  // Flat camelCase fields (used by Node agents like auto-playpilot).
  injected["llmProvider"] = llm.providerCode;
  injected["llmModel"] = llm.model;
  injected["llmApiKey"] = llm.apiKey;
  if (llm.endpoint) injected["llmEndpoint"] = llm.endpoint;

  // Also expose under a structured `llm` object for agents that prefer it.
  injected["llm"] = {
    provider: llm.providerCode,
    model: llm.model,
    apiKey: llm.apiKey,
    endpoint: llm.endpoint,
    embeddingModel: llm.embeddingModel,
    embeddingEndpoint: llm.embeddingEndpoint,
    evaluationModel: llm.evaluationModel,
  };

  // Caller's fields win on conflict — BUT only for non-critical fields.
  // Critical LLM fields (model, provider, keys) from tenant config MUST NOT
  // be overridden by frontend defaults. Frontend can only override temperature/config flags.
  const sanitisedInput: Record<string, unknown> = {};
  const PROTECTED_FIELDS = new Set([
    "llm_model", "llm_provider", "llm_api_key", "llm_endpoint",
    "llmModel", "llmProvider", "llmApiKey", "llmEndpoint",
    "eval_llm_model", "eval_llm_provider", "eval_llm_api_key",
    "evalLlmModel", "evalLlmProvider", "evalLlmApiKey",
    "embedding_provider", "embedding_integration",
  ]);
  
  for (const [k, v] of Object.entries(inputBody)) {
    if (v !== null && v !== undefined && !PROTECTED_FIELDS.has(k)) {
      sanitisedInput[k] = v;
    }
  }
  
  // Backend LLM config (including model name from tenant) wins over frontend defaults
  return { ...sanitisedInput, ...injected };
}
