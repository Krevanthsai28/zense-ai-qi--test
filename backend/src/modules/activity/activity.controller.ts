import type { Request, Response, NextFunction } from "express";
import { activityService } from "./activity.service.js";
import { parsePagination } from "../../shared/pagination/pagination.js";
import { requireParam } from "../../shared/utils/params.util.js";

export const activityController = {
  async listForProject(req: Request, res: Response, next: NextFunction) {
    try {
      const tenantId = req.user!.tenantId;
      const projectId = requireParam(req.params["projectId"], "projectId");
      const pagination = parsePagination(req.query);
      const result = await activityService.listForProject(projectId, tenantId, pagination);
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  },
};
