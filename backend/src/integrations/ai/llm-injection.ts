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
  evalLlm?: ResolvedLLMConfig | null,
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

  // Caller's fields win on conflict — but only when the caller actually
  // supplied a value. `null` / `undefined` from the frontend means "not
  // specified" and must NOT clobber the tenant-resolved credentials
  // injected above (otherwise the upstream agent ends up with a missing
  // api_key / endpoint and 401s against the LLM provider).
  const sanitisedInput: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(inputBody)) {
    if (v !== null && v !== undefined) sanitisedInput[k] = v;
  }
  return { ...injected, ...sanitisedInput };
}
