/**
 * KB Connector Controller
 */

import type { Request, Response, NextFunction } from "express";
import { kbConnectorService } from "./kb-connector.service.js";
import type { CreateKBConnectorInput, UpdateKBConnectorInput } from "./kb-connector.types.js";

const getConnectorId = (req: Request): string => String(req.params.connectorId || "");

export const kbConnectorController = {
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kbConnectorService.create(
        req.user!.tenantId,
        req.body as CreateKBConnectorInput,
        req.user!.userId,
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kbConnectorService.listByTenant(req.user!.tenantId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kbConnectorService.getById(
        req.user!.tenantId,
        getConnectorId(req),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kbConnectorService.update(
        req.user!.tenantId,
        getConnectorId(req),
        req.body as UpdateKBConnectorInput,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      await kbConnectorService.delete(
        req.user!.tenantId,
        getConnectorId(req),
      );
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },

  async fetchJiraProjects(req: Request, res: Response, next: NextFunction) {
    try {
      // Fetch for source config (before creating connector)
      const { sourceConfigId } = req.query;
      if (!sourceConfigId || typeof sourceConfigId !== "string") {
        res.status(400).json({ success: false, error: "sourceConfigId is required" });
        return;
      }
      const data = await kbConnectorService.fetchJiraProjectsForSourceConfig(
        req.user!.tenantId,
        sourceConfigId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async fetchJiraProjectsPreview(req: Request, res: Response, next: NextFunction) {
    try {
      const { baseUrl, email, apiToken } = req.body as {
        baseUrl?: string;
        email?: string;
        apiToken?: string;
      };
      if (!baseUrl || !email || !apiToken) {
        res.status(400).json({ success: false, error: "baseUrl, email and apiToken are required" });
        return;
      }
      const data = await kbConnectorService.fetchJiraProjectsPreview({
        baseUrl,
        email,
        apiToken,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async fetchJiraSprintsPreview(req: Request, res: Response, next: NextFunction) {
    try {
      const { baseUrl, email, apiToken, projectKey } = req.body as {
        baseUrl?: string;
        email?: string;
        apiToken?: string;
        projectKey?: string;
      };
      if (!baseUrl || !email || !apiToken || !projectKey) {
        res.status(400).json({ success: false, error: "baseUrl, email, apiToken and projectKey are required" });
        return;
      }
      const data = await kbConnectorService.fetchJiraSprintsPreview({
        baseUrl,
        email,
        apiToken,
        projectKey,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async fetchConfluenceSpacesPreview(req: Request, res: Response, next: NextFunction) {
    try {
      const { baseUrl, email, apiToken } = req.body as {
        baseUrl?: string;
        email?: string;
        apiToken?: string;
      };
      if (!baseUrl || !email || !apiToken) {
        res.status(400).json({ success: false, error: "baseUrl, email and apiToken are required" });
        return;
      }
      const data = await kbConnectorService.fetchConfluenceSpacesPreview({
        baseUrl,
        email,
        apiToken,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async fetchConfluenceSpaces(req: Request, res: Response, next: NextFunction) {
    try {
      const { sourceConfigId } = req.query;
      if (!sourceConfigId || typeof sourceConfigId !== "string") {
        res.status(400).json({ success: false, error: "sourceConfigId is required" });
        return;
      }
      const data = await kbConnectorService.fetchConfluenceSpaces(
        req.user!.tenantId,
        sourceConfigId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async fetchConfluencePagesPreview(req: Request, res: Response, next: NextFunction) {
    try {
      const { baseUrl, email, apiToken, spaceId, spaceKey } = req.body as {
        baseUrl?: string;
        email?: string;
        apiToken?: string;
        spaceId?: string;
        spaceKey?: string;
      };
      if (!baseUrl || !email || !apiToken || (!spaceId && !spaceKey)) {
        res.status(400).json({ success: false, error: "baseUrl, email, apiToken and (spaceId or spaceKey) are required" });
        return;
      }
      const data = await kbConnectorService.fetchConfluencePagesPreview({
        baseUrl,
        email,
        apiToken,
        ...(spaceId ? { spaceId } : {}),
        ...(spaceKey ? { spaceKey } : {}),
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async fetchConfluencePages(req: Request, res: Response, next: NextFunction) {
    try {
      const { sourceConfigId, spaceId, spaceKey } = req.query as {
        sourceConfigId?: string;
        spaceId?: string;
        spaceKey?: string;
      };
      if (!sourceConfigId || (!spaceId && !spaceKey)) {
        res.status(400).json({ success: false, error: "sourceConfigId and (spaceId or spaceKey) are required" });
        return;
      }
      const data = await kbConnectorService.fetchConfluencePages(req.user!.tenantId, {
        sourceConfigId,
        ...(spaceId ? { spaceId } : {}),
        ...(spaceKey ? { spaceKey } : {}),
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async fetchJiraProjectsForConnector(req: Request, res: Response, next: NextFunction) {
    try {
      // Fetch for existing connector
      const data = await kbConnectorService.fetchJiraProjects(
        req.user!.tenantId,
        getConnectorId(req),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async fetchJiraSprintsForProject(req: Request, res: Response, next: NextFunction) {
    try {
      const { sourceConfigId, projectKey } = req.query as {
        sourceConfigId?: string;
        projectKey?: string;
      };
      if (!sourceConfigId || !projectKey) {
        res.status(400).json({ success: false, error: "sourceConfigId and projectKey are required" });
        return;
      }
      const data = await kbConnectorService.fetchJiraSprintsForProject(
        req.user!.tenantId,
        sourceConfigId,
        projectKey,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
};
