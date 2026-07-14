export interface LLMProvider {
  id: string;
  name: string;
  description: string;
  logo: string;
  models: string[];
}

export interface LLMProviderExtraConfig {
  endpoint?: string;         // Azure AI Foundry /openai/v1/ endpoint URL
  selectedModels?: string[]; // Models the user has deployed in their Foundry resource
  embeddingModel?: string;   // Selected embedding model for KB/RAG (e.g. text-embedding-3-large)
  embeddingEndpoint?: string; // Separate Azure OpenAI endpoint for embeddings (if different from chat)
  evaluationModel?: string;  // Separate model for scoring/evaluation (LLM-as-a-Judge)
}

export interface ExternalSource {
  id: string;
  name: string;
  description: string;
  logo: string;
  category: string;
}

export interface ConnectedLLM extends LLMProvider {
  apiKeyMasked: string;
  /** Default chat model selected by the user (mirrors backend's `model`). */
  model?: string;
  extraConfig?: LLMProviderExtraConfig;
}

export interface ConnectedSource extends ExternalSource {
  email: string;
  apiTokenMasked: string;
  baseUrl?: string;
  sourceConfigId?: string;
  _rawToken?: string;
}
