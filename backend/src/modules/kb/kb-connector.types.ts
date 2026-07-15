/**
 * Knowledge Base Connector Types
 */

export enum ConnectorTypeCode {
  JIRA = "jira",
  CONFLUENCE = "confluence",
  GITHUB = "github",
  AZURE_SEARCH = "azure-search",
}

export interface JiraProjectRef {
  key: string;
  id: string;
  name: string;
  projectTypeKey: string;
}

export interface ConfluenceSpaceRef {
  id: string;
  key: string;
  name: string;
}

export interface ConfluencePageRef {
  id: string;
  title: string;
}

export interface CreateKBConnectorInput {
  sourceConfigId: string;
  name: string;
  connectorType: ConnectorTypeCode;
  connectorConfig?: Record<string, unknown>;
}

export interface UpdateKBConnectorInput {
  name?: string;
  connectorConfig?: Record<string, unknown>;
  isEnabled?: boolean;
}

export interface KBConnectorDTO {
  id: string;
  tenantId: string;
  sourceConfigId: string;
  name: string;
  connectorType: ConnectorTypeCode;
  isEnabled: boolean;
  connectorConfig?: Record<string, unknown>;
  lastSyncAt?: Date;
  lastSyncStatus?: string;
  lastSyncErrorMsg?: string;
  createdBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ConnectorWithIntegrationDTO extends KBConnectorDTO {
  integration: {
    providerCode: string;
    providerName: string;
    baseUrl?: string;
    email?: string;
  };
}
