import type { SectorConfig, SectorId } from "./types";
import { SECTORS } from "./config";
import {
  getStoredSector,
  getStoredSectorCached,
  setStoredSector,
  hydrateUserPreferences,
} from "@/modules/ria/services/ria-config.service";

function coerceSectorId(value: string | null): SectorId | null {
  if (value && value in SECTORS) return value as SectorId;
  return null;
}

/**
 * Synchronous read from the hydrated user-preferences cache. Returns null
 * until the cache has been populated via `hydrateSector()` or any other
 * `hydrateUserPreferences()` caller.
 */
export function getSelectedSector(): SectorId | null {
  if (typeof window === "undefined") return null;
  return coerceSectorId(getStoredSectorCached());
}

export async function getSelectedSectorAsync(): Promise<SectorId | null> {
  if (typeof window === "undefined") return null;
  return coerceSectorId(await getStoredSector());
}

export async function setSelectedSector(sectorId: SectorId): Promise<void> {
  await setStoredSector(sectorId);
}

export async function clearSelectedSector(): Promise<void> {
  await setStoredSector(null);
}

/** Ensure the user-preferences cache (which holds the sector) is loaded. */
export function hydrateSector(): Promise<void> {
  return hydrateUserPreferences();
}

export function getSectorConfig(sectorId: SectorId): SectorConfig {
  return SECTORS[sectorId];
}

export function isAgentInSector(agentId: string, sectorId: SectorId): boolean {
  return SECTORS[sectorId].agentIds.includes(agentId);
}
