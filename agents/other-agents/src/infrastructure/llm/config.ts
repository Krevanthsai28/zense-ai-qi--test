/**
 * Multi-Model LLM Configuration
 * 
 * This file provides configurations for different LLM providers to achieve
 * the highest quality user story evaluation matching the baseline standards.
 */

export interface LLMConfig {
  provider: 'openai' | 'google' | 'anthropic' | 'azure_foundry';
  model: string;
  temperature: number;
  maxTokens: number;
  apiKey?: string;
  baseURL?: string;
}

// PRIMARY CONFIGURATION - Can be switched between OpenAI and Google
// Using temperature 0.1 for consistent analytical depth across all providers
export const PRIMARY_CONFIG: LLMConfig = {
  provider: (process.env.LLM_PROVIDER || 'google') as 'openai' | 'google' | 'anthropic',
  model: process.env.LLM_PROVIDER === 'openai' ? 'gpt-4-turbo-preview' : (process.env.GOOGLE_MODEL || 'gemini-2.5-flash'),
  temperature: 0.1,
  maxTokens: 8000,
};

// ALTERNATIVE HIGH-QUALITY CONFIGURATIONS

// Option 1: GPT-4-turbo (Very recent, excellent quality)
export const GPT4_TURBO_CONFIG: LLMConfig = {
  provider: 'openai',
  model: 'gpt-4-turbo-preview',
  temperature: 0.1,
  maxTokens: 8000,
};

// Option 2: Google Gemini Pro 1.5 (1M+ context, strong reasoning)
export const GEMINI_CONFIG: LLMConfig = {
  provider: 'google',
  model: 'gemini-1.5-pro',
  temperature: 0.1,
  maxTokens: 8000,
  baseURL: 'https://generativelanguage.googleapis.com/v1beta',
};

// Option 3: Claude 3.5 Sonnet (Best-in-class analysis)
export const CLAUDE_CONFIG: LLMConfig = {
  provider: 'anthropic',
  model: 'claude-3-5-sonnet-20241022',
  temperature: 0.1,
  maxTokens: 8000,
  baseURL: 'https://api.anthropic.com',
};

// Option 4: Azure AI Foundry (Enterprise Azure with GPT or Claude)
// NOTE: The canonical AzureFoundryConfig lives in ./azure-foundry.ts.
// This is a simplified LLMConfig alias used only in QUALITY_RECOMMENDATIONS.
const AZURE_FOUNDRY_LLM_CONFIG: LLMConfig = {
  provider: 'azure_foundry',
  model: process.env.AZURE_OPENAI_MODEL || 'gpt-4o',
  temperature: 0.1,
  maxTokens: 8000,
  baseURL: process.env.AZURE_OPENAI_ENDPOINT || '',
  apiKey: process.env.AZURE_OPENAI_API_KEY || '',
};

// FALLBACK CONFIGURATION
export const FALLBACK_CONFIG: LLMConfig = {
  provider: 'openai',
  model: 'gpt-3.5-turbo',
  temperature: 0.1,
  maxTokens: 4000,
};

/**
 * Model Quality Rankings (Based on evaluation capability)
 * 
 * 1. Claude 3.5 Sonnet - Best reasoning and analysis depth
 * 2. GPT-4o - Latest OpenAI, excellent instruction following
 * 3. GPT-4-turbo - Very good quality, stable
 * 4. Gemini Pro 1.5 - Strong reasoning, massive context
 * 5. GPT-3.5-turbo - Basic quality, cost effective
 */

export const QUALITY_RECOMMENDATIONS = {
  "highest_quality": CLAUDE_CONFIG,
  "latest_openai": PRIMARY_CONFIG,
  "cost_effective": GEMINI_CONFIG,
  "stable_reliable": GPT4_TURBO_CONFIG,
  "budget_option": FALLBACK_CONFIG,
  "enterprise_azure": AZURE_FOUNDRY_LLM_CONFIG,
};

/**
 * Instructions for switching models:
 * 
 * To use Google Gemini:
 * 1. npm install @google/generative-ai
 * 2. Set GOOGLE_API_KEY in .env.local
 * 3. Update imports in openai.ts to use googleai.ts
 * 
 * To use Claude:
 * 1. npm install @anthropic-ai/sdk
 * 2. Set ANTHROPIC_API_KEY in .env.local
 * 3. Update imports in openai.ts to use anthropic.ts
 */

export const SETUP_INSTRUCTIONS = {
  gemini: {
    install: "npm install @google/generative-ai",
    env_var: "GOOGLE_API_KEY",
    documentation: "https://ai.google.dev/tutorials/node_quickstart"
  },
  claude: {
    install: "npm install @anthropic-ai/sdk", 
    env_var: "ANTHROPIC_API_KEY",
    documentation: "https://docs.anthropic.com/claude/docs/quickstart"
  },
  openai: {
    install: "npm install openai (already installed)",
    env_var: "OPENAI_API_KEY (already configured)",
    documentation: "https://platform.openai.com/docs/quickstart"
  },
  azure_foundry: {
    install: "No SDK needed - uses fetch API",
    env_var: "AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, AZURE_OPENAI_MODEL",
    documentation: "https://learn.microsoft.com/azure/ai-services/openai/"
  }
};

export default PRIMARY_CONFIG;