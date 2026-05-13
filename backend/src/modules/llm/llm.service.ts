import { llmIntegrationService } from "../llm-integration/llm-integration.service.js";
import { llmIntegrationRepository } from "../llm-integration/llm-integration.repository.js";
import { decryptSecret } from "../../shared/utils/crypto.util.js";
import { openaiCompletion } from "../../integrations/llm-completion/openai.client.js";
import { googleCompletion } from "../../integrations/llm-completion/google.client.js";
import { anthropicCompletion } from "../../integrations/llm-completion/anthropic.client.js";
import { azureFoundryCompletion } from "../../integrations/llm-completion/azure-foundry.client.js";
import { BadRequestError, NotFoundError, AppError } from "../../core/errors/index.js";
import type { ChatMessage, CompleteInput, CompleteResultDTO } from "./llm.types.js";
import type { ResolvedLLMConfig } from "../llm-integration/llm-integration.types.js";

/**
 * Generic LLM-completion dispatcher. Resolves the tenant's LLM config
 * (decrypted server-side), picks the right provider client, runs the call,
 * and returns the assistant response.
 *
 * Supported providers: google, openai, anthropic, azure-foundry. Others
 * (meta-llama, mistral, cohere) are unconfigured here — adding them is a
 * matter of writing a small client per provider.
 */

const SUPPORTED_PROVIDERS = new Set(["google", "openai", "anthropic", "azure-foundry"]);

function normaliseMessages(input: CompleteInput): ChatMessage[] {
  if (input.messages && input.messages.length > 0) {
    return input.messages.map((m) => ({ role: m.role, content: m.content }));
  }
  if (input.prompt && input.prompt.length > 0) {
    return [{ role: "user", content: input.prompt }];
  }
  throw new BadRequestError("Either `prompt` or `messages` is required");
}

async function resolveConfig(
  tenantId: string,
  providerOverride?: string,
): Promise<ResolvedLLMConfig> {
  if (providerOverride) {
    const code = providerOverride.toLowerCase();
    if (!SUPPORTED_PROVIDERS.has(code)) {
      throw new BadRequestError(
        `Provider '${providerOverride}' is not supported by /llm/complete`,
      );
    }
    const provider = await llmIntegrationRepository.findProviderByCode(code);
    if (!provider) throw new NotFoundError(`LLM provider '${code}' not found`);
    const row = await llmIntegrationRepository.findConfigForTenantAndProvider(
      tenantId,
      provider.id,
    );
    if (!row) {
      throw new BadRequestError(
        `Provider '${code}' is not configured for this tenant`,
      );
    }
    return {
      providerCode: row.provider.code,
      model: row.model ?? row.provider.defaultModel ?? "",
      apiKey: decryptSecret(row.apiKeyEncrypted),
      endpoint: row.endpoint,
      embeddingModel: row.embeddingModel,
      embeddingEndpoint: row.embeddingEndpoint,
      evaluationModel: row.evaluationModel,
    };
  }

  const cfg = await llmIntegrationService.getDefaultConfigWithKey(tenantId);
  if (!cfg) {
    throw new BadRequestError(
      "No default LLM configured for this tenant — configure one in /integrations.",
    );
  }
  if (!SUPPORTED_PROVIDERS.has(cfg.providerCode)) {
    throw new AppError(
      `Default LLM provider '${cfg.providerCode}' is not yet supported by /llm/complete`,
      501,
    );
  }
  return cfg;
}

export const llmService = {
  async complete(tenantId: string, input: CompleteInput): Promise<CompleteResultDTO> {
    const cfg = await resolveConfig(tenantId, input.providerCode);
    const messages = normaliseMessages(input);
    const model = input.model ?? cfg.model;
    if (!model) {
      throw new BadRequestError(
        "No model resolved — pass `model` or configure a default for this provider",
      );
    }

    const baseArgs = {
      apiKey: cfg.apiKey,
      model,
      messages,
      ...(input.temperature !== undefined && { temperature: input.temperature }),
      ...(input.maxTokens !== undefined && { maxTokens: input.maxTokens }),
    };

    let result;
    switch (cfg.providerCode) {
      case "openai":
        result = await openaiCompletion(baseArgs);
        break;
      case "google":
        result = await googleCompletion(baseArgs);
        break;
      case "anthropic":
        result = await anthropicCompletion(baseArgs);
        break;
      case "azure-foundry":
        if (!cfg.endpoint) {
          throw new BadRequestError("Azure Foundry config is missing `endpoint`");
        }
        result = await azureFoundryCompletion({
          ...baseArgs,
          endpoint: cfg.endpoint,
        });
        break;
      default:
        throw new AppError(`Unhandled provider: ${cfg.providerCode}`, 500);
    }

    return {
      content: result.content,
      model: result.model,
      providerCode: result.providerCode,
      durationMs: result.durationMs,
      usage: result.usage
        ? {
            promptTokens: result.usage.promptTokens ?? null,
            completionTokens: result.usage.completionTokens ?? null,
            totalTokens: result.usage.totalTokens ?? null,
          }
        : null,
    };
  },
};
