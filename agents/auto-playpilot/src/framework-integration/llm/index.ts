import { LLMClient, LLMConfig } from './LLMClient';
import { MultiProviderLLMClient } from './MultiProviderLLMClient';

export { LLMClient, LLMConfig, LLMMessage, LLMProviderType } from './LLMClient';
export { MultiProviderLLMClient } from './MultiProviderLLMClient';
export * from './prompts';

export function createLLMClient(config: LLMConfig | undefined): LLMClient | null {
  if (!config || !config.enabled) return null;
  return new MultiProviderLLMClient(config);
}
