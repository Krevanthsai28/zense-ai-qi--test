/**
 * JIRA Integration Service
 * 
 * Handles JIRA API interactions for fetching projects and issues.
 */

import { decryptSecret } from "../../shared/utils/crypto.util.js";
import { AppError } from "../../core/errors/index.js";
import { logger } from "../../core/logger/index.js";
import type { TenantSourceConfig } from "../../generated/prisma/client.js";
import type { JiraProjectRef } from "./kb-connector.types.js";

interface JiraProjectResponse {
  key: string;
  id: string;
  name: string;
  projectTypeKey: string;
}

interface JiraProjectsResponse {
  values: JiraProjectResponse[];
}

export const jiraIntegrationService = {
  async fetchProjectsWithCredentials(input: {
    baseUrl: string;
    email: string;
    apiToken: string;
  }): Promise<JiraProjectRef[]> {
    try {
      if (!input.baseUrl) {
        throw new AppError("JIRA base URL is required", 400);
      }

      if (!input.email) {
        throw new AppError("JIRA email is required for authentication", 400);
      }

      if (!input.apiToken) {
        throw new AppError("JIRA API token is required", 400);
      }

      const authString = `${input.email}:${input.apiToken}`;
      const authHeader = `Basic ${Buffer.from(authString).toString("base64")}`;
      const url = `${input.baseUrl.replace(/\/$/, "")}/rest/api/3/project/search`;

      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: authHeader,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
      });

      if (!response.ok) {
        const errorText = await response.text();
        logger.warn(`JIRA API error: ${response.status}`, { errorText });
        throw new AppError(
          `JIRA API returned ${response.status}: ${response.statusText}`,
          response.status === 401 ? 401 : 502,
        );
      }

      const data = (await response.json()) as JiraProjectsResponse | { values?: JiraProjectResponse[] } | JiraProjectResponse[];
      const values = Array.isArray(data)
        ? data
        : Array.isArray(data.values)
          ? data.values
          : [];

      return values.map((p) => ({
        key: p.key,
        id: p.id,
        name: p.name,
        projectTypeKey: p.projectTypeKey,
      }));
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error("Error fetching JIRA projects from credentials", { error: err });
      throw new AppError("Failed to fetch JIRA projects", 502);
    }
  },

  /**
   * Fetch available projects from JIRA.
   * Uses credentials stored in TenantSourceConfig.
   */
  async fetchProjects(
    sourceConfig: TenantSourceConfig,
  ): Promise<JiraProjectRef[]> {
    try {
      if (!sourceConfig.baseUrl) {
        throw new AppError("JIRA base URL is required", 400);
      }

      if (!sourceConfig.email) {
        throw new AppError("JIRA email is required for authentication", 400);
      }

      let apiToken: string;
      try {
        apiToken = decryptSecret(sourceConfig.apiTokenEncrypted);
      } catch (err) {
        logger.error("Failed to decrypt JIRA API token", { error: err });
        throw new AppError("Failed to decrypt JIRA credentials", 500);
      }

      return await this.fetchProjectsWithCredentials({
        baseUrl: sourceConfig.baseUrl,
        email: sourceConfig.email,
        apiToken,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error("Error fetching JIRA projects", { error: err });
      throw new AppError("Failed to fetch JIRA projects", 502);
    }
  },

  /**
   * Test JIRA connection with stored credentials.
   */
  async testConnection(sourceConfig: TenantSourceConfig): Promise<boolean> {
    try {
      await this.fetchProjects(sourceConfig);
      return true;
    } catch {
      return false;
    }
  },
};
