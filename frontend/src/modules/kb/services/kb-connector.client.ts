/**
 * Knowledge Base Connector Service
 * 
 * Client-side service for managing KB connectors
 */

import { apiGet, apiPost, apiPatch, apiDelete } from "@/lib/apiClient";

export interface CreateConnectorInput {
  sourceConfigId: string;
  name: string;
  connectorType: "jira" | "confluence" | "github" | "azure-search";
  connectorConfig?: Record<string, unknown>;
}

export interface UpdateConnectorInput {
  name?: string;
  connectorConfig?: Record<string, unknown>;
  isEnabled?: boolean;
}

export interface KBConnectorDTO {
  id: string;
  tenantId: string;
  sourceConfigId: string;
  name: string;
  connectorType: string;
  isEnabled: boolean;
  connectorConfig?: Record<string, unknown>;
  lastSyncAt?: string;
  lastSyncStatus?: string;
  lastSyncErrorMsg?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectorWithIntegrationDTO extends KBConnectorDTO {
  integration: {
    providerCode: string;
    providerName: string;
    baseUrl?: string;
    email?: string;
  };
}

export interface JiraProjectRef {
  key: string;
  id: string;
  name: string;
  projectTypeKey: string;
}

export const kbConnectorService = {
  /**
   * Create a new KB connector
   */
  async create(input: CreateConnectorInput): Promise<KBConnectorDTO> {
    return apiPost<KBConnectorDTO>("/kb/connectors", input);
  },

  /**
   * List all KB connectors
   */
  async list(): Promise<KBConnectorDTO[]> {
    return apiGet<KBConnectorDTO[]>("/kb/connectors");
  },

  /**
   * Get a connector by ID
   */
  async getById(connectorId: string): Promise<ConnectorWithIntegrationDTO> {
    return apiGet<ConnectorWithIntegrationDTO>(`/kb/connectors/${connectorId}`);
  },

  /**
   * Update a connector
   */
  async update(
    connectorId: string,
    input: UpdateConnectorInput,
  ): Promise<KBConnectorDTO> {
    return apiPatch<KBConnectorDTO>(`/kb/connectors/${connectorId}`, input);
  },

  /**
   * Delete a connector
   */
  async delete(connectorId: string): Promise<void> {
    await apiDelete(`/kb/connectors/${connectorId}`);
  },

  /**
   * Fetch JIRA projects for a source configuration (before creating connector)
   */
  async fetchJiraProjects(sourceConfigId: string): Promise<JiraProjectRef[]> {
    return apiGet<JiraProjectRef[]>("/kb/connectors/jira/projects", { sourceConfigId });
  },

  /**
   * Fetch JIRA projects for an existing connector
   */
  async fetchJiraProjectsForConnector(
    connectorId: string,
  ): Promise<JiraProjectRef[]> {
    return apiGet<JiraProjectRef[]>(`/kb/connectors/${connectorId}/jira/projects`);
  },
};
