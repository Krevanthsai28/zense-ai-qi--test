"use client";

import { useIntegrationContext } from "../context/integration-context";
import type { SourceConfigDTO } from "../context/integration-context";

/**
 * Hook to check if a specific source integration is configured and active.
 *
 * @example
 * const { isConfigured, config } = useIntegration("jira");
 * if (isConfigured) { // show Jira import button }
 */
export function useIntegration(providerCode: string): {
  isConfigured: boolean;
  config: SourceConfigDTO | null;
  isLoading: boolean;
} {
  const ctx = useIntegrationContext();
  return {
    isConfigured: ctx.isConfigured(providerCode),
    config: ctx.getConfig(providerCode),
    isLoading: ctx.isLoading,
  };
}
