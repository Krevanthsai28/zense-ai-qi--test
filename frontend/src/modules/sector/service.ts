import type { SectorConfig, SectorId } from "./types";
import { SECTORS } from "./config";

const STORAGE_KEY = "zenseai_sector";

export function getSelectedSector(): SectorId | null {
  if (typeof window === "undefined") return null;
  const value = localStorage.getItem(STORAGE_KEY);
  if (value && value in SECTORS) return value as SectorId;
  return null;
}

export function setSelectedSector(sectorId: SectorId): void {
  localStorage.setItem(STORAGE_KEY, sectorId);
}

export function clearSelectedSector(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export function getSectorConfig(sectorId: SectorId): SectorConfig {
  return SECTORS[sectorId];
}

export function isAgentInSector(agentId: string, sectorId: SectorId): boolean {
  return SECTORS[sectorId].agentIds.includes(agentId);
}
