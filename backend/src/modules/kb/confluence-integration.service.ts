/**
 * Confluence Integration Service
 *
 * Handles Confluence API interactions for fetching spaces and pages.
 */

import { decryptSecret } from "../../shared/utils/crypto.util.js";
import { AppError } from "../../core/errors/index.js";
import { logger } from "../../core/logger/index.js";
import type { TenantSourceConfig } from "../../generated/prisma/client.js";
import type { ConfluencePageRef, ConfluenceSpaceRef } from "./kb-connector.types.js";

interface ConfluenceV2Space {
  id: string | number;
  key: string;
  name: string;
}

interface ConfluenceV2SpacesResponse {
  results?: ConfluenceV2Space[];
}

interface ConfluenceV1Space {
  id: string | number;
  key: string;
  name: string;
}

interface ConfluenceV1SpacesResponse {
  results?: ConfluenceV1Space[];
}

interface ConfluenceV2Page {
  id: string | number;
  title: string;
}

interface ConfluenceV2PagesResponse {
  results?: ConfluenceV2Page[];
}

interface ConfluenceV1Page {
  id: string | number;
  title: string;
}

interface ConfluenceV1PagesResponse {
  results?: ConfluenceV1Page[];
}

function authHeader(email: string, apiToken: string): string {
  const authString = `${email}:${apiToken}`;
  return `Basic ${Buffer.from(authString).toString("base64")}`;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/$/, "");
}

async function fetchJson(url: string, auth: string): Promise<unknown> {
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: auth,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    const errorText = await response.text();
    logger.warn(`Confluence API error: ${response.status}`, { url, errorText });
    throw new AppError(
      `Confluence API returned ${response.status}: ${response.statusText}`,
      response.status === 401 ? 401 : 502,
    );
  }

  return response.json();
}

export const confluenceIntegrationService = {
  async fetchSpaces(sourceConfig: TenantSourceConfig): Promise<ConfluenceSpaceRef[]> {
    try {
      if (!sourceConfig.baseUrl) {
        throw new AppError("Confluence base URL is required", 400);
      }
      if (!sourceConfig.email) {
        throw new AppError("Confluence email is required for authentication", 400);
      }

      let apiToken: string;
      try {
        apiToken = decryptSecret(sourceConfig.apiTokenEncrypted);
      } catch (err) {
        logger.error("Failed to decrypt Confluence API token", { error: err });
        throw new AppError("Failed to decrypt Confluence credentials", 500);
      }

      return await this.fetchSpacesWithCredentials({
        baseUrl: sourceConfig.baseUrl,
        email: sourceConfig.email,
        apiToken,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error("Error fetching Confluence spaces", { error: err });
      throw new AppError("Failed to fetch Confluence spaces", 502);
    }
  },

  async fetchSpacesWithCredentials(input: {
    baseUrl: string;
    email: string;
    apiToken: string;
  }): Promise<ConfluenceSpaceRef[]> {
    try {
      if (!input.baseUrl) {
        throw new AppError("Confluence base URL is required", 400);
      }
      if (!input.email) {
        throw new AppError("Confluence email is required for authentication", 400);
      }
      if (!input.apiToken) {
        throw new AppError("Confluence API token is required", 400);
      }

      const base = normalizeBaseUrl(input.baseUrl);
      const auth = authHeader(input.email, input.apiToken);

      try {
        const v2Url = `${base}/wiki/api/v2/spaces?limit=250`;
        const data = (await fetchJson(v2Url, auth)) as ConfluenceV2SpacesResponse;
        const values = Array.isArray(data.results) ? data.results : [];
        return values.map((space) => ({
          id: String(space.id),
          key: String(space.key),
          name: String(space.name),
        }));
      } catch (err) {
        if (!(err instanceof AppError) || err.statusCode !== 404) throw err;
      }

      const v1Url = `${base}/wiki/rest/api/space?limit=250`;
      const data = (await fetchJson(v1Url, auth)) as ConfluenceV1SpacesResponse;
      const values = Array.isArray(data.results) ? data.results : [];

      return values.map((space) => ({
        id: String(space.id),
        key: String(space.key),
        name: String(space.name),
      }));
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error("Error fetching Confluence spaces", { error: err });
      throw new AppError("Failed to fetch Confluence spaces", 502);
    }
  },

  async fetchPages(
    sourceConfig: TenantSourceConfig,
    input: {
      spaceId?: string;
      spaceKey?: string;
    },
  ): Promise<ConfluencePageRef[]> {
    try {
      if (!sourceConfig.baseUrl) {
        throw new AppError("Confluence base URL is required", 400);
      }
      if (!sourceConfig.email) {
        throw new AppError("Confluence email is required for authentication", 400);
      }

      let apiToken: string;
      try {
        apiToken = decryptSecret(sourceConfig.apiTokenEncrypted);
      } catch (err) {
        logger.error("Failed to decrypt Confluence API token", { error: err });
        throw new AppError("Failed to decrypt Confluence credentials", 500);
      }

      return await this.fetchPagesWithCredentials({
        baseUrl: sourceConfig.baseUrl,
        email: sourceConfig.email,
        apiToken,
        ...input,
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error("Error fetching Confluence pages", { error: err });
      throw new AppError("Failed to fetch Confluence pages", 502);
    }
  },

  async fetchPagesWithCredentials(input: {
    baseUrl: string;
    email: string;
    apiToken: string;
    spaceId?: string;
    spaceKey?: string;
  }): Promise<ConfluencePageRef[]> {
    try {
      if (!input.baseUrl) {
        throw new AppError("Confluence base URL is required", 400);
      }
      if (!input.email) {
        throw new AppError("Confluence email is required for authentication", 400);
      }
      if (!input.apiToken) {
        throw new AppError("Confluence API token is required", 400);
      }
      if (!input.spaceId && !input.spaceKey) {
        throw new AppError("Confluence spaceId or spaceKey is required", 400);
      }

      const base = normalizeBaseUrl(input.baseUrl);
      const auth = authHeader(input.email, input.apiToken);

      if (input.spaceId) {
        try {
          const v2Url = `${base}/wiki/api/v2/pages?space-id=${encodeURIComponent(input.spaceId)}&limit=250`;
          const data = (await fetchJson(v2Url, auth)) as ConfluenceV2PagesResponse;
          const values = Array.isArray(data.results) ? data.results : [];
          return values.map((page) => ({
            id: String(page.id),
            title: String(page.title),
          }));
        } catch (err) {
          if (!(err instanceof AppError) || err.statusCode !== 404) throw err;
        }
      }

      if (input.spaceKey) {
        const v1Url = `${base}/wiki/rest/api/content?spaceKey=${encodeURIComponent(input.spaceKey)}&type=page&limit=250`;
        const data = (await fetchJson(v1Url, auth)) as ConfluenceV1PagesResponse;
        const values = Array.isArray(data.results) ? data.results : [];
        return values.map((page) => ({
          id: String(page.id),
          title: String(page.title),
        }));
      }

      return [];
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error("Error fetching Confluence pages", { error: err });
      throw new AppError("Failed to fetch Confluence pages", 502);
    }
  },
};
