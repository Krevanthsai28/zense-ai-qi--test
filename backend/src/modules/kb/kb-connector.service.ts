/**
 * KB Connector Service
 * 
 * Manages Knowledge Base data source connectors (JIRA, Confluence, etc.)
 */

import { kbConnectorRepository } from "./kb-connector.repository.js";
import { sourceIntegrationRepository } from "../source-integration/source-integration.repository.js";
import { jiraIntegrationService } from "./jira-integration.service.js";
import { confluenceIntegrationService } from "./confluence-integration.service.js";
import { NotFoundError, BadRequestError, AppError } from "../../core/errors/index.js";
import { logger } from "../../core/logger/index.js";
import type {
  ConfluencePageRef,
  ConfluenceSpaceRef,
  CreateKBConnectorInput,
  UpdateKBConnectorInput,
  KBConnectorDTO,
  ConnectorWithIntegrationDTO,
  ConnectorTypeCode,
  JiraProjectRef,
} from "./kb-connector.types.js";

function toKBConnectorDTO(connector: any): KBConnectorDTO {
  return {
    id: connector.id,
    tenantId: connector.tenantId,
    sourceConfigId: connector.sourceConfigId,
    name: connector.name,
    connectorType: connector.connectorType,
    isEnabled: connector.isEnabled,
    connectorConfig: connector.connectorConfig,
    lastSyncAt: connector.lastSyncAt,
    lastSyncStatus: connector.lastSyncStatus,
    lastSyncErrorMsg: connector.lastSyncErrorMsg,
    createdBy: connector.createdBy,
    createdAt: connector.createdAt,
    updatedAt: connector.updatedAt,
  };
}

export const kbConnectorService = {
  async fetchJiraProjectsPreview(input: {
    baseUrl: string;
    email: string;
    apiToken: string;
  }): Promise<JiraProjectRef[]> {
    return jiraIntegrationService.fetchProjectsWithCredentials(input);
  },

  async fetchJiraSprintsPreview(input: {
    baseUrl: string;
    email: string;
    apiToken: string;
    projectKey: string;
  }): Promise<Array<{ id: string; name: string; state: string }>> {
    return jiraIntegrationService.fetchSprintsWithCredentials(input);
  },

  async fetchConfluenceSpacesPreview(input: {
    baseUrl: string;
    email: string;
    apiToken: string;
  }): Promise<ConfluenceSpaceRef[]> {
    return confluenceIntegrationService.fetchSpacesWithCredentials(input);
  },

  async fetchConfluencePagesPreview(input: {
    baseUrl: string;
    email: string;
    apiToken: string;
    spaceId?: string;
    spaceKey?: string;
  }): Promise<ConfluencePageRef[]> {
    return confluenceIntegrationService.fetchPagesWithCredentials(input);
  },

  async fetchConfluenceSpaces(
    tenantId: string,
    sourceConfigId: string,
  ): Promise<ConfluenceSpaceRef[]> {
    try {
      const sourceConfigs = await sourceIntegrationRepository.listConfigsForTenant(tenantId);
      const sourceConfig = sourceConfigs.find((c) => c.id === sourceConfigId);
      if (!sourceConfig) {
        throw new NotFoundError("Source configuration not found");
      }

      return await confluenceIntegrationService.fetchSpaces(sourceConfig);
    } catch (err) {
      if (err instanceof NotFoundError) throw err;
      logger.error("Error fetching Confluence spaces for source config", { error: err });
      throw new AppError("Failed to fetch Confluence spaces", 502);
    }
  },

  async fetchConfluencePages(
    tenantId: string,
    input: { sourceConfigId: string; spaceId?: string; spaceKey?: string },
  ): Promise<ConfluencePageRef[]> {
    try {
      const sourceConfigs = await sourceIntegrationRepository.listConfigsForTenant(tenantId);
      const sourceConfig = sourceConfigs.find((c) => c.id === input.sourceConfigId);
      if (!sourceConfig) {
        throw new NotFoundError("Source configuration not found");
      }

      return await confluenceIntegrationService.fetchPages(sourceConfig, {
        ...(input.spaceId ? { spaceId: input.spaceId } : {}),
        ...(input.spaceKey ? { spaceKey: input.spaceKey } : {}),
      });
    } catch (err) {
      if (err instanceof NotFoundError) throw err;
      logger.error("Error fetching Confluence pages for source config", { error: err });
      throw new AppError("Failed to fetch Confluence pages", 502);
    }
  },

  /**
   * Create a new KB connector
   */
  async create(
    tenantId: string,
    input: CreateKBConnectorInput,
    userId: string,
  ): Promise<KBConnectorDTO> {
    try {
      // Verify the source config belongs to the tenant
      const sourceConfigs = await sourceIntegrationRepository.listConfigsForTenant(tenantId);
      const sourceConfig = sourceConfigs.find((c) => c.id === input.sourceConfigId);
      if (!sourceConfig) {
        throw new NotFoundError("Source configuration not found");
      }

      // Check for duplicate connector
      const existing = await kbConnectorRepository.findByTenantSourceAndType(
        tenantId,
        input.sourceConfigId,
        input.connectorType,
      );
      if (existing) {
        throw new BadRequestError(
          `Connector of type '${input.connectorType}' already exists for this source`,
        );
      }

      const connector = await kbConnectorRepository.create({
        tenantId,
        sourceConfigId: input.sourceConfigId,
        name: input.name,
        connectorType: input.connectorType,
        connectorConfig: input.connectorConfig,
        createdBy: userId,
      });

      return toKBConnectorDTO(connector);
    } catch (err) {
      if (err instanceof (NotFoundError || BadRequestError)) throw err;
      logger.error("Error creating KB connector", { error: err });
      throw new AppError("Failed to create connector", 500);
    }
  },

  /**
   * Get a connector by ID with integration details
   */
  async getById(
    tenantId: string,
    connectorId: string,
  ): Promise<ConnectorWithIntegrationDTO> {
    try {
      const connector = await kbConnectorRepository.findById(connectorId);
      if (!connector || connector.tenantId !== tenantId) {
        throw new NotFoundError("Connector not found");
      }

      // Fetch the source config to get integration details
      const sourceConfigs = await sourceIntegrationRepository.listConfigsForTenant(tenantId);
      const sourceConfig = sourceConfigs.find((c) => c.id === connector.sourceConfigId);
      if (!sourceConfig) {
        throw new NotFoundError("Source configuration not found");
      }

      return {
        ...toKBConnectorDTO(connector),
        integration: {
          providerCode: sourceConfig.provider.code,
          providerName: sourceConfig.provider.name,
          ...(sourceConfig.baseUrl ? { baseUrl: sourceConfig.baseUrl } : {}),
          ...(sourceConfig.email ? { email: sourceConfig.email } : {}),
        },
      };
    } catch (err) {
      if (err instanceof NotFoundError) throw err;
      logger.error("Error fetching connector", { error: err });
      throw new AppError("Failed to fetch connector", 500);
    }
  },

  /**
   * List all connectors for a tenant
   */
  async listByTenant(tenantId: string): Promise<KBConnectorDTO[]> {
    try {
      const connectors = await kbConnectorRepository.listByTenant(tenantId);
      return connectors.map(toKBConnectorDTO);
    } catch (err) {
      logger.error("Error listing connectors", { error: err });
      throw new AppError("Failed to list connectors", 500);
    }
  },

  /**
   * Update a connector
   */
  async update(
    tenantId: string,
    connectorId: string,
    input: UpdateKBConnectorInput,
  ): Promise<KBConnectorDTO> {
    try {
      const connector = await kbConnectorRepository.findById(connectorId);
      if (!connector || connector.tenantId !== tenantId) {
        throw new NotFoundError("Connector not found");
      }

      const updated = await kbConnectorRepository.update(connectorId, input);
      return toKBConnectorDTO(updated);
    } catch (err) {
      if (err instanceof NotFoundError) throw err;
      logger.error("Error updating connector", { error: err });
      throw new AppError("Failed to update connector", 500);
    }
  },

  /**
   * Delete a connector
   */
  async delete(tenantId: string, connectorId: string): Promise<void> {
    try {
      const connector = await kbConnectorRepository.findById(connectorId);
      if (!connector || connector.tenantId !== tenantId) {
        throw new NotFoundError("Connector not found");
      }

      await kbConnectorRepository.delete(connectorId);
    } catch (err) {
      if (err instanceof NotFoundError) throw err;
      logger.error("Error deleting connector", { error: err });
      throw new AppError("Failed to delete connector", 500);
    }
  },

  /**
   * Fetch JIRA projects for a connector
   */
  async fetchJiraProjects(
    tenantId: string,
    connectorId: string,
  ): Promise<JiraProjectRef[]> {
    try {
      const connector = await kbConnectorRepository.findById(connectorId);
      if (!connector || connector.tenantId !== tenantId) {
        throw new NotFoundError("Connector not found");
      }

      if (connector.connectorType !== "jira") {
        throw new BadRequestError("Connector is not a JIRA connector");
      }

      // Fetch the source config
      const sourceConfigs = await sourceIntegrationRepository.listConfigsForTenant(tenantId);
      const sourceConfig = sourceConfigs.find((c) => c.id === connector.sourceConfigId);
      if (!sourceConfig) {
        throw new NotFoundError("Source configuration not found");
      }

      return await jiraIntegrationService.fetchProjects(sourceConfig);
    } catch (err) {
      if (err instanceof (NotFoundError || BadRequestError)) throw err;
      logger.error("Error fetching JIRA projects", { error: err });
      throw new AppError("Failed to fetch JIRA projects", 502);
    }
  },

  /**
   * Fetch available JIRA projects before creating a connector
   * (for UI population when selecting projects)
   */
  async fetchJiraProjectsForSourceConfig(
    tenantId: string,
    sourceConfigId: string,
  ): Promise<JiraProjectRef[]> {
    try {
      // Verify the source config belongs to the tenant
      const sourceConfigs = await sourceIntegrationRepository.listConfigsForTenant(tenantId);
      const sourceConfig = sourceConfigs.find((c) => c.id === sourceConfigId);
      if (!sourceConfig) {
        throw new NotFoundError("Source configuration not found");
      }

      return await jiraIntegrationService.fetchProjects(sourceConfig);
    } catch (err) {
      if (err instanceof NotFoundError) throw err;
      logger.error("Error fetching JIRA projects for source config", { error: err });
      throw new AppError("Failed to fetch JIRA projects", 502);
    }
  },

  /**
   * Fetch available JIRA sprints for a project
   */
  async fetchJiraSprintsForProject(
    tenantId: string,
    sourceConfigId: string,
    projectKey: string,
  ): Promise<Array<{ id: string; name: string; state: string }>> {
    try {
      // Verify the source config belongs to the tenant
      const sourceConfigs = await sourceIntegrationRepository.listConfigsForTenant(tenantId);
      const sourceConfig = sourceConfigs.find((c) => c.id === sourceConfigId);
      if (!sourceConfig) {
        throw new NotFoundError("Source configuration not found");
      }

      return await jiraIntegrationService.fetchSprints(sourceConfig, projectKey);
    } catch (err) {
      if (err instanceof NotFoundError) throw err;
      logger.error("Error fetching JIRA sprints", { error: err });
      throw new AppError("Failed to fetch JIRA sprints", 502);
    }
  },
};
