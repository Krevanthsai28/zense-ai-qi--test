"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { apiGet } from "@/lib/apiClient";

// ─── Types matching backend SourceProviderWithConfigDTO ─────────────

export interface SourceConfigDTO {
  id: string;
  providerId: string;
  providerCode: string;
  providerName: string;
  category: string;
  isEnabled: boolean;
  email: string | null;
  apiTokenHint: string;
  baseUrl: string | null;
  extraConfig: Record<string, unknown> | null;
  configuredBy: string | null;
  configuredAt: string;
  updatedAt: string;
}

export interface SourceProviderWithConfigDTO {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category: string;
  authMethod: string;
  requiresBaseUrl: boolean;
  requiresEmail: boolean;
  isActive: boolean;
  config: SourceConfigDTO | null;
}

interface IntegrationContextValue {
  /** All source providers + their tenant configs (null if not configured) */
  sources: SourceProviderWithConfigDTO[];
  /** Quick lookup: is a specific provider configured and enabled? */
  isConfigured: (providerCode: string) => boolean;
  /** Get the config DTO for a specific provider (null if not configured) */
  getConfig: (providerCode: string) => SourceConfigDTO | null;
  /** Whether initial load is in progress */
  isLoading: boolean;
  /** Re-fetch source configs from backend */
  refresh: () => Promise<void>;
}

const IntegrationContext = createContext<IntegrationContextValue | null>(null);

export function IntegrationProvider({ children }: { children: React.ReactNode }) {
  const [sources, setSources] = useState<SourceProviderWithConfigDTO[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const fetchedRef = useRef(false);

  const fetchSources = useCallback(async () => {
    try {
      const data = await apiGet<SourceProviderWithConfigDTO[]>("/integrations/sources");
      setSources(data);
    } catch {
      // Silently fail — sources stay empty (no integration configured)
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;
    fetchSources();
  }, [fetchSources]);

  const isConfigured = useCallback(
    (providerCode: string): boolean => {
      const provider = sources.find((s) => s.code === providerCode);
      return !!(provider?.config?.isEnabled);
    },
    [sources],
  );

  const getConfig = useCallback(
    (providerCode: string): SourceConfigDTO | null => {
      const provider = sources.find((s) => s.code === providerCode);
      return provider?.config ?? null;
    },
    [sources],
  );

  const refresh = useCallback(async () => {
    setIsLoading(true);
    fetchedRef.current = false;
    await fetchSources();
  }, [fetchSources]);

  return (
    <IntegrationContext.Provider
      value={{ sources, isConfigured, getConfig, isLoading, refresh }}
    >
      {children}
    </IntegrationContext.Provider>
  );
}

export function useIntegrationContext(): IntegrationContextValue {
  const ctx = useContext(IntegrationContext);
  if (!ctx) {
    throw new Error("useIntegrationContext must be used within IntegrationProvider");
  }
  return ctx;
}
