import type { Request, Response, NextFunction } from "express";
import { agentOutputService } from "./agent-output.service.js";
import { requireParam } from "../../shared/utils/params.util.js";
import type { SaveAgentOutputInput } from "./agent-output.types.js";

const HISTORY_DEFAULT_LIMIT = 10;
const HISTORY_MAX_LIMIT = 100;

export const agentOutputController = {
  async saveForRun(req: Request, res: Response, next: NextFunction) {
    try {
      const runId = requireParam(req.params["runId"], "runId");
      const data = await agentOutputService.saveForRun(runId, req.body as SaveAgentOutputInput, {
        tenantId: req.user!.tenantId,
        userId: req.user!.userId,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async validate(req: Request, res: Response, next: NextFunction) {
    try {
      const id = requireParam(req.params["id"], "id");
      const data = await agentOutputService.validate(id, {
        tenantId: req.user!.tenantId,
        userId: req.user!.userId,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async latestForProject(req: Request, res: Response, next: NextFunction) {
    try {
      const projectId = requireParam(req.params["projectId"], "projectId");
      const data = await agentOutputService.getLatestForProject(projectId, req.user!.tenantId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async historyForAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const projectId = requireParam(req.params["projectId"], "projectId");
      const agentCode = requireParam(req.params["agentCode"], "agentCode");
      const rawLimit = parseInt(String(req.query["limit"] ?? HISTORY_DEFAULT_LIMIT), 10);
      const limit = Math.min(
        HISTORY_MAX_LIMIT,
        Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : HISTORY_DEFAULT_LIMIT,
      );
      const data = await agentOutputService.getHistoryForAgent(
        projectId,
        agentCode,
        req.user!.tenantId,
        limit,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async updateData(req: Request, res: Response, next: NextFunction) {
    try {
      const id = requireParam(req.params["id"], "id");
      const { data: payload } = req.body as { data: unknown };
      const result = await agentOutputService.updateData(id, payload, {
        tenantId: req.user!.tenantId,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
};
