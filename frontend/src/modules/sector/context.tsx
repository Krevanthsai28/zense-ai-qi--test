"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { SectorConfig, SectorId } from "./types";
import { SECTORS } from "./config";
import {
  getSelectedSector,
  setSelectedSector as persistSector,
  clearSelectedSector,
} from "./service";

interface SectorContextValue {
  sector: SectorId | null;
  sectorConfig: SectorConfig | null;
  setSector: (id: SectorId) => void;
  clearSector: () => void;
}

const SectorContext = createContext<SectorContextValue>({
  sector: null,
  sectorConfig: null,
  setSector: () => {},
  clearSector: () => {},
});

export function SectorProvider({ children }: { children: ReactNode }) {
  const [sector, setSectorState] = useState<SectorId | null>(null);

  useEffect(() => {
    setSectorState(getSelectedSector());
  }, []);

  const setSector = useCallback((id: SectorId) => {
    persistSector(id);
    setSectorState(id);
  }, []);

  const clearSector = useCallback(() => {
    clearSelectedSector();
    setSectorState(null);
  }, []);

  const sectorConfig = sector ? SECTORS[sector] : null;

  return (
    <SectorContext value={{ sector, sectorConfig, setSector, clearSector }}>
      {children}
    </SectorContext>
  );
}

export function useSector() {
  return useContext(SectorContext);
}
