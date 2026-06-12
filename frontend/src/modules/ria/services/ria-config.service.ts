/**
 * ZenRia Configuration Service
 *
 * Persists ZenRia UI settings on the Common Backend at
 * `GET/PUT /api/users/me/preferences`. The chosen provider/model are display
 * preferences only — the backend resolves the tenant's stored LLM config
 * server-side, so raw keys never live in the browser.
 */

import { apiGet, apiPut } from "@/lib/apiClient";
import { getConfiguredLLMProviders } from "@/modules/integrations/services/integration.service";
import { getSectorConfig } from "@/modules/sector";
import type { SectorId } from "@/modules/sector";
import type { RAGMode, RiaChatMessage } from "./ria.service";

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

interface BackendPreferencesDTO {
  sector: string | null;
  riaConfig: RiaConfig | null;
  riaRagMode: RAGMode | null;
  riaChat: RiaChatMessage[] | null;
  updatedAt: string;
}

/* ── In-memory cache ───────────────────────────────────────────────────────── */

let _cache: BackendPreferencesDTO | null = null;
let _hydration: Promise<BackendPreferencesDTO | null> | null = null;

async function hydrate(): Promise<BackendPreferencesDTO | null> {
  if (_cache) return _cache;
  if (_hydration) return _hydration;
  _hydration = (async () => {
    try {
      const prefs = await apiGet<BackendPreferencesDTO>("/users/me/preferences");
      _cache = prefs;
      return prefs;
    } catch {
      return null;
    } finally {
      _hydration = null;
    }
  })();
  return _hydration;
}

/** Ensure the local cache is populated. Safe to call repeatedly. */
export async function hydrateUserPreferences(): Promise<void> {
  await hydrate();
}

/* ── RIA config (LLM provider/model + KB domains) ──────────────────────────── */

export async function getRiaConfig(): Promise<RiaConfig | null> {
  const prefs = await hydrate();
  return prefs?.riaConfig ?? null;
}

export function getRiaConfigCached(): RiaConfig | null {
  return _cache?.riaConfig ?? null;
}

export async function saveRiaConfig(config: RiaConfig): Promise<void> {
  const stamped = { ...config, updatedAt: new Date().toISOString() };
  try {
    const updated = await apiPut<BackendPreferencesDTO>("/users/me/preferences", {
      riaConfig: stamped,
    });
    _cache = updated;
  } catch {
    if (_cache) _cache = { ..._cache, riaConfig: stamped };
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("ria-config-changed"));
  }
}

export async function clearRiaConfig(): Promise<void> {
  try {
    const updated = await apiPut<BackendPreferencesDTO>("/users/me/preferences", {
      riaConfig: null,
    });
    _cache = updated;
  } catch {
    if (_cache) _cache = { ..._cache, riaConfig: null };
  }
}

/* ── RAG mode ──────────────────────────────────────────────────────────────── */

export async function getRiaRagMode(): Promise<RAGMode> {
  const prefs = await hydrate();
  return prefs?.riaRagMode ?? "balanced";
}

export function getRiaRagModeCached(): RAGMode {
  return _cache?.riaRagMode ?? "balanced";
}

export async function setRiaRagMode(mode: RAGMode): Promise<void> {
  try {
    const updated = await apiPut<BackendPreferencesDTO>("/users/me/preferences", {
      riaRagMode: mode,
    });
    _cache = updated;
  } catch {
    if (_cache) _cache = { ..._cache, riaRagMode: mode };
  }
}

/* ── Chat history ──────────────────────────────────────────────────────────── */

export async function getRiaChat(): Promise<RiaChatMessage[]> {
  const prefs = await hydrate();
  return prefs?.riaChat ?? [];
}

export function getRiaChatCached(): RiaChatMessage[] {
  return _cache?.riaChat ?? [];
}

export async function saveRiaChat(messages: RiaChatMessage[]): Promise<void> {
  const trimmed = messages.slice(-100);
  try {
    const updated = await apiPut<BackendPreferencesDTO>("/users/me/preferences", {
      riaChat: trimmed,
    });
    _cache = updated;
  } catch {
    if (_cache) _cache = { ..._cache, riaChat: trimmed };
  }
}

export async function clearRiaChat(): Promise<void> {
  try {
    const updated = await apiPut<BackendPreferencesDTO>("/users/me/preferences", {
      riaChat: [],
    });
    _cache = updated;
  } catch {
    if (_cache) _cache = { ..._cache, riaChat: [] };
  }
}

/* ── Sector (read/write on backend prefs) ──────────────────────────────────── */

export async function getStoredSector(): Promise<string | null> {
  const prefs = await hydrate();
  return prefs?.sector ?? null;
}

export function getStoredSectorCached(): string | null {
  return _cache?.sector ?? null;
}

export async function setStoredSector(sectorId: string | null): Promise<void> {
  try {
    const updated = await apiPut<BackendPreferencesDTO>("/users/me/preferences", {
      sector: sectorId,
    });
    _cache = updated;
  } catch {
    if (_cache) _cache = { ..._cache, sector: sectorId };
  }
}

/* ── Validation ────────────────────────────────────────────────────────────── */

export function isRiaConfigured(): boolean {
  const config = getRiaConfigCached();
  return !!(config?.providerId && config?.model);
}

export function getRiaConfigErrors(): string[] {
  const errors: string[] = [];
  const providers = getConfiguredLLMProviders();
  if (providers.length === 0) {
    errors.push("No LLM providers configured. Go to Integrations to add one.");
    return errors;
  }
  const config = getRiaConfigCached();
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
export async function autoInitRiaConfig(sectorId: SectorId | null): Promise<RiaConfig | null> {
  const existing = await getRiaConfig();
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
  await saveRiaConfig(config);
  return config;
}
