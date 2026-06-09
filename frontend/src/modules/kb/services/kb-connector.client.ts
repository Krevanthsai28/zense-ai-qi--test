/**
 * Knowledge Base Connector Service
 * 
 * Client-side service for managing KB connectors
 */

import { apiClient } from "@/lib/apiClient";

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
    const res = await apiClient.post("/kb/connectors", input);
    return res.data;
  },

  /**
   * List all KB connectors
   */
  async list(): Promise<KBConnectorDTO[]> {
    const res = await apiClient.get("/kb/connectors");
    return res.data;
  },

  /**
   * Get a connector by ID
   */
  async getById(connectorId: string): Promise<ConnectorWithIntegrationDTO> {
    const res = await apiClient.get(`/kb/connectors/${connectorId}`);
    return res.data;
  },

  /**
   * Update a connector
   */
  async update(
    connectorId: string,
    input: UpdateConnectorInput,
  ): Promise<KBConnectorDTO> {
    const res = await apiClient.patch(`/kb/connectors/${connectorId}`, input);
    return res.data;
  },

  /**
   * Delete a connector
   */
  async delete(connectorId: string): Promise<void> {
    await apiClient.delete(`/kb/connectors/${connectorId}`);
  },

  /**
   * Fetch JIRA projects for a source configuration (before creating connector)
   */
  async fetchJiraProjects(sourceConfigId: string): Promise<JiraProjectRef[]> {
    const res = await apiClient.get("/kb/connectors/jira/projects", {
      params: { sourceConfigId },
    });
    return res.data;
  },

  /**
   * Fetch JIRA projects for an existing connector
   */
  async fetchJiraProjectsForConnector(
    connectorId: string,
  ): Promise<JiraProjectRef[]> {
    const res = await apiClient.get(
      `/kb/connectors/${connectorId}/jira/projects`,
    );
    return res.data;
  },
};
