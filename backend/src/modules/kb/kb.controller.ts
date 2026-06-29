import type { Request, Response, NextFunction } from "express";
import { kbService } from "./kb.service.js";
import type { KBCreateProjectInput, KBBulkSaveInput } from "./kb.types.js";
import { BadRequestError } from "../../core/errors/index.js";

interface GenerateSampleStoriesBody {
  kbProjectId: string;
  projectName: string;
  sectorLabel: string;
  jiraProjectKey: string;
  storyTypes?: string[];
  appUrl?: string;
  testFocus?: "ui-automation" | "accessibility" | "standard";
}

export const kbController = {
  async listProjects(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kbService.listProjects();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async createProject(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kbService.createProject(req.body as KBCreateProjectInput);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async bulkSave(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await kbService.bulkSaveItems(
        req.user!.tenantId,
        req.body as KBBulkSaveInput,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async generateSampleStories(req: Request, res: Response, next: NextFunction) {
    try {
      const body = req.body as GenerateSampleStoriesBody;
      if (!body.kbProjectId || !body.projectName || !body.jiraProjectKey) {
        throw new BadRequestError("kbProjectId, projectName and jiraProjectKey are required");
      }
      const stories = await kbService.generateSampleStories(req.user!.tenantId, {
        kbProjectId: body.kbProjectId,
        projectName: body.projectName,
        sectorLabel: body.sectorLabel ?? body.projectName,
        jiraProjectKey: body.jiraProjectKey,
        ...(body.storyTypes !== undefined && { storyTypes: body.storyTypes }),
        ...(body.appUrl !== undefined && { appUrl: body.appUrl }),
        ...(body.testFocus !== undefined && { testFocus: body.testFocus }),
      });
      res.json({ success: true, data: { stories } });
    } catch (err) {
      next(err);
    }
  },

  async enrichWithWebContext(req: Request, res: Response, next: NextFunction) {
    try {
      const { kbProjectId, projectName, appDescription, sectorLabel } = req.body as {
        kbProjectId: string;
        projectName: string;
        appDescription?: string;
        sectorLabel?: string;
      };
      if (!kbProjectId || !projectName) {
        throw new BadRequestError("kbProjectId and projectName are required");
      }
      const result = await kbService.enrichWithWebContext(req.user!.tenantId, {
        kbProjectId,
        projectName,
        ...(appDescription ? { appDescription } : {}),
        sectorLabel: sectorLabel ?? "General",
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Generic JSON proxy.
   *   <method> /api/kb/proxy/<upstream-path>
   *   e.g. POST /api/kb/proxy/search       → upstream POST /api/search
   *        GET  /api/kb/proxy/projects/    → upstream GET  /api/projects/
   */
  async proxyJson(req: Request, res: Response, next: NextFunction) {
    try {
      const sub = (req.params as { 0?: string })[0] ?? "";
      if (sub.includes("..") || sub.startsWith("admin") || sub.startsWith("internal") || sub.startsWith("/")) {
        throw new BadRequestError("Disallowed proxy path");
      }
      const qs = req.originalUrl.includes("?")
        ? req.originalUrl.slice(req.originalUrl.indexOf("?"))
        : "";
      const path = `/${sub}${qs}`;
      const method = req.method.toUpperCase() as "GET" | "POST" | "PUT" | "DELETE";
      if (!["GET", "POST", "PUT", "DELETE"].includes(method)) {
        throw new BadRequestError(`Unsupported method ${req.method}`);
      }
      const body = method === "GET" || method === "DELETE" ? undefined : req.body;
      const data = await kbService.forwardJson(req.user!.tenantId, path, method, body);
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  },

  /**
   * Multipart proxy — frontend posts to /api/kb/upload-proxy/<upstream-path>
   * (e.g. `connectors/upload/<projectId>`); we re-encode and forward.
   */
  async proxyMultipart(req: Request, res: Response, next: NextFunction) {
    try {
      const sub = (req.params as { 0?: string })[0] ?? "";
      if (sub.includes("..") || sub.startsWith("admin") || sub.startsWith("internal") || sub.startsWith("/")) {
        throw new BadRequestError("Disallowed proxy path");
      }
      const path = `/${sub}`;
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      const body = req.body as Record<string, unknown>;
      // Extract the two non-secret selection fields sent by the browser so
      // the service layer can resolve and inject the actual credentials.
      const docLlmProvider = typeof body.document_llm_provider === "string" ? body.document_llm_provider : undefined;
      const docLlmModel = typeof body.document_llm_model === "string" ? body.document_llm_model : undefined;
      const data = await kbService.forwardMultipart(
        req.user!.tenantId,
        path,
        body,
        files.map((f) => ({
          fieldname: f.fieldname,
          originalname: f.originalname,
          mimetype: f.mimetype,
          buffer: f.buffer,
        })),
        docLlmProvider,
        docLlmModel,
      );
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  },
};
