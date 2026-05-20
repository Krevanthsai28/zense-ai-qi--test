// ─── Public DTOs (frontend-safe, no plaintext secrets) ────

export interface LLMProviderDTO {
  id: string;
  code: string;
  name: string;
  description: string | null;
  supportedModels: string[];
  defaultModel: string | null;
  requiresEndpoint: boolean;
  supportsEmbeddings: boolean;
  isActive: boolean;
}

export interface LLMConfigDTO {
  id: string;
  providerId: string;
  providerCode: string;
  providerName: string;
  isEnabled: boolean;
  isDefault: boolean;
  isEvaluationDefault: boolean;
  apiKeyHint: string;
  model: string | null;
  endpoint: string | null;
  selectedModels: string[] | null;
  embeddingModel: string | null;
  embeddingEndpoint: string | null;
  evaluationModel: string | null;
  configuredBy: string | null;
  configuredAt: string;
  updatedAt: string;
}

export interface LLMProviderWithConfigDTO extends LLMProviderDTO {
  config: LLMConfigDTO | null;
}

// ─── Input shapes ────────────────────────────────────────

export interface UpsertLLMConfigInput {
  apiKey?: string | undefined;       // required on first config; optional on update
  model?: string | undefined;
  endpoint?: string | null | undefined;
  selectedModels?: string[] | null | undefined;
  embeddingModel?: string | null | undefined;
  embeddingEndpoint?: string | null | undefined;
  evaluationModel?: string | null | undefined;
  isEnabled?: boolean | undefined;
  isDefault?: boolean | undefined;
  isEvaluationDefault?: boolean | undefined;
}

// ─── Internal (server-side only) ─────────────────────────

export interface ResolvedLLMConfig {
  providerCode: string;
  model: string;
  apiKey: string;
  endpoint: string | null;
  embeddingModel: string | null;
  embeddingEndpoint: string | null;
  evaluationModel: string | null;
}
