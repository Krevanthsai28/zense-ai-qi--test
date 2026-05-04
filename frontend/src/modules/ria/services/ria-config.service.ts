/**
 * ZenRia Configuration Service
 *
 * Stores and retrieves ZenRia settings from localStorage.
 * Settings include: LLM provider/model, KB domains, and preferences.
 */

import { getConfiguredLLMProviders, getLLMApiKey, getLLMModel, getLLMExtraConfig } from "@/modules/integrations/services/integration.service";
import { buildEmbeddingIntegration } from "@/app/(dashboard)/knowledge/api";
import { getSectorConfig } from "@/modules/sector";
import type { SectorId } from "@/modules/sector";

const RIA_CONFIG_KEY = "zenseai_ria_config";

/* ── Types ─────────────────────────────────────────────────────────────────── */

export interface RiaConfig {
  /** Selected LLM provider ID (e.g. "azure-foundry", "gemini") */
  providerId: string;
  /** Selected model for chat */
  model: string;
  /** Lightweight model for internal RAG tasks (optional) */
  lightModel?: string;
  /** KB domains to search (sector-aware) */
  kbDomains: string[];
  /** Last updated timestamp */
  updatedAt: string;
}

export interface RiaLLMPayload {
  provider_id: string;
  api_key: string;
  model: string;
  light_model?: string;
  endpoint?: string;
  kb_domains: string[];
  /** Embedding provider config — ensures retrieval uses same vector space as stored items */
  embedding_provider?: string;
  embedding_api_key?: string;
  embedding_model?: string;
  embedding_endpoint?: string;
}

/* ── Persistence ───────────────────────────────────────────────────────────── */

export function getRiaConfig(): RiaConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(RIA_CONFIG_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveRiaConfig(config: RiaConfig): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(RIA_CONFIG_KEY, JSON.stringify({ ...config, updatedAt: new Date().toISOString() }));
  window.dispatchEvent(new Event("ria-config-changed"));
}

export function clearRiaConfig(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(RIA_CONFIG_KEY);
}

/* ── Validation ────────────────────────────────────────────────────────────── */

export function isRiaConfigured(): boolean {
  const config = getRiaConfig();
  if (!config?.providerId || !config?.model) return false;
  // Verify the provider still has a valid API key
  const apiKey = getLLMApiKey(config.providerId);
  return !!apiKey;
}

export function getRiaConfigErrors(): string[] {
  const errors: string[] = [];
  const providers = getConfiguredLLMProviders();
  if (providers.length === 0) {
    errors.push("No LLM providers configured. Go to Integrations to add one.");
    return errors;
  }
  const config = getRiaConfig();
  if (!config) {
    errors.push("ZenRia is not configured. Go to Settings to set up LLM and Knowledge Base.");
    return errors;
  }
  if (!config.providerId || !config.model) {
    errors.push("ZenRia LLM model is not selected. Go to Settings to configure.");
  }
  if (config.providerId) {
    const apiKey = getLLMApiKey(config.providerId);
    if (!apiKey) {
      errors.push(`API key for ${config.providerId} is missing. Re-add it in Integrations.`);
    }
  }
  if (!config.kbDomains || config.kbDomains.length === 0) {
    errors.push("No Knowledge Base domains selected. Go to Settings to configure.");
  }
  return errors;
}

/* ── Build request payload ─────────────────────────────────────────────────── */

export function buildRiaLLMPayload(): RiaLLMPayload | null {
  const config = getRiaConfig();
  if (!config?.providerId || !config?.model) return null;

  const apiKey = getLLMApiKey(config.providerId);
  if (!apiKey) return null;

  const extra = getLLMExtraConfig(config.providerId);

  // Include embedding config so ZenRia queries KB in the same vector space items were stored
  const emb = buildEmbeddingIntegration();

  return {
    provider_id: config.providerId,
    api_key: apiKey,
    model: config.model,
    light_model: config.lightModel || undefined,
    endpoint: extra?.endpoint || undefined,
    kb_domains: config.kbDomains || [],
    embedding_provider: emb?.embedding_provider || undefined,
    embedding_api_key: emb?.azure_api_key || emb?.google_api_key || undefined,
    embedding_model: emb?.azure_model || emb?.google_model || undefined,
    embedding_endpoint: emb?.azure_endpoint || undefined,
  };
}

/* ── Defaults from sector ──────────────────────────────────────────────────── */

export function getDefaultKBDomains(sectorId: SectorId | null): string[] {
  if (!sectorId) return ["global"];
  const config = getSectorConfig(sectorId);
  return config?.kbDomains || ["global"];
}

/**
 * Auto-initialize RIA config from the first available provider + current sector.
 * Only if no config exists yet.
 */
export function autoInitRiaConfig(sectorId: SectorId | null): RiaConfig | null {
  const existing = getRiaConfig();
  if (existing?.providerId && existing?.model) return existing;

  const providers = getConfiguredLLMProviders();
  if (providers.length === 0) return null;

  const provider = providers[0];
  const config: RiaConfig = {
    providerId: provider.providerId,
    model: provider.defaultModel,
    kbDomains: getDefaultKBDomains(sectorId),
    updatedAt: new Date().toISOString(),
  };
  saveRiaConfig(config);
  return config;
}
