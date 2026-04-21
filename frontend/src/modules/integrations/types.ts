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
  extraConfig?: LLMProviderExtraConfig;
}

export interface ConnectedSource extends ExternalSource {
  email: string;
  apiTokenMasked: string;
}
