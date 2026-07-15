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

function normalizeJiraBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/$/, "");
  if (trimmed.endsWith("/wiki")) {
    return trimmed.slice(0, -"/wiki".length);
  }
  return trimmed;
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
      const normalizedBaseUrl = normalizeJiraBaseUrl(input.baseUrl);
      const url = `${normalizedBaseUrl}/rest/api/3/project/search`;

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

  /**
   * Fetch available sprints for a JIRA project.
   */
  async fetchSprints(
    sourceConfig: TenantSourceConfig,
    projectKey: string,
  ): Promise<Array<{ id: string; name: string; state: string }>> {
    try {
      let apiToken: string;
      try {
        apiToken = decryptSecret(sourceConfig.apiTokenEncrypted);
      } catch (err) {
        logger.error("Failed to decrypt JIRA API token", { error: err });
        throw new AppError("Failed to decrypt JIRA credentials", 500);
      }

      if (!sourceConfig.baseUrl || !sourceConfig.email) {
        throw new AppError("JIRA base URL and email are required", 400);
      }

      return await this.fetchSprintsWithCredentials({
        baseUrl: sourceConfig.baseUrl,
        email: sourceConfig.email,
        apiToken,
        projectKey,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error("Error fetching JIRA sprints", { error: err });
      throw new AppError("Failed to fetch JIRA sprints", 502);
    }
  },

  /**
   * Fetch sprints with explicit credentials.
   */
  async fetchSprintsWithCredentials(input: {
    baseUrl: string; 
    email: string;
    apiToken: string;
    projectKey: string;
  }): Promise<Array<{ id: string; name: string; state: string }>> {
    const auth = Buffer.from(`${input.email}:${input.apiToken}`).toString("base64");

    try {
      // Fetch boards for this project
      const normalizedBaseUrl = normalizeJiraBaseUrl(input.baseUrl);
      const boardsResponse = await fetch(`${normalizedBaseUrl}/rest/agile/1.0/board?projectKey=${input.projectKey}`, {
        method: "GET",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
      });

      if (!boardsResponse.ok) {
        logger.warn(`JIRA boards fetch failed: ${boardsResponse.status}`);
        return [];
      }

      const boardsData = (await boardsResponse.json()) as { values?: Array<{ id: number }> };
      const boards = boardsData.values || [];
      if (boards.length === 0) {
        return [];
      }

      const boardId = boards[0]?.id;
      if (!boardId) return [];

      // Fetch sprints for the first board
      const sprintsResponse = await fetch(
        `${normalizedBaseUrl}/rest/agile/1.0/board/${boardId}/sprint?state=active,closed,future`,
        {
          method: "GET",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
        },
      );

      if (!sprintsResponse.ok) {
        logger.warn(`JIRA sprints fetch failed: ${sprintsResponse.status}`);
        return [];
      }

      const sprintsData = (await sprintsResponse.json()) as {
        values?: Array<{ id: string | number; name: string; state: string }>;
      };
      const sprints = sprintsData.values || [];

      return sprints.map((s) => ({
        id: String(s.id),
        name: s.name,
        state: s.state,
      }));
    } catch (err) {
      logger.error("Error fetching JIRA sprints with credentials", { error: err });
      return [];
    }
  },
};
