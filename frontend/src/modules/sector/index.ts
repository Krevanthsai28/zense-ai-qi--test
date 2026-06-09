export { SectorProvider, useSector } from "./context";
export { SECTORS, SECTOR_LIST, SECTOR_ICONS } from "./config";
export { getSelectedSector, getSelectedSectorAsync, setSelectedSector, clearSelectedSector, getSectorConfig, isAgentInSector, hydrateSector } from "./service";
export type { SectorId, SectorConfig } from "./types";
