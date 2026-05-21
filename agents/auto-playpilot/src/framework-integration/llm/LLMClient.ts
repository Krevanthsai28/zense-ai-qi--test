/**
 * LLM provider config. The user picks the provider + model at run time
 * via project.config.json or the upstream pipeline. Tokens are read from
 * env vars only — never hardcoded.
 */
export type LLMProviderType =
  | 'azure-openai'
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'ollama'
  | 'foundry';

export interface LLMConfig {
  enabled: boolean;
  provider: LLMProviderType;
  model: string;
  /** REST endpoint (Azure / Foundry / Ollama). Ignored for native SDKs. */
  endpoint?: string;
  /** Env var holding the API key (OpenAI/Anthropic/Google/Azure/Foundry). */
  apiKeyEnvVar?: string;
  /** Azure deployment id if different from `model`. */
  deployment?: string;
  /** API version for Azure / Foundry. */
  apiVersion?: string;
  temperature?: number;
  maxTokens?: number;
  /** When LLM call fails, fall back to deterministic heuristic. */
  fallbackToHeuristic?: boolean;
}

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMClient {
  readonly config: LLMConfig;
  /** Plain text completion. */
  complete(messages: LLMMessage[]): Promise<string>;
  /** JSON-mode completion: returns parsed JSON or throws. */
  completeJson<T = unknown>(messages: LLMMessage[]): Promise<T>;
}
