import type { ResolvedLLMConfig } from "../../modules/llm-integration/llm-integration.types.js";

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
): Record<string, unknown> {
  const inputBody = body ?? {};

  // Snake-case top-level fields (matches what the existing Python agents accept).
  const injected: Record<string, unknown> = {
    llm_provider: llm.providerCode,
    llm_model: llm.model,
    llm_api_key: llm.apiKey,
  };
  if (llm.endpoint) injected["llm_endpoint"] = llm.endpoint;
  if (llm.embeddingModel) injected["llm_embedding_model"] = llm.embeddingModel;
  if (llm.embeddingEndpoint) injected["llm_embedding_endpoint"] = llm.embeddingEndpoint;
  if (llm.evaluationModel) injected["llm_evaluation_model"] = llm.evaluationModel;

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

  // Caller's fields win on conflict.
  return { ...injected, ...inputBody };
}
