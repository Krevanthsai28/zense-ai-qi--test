/**
 * Integration Service
 *
 * The Node/Express backend is the source of truth for tenant-scoped LLM
 * configurations (encrypted at rest). The browser keeps a process-memory
 * cache of masked hints + non-secret metadata, hydrated from the backend
 * on app boot via `loadLLMConfigsFromBackend()`. Nothing about LLM configs
 * is persisted to localStorage. External-source connections still live in
 * localStorage for now.
 */

import type { ConnectedLLM, ConnectedSource } from "../types";
import { llmProviders } from "../data";
import { apiDelete, apiGet, apiPost, apiPut, ApiRequestError } from "@/lib/apiClient";

const SOURCES_STORAGE_KEY = "zenseai_source_integrations";

// In-memory masked-config cache; dispatches a window event on change so React
// components can re-render. Lives for the page session only.
let connectedLLMsCache: ConnectedLLM[] = [];
const LLM_CACHE_CHANGED_EVENT = "zenseai-llm-cache-changed";

/** FE provider id → backend kebab code. Identity for ones that already match. */
const BACKEND_LLM_CODE_MAP: Record<string, string> = {
  gemini: "google",
  google: "google",
  openai: "openai",
  claude: "anthropic",
  anthropic: "anthropic",
  llama: "meta-llama",
  "meta-llama": "meta-llama",
  mistral: "mistral",
  cohere: "cohere",
  "azure-foundry": "azure-foundry",
};

function toBackendLLMCode(providerId: string): string | null {
  const norm = (providerId || "").trim().toLowerCase();
  return BACKEND_LLM_CODE_MAP[norm] ?? null;
}

interface BackendLLMConfigDTO {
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
}

interface BackendLLMProviderWithConfigDTO {
  id: string;
  code: string;
  name: string;
  description: string | null;
  supportedModels: string[];
  defaultModel: string | null;
  requiresEndpoint: boolean;
  supportsEmbeddings: boolean;
  isActive: boolean;
  config: BackendLLMConfigDTO | null;
}

async function pushLLMConfigToBackend(
  providerId: string,
  apiKey: string | undefined,
  model?: string,
  extraConfig?: {
    endpoint?: string;
    selectedModels?: string[];
    embeddingModel?: string;
    embeddingEndpoint?: string;
    evaluationModel?: string;
    isDefault?: boolean;
    isEvaluationDefault?: boolean;
  },
): Promise<void> {
  const code = toBackendLLMCode(providerId);
  if (!code) return;
  const body: Record<string, unknown> = {};
  // Empty string is treated as "no change" — backend's upsert preserves the
  // existing encrypted key in that case.
  if (apiKey !== undefined && apiKey.length > 0) body.apiKey = apiKey;
  if (model !== undefined) body.model = model;
  if (extraConfig?.endpoint !== undefined) body.endpoint = extraConfig.endpoint;
  if (extraConfig?.selectedModels !== undefined) body.selectedModels = extraConfig.selectedModels;
  if (extraConfig?.embeddingModel !== undefined) body.embeddingModel = extraConfig.embeddingModel;
  if (extraConfig?.embeddingEndpoint !== undefined)
    body.embeddingEndpoint = extraConfig.embeddingEndpoint;
  if (extraConfig?.evaluationModel !== undefined) body.evaluationModel = extraConfig.evaluationModel;
  if (extraConfig?.isDefault !== undefined) body.isDefault = extraConfig.isDefault;
  if (extraConfig?.isEvaluationDefault !== undefined)
    body.isEvaluationDefault = extraConfig.isEvaluationDefault;
  await apiPut(`/integrations/llm/${code}`, body);
}

async function removeLLMConfigFromBackend(providerId: string): Promise<void> {
  const code = toBackendLLMCode(providerId);
  if (!code) return;
  try {
    await apiDelete(`/integrations/llm/${code}`);
  } catch (err) {
    // Already absent on backend — fine for delete.
    if (err instanceof ApiRequestError && err.status === 404) return;
    throw err;
  }
}

/**
 * Pull all LLM provider configs from the Node backend and return them.
 * Returns null if the backend is unreachable (caller falls back to localStorage).
 */
export async function fetchLLMProvidersFromBackend(): Promise<
  BackendLLMProviderWithConfigDTO[] | null
> {
  try {
    return await apiGet<BackendLLMProviderWithConfigDTO[]>("/integrations/llm");
  } catch {
    return null;
  }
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

/** Get all connected LLMs (masked) — reads the in-memory cache. */
export function getConnectedLLMs(): ConnectedLLM[] {
  return connectedLLMsCache;
}

/** Update the in-memory cache and notify subscribers. No localStorage writes. */
export function saveConnectedLLMs(llms: ConnectedLLM[]): void {
  connectedLLMsCache = llms;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(LLM_CACHE_CHANGED_EVENT));
  }
}

/** Subscribe to cache changes — returns an unsubscribe fn. */
export function onConnectedLLMsChange(handler: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(LLM_CACHE_CHANGED_EVENT, handler);
  return () => window.removeEventListener(LLM_CACHE_CHANGED_EVENT, handler);
}

/** Whether a provider is configured (has a stored backend config). */
export function isLLMProviderConfigured(providerId: string): boolean {
  const normalized = normalizeProviderId(providerId);
  const llms = getConnectedLLMs();
  return llms.some(
    (l) => normalizeProviderId(l.id) === normalized && !!l.apiKeyMasked,
  );
}

/** Get the configured chat model for a provider, from the masked-display cache. */
export function getLLMModel(providerId: string): string | null {
  if (typeof window === "undefined") return null;
  const normalized = normalizeProviderId(providerId);
  const llms = getConnectedLLMs();
  const entry = llms.find((l) => normalizeProviderId(l.id) === normalized);
  return entry?.model ?? null;
}

/**
 * Save an API key (and/or model + extra config) for a provider.
 *
 * The Node backend is the single source of truth — keys are encrypted at
 * rest and never returned to the browser. Pass an empty `apiKey` to update
 * model/extraConfig without touching the stored key.
 */
export async function saveLLMApiKey(
  providerId: string,
  apiKey: string,
  model?: string,
  extraConfig?: { endpoint?: string; selectedModels?: string[]; embeddingModel?: string },
): Promise<{ synced: boolean; error?: string }> {
  if (typeof window === "undefined") return { synced: false, error: "SSR" };

  const normalizedProviderId = normalizeProviderId(providerId);
  try {
    await pushLLMConfigToBackend(
      normalizedProviderId,
      apiKey,
      model,
      extraConfig,
    );
    return { synced: true };
  } catch (err) {
    console.error("[Integration] Failed to save LLM config:", err);
    return { synced: false, error: String(err) };
  }
}

/**
 * Update the default chat model for a provider — fire-and-forget; the backend
 * is the source of truth.  Also patches the in-memory cache so the UI reflects
 * the change instantly (cache-change event triggers component re-renders).
 */
export function updateLLMDefaultModel(providerId: string, model: string): void {
  if (typeof window === "undefined") return;
  const normalizedProviderId = normalizeProviderId(providerId);

  // Patch the in-memory cache immediately so getLLMModel() returns the new
  // value and any subscribed components re-render via the cache-changed event.
  const updated = connectedLLMsCache.map((l) =>
    normalizeProviderId(l.id) === normalizedProviderId ? { ...l, model } : l,
  );
  saveConnectedLLMs(updated);

  pushLLMConfigToBackend(normalizedProviderId, undefined, model).catch((err) =>
    console.error("[Integration] Failed to update default model:", err),
  );
}

/**
 * Update the evaluation model for a provider (for LLM-as-a-Judge scoring).
 * Pass `undefined` to clear it.
 */
export function updateLLMEvaluationModel(providerId: string, model: string | undefined): void {
  if (typeof window === "undefined") return;
  const normalizedProviderId = normalizeProviderId(providerId);
  const code = toBackendLLMCode(normalizedProviderId);
  if (!code) return;

  // Patch the in-memory cache so the UI updates immediately.
  const updated = connectedLLMsCache.map((l) =>
    normalizeProviderId(l.id) === normalizedProviderId
      ? { ...l, extraConfig: { ...l.extraConfig, evaluationModel: model } }
      : l,
  );
  saveConnectedLLMs(updated);

  // Sending `null` clears the field on the backend; backend zod allows nullable.
  apiPut(`/integrations/llm/${code}`, { evaluationModel: model ?? null }).catch((err) =>
    console.error("[Integration] Failed to update evaluation model:", err),
  );
}

/** Read extraConfig (endpoint, embedding model, eval model, …) from masked cache. */
export function getLLMExtraConfig(providerId: string): {
  endpoint?: string;
  selectedModels?: string[];
  embeddingModel?: string;
  embeddingEndpoint?: string;
  evaluationModel?: string;
} | null {
  if (typeof window === "undefined") return null;
  const normalized = normalizeProviderId(providerId);
  const llms = getConnectedLLMs();
  const entry = llms.find((l) => normalizeProviderId(l.id) === normalized);
  if (!entry?.extraConfig) return null;
  return { ...entry.extraConfig };
}

/** Delete the stored config for a provider on the Node backend. */
export function deleteLLMApiKey(providerId: string): void {
  if (typeof window === "undefined") return;
  const normalizedProviderId = normalizeProviderId(providerId);
  removeLLMConfigFromBackend(normalizedProviderId).catch((err) => {
    console.error("[Integration] Backend delete failed:", err);
  });
}


/**
 * Load LLM provider list from the Node backend (the source of truth) and
 * reconcile the masked-display cache (`zenseai_llm_integrations`). Returns
 * `true` if at least one configured provider was found.
 */
export async function loadLLMConfigsFromBackend(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const providers = await fetchLLMProvidersFromBackend();
  if (!providers) return false;

  const configured = providers.filter((p) => p.config !== null);
  if (configured.length === 0) return false;

  // Reverse map: backend kebab code → FE id (first match wins).
  const reverseMap: Record<string, string> = {};
  for (const [feId, beCode] of Object.entries(BACKEND_LLM_CODE_MAP)) {
    if (!(beCode in reverseMap)) reverseMap[beCode] = feId;
  }

  const existing = getConnectedLLMs();
  const merged: ConnectedLLM[] = [...existing];

  for (const p of configured) {
    if (!p.config) continue;
    const feId = reverseMap[p.code] ?? p.code;
    const catalogProvider = llmProviders.find((lp) => normalizeProviderId(lp.id) === feId);
    if (!catalogProvider) continue;

    const existingIdx = merged.findIndex((m) => normalizeProviderId(m.id) === feId);
    const updated: ConnectedLLM = {
      ...catalogProvider,
      apiKeyMasked: p.config.apiKeyHint,
      ...(p.config.model !== null && { model: p.config.model }),
      extraConfig: {
        ...(p.config.endpoint !== null && { endpoint: p.config.endpoint }),
        ...(p.config.selectedModels !== null && { selectedModels: p.config.selectedModels }),
        ...(p.config.embeddingModel !== null && { embeddingModel: p.config.embeddingModel }),
        ...(p.config.embeddingEndpoint !== null && { embeddingEndpoint: p.config.embeddingEndpoint }),
        ...(p.config.evaluationModel !== null && { evaluationModel: p.config.evaluationModel }),
      },
    };
    if (existingIdx >= 0) merged[existingIdx] = updated;
    else merged.push(updated);
  }

  saveConnectedLLMs(merged);
  return true;
}

// ─── Multi-Provider Support ───────────────────────────────────────────────────

export interface ConfiguredProvider {
  providerId: string;
  providerName: string;
  endpoint?: string;
  availableModels: string[];
  defaultModel: string;
}

/**
 * Returns all LLM providers the tenant has configured (derived from the masked
 * cache populated by the Node backend). Raw API keys are NOT included — the
 * backend resolves credentials server-side for any actual LLM call.
 */
export function getConfiguredLLMProviders(): ConfiguredProvider[] {
  const llms = getConnectedLLMs();
  const result: ConfiguredProvider[] = [];

  for (const llm of llms) {
    if (!llm.apiKeyMasked) continue;

    const normalizedProviderId = normalizeProviderId(llm.id);
    const savedModel = llm.model ?? null;
    const extra = llm.extraConfig ?? {};

    let availableModels: string[];
    if (normalizedProviderId === "azure-foundry") {
      const EMBEDDING_PATTERNS = ["text-embedding-", "cohere-embed-", "embedding-ada-"];
      availableModels = (extra.selectedModels ?? []).filter(
        (m) => !EMBEDDING_PATTERNS.some((p) => m.toLowerCase().includes(p)),
      );
      if (availableModels.length === 0) continue;
    } else {
      availableModels = savedModel
        ? [savedModel, ...llm.models.filter((m) => m !== savedModel)]
        : llm.models;
    }

    const evalModel = extra.evaluationModel;
    if (evalModel) availableModels = availableModels.filter((m) => m !== evalModel);

    const defaultModel = savedModel ?? availableModels[0];
    if (!defaultModel) continue;

    result.push({
      providerId: normalizedProviderId,
      providerName: llm.name,
      ...(extra.endpoint && { endpoint: extra.endpoint }),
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
  return llms.some((l) => !!l.apiKeyMasked);
}

// ─── LLM Health Validation ───────────────────────────────────────────────────

export type LLMHealthStatus = "idle" | "checking" | "ok" | "error";

export interface LLMHealthResult {
  status: LLMHealthStatus;
  message: string;
  latencyMs?: number;
}

/**
 * Validate an LLM provider via the ZenseAI.QI backend, which proxies to the
 * KB validation endpoint with credentials pulled from the tenant's stored
 * config (so the browser never ships the raw key for validation).
 */
export async function validateLLMProvider(
  providerId: string,
  model: string,
): Promise<LLMHealthResult> {
  const normalizedProviderId = normalizeProviderId(providerId);
  const providerCode = toBackendLLMCode(normalizedProviderId);
  if (!providerCode) {
    return { status: "error", message: "Unsupported provider" };
  }

  try {
    const data = await apiPost<{
      status?: string;
      message?: string;
      latency_ms?: number;
    }>("/integrations/llm/validate", {
      providerCode,
      model,
    });
    return {
      status: data.status === "ok" ? "ok" : "error",
      message: data.message ?? "Unknown",
      latencyMs: data.latency_ms ?? undefined,
    };
  } catch (err) {
    if (err instanceof ApiRequestError) {
      return { status: "error", message: err.message };
    }
    const msg = err instanceof Error ? err.message : "Unknown error";
    if (msg.includes("timeout") || msg.includes("TimeoutError")) {
      return { status: "error", message: "Validation timed out" };
    }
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
 * Discover deployed models from an Azure AI Foundry endpoint via the backend
 * proxy. Pre-save flow: the user supplies endpoint+key in the form before
 * persisting, so credentials must travel in the request body.
 */
export async function discoverAzureModels(
  endpoint: string,
  apiKey: string,
): Promise<AzureDiscoverResult> {
  return apiPost<AzureDiscoverResult>("/integrations/llm/azure/discover-models", {
    endpoint,
    apiKey,
  });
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
  try {
    return await apiPost<{ deployed: string[]; not_deployed: string[] }>(
      "/integrations/llm/azure/validate-deployments",
      { endpoint, apiKey, modelIds },
    );
  } catch {
    // Validation failed — give benefit of the doubt.
    return { deployed: modelIds, not_deployed: [] };
  }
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
 * Fetch available Gemini chat models via the backend proxy.
 */
export async function fetchGeminiModels(
  apiKey: string,
): Promise<GeminiListResult> {
  return apiPost<GeminiListResult>("/integrations/llm/google/list-models", { apiKey });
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
