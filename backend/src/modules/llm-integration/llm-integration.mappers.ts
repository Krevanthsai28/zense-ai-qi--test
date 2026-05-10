import type {
  LLMProvider,
  TenantLLMConfig,
} from "../../generated/prisma/client.js";
import type {
  LLMProviderDTO,
  LLMConfigDTO,
  LLMProviderWithConfigDTO,
} from "./llm-integration.types.js";

export function toLLMProviderDTO(row: LLMProvider): LLMProviderDTO {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    supportedModels: (row.supportedModels as string[]) ?? [],
    defaultModel: row.defaultModel,
    requiresEndpoint: row.requiresEndpoint,
    supportsEmbeddings: row.supportsEmbeddings,
    isActive: row.isActive,
  };
}

export function toLLMConfigDTO(row: TenantLLMConfig & { provider: LLMProvider }): LLMConfigDTO {
  return {
    id: row.id,
    providerId: row.providerId,
    providerCode: row.provider.code,
    providerName: row.provider.name,
    isEnabled: row.isEnabled,
    isDefault: row.isDefault,
    isEvaluationDefault: row.isEvaluationDefault,
    apiKeyHint: row.apiKeyHint,
    model: row.model,
    endpoint: row.endpoint,
    selectedModels: (row.selectedModels as string[] | null) ?? null,
    embeddingModel: row.embeddingModel,
    embeddingEndpoint: row.embeddingEndpoint,
    evaluationModel: row.evaluationModel,
    configuredBy: row.configuredBy,
    configuredAt: row.configuredAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toCombined(
  provider: LLMProvider,
  config: (TenantLLMConfig & { provider: LLMProvider }) | null,
): LLMProviderWithConfigDTO {
  return {
    ...toLLMProviderDTO(provider),
    config: config ? toLLMConfigDTO(config) : null,
  };
}
