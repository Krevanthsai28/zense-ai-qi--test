/**
 * Integration Service — Backend-first architecture
 *
 * LLM configuration AND external source connections (Figma, LambdaTest,
 * Jira, security tools) are stored in the Common Backend's PostgreSQL
 * database, AES-256-GCM encrypted at rest. The frontend never sees raw
 * tokens — only masked hints — and the backend injects credentials into
 * upstream agent calls server-side.
 */

import type { ConnectedLLM, ConnectedSource } from "../types";
import { llmProviders, externalSources } from "../data";
import { apiPost, apiPut, apiDelete, apiGet } from "@/lib/apiClient";

// ── Provider ID mapping (frontend catalog ↔ backend LLMProvider.code) ───────
//
// The frontend catalog (data.ts) uses "gemini", "claude", "llama" while the
// backend seed uses "google", "anthropic", "meta-llama".  These maps bridge
// the two so API calls use the correct backend code.

const FRONTEND_TO_BACKEND: Record<string, string> = {
  gemini: "google",
  claude: "anthropic",
  llama: "meta-llama",
};

const BACKEND_TO_FRONTEND: Record<string, string> = {
  google: "gemini",
  anthropic: "claude",
  "meta-llama": "llama",
};

function toBackendCode(frontendId: string): string {
  return FRONTEND_TO_BACKEND[frontendId] ?? frontendId;
}

function toFrontendId(backendCode: string): string {
  return BACKEND_TO_FRONTEND[backendCode] ?? backendCode;
}

// ── Alias normalisation (legacy IDs → canonical frontend IDs) ───────────────

export interface LLMApiKeyEntry {
  providerId: string;
  apiKey: string;
  model?: string;
  endpoint?: string;
  selectedModels?: string[];
  embeddingModel?: string;
  embeddingEndpoint?: string;
  evaluationModel?: string;
}

const PROVIDER_ID_ALIASES: Record<string, string> = {
  "google-gemini": "gemini",
  google_gemini: "gemini",
  "azure-ai-foundry": "azure-foundry",
  azure_foundry: "azure-foundry",
  // Backend codes → frontend IDs
  google: "gemini",
  anthropic: "claude",
  "meta-llama": "llama",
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

export function onConnectedLLMsChange(cb: () => void): () => void {
  llmChangeListeners.add(cb);
  return () => {
    llmChangeListeners.delete(cb);
  };
}

function notifyLLMChange(): void {
  llmChangeListeners.forEach((cb) => cb());
}

// ── Backend DTO shapes ──────────────────────────────────────────────────────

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
  configuredBy: string | null;
  configuredAt: string;
  updatedAt: string;
}

interface BackendLLMProviderDTO {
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

// ── In-memory cache ─────────────────────────────────────────────────────────
// Populated from GET /api/integrations/llm/ on startup and after mutations.

let _providers: BackendLLMProviderDTO[] = [];

// ── Cache refresh ───────────────────────────────────────────────────────────

/**
 * Refresh the in-memory LLM cache from the Common Backend API.
 * Called by LLMConfigSync on app startup and after every save/delete.
 */
export async function refreshLLMCache(): Promise<boolean> {
  if (typeof window === "undefined") return false;

  try {
    const data = await apiGet<BackendLLMProviderDTO[]>("/integrations/llm/");
    _providers = data;
    notifyLLMChange();
    return true;
  } catch (err) {
    console.warn("[Integration] Failed to load LLM configs from backend:", err);
    return false;
  }
}

// ── Helper: find a provider in the cache ────────────────────────────────────

function findProvider(frontendId: string): BackendLLMProviderDTO | undefined {
  const backendCode = toBackendCode(normalizeProviderId(frontendId));
  return _providers.find((p) => p.code === backendCode);
}

// ── Public read functions (synchronous, read from in-memory cache) ──────────

/**
 * Get all connected LLMs (providers that have a tenant config).
 * Returns display-safe data — no plaintext API keys.
 */
export function getConnectedLLMs(): ConnectedLLM[] {
  if (typeof window === "undefined") return [];

  return _providers
    .filter((p) => p.config !== null)
    .map((p) => {
      const frontendId = toFrontendId(p.code);
      const catalog = llmProviders.find((lp) => lp.id === frontendId);
      return {
        id: frontendId,
        name: catalog?.name ?? p.name,
        description: catalog?.description ?? p.description ?? "",
        logo: catalog?.logo ?? "",
        models:
          frontendId === "azure-foundry"
            ? (p.config!.selectedModels ?? catalog?.models ?? p.supportedModels)
            : (catalog?.models ?? p.supportedModels),
        apiKeyMasked: p.config!.apiKeyHint,
        model: p.config!.model ?? undefined,
        extraConfig: {
          endpoint: p.config!.endpoint ?? undefined,
          selectedModels: p.config!.selectedModels ?? undefined,
          embeddingModel: p.config!.embeddingModel ?? undefined,
          embeddingEndpoint: p.config!.embeddingEndpoint ?? undefined,
          evaluationModel: p.config!.evaluationModel ?? undefined,
        },
      };
    });
}

/**
 * Save connected LLMs — no-op in backend-first architecture.
 * The cache is refreshed from the backend after each mutation.
 */
export function saveConnectedLLMs(_llms: ConnectedLLM[]): void {
  notifyLLMChange();
}

/**
 * Check whether a provider has a stored configuration.
 * Returns a truthy sentinel (not the actual key — keys live server-side only).
 */
export function getLLMApiKey(providerId: string): string | null {
  if (typeof window === "undefined") return null;
  const provider = findProvider(providerId);
  return provider?.config ? "__configured__" : null;
}

/**
 * Get the configured default model for a provider.
 */
export function getLLMModel(providerId: string): string | null {
  if (typeof window === "undefined") return null;
  const provider = findProvider(providerId);
  return provider?.config?.model ?? null;
}

/**
 * Save or update an LLM provider configuration.
 * Persists to the Common Backend (encrypted) and refreshes the local cache.
 */
export async function saveLLMApiKey(
  providerId: string,
  apiKey: string,
  model?: string,
  extraConfig?: {
    endpoint?: string;
    selectedModels?: string[];
    embeddingModel?: string;
    embeddingEndpoint?: string;
    evaluationModel?: string;
  },
): Promise<{ synced: boolean; error?: string }> {
  if (typeof window === "undefined") return { synced: false, error: "SSR" };

  try {
    const normalizedId = normalizeProviderId(providerId);
    const backendCode = toBackendCode(normalizedId);

    await apiPut(`/integrations/llm/${encodeURIComponent(backendCode)}`, {
      apiKey: apiKey || undefined, // empty → backend preserves existing key
      model: model || undefined,
      endpoint: extraConfig?.endpoint || undefined,
      selectedModels: extraConfig?.selectedModels || undefined,
      embeddingModel: extraConfig?.embeddingModel || undefined,
      embeddingEndpoint: extraConfig?.embeddingEndpoint || undefined,
      evaluationModel: extraConfig?.evaluationModel || undefined,
      isEnabled: true,
    });

    // Refresh cache from backend
    await refreshLLMCache();
    return { synced: true };
  } catch (err) {
    console.warn("[Integration] Backend upsert failed:", err);
    return { synced: false, error: String(err) };
  }
}

/**
 * Update the default model for a provider (without changing API key).
 */
export function updateLLMDefaultModel(providerId: string, model: string): void {
  if (typeof window === "undefined") return;

  const normalizedId = normalizeProviderId(providerId);
  const backendCode = toBackendCode(normalizedId);

  // Optimistic cache update
  const provider = _providers.find((p) => p.code === backendCode);
  if (provider?.config) {
    provider.config.model = model;
    notifyLLMChange();
  }

  // Persist to backend
  apiPut(`/integrations/llm/${encodeURIComponent(backendCode)}`, { model }).catch(
    (err) => {
      console.warn("[Integration] Failed to update default model:", err);
    },
  );
}

/**
 * Update the evaluation model for a provider (for LLM-as-a-Judge scoring).
 */
export function updateLLMEvaluationModel(
  providerId: string,
  model: string | undefined,
): void {
  if (typeof window === "undefined") return;

  const normalizedId = normalizeProviderId(providerId);
  const backendCode = toBackendCode(normalizedId);

  // Optimistic cache update
  const provider = _providers.find((p) => p.code === backendCode);
  if (provider?.config) {
    provider.config.evaluationModel = model ?? null;
    notifyLLMChange();
  }

  // Persist to backend
  apiPut(`/integrations/llm/${encodeURIComponent(backendCode)}`, {
    evaluationModel: model ?? null,
  }).catch((err) => {
    console.warn("[Integration] Failed to update evaluation model:", err);
  });
}

/**
 * Get the evaluation/scoring LLM configuration across all providers.
 * Returns null if none configured (agents fall back to generation model).
 *
 * Note: apiKey is always empty — the backend resolves keys server-side.
 */
export function getEvaluationLLMConfig(): {
  providerId: string;
  apiKey: string;
  model: string;
  endpoint?: string;
} | null {
  if (typeof window === "undefined") return null;

  const preferred = preferredProviderId();
  if (preferred) {
    const provider = findProvider(preferred);
    if (provider?.config?.evaluationModel) {
      return {
        providerId: preferred,
        apiKey: "",
        model: provider.config.evaluationModel,
        endpoint: provider.config.endpoint ?? undefined,
      };
    }
  }

  // Search all configured providers
  for (const p of _providers) {
    if (p.config?.evaluationModel) {
      return {
        providerId: toFrontendId(p.code),
        apiKey: "",
        model: p.config.evaluationModel,
        endpoint: p.config.endpoint ?? undefined,
      };
    }
  }

  return null;
}

/**
 * Get extra config for a provider (endpoint, selectedModels, embedding, eval).
 */
export function getLLMExtraConfig(
  providerId: string,
): {
  endpoint?: string;
  selectedModels?: string[];
  embeddingModel?: string;
  embeddingEndpoint?: string;
  evaluationModel?: string;
} | null {
  if (typeof window === "undefined") return null;

  const provider = findProvider(providerId);
  if (!provider?.config) return null;

  return {
    endpoint: provider.config.endpoint ?? undefined,
    selectedModels: provider.config.selectedModels ?? undefined,
    embeddingModel: provider.config.embeddingModel ?? undefined,
    embeddingEndpoint: provider.config.embeddingEndpoint ?? undefined,
    evaluationModel: provider.config.evaluationModel ?? undefined,
  };
}

/**
 * Delete an LLM provider configuration.
 */
export function deleteLLMApiKey(providerId: string): void {
  if (typeof window === "undefined") return;

  const normalizedId = normalizeProviderId(providerId);
  const backendCode = toBackendCode(normalizedId);

  // Optimistic removal from cache
  const provider = _providers.find((p) => p.code === backendCode);
  if (provider) {
    provider.config = null;
    notifyLLMChange();
  }

  // Persist to backend and refresh
  apiDelete(`/integrations/llm/${encodeURIComponent(backendCode)}`)
    .then(() => refreshLLMCache().catch(() => {}))
    .catch((err) => {
      console.warn("[Integration] Backend delete failed:", err);
      // Refresh to restore accurate state
      refreshLLMCache().catch(() => {});
    });
}

// ── Multi-Provider Support ───────────────────────────────────────────────────

export interface ConfiguredProvider {
  providerId: string;
  providerName: string;
  apiKey: string;
  endpoint?: string;
  availableModels: string[];
  defaultModel: string;
}

/**
 * Returns ALL configured LLM providers with valid configs.
 * `apiKey` is always empty — the backend handles key injection.
 */
export function getConfiguredLLMProviders(opts?: { includeEvalModels?: boolean }): ConfiguredProvider[] {
  const result: ConfiguredProvider[] = [];

  for (const p of _providers) {
    if (!p.config || !p.config.isEnabled) continue;

    const frontendId = toFrontendId(p.code);
    const catalog = llmProviders.find((lp) => lp.id === frontendId);

    let availableModels: string[];
    if (frontendId === "azure-foundry") {
      const EMBEDDING_PATTERNS = ["text-embedding-", "cohere-embed-", "embedding-ada-"];
      availableModels = (p.config.selectedModels ?? []).filter(
        (m) => !EMBEDDING_PATTERNS.some((pat) => m.toLowerCase().includes(pat)),
      );
      if (availableModels.length === 0) continue;
    } else {
      const savedModel = p.config.model;
      const providerModels = catalog?.models ?? p.supportedModels;
      availableModels = savedModel
        ? [savedModel, ...providerModels.filter((m) => m !== savedModel)]
        : providerModels;
    }

    // Exclude the evaluation model from the generation model list unless the
    // caller explicitly opts in (e.g. the KB upload panel allows all models).
    const evalModel = p.config.evaluationModel;
    if (evalModel) {
      if (!opts?.includeEvalModels) {
        availableModels = availableModels.filter((m) => m !== evalModel);
      } else if (!availableModels.includes(evalModel)) {
        // Ensure the eval model appears in the list even if it wasn't in the
        // provider's default catalog (common for Azure dedicated deployments).
        availableModels = [...availableModels, evalModel];
      }
    }

    const defaultModel = p.config.model ?? availableModels[0] ?? "";

    result.push({
      providerId: frontendId,
      providerName: catalog?.name ?? p.name,
      apiKey: "", // Keys are server-side only
      endpoint: p.config.endpoint ?? undefined,
      availableModels,
      defaultModel,
    });
  }

  // Sort: default provider first
  const defaultProvider = _providers.find((p) => p.config?.isDefault);
  const defaultFrontendId = defaultProvider
    ? toFrontendId(defaultProvider.code)
    : null;
  if (defaultFrontendId) {
    result.sort((a, b) => {
      if (a.providerId === defaultFrontendId) return -1;
      if (b.providerId === defaultFrontendId) return 1;
      return 0;
    });
  }

  return result;
}

/**
 * Get full LLM config for a specific provider by ID.
 */
export function getLLMConfigForProvider(
  providerId: string,
): {
  providerId: string;
  apiKey: string;
  model: string;
  endpoint?: string;
} | null {
  const providers = getConfiguredLLMProviders();
  const normalizedId = normalizeProviderId(providerId);
  const p = providers.find((x) => x.providerId === normalizedId);
  if (!p) return null;
  return {
    providerId: p.providerId,
    apiKey: "",
    model: p.defaultModel,
    endpoint: p.endpoint,
  };
}

/**
 * @deprecated Use getConfiguredLLMProviders() for multi-provider support.
 */
export function getAvailableLLMModels(): {
  providerId: string;
  providerName: string;
  models: string[];
} | null {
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
 * Return the default LLM provider's metadata.
 * Returns null when no provider is configured.
 */
export function getDefaultLLMConfig(): {
  providerId: string;
  model: string;
  endpoint?: string;
  apiKey?: string;
} | null {
  const providers = getConfiguredLLMProviders();
  if (providers.length === 0) return null;
  const p = providers[0]; // sorted by default preference
  return {
    providerId: p.providerId,
    model: p.defaultModel,
    endpoint: p.endpoint,
  };
}

/** Check if any LLM provider is configured. */
export function hasLLMConfigured(): boolean {
  return _providers.some((p) => p.config !== null && p.config.isEnabled);
}

// ── LLM Health Validation ───────────────────────────────────────────────────

export type LLMHealthStatus = "idle" | "checking" | "ok" | "error";

export interface LLMHealthResult {
  status: LLMHealthStatus;
  message: string;
  latencyMs?: number;
}

/**
 * Validate an LLM provider by issuing a 1-token completion via the backend.
 * The backend resolves the API key from its DB — no keys are sent from the browser.
 */
export async function validateLLMProvider(
  providerId: string,
  model: string,
): Promise<LLMHealthResult> {
  const normalizedId = normalizeProviderId(providerId);
  const backendCode = toBackendCode(normalizedId);

  const provider = findProvider(normalizedId);
  if (!provider?.config) {
    return { status: "error", message: "Provider not configured" };
  }

  try {
    const data = await apiPost<{
      status: string;
      message: string;
      latency_ms?: number;
    }>("/integrations/llm/validate", {
      providerCode: backendCode,
      model,
    });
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
    return { status: "error", message: "Cannot reach validation service" };
  }
}

// ── Azure AI Foundry — Model Discovery ─────────────────────────────────────

export interface AzureDiscoveredModel {
  id: string;
  model: string;
  model_type: string;
  provider: string;
}

export interface AzureDiscoverResult {
  models: AzureDiscoveredModel[];
  endpoint_type: string;
  total: number;
}

export async function discoverAzureModels(
  endpoint: string,
  apiKey: string,
): Promise<AzureDiscoverResult> {
  return apiPost<AzureDiscoverResult>("/integrations/llm/azure/discover-models", {
    endpoint,
    apiKey,
  });
}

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
    return { deployed: modelIds, not_deployed: [] };
  }
}

// ── Google Gemini — List Models ─────────────────────────────────────────────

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

export async function fetchGeminiModels(
  apiKey: string,
): Promise<GeminiListResult> {
  return apiPost<GeminiListResult>("/integrations/llm/google/list-models", {
    apiKey,
  });
}

// ── Azure Model Routing ─────────────────────────────────────────────────────

export interface AzureModelRoute {
  url: string;
  headers: Record<string, string>;
  family: "anthropic" | "openai";
}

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
        Authorization: `Bearer ${apiKey}`,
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

// ── Global LLM Provider Selection ───────────────────────────────────────────

/**
 * Get the globally selected default LLM provider.
 * Reads from the backend cache — the provider with isDefault=true.
 */
export function getGlobalLLMProvider(): string | null {
  if (typeof window === "undefined") return null;
  const defaultProvider = _providers.find((p) => p.config?.isDefault);
  return defaultProvider ? toFrontendId(defaultProvider.code) : null;
}

/**
 * Set the globally selected LLM provider (applies to all agents).
 * Updates the backend (isDefault flag) and refreshes the cache.
 */
export function setGlobalLLMProvider(providerId: string): void {
  if (typeof window === "undefined") return;

  const normalizedId = normalizeProviderId(providerId);
  const backendCode = toBackendCode(normalizedId);

  // Optimistic update
  for (const p of _providers) {
    if (p.config) {
      p.config.isDefault = p.code === backendCode;
    }
  }
  notifyLLMChange();

  // Persist: setting isDefault=true clears others in the same transaction
  apiPut(`/integrations/llm/${encodeURIComponent(backendCode)}`, {
    isDefault: true,
  }).catch((err) => {
    console.warn("[Integration] Failed to set global provider:", err);
  });
}

/**
 * Clear the global LLM provider selection.
 * In backend-first architecture, there's always a default. This is a no-op.
 */
export function clearGlobalLLMProvider(): void {
  // Backend auto-promotes — clearing doesn't make sense. Kept for API compat.
}

// ── External Sources (backend-backed) ───────────────────────────────────────

interface BackendSourceConfigDTO {
  id: string;
  providerCode: string;
  isEnabled: boolean;
  email: string | null;
  apiTokenHint: string;
  baseUrl: string | null;
  extraConfig: Record<string, unknown> | null;
}

interface BackendSourceProviderDTO {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category: string;
  requiresBaseUrl: boolean;
  requiresEmail: boolean;
  config: BackendSourceConfigDTO | null;
}

export interface UpsertSourceInput {
  apiToken?: string;
  email?: string | null;
  baseUrl?: string | null;
  extraConfig?: Record<string, unknown> | null;
  isEnabled?: boolean;
}

let _sourcesCache: BackendSourceProviderDTO[] = [];

function catalogEntry(providerCode: string): { logo: string; description: string; name: string } {
  const fromCatalog = externalSources.find((s) => s.id === providerCode);
  return {
    logo: fromCatalog?.logo ?? "",
    description: fromCatalog?.description ?? "",
    name: fromCatalog?.name ?? providerCode,
  };
}

function toConnectedSource(p: BackendSourceProviderDTO): ConnectedSource | null {
  if (!p.config) return null;
  const meta = catalogEntry(p.code);
  return {
    id: p.code,
    name: meta.name,
    description: meta.description,
    logo: meta.logo,
    category: p.category,
    email: p.config.email ?? p.config.baseUrl ?? "",
    apiTokenMasked: p.config.apiTokenHint,
    baseUrl: p.config.baseUrl ?? undefined,
    sourceConfigId: p.config.id,
  };
}

/** Refresh the in-memory cache from /api/integrations/sources/. */
export async function refreshSourcesCache(): Promise<void> {
  try {
    const data = await apiGet<BackendSourceProviderDTO[]>("/integrations/sources/");
    _sourcesCache = data;
  } catch (err) {
    console.error("Error loading source integrations:", err);
    _sourcesCache = [];
  }
}

/**
 * List of sources the tenant has configured. Returns only providers with an
 * active config; uncached calls trigger a backend refresh.
 *
 * @returns sources whose `apiTokenMasked` is the safe hint only — raw tokens
 *   never leave the backend.
 */
export async function getConnectedSources(): Promise<ConnectedSource[]> {
  if (_sourcesCache.length === 0) await refreshSourcesCache();
  return _sourcesCache.map(toConnectedSource).filter((s): s is ConnectedSource => s !== null);
}

/** Upsert one source's config. Sends the raw token once over TLS; backend encrypts. */
export async function upsertSource(
  providerCode: string,
  input: UpsertSourceInput,
): Promise<void> {
  await apiPut(`/integrations/sources/${providerCode}`, input);
  await refreshSourcesCache();
}

/** Delete the tenant's config for a source provider. */
export async function removeSource(providerCode: string): Promise<void> {
  await apiDelete(`/integrations/sources/${providerCode}`);
  await refreshSourcesCache();
}

// ── Security Tool Helpers ─────────────────────────────────────────────────────

export type SecurityToolId = "owasp-zap" | "burp-suite" | "nuclei";

/**
 * Check whether a security scanning tool has been configured. Reads from the
 * cached backend snapshot — call `refreshSourcesCache()` first when freshness
 * matters (e.g., after the user just saved a config).
 */
export function isSecurityToolConfigured(toolId: SecurityToolId): boolean {
  const provider = _sourcesCache.find((p) => p.code === toolId);
  if (!provider?.config) return false;
  if (toolId === "nuclei") {
    // Nuclei needs only the binary path
    return !!provider.config.baseUrl;
  }
  return !!(provider.config.baseUrl && provider.config.apiTokenHint);
}

/**
 * Auto-populate a security tool's URL (and optional API key) by upserting to
 * the backend. The raw key is sent once over TLS and encrypted at rest.
 */
export async function autoConfigureSecurityTool(
  toolId: SecurityToolId,
  url: string,
  apiKey?: string,
): Promise<void> {
  const input: UpsertSourceInput = { baseUrl: url };
  if (apiKey) input.apiToken = apiKey;
  await upsertSource(toolId, input);
}

// ═══════════════════════════════════════════════════════════════════════
// Backend-synced source integration functions
// ═══════════════════════════════════════════════════════════════════════

/**
 * Save a source integration to the backend (encrypted storage).
 * This is the authoritative store — localStorage is just a UI cache.
 */
export async function saveSourceToBackend(
  providerCode: string,
  input: {
    apiToken?: string;
    email?: string | null;
    baseUrl?: string | null;
    extraConfig?: Record<string, unknown> | null;
    isEnabled?: boolean;
  },
): Promise<void> {
  await apiPut(`/integrations/sources/${providerCode}`, input);
}

/**
 * Delete a source integration from the backend.
 */
export async function deleteSourceFromBackend(providerCode: string): Promise<void> {
  await apiDelete(`/integrations/sources/${providerCode}`);
}

/**
 * Test a source integration connection (Jira-specific for now).
 */
export async function testSourceConnection(
  providerCode: string,
): Promise<{ connected: boolean; user?: string; error?: string }> {
  const { apiGet } = await import("@/lib/apiClient");
  return apiGet(`/integrations/sources/${providerCode}/test`);
}
