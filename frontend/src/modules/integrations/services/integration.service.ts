/**
 * Integration Service
 * Manages LLM API keys and external source connections
 * Stores data in localStorage for persistence
 */

import type { ConnectedLLM, ConnectedSource } from "../types";
import { llmProviders } from "../data";

const LLM_STORAGE_KEY = "zenseai_llm_integrations";
const SOURCES_STORAGE_KEY = "zenseai_source_integrations";

// Store actual API keys separately (not exposed in the UI)
const LLM_KEYS_STORAGE_KEY = "zenseai_llm_api_keys";

export interface LLMApiKeyEntry {
  providerId: string;
  apiKey: string;
  model?: string;
  // Azure AI Foundry extra fields
  endpoint?: string;
  selectedModels?: string[];
}

/**
 * Get all connected LLMs (with masked keys for display)
 */
export function getConnectedLLMs(): ConnectedLLM[] {
  if (typeof window === "undefined") return [];
  
  try {
    const stored = localStorage.getItem(LLM_STORAGE_KEY);
    if (stored) {
      return JSON.parse(stored);
    }
  } catch (error) {
    console.error("Error reading LLM integrations:", error);
  }
  
  return [];
}

/**
 * Save connected LLMs (with masked keys)
 */
export function saveConnectedLLMs(llms: ConnectedLLM[]): void {
  if (typeof window === "undefined") return;
  
  try {
    localStorage.setItem(LLM_STORAGE_KEY, JSON.stringify(llms));
  } catch (error) {
    console.error("Error saving LLM integrations:", error);
  }
}

/**
 * Get the actual API key for a provider (not masked)
 */
export function getLLMApiKey(providerId: string): string | null {
  if (typeof window === "undefined") return null;
  
  try {
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    if (stored) {
      const keys: Record<string, LLMApiKeyEntry> = JSON.parse(stored);
      return keys[providerId]?.apiKey || null;
    }
  } catch (error) {
    console.error("Error reading LLM API key:", error);
  }
  
  return null;
}

/**
 * Get the configured model for a provider
 */
export function getLLMModel(providerId: string): string | null {
  if (typeof window === "undefined") return null;
  
  try {
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    if (stored) {
      const keys: Record<string, LLMApiKeyEntry> = JSON.parse(stored);
      return keys[providerId]?.model || null;
    }
  } catch (error) {
    console.error("Error reading LLM model:", error);
  }
  
  return null;
}

/**
 * Save an API key for a provider
 */
export function saveLLMApiKey(
  providerId: string,
  apiKey: string,
  model?: string,
  extraConfig?: { endpoint?: string; selectedModels?: string[] },
): void {
  if (typeof window === "undefined") return;

  try {
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    const keys: Record<string, LLMApiKeyEntry> = stored ? JSON.parse(stored) : {};

    keys[providerId] = {
      providerId,
      apiKey,
      model,
      ...extraConfig,
    };

    localStorage.setItem(LLM_KEYS_STORAGE_KEY, JSON.stringify(keys));
  } catch (error) {
    console.error("Error saving LLM API key:", error);
  }
}

/**
 * Update just the default model for a provider (without changing API key or other settings)
 */
export function updateLLMDefaultModel(providerId: string, model: string): void {
  if (typeof window === "undefined") return;

  try {
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    if (stored) {
      const keys: Record<string, LLMApiKeyEntry> = JSON.parse(stored);
      if (keys[providerId]) {
        keys[providerId].model = model;
        localStorage.setItem(LLM_KEYS_STORAGE_KEY, JSON.stringify(keys));
      }
    }
  } catch (error) {
    console.error("Error updating LLM default model:", error);
  }
}

/**
 * Get extra config for a provider (Azure endpoint and selectedModels)
 */
export function getLLMExtraConfig(providerId: string): { endpoint?: string; selectedModels?: string[] } | null {
  if (typeof window === "undefined") return null;

  try {
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    if (stored) {
      const keys: Record<string, LLMApiKeyEntry> = JSON.parse(stored);
      const entry = keys[providerId];
      if (entry) {
        return {
          endpoint: entry.endpoint,
          selectedModels: entry.selectedModels,
        };
      }
    }
  } catch (error) {
    console.error("Error reading LLM extra config:", error);
  }

  return null;
}

/**
 * Delete an API key for a provider
 */
export function deleteLLMApiKey(providerId: string): void {
  if (typeof window === "undefined") return;
  
  try {
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    if (stored) {
      const keys: Record<string, LLMApiKeyEntry> = JSON.parse(stored);
      delete keys[providerId];
      localStorage.setItem(LLM_KEYS_STORAGE_KEY, JSON.stringify(keys));
    }
  } catch (error) {
    console.error("Error deleting LLM API key:", error);
  }
}

// ─── Multi-Provider Support ───────────────────────────────────────────────────

export interface ConfiguredProvider {
  providerId: string;
  providerName: string;
  apiKey: string;
  endpoint?: string;
  availableModels: string[];
  defaultModel: string;
}

/**
 * Returns ALL configured LLM providers with valid API keys.
 * For Azure Foundry, availableModels = the user's selectedModels.
 * For all others, availableModels = the saved default model (single-item array) or provider catalog.
 */
export function getConfiguredLLMProviders(): ConfiguredProvider[] {
  const llms = getConnectedLLMs();
  const result: ConfiguredProvider[] = [];

  for (const llm of llms) {
    const apiKey = getLLMApiKey(llm.id);
    if (!apiKey) continue;

    const savedModel = getLLMModel(llm.id);
    const extra = getLLMExtraConfig(llm.id);

    let availableModels: string[];
    if (llm.id === "azure-foundry") {
      availableModels = extra?.selectedModels ?? [];
      if (availableModels.length === 0) continue; // skip unconfigured Foundry
    } else {
      availableModels = savedModel ? [savedModel, ...llm.models.filter(m => m !== savedModel)] : llm.models;
    }

    const defaultModel = savedModel ?? availableModels[0];

    result.push({
      providerId: llm.id,
      providerName: llm.name,
      apiKey,
      endpoint: extra?.endpoint,
      availableModels,
      defaultModel,
    });
  }

  return result;
}

/**
 * Get full LLM config for a specific provider by ID.
 * Returns null if that provider is not configured.
 */
export function getLLMConfigForProvider(providerId: string): {
  providerId: string;
  apiKey: string;
  model: string;
  endpoint?: string;
} | null {
  const providers = getConfiguredLLMProviders();
  const p = providers.find(x => x.providerId === providerId);
  if (!p) return null;
  return {
    providerId: p.providerId,
    apiKey: p.apiKey,
    model: p.defaultModel,
    endpoint: p.endpoint,
  };
}

/**
 * Get the default/primary LLM configuration.
 * @deprecated Use getConfiguredLLMProviders() + getLLMConfigForProvider() for multi-provider support.
 * Kept for backward-compat during migration.
 */
export function getDefaultLLMConfig(): {
  providerId: string;
  apiKey: string;
  model: string;
  endpoint?: string;
} | null {
  const providers = getConfiguredLLMProviders();
  if (providers.length === 0) return null;
  const p = providers[0];
  return {
    providerId: p.providerId,
    apiKey: p.apiKey,
    model: p.defaultModel,
    endpoint: p.endpoint,
  };
}

/**
 * Get the available models for the first configured LLM provider.
 * For Azure Foundry returns only selectedModels; for others returns provider catalog.
 * @deprecated Use getConfiguredLLMProviders() for multi-provider support.
 */
export function getAvailableLLMModels(): { providerId: string; providerName: string; models: string[] } | null {
  const providers = getConfiguredLLMProviders();
  if (providers.length === 0) return null;
  const p = providers[0];
  return {
    providerId: p.providerId,
    providerName: p.providerName,
    models: p.availableModels,
  };
}

/**
 * Check if any LLM is configured
 */
export function hasLLMConfigured(): boolean {
  const llms = getConnectedLLMs();
  return llms.length > 0 && llms.some(l => getLLMApiKey(l.id));
}

// ─── External Sources ───────────────────────────────────────────────────────

/**
 * Get all connected external sources
 */
export function getConnectedSources(): ConnectedSource[] {
  if (typeof window === "undefined") return [];
  
  try {
    const stored = localStorage.getItem(SOURCES_STORAGE_KEY);
    if (stored) {
      return JSON.parse(stored);
    }
  } catch (error) {
    console.error("Error reading source integrations:", error);
  }
  
  return [];
}

/**
 * Save connected external sources
 */
export function saveConnectedSources(sources: ConnectedSource[]): void {
  if (typeof window === "undefined") return;
  
  try {
    localStorage.setItem(SOURCES_STORAGE_KEY, JSON.stringify(sources));
  } catch (error) {
    console.error("Error saving source integrations:", error);
  }
}
