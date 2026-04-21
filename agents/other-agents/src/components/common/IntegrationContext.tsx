"use client";

import React, { createContext, useContext, useEffect, useMemo, useState, ReactNode } from "react";

export interface JiraConnectorConfig {
  baseUrl: string;
  email: string;
  apiToken: string;
  jql: string;
  maxResults: number;
  lastSyncTime: string | null;
}

export interface IntegrationConfigState {
  jiraConnector: JiraConnectorConfig;
}

export interface IntegrationContextValue {
  integrationConfig: IntegrationConfigState;
  updateJiraConnector: (patch: Partial<JiraConnectorConfig>) => void;
}

const DEFAULT_JQL = 'project = "TEST" AND issuetype = Story ORDER BY updated DESC';

const defaultState: IntegrationConfigState = {
  jiraConnector: {
    baseUrl: "",
    email: "",
    apiToken: "",
    jql: DEFAULT_JQL,
    maxResults: 50,
    lastSyncTime: null,
  },
};

const STORAGE_KEY = "zensaiq.integrationConfig.v1";

function stripSecrets(state: IntegrationConfigState): IntegrationConfigState {
  return {
    ...state,
    jiraConnector: {
      ...state.jiraConnector,
      // Never persist secrets in localStorage
      apiToken: "",
    },
  };
}

const IntegrationContext = createContext<IntegrationContextValue | undefined>(undefined);

export function IntegrationProvider({ children }: { children: ReactNode }) {
  const [integrationConfig, setIntegrationConfig] = useState<IntegrationConfigState>(() => {
    if (typeof window === "undefined") return defaultState;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState;
      const parsed = JSON.parse(raw) as IntegrationConfigState;
      return {
        ...defaultState,
        ...parsed,
        jiraConnector: {
          ...defaultState.jiraConnector,
          ...(parsed.jiraConnector || {}),
          // Never hydrate secrets from localStorage
          apiToken: "",
        },
      };
    } catch {
      return defaultState;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stripSecrets(integrationConfig)));
    } catch {
      // ignore persistence failures (private mode, storage disabled, etc.)
    }
  }, [integrationConfig]);

  const updateJiraConnector = (patch: Partial<JiraConnectorConfig>) => {
    setIntegrationConfig((prev) => {
      const nextMaxResults =
        patch.maxResults != null
          ? Math.max(1, Math.min(1000, Math.floor(patch.maxResults)))
          : prev.jiraConnector.maxResults;

      return {
        ...prev,
        jiraConnector: {
          ...prev.jiraConnector,
          ...patch,
          // Never allow storing an empty token over an existing one by accident
          apiToken:
            typeof patch.apiToken === "string" && patch.apiToken.length === 0
              ? prev.jiraConnector.apiToken
              : (patch.apiToken ?? prev.jiraConnector.apiToken),
          maxResults: nextMaxResults,
        },
      };
    });
  };

  const value = useMemo<IntegrationContextValue>(
    () => ({
      integrationConfig,
      updateJiraConnector,
    }),
    [integrationConfig]
  );

  return <IntegrationContext.Provider value={value}>{children}</IntegrationContext.Provider>;
}

export function useIntegration(): IntegrationContextValue {
  const ctx = useContext(IntegrationContext);
  if (!ctx) {
    throw new Error("useIntegration must be used within an IntegrationProvider");
  }
  return ctx;
}
