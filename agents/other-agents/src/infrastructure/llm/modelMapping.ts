/**
 * Model Mapping Utility
 * Maps UI-friendly model names to actual LLM provider configurations
 */

export interface ModelConfig {
  provider: 'openai' | 'google' | 'anthropic' | 'azure_foundry';
  model: string;
  displayName: string;
}

export const MODEL_MAPPINGS: Record<string, ModelConfig> = {
  // Google Gemini
  'Gemini Flash': {
    provider: 'google',
    model: process.env.GOOGLE_MODEL || 'gemini-2.5-flash',
    displayName: 'Gemini 2.5 Flash',
  },
  'Gemini Pro': {
    provider: 'google',
    model: 'gemini-1.5-pro',
    displayName: 'Gemini 1.5 Pro',
  },
  
  // OpenAI
  'GPT-4': {
    provider: 'openai',
    model: 'gpt-4-turbo-preview',
    displayName: 'GPT-4 Turbo',
  },
  'GPT-5': {
    provider: 'openai',
    model: 'gpt-4o',  // GPT-5 doesn't exist yet, using GPT-4o as latest
    displayName: 'GPT-4o (Latest)',
  },
  'GPT-4o': {
    provider: 'openai',
    model: 'gpt-4o',
    displayName: 'GPT-4o',
  },
  
  // Anthropic Claude
  'Claude': {
    provider: 'anthropic',
    model: 'claude-3-5-sonnet-20241022',
    displayName: 'Claude 3.5 Sonnet',
  },
  'Claude Sonnet 3.5': {
    provider: 'anthropic',
    model: 'claude-3-5-sonnet-20241022',
    displayName: 'Claude 3.5 Sonnet',
  },
  'Claude Opus 3': {
    provider: 'anthropic',
    model: 'claude-3-opus-20240229',
    displayName: 'Claude 3 Opus',
  },

  // Azure AI Foundry (GPT and Claude via Azure)
  'Azure GPT-4o': {
    provider: 'azure_foundry',
    model: 'gpt-4o',
    displayName: 'Azure AI Foundry GPT-4o',
  },
  'Azure Claude': {
    provider: 'azure_foundry',
    model: process.env.AZURE_OPENAI_MODEL || 'claude-sonnet-4-20250514',
    displayName: 'Azure AI Foundry Claude',
  },
};

/**
 * Get model configuration from UI selection
 */
export function getModelConfig(uiModelName: string): ModelConfig {
  const config = MODEL_MAPPINGS[uiModelName];
  
  if (!config) {
    console.warn(`⚠️ Unknown model "${uiModelName}", falling back to Gemini Flash`);
    return MODEL_MAPPINGS['Gemini Flash'];
  }
  
  return config;
}

/**
 * Get all available model names for UI
 */
export function getAvailableModels(): string[] {
  return Object.keys(MODEL_MAPPINGS);
}

/**
 * Check if a provider has valid API key
 */
export function hasValidApiKey(provider: 'openai' | 'google' | 'anthropic' | 'azure_foundry'): boolean {
  switch (provider) {
    case 'openai':
      return !!process.env.OPENAI_API_KEY;
    case 'google':
      return !!process.env.GOOGLE_API_KEY;
    case 'anthropic':
      return !!process.env.ANTHROPIC_API_KEY;
    case 'azure_foundry':
      return !!(process.env.AZURE_OPENAI_ENDPOINT && process.env.AZURE_OPENAI_API_KEY);
    default:
      return false;
  }
}

/**
 * Get fallback model if primary is not available
 */
export function getFallbackModel(primaryModel: string): ModelConfig {
  const primary = getModelConfig(primaryModel);
  
  // If primary has valid key, return it
  if (hasValidApiKey(primary.provider)) {
    return primary;
  }
  
  // Try fallback chain: Azure -> Google -> OpenAI -> Anthropic
  if (hasValidApiKey('azure_foundry')) {
    return MODEL_MAPPINGS['Azure GPT-4o'];
  }

  if (hasValidApiKey('google')) {
    return MODEL_MAPPINGS['Gemini Flash'];
  }
  
  if (hasValidApiKey('openai')) {
    return MODEL_MAPPINGS['GPT-4'];
  }
  
  if (hasValidApiKey('anthropic')) {
    return MODEL_MAPPINGS['Claude'];
  }
  
  // Last resort: return Google (will fail, but at least explicit)
  console.error('❌ No valid API keys found for any provider!');
  return MODEL_MAPPINGS['Gemini Flash'];
}
