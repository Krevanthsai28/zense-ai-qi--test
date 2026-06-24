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
  getSelectedSectorAsync,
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
    void getSelectedSectorAsync().then((id) => setSectorState(id));
  }, []);

  const setSector = useCallback((id: SectorId) => {
    setSectorState(id);
    void persistSector(id);
  }, []);

  const clearSector = useCallback(() => {
    setSectorState(null);
    void clearSelectedSector();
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
