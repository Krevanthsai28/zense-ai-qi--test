/**
 * Integration Service
 * Manages LLM API keys and external source connections
 * Stores data in localStorage AND syncs to Knowledge Base PostgreSQL DB
 * so all backend agents can access the same LLM configuration.
 */

import type { ConnectedLLM, ConnectedSource } from "../types";
import { llmProviders } from "../data";

const LLM_STORAGE_KEY = "zenseai_llm_integrations";
const SOURCES_STORAGE_KEY = "zenseai_source_integrations";

// Store actual API keys separately (not exposed in the UI)
const LLM_KEYS_STORAGE_KEY = "zenseai_llm_api_keys";

// Knowledge Base API base URL (same as KB service)
const KB_API_URL = process.env.NEXT_PUBLIC_KNOWLEDGE_URL || "http://localhost:8009";

export interface LLMApiKeyEntry {
  providerId: string;
  apiKey: string;
  model?: string;
  // Azure AI Foundry extra fields
  endpoint?: string;
  selectedModels?: string[];
  embeddingModel?: string;
  embeddingEndpoint?: string;
  evaluationModel?: string;  // Separate model for scoring/evaluation (LLM-as-a-Judge)
}

const PROVIDER_ID_ALIASES: Record<string, string> = {
  "google-gemini": "gemini",
  "google_gemini": "gemini",
  "azure-ai-foundry": "azure-foundry",
  azure_foundry: "azure-foundry",
};

function normalizeProviderId(providerId: string | null | undefined): string {
  if (!providerId) return "";
  const normalized = providerId.trim();
  return PROVIDER_ID_ALIASES[normalized] ?? normalized;
}

function preferredProviderId(): string {
  return normalizeProviderId(getGlobalLLMProvider());
}

// ── Pub/sub for LLM config changes ──────────────────────────────────────────
const llmChangeListeners = new Set<() => void>();

/**
 * Subscribe to connected-LLM list changes.
 * Returns an unsubscribe function.
 */
export function onConnectedLLMsChange(cb: () => void): () => void {
  llmChangeListeners.add(cb);
  return () => { llmChangeListeners.delete(cb); };
}

function notifyLLMChange(): void {
  llmChangeListeners.forEach((cb) => cb());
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
    notifyLLMChange();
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
    const normalizedProviderId = normalizeProviderId(providerId);
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    if (stored) {
      const keys: Record<string, LLMApiKeyEntry> = JSON.parse(stored);
      return keys[normalizedProviderId]?.apiKey || keys[providerId]?.apiKey || null;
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
    const normalizedProviderId = normalizeProviderId(providerId);
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    if (stored) {
      const keys: Record<string, LLMApiKeyEntry> = JSON.parse(stored);
      return keys[normalizedProviderId]?.model || keys[providerId]?.model || null;
    }
  } catch (error) {
    console.error("Error reading LLM model:", error);
  }
  
  return null;
}

/**
 * Save an API key for a provider
 */
export async function saveLLMApiKey(
  providerId: string,
  apiKey: string,
  model?: string,
  extraConfig?: { endpoint?: string; selectedModels?: string[]; embeddingModel?: string; embeddingEndpoint?: string; evaluationModel?: string },
): Promise<{ synced: boolean; error?: string }> {
  if (typeof window === "undefined") return { synced: false, error: "SSR" };

  try {
    const normalizedProviderId = normalizeProviderId(providerId);
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    const keys: Record<string, LLMApiKeyEntry> = stored ? JSON.parse(stored) : {};

    // Preserve previously-stored fields (e.g. evaluationModel, embeddingEndpoint)
    // that this call may not include, so we don't accidentally wipe them.
    const previous = keys[normalizedProviderId] ?? keys[providerId] ?? {};
    keys[normalizedProviderId] = {
      ...previous,
      providerId: normalizedProviderId,
      apiKey,
      model,
      ...extraConfig,
    };

    localStorage.setItem(LLM_KEYS_STORAGE_KEY, JSON.stringify(keys));

    // Sync to Knowledge Base DB and report status
    try {
      await syncLLMConfigsToDB();
      return { synced: true };
    } catch (err) {
      console.warn("[Integration] Failed to sync LLM config to DB:", err);
      return { synced: false, error: String(err) };
    }
  } catch (error) {
    console.error("Error saving LLM API key:", error);
    return { synced: false, error: String(error) };
  }
}

/**
 * Update just the default model for a provider (without changing API key or other settings)
 */
export function updateLLMDefaultModel(providerId: string, model: string): void {
  if (typeof window === "undefined") return;

  try {
    const normalizedProviderId = normalizeProviderId(providerId);
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    if (stored) {
      const keys: Record<string, LLMApiKeyEntry> = JSON.parse(stored);
      if (keys[normalizedProviderId]) {
        keys[normalizedProviderId].model = model;
        localStorage.setItem(LLM_KEYS_STORAGE_KEY, JSON.stringify(keys));
      }
    }
  } catch (error) {
    console.error("Error updating LLM default model:", error);
  }
}

/**
 * Update the evaluation model for a provider (for LLM-as-a-Judge scoring)
 */
export function updateLLMEvaluationModel(providerId: string, model: string | undefined): void {
  if (typeof window === "undefined") return;

  try {
    const normalizedProviderId = normalizeProviderId(providerId);
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    if (stored) {
      const keys: Record<string, LLMApiKeyEntry> = JSON.parse(stored);
      if (keys[normalizedProviderId]) {
        keys[normalizedProviderId].evaluationModel = model;
        localStorage.setItem(LLM_KEYS_STORAGE_KEY, JSON.stringify(keys));
        // Sync to DB so eval model survives page refresh
        syncLLMConfigsToDB().catch(() => {});
      }
    }
  } catch (error) {
    console.error("Error updating LLM evaluation model:", error);
  }
}

/**
 * Get the evaluation/scoring LLM configuration across all providers.
 * Looks for any provider that has an evaluationModel set.
 * Returns null if none configured (agents should fall back to generation model).
 */
export function getEvaluationLLMConfig(): {
  providerId: string;
  apiKey: string;
  model: string;
  endpoint?: string;
} | null {
  if (typeof window === "undefined") return null;

  try {
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    if (!stored) return null;
    const keys: Record<string, LLMApiKeyEntry> = JSON.parse(stored);

    const preferred = preferredProviderId();
    if (preferred) {
      const preferredEntry = keys[preferred];
      if (preferredEntry?.evaluationModel && preferredEntry.apiKey) {
        return {
          providerId: preferred,
          apiKey: preferredEntry.apiKey,
          model: preferredEntry.evaluationModel,
          endpoint: preferredEntry.endpoint,
        };
      }
      // Preferred provider has no eval model — fall through to search all providers
    }

    const llms = getConnectedLLMs();

    // Find the first provider with an evaluationModel configured
    for (const llm of llms) {
      const entry = keys[normalizeProviderId(llm.id)] ?? keys[llm.id];
      if (entry?.evaluationModel && entry.apiKey) {
        return {
          providerId: normalizeProviderId(llm.id),
          apiKey: entry.apiKey,
          model: entry.evaluationModel,
          endpoint: entry.endpoint,
        };
      }
    }
  } catch (error) {
    console.error("Error reading evaluation LLM config:", error);
  }

  return null;
}

/**
 * Get extra config for a provider (Azure endpoint and selectedModels)
 */
export function getLLMExtraConfig(providerId: string): { endpoint?: string; selectedModels?: string[]; embeddingModel?: string; embeddingEndpoint?: string; evaluationModel?: string } | null {
  if (typeof window === "undefined") return null;

  try {
    const normalizedProviderId = normalizeProviderId(providerId);
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    if (stored) {
      const keys: Record<string, LLMApiKeyEntry> = JSON.parse(stored);
      const entry = keys[normalizedProviderId] ?? keys[providerId];
      if (entry) {
        return {
          endpoint: entry.endpoint,
          selectedModels: entry.selectedModels,
          embeddingModel: entry.embeddingModel,
          embeddingEndpoint: entry.embeddingEndpoint,
          evaluationModel: entry.evaluationModel,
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
    const normalizedProviderId = normalizeProviderId(providerId);
    const stored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    if (stored) {
      const keys: Record<string, LLMApiKeyEntry> = JSON.parse(stored);
      delete keys[normalizedProviderId];
      if (normalizedProviderId !== providerId) delete keys[providerId];
      localStorage.setItem(LLM_KEYS_STORAGE_KEY, JSON.stringify(keys));
    }
    // Sync deletion to DB
    syncLLMConfigsToDB().catch(() => {});
  } catch (error) {
    console.error("Error deleting LLM API key:", error);
  }
}


// ─── DB Sync Functions ────────────────────────────────────────────────────────

/**
 * Sync all LLM configurations from localStorage to the Knowledge Base PostgreSQL DB.
 * Called automatically when saving/deleting API keys.
 */
export async function syncLLMConfigsToDB(): Promise<void> {
  if (typeof window === "undefined") return;

  try {
    const llms = getConnectedLLMs();
    const keysStored = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    const keys: Record<string, LLMApiKeyEntry> = keysStored ? JSON.parse(keysStored) : {};

    const globalProviderId = preferredProviderId();
    const configs = llms
      .filter((llm) => {
        const normalizedProviderId = normalizeProviderId(llm.id);
        return Boolean(keys[normalizedProviderId]?.apiKey || keys[llm.id]?.apiKey);
      })
      .map((llm, index) => {
        const normalizedProviderId = normalizeProviderId(llm.id);
        const entry = keys[normalizedProviderId] ?? keys[llm.id];
        return {
          provider_id: normalizedProviderId,
          provider_name: llm.name,
          api_key: entry.apiKey,
          endpoint: entry.endpoint || null,
          default_model: entry.model || llm.models?.[0] || null,
          available_models: entry.selectedModels || llm.models || [],
          extra_config: {
            ...(entry.selectedModels ? { selectedModels: entry.selectedModels } : {}),
            ...(entry.embeddingModel ? { embeddingModel: entry.embeddingModel } : {}),
            ...(entry.embeddingEndpoint ? { embeddingEndpoint: entry.embeddingEndpoint } : {}),
            ...(entry.evaluationModel ? { evaluationModel: entry.evaluationModel } : {}),
          },
          is_default: globalProviderId ? normalizedProviderId === globalProviderId : index === 0,
        };
      });

    await fetch(`${KB_API_URL}/api/integrations/llm/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(configs),
    });

    console.log("[Integration] Synced LLM configs to DB:", configs.length, "providers");
  } catch (error) {
    console.warn("[Integration] DB sync failed (KB may be offline):", error);
  }
}

/**
 * Load LLM configurations from the Knowledge Base DB and merge into localStorage.
 * Call this on app startup to restore configs from DB.
 */
export async function loadLLMConfigsFromDB(): Promise<boolean> {
  if (typeof window === "undefined") return false;

  try {
    const res = await fetch(`${KB_API_URL}/api/integrations/llm`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return false;

    const data = await res.json();
    const providers = data.providers || [];
    if (providers.length === 0) return false;

    // Merge into localStorage
    const existingKeys = localStorage.getItem(LLM_KEYS_STORAGE_KEY);
    const keys: Record<string, LLMApiKeyEntry> = existingKeys ? JSON.parse(existingKeys) : {};
    const existingLLMs = getConnectedLLMs();

    for (const p of providers) {
      const normalizedProviderId = normalizeProviderId(p.provider_id);
      // Update keys
      keys[normalizedProviderId] = {
        providerId: normalizedProviderId,
        apiKey: p.api_key,
        model: p.default_model || undefined,
        endpoint: p.endpoint || undefined,
        selectedModels: p.extra_config?.selectedModels || p.available_models || [],
        embeddingModel: p.extra_config?.embeddingModel || undefined,
        embeddingEndpoint: p.extra_config?.embeddingEndpoint || undefined,
        evaluationModel: p.extra_config?.evaluationModel || undefined,
      };

      // Ensure provider is in connected LLMs list
      if (!existingLLMs.find((l: ConnectedLLM) => normalizeProviderId(l.id) === normalizedProviderId)) {
        // Find from provider catalog
        const catalogProvider = llmProviders.find((lp) => normalizeProviderId(lp.id) === normalizedProviderId);
        if (catalogProvider) {
          existingLLMs.push({
            ...catalogProvider,
            apiKeyMasked: p.api_key_masked || (p.api_key.slice(0, 4) + "..." + p.api_key.slice(-4)),
            extraConfig: {
              endpoint: p.endpoint || undefined,
              selectedModels: p.extra_config?.selectedModels || p.available_models || [],
            },
          });
        }
      }
    }

    localStorage.setItem(LLM_KEYS_STORAGE_KEY, JSON.stringify(keys));
    saveConnectedLLMs(existingLLMs);

    console.log("[Integration] Loaded LLM configs from DB:", providers.length, "providers");
    return true;
  } catch {
    // KB offline — use localStorage only
    return false;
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
    const normalizedProviderId = normalizeProviderId(llm.id);
    const apiKey = getLLMApiKey(normalizedProviderId);
    if (!apiKey) continue;

    const savedModel = getLLMModel(normalizedProviderId);
    const extra = getLLMExtraConfig(normalizedProviderId);

    let availableModels: string[];
    if (normalizedProviderId === "azure-foundry") {
      const EMBEDDING_PATTERNS = ["text-embedding-", "cohere-embed-", "embedding-ada-"];
      availableModels = (extra?.selectedModels ?? []).filter(
        m => !EMBEDDING_PATTERNS.some(p => m.toLowerCase().includes(p)),
      );
      if (availableModels.length === 0) continue; // skip unconfigured Foundry
    } else {
      availableModels = savedModel ? [savedModel, ...llm.models.filter(m => m !== savedModel)] : llm.models;
    }

    // Exclude the evaluation model — it's reserved for LLM-as-a-Judge scoring
    const evalModel = extra?.evaluationModel;
    if (evalModel) {
      availableModels = availableModels.filter(m => m !== evalModel);
    }

    const defaultModel = savedModel ?? availableModels[0];

    result.push({
      providerId: normalizedProviderId,
      providerName: llm.name,
      apiKey,
      endpoint: extra?.endpoint,
      availableModels,
      defaultModel,
    });
  }

  const selectedProviderId = preferredProviderId();
  if (selectedProviderId) {
    result.sort((a, b) => {
      if (a.providerId === selectedProviderId) return -1;
      if (b.providerId === selectedProviderId) return 1;
      return 0;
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
  const normalizedProviderId = normalizeProviderId(providerId);
  const p = providers.find(x => x.providerId === normalizedProviderId);
  if (!p) return null;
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
 * Return the default (globally-selected or first-configured) LLM provider's
 * metadata.  Returns `null` when no provider is configured.
 *
 * Note: `apiKey` is never available browser-side — the backend decrypts keys
 * in-process.  The field is kept for payload-shape compat but always `undefined`.
 */
export function getDefaultLLMConfig(): {
  providerId: string;
  model: string;
  endpoint?: string;
  apiKey?: string;
} | null {
  const providers = getConfiguredLLMProviders();
  if (providers.length === 0) return null;
  const p = providers[0]; // already sorted by global preference
  return {
    providerId: p.providerId,
    model: p.defaultModel,
    endpoint: p.endpoint,
  };
}

/** Check if any LLM provider is configured (has a stored backend config). */
export function hasLLMConfigured(): boolean {
  const llms = getConnectedLLMs();
  return llms.length > 0 && llms.some(l => getLLMApiKey(l.id));
}

// ─── LLM Health Validation ───────────────────────────────────────────────────

export type LLMHealthStatus = "idle" | "checking" | "ok" | "error";

export interface LLMHealthResult {
  status: LLMHealthStatus;
  message: string;
  latencyMs?: number;
}

/**
 * Validate an LLM provider by calling the Knowledge Base backend,
 * which makes a server-side 1-token completion call (no CORS issues).
 */
export async function validateLLMProvider(
  providerId: string,
  model: string,
): Promise<LLMHealthResult> {
  const providers = getConfiguredLLMProviders();
  const normalizedProviderId = normalizeProviderId(providerId);
  const provider = providers.find(p => p.providerId === normalizedProviderId);
  if (!provider) {
    return { status: "error", message: "Provider not configured" };
  }

  try {
    const res = await fetch(`${KB_API_URL}/api/integrations/llm/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider_id: normalizedProviderId,
        model,
        api_key: provider.apiKey,
        endpoint: provider.endpoint ?? null,
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      return { status: "error", message: `Validation service error (HTTP ${res.status})` };
    }

    const data = await res.json();
    return {
      status: data.status === "ok" ? "ok" : "error",
      message: data.message ?? "Unknown",
      latencyMs: data.latency_ms ?? undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    if (msg.includes("timeout") || msg.includes("TimeoutError")) {
      return { status: "error", message: "Validation timed out" };
    }
    // KB service is down — fall back to "unverified"
    return { status: "error", message: "Cannot reach validation service" };
  }
}

// ─── External Sources ───────────────────────────────────────────────────────

// ─── Azure AI Foundry — Model Discovery ─────────────────────────────────────

export interface AzureDiscoveredModel {
  id: string;          // deployment name or model ID
  model: string;       // underlying model name (e.g. gpt-4o)
  model_type: string;  // chat-completion | embeddings
  provider: string;    // OpenAI, Anthropic, Meta, etc.
}

export interface AzureDiscoverResult {
  models: AzureDiscoveredModel[];
  endpoint_type: string;
  total: number;
}

/**
 * Discover deployed models from an Azure AI Foundry endpoint.
 * Calls the KB backend proxy which queries Azure REST APIs
 * (avoids browser CORS restrictions).
 */
export async function discoverAzureModels(
  endpoint: string,
  apiKey: string,
): Promise<AzureDiscoverResult> {
  const res = await fetch(`${KB_API_URL}/api/integrations/azure/discover-models`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint, api_key: apiKey }),
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Failed to discover models" }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }

  return res.json();
}

/**
 * Validate which model IDs are actually deployed on Azure.
 * Probes each deployment to distinguish deployed (exists) from merely available.
 */
export async function validateAzureDeployments(
  endpoint: string,
  apiKey: string,
  modelIds: string[],
): Promise<{ deployed: string[]; not_deployed: string[] }> {
  const res = await fetch(`${KB_API_URL}/api/integrations/azure/validate-deployments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint, api_key: apiKey, model_ids: modelIds }),
    signal: AbortSignal.timeout(30000),
  });

  if (!res.ok) {
    // If validation fails, return all as deployed (benefit of doubt)
    return { deployed: modelIds, not_deployed: [] };
  }

  return res.json();
}

// ─── Google Gemini — List Models ─────────────────────────────────────────────

export interface GeminiModel {
  id: string;
  display_name: string;
  description: string;
  input_token_limit: number;
  output_token_limit: number;
}

export interface GeminiListResult {
  models: GeminiModel[];
  total: number;
}

/**
 * Fetch available Gemini chat models from Google AI API.
 * Calls the KB backend proxy (avoids browser CORS).
 */
export async function fetchGeminiModels(
  apiKey: string,
): Promise<GeminiListResult> {
  const res = await fetch(`${KB_API_URL}/api/integrations/google/list-models`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ api_key: apiKey }),
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Failed to list models" }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }

  return res.json();
}

// ─── Azure Model Routing ─────────────────────────────────────────────────────

export interface AzureModelRoute {
  /** Full chat completions URL */
  url: string;
  /** Auth headers to use */
  headers: Record<string, string>;
  /** "anthropic" or "openai" */
  family: "anthropic" | "openai";
}

/**
 * Given an Azure base URL, API key, and model ID, returns the correct
 * request URL and auth headers.
 *
 * - Claude models  → {base}/anthropic/v1/messages  + Authorization: Bearer
 * - GPT/other      → {base}/openai/v1/chat/completions  + api-key header
 */
export function getAzureModelRoute(
  baseUrl: string,
  apiKey: string,
  modelId: string,
): AzureModelRoute {
  const base = baseUrl.replace(/\/+$/, "");
  const isClaude = modelId.toLowerCase().includes("claude");

  if (isClaude) {
    return {
      url: `${base}/anthropic/v1/messages`,
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      family: "anthropic",
    };
  }

  return {
    url: `${base}/openai/v1/chat/completions`,
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
    },
    family: "openai",
  };
}

// ─── Global LLM Provider Selection (for all agents in pipeline) ──────────────

const GLOBAL_LLM_PROVIDER_KEY = "zenseai_global_llm_provider";

/**
 * Get the globally selected LLM provider (shared by all agents)
 * Returns the providerId that all agents should use (e.g., "azure-foundry", "gemini")
 */
export function getGlobalLLMProvider(): string | null {
  if (typeof window === "undefined") return null;
  
  try {
    return localStorage.getItem(GLOBAL_LLM_PROVIDER_KEY);
  } catch (error) {
    console.error("Error reading global LLM provider:", error);
  }
  
  return null;
}

/**
 * Set the globally selected LLM provider (applies to all agents in pipeline)
 * This ensures all agents use the same LLM provider and configurations
 */
export function setGlobalLLMProvider(providerId: string): void {
  if (typeof window === "undefined") return;
  
  try {
    localStorage.setItem(GLOBAL_LLM_PROVIDER_KEY, providerId);
    console.log(`[Global LLM] Set global provider to: ${providerId}`);
  } catch (error) {
    console.error("Error setting global LLM provider:", error);
  }
}

/**
 * Clear the global LLM provider selection (revert to per-agent defaults)
 */
export function clearGlobalLLMProvider(): void {
  if (typeof window === "undefined") return;
  
  try {
    localStorage.removeItem(GLOBAL_LLM_PROVIDER_KEY);
  } catch (error) {
    console.error("Error clearing global LLM provider:", error);
  }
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
