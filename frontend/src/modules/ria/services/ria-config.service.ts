/**
 * ZenRia Configuration Service
 *
 * Stores and retrieves ZenRia UI settings from localStorage. The chosen
 * provider/model are display preferences only — the backend resolves the
 * tenant's stored LLM config server-side, so raw keys never live in the
 * browser. KB domains are forwarded per-request.
 */

import { getConfiguredLLMProviders } from "@/modules/integrations/services/integration.service";
import { getSectorConfig } from "@/modules/sector";
import type { SectorId } from "@/modules/sector";

const RIA_CONFIG_KEY = "zenseai_ria_config";

/* ── Types ─────────────────────────────────────────────────────────────────── */

export interface RiaConfig {
  /** Selected LLM provider ID (display preference; resolved server-side). */
  providerId: string;
  /** Selected chat model. */
  model: string;
  /** Lightweight model for internal RAG tasks (optional). */
  lightModel?: string;
  /** KB domains to search (sector-aware). */
  kbDomains: string[];
  /** Last updated timestamp. */
  updatedAt: string;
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
  return !!(config?.providerId && config?.model);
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
  if (!config.kbDomains || config.kbDomains.length === 0) {
    errors.push("No Knowledge Base domains selected. Go to Settings to configure.");
  }
  return errors;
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
