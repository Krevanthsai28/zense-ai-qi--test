import type { NextFunction, Request, Response } from "express";
import { requireParam } from "../../shared/utils/params.util.js";
import { projectGraphService } from "./project-graph.service.js";
import type { ProjectGraphSnapshotPayload } from "./project-graph.types.js";

export const projectGraphController = {
  async getLatest(req: Request, res: Response, next: NextFunction) {
    try {
      const projectId = requireParam(req.params["projectId"], "projectId");
      const data = await projectGraphService.getLatest(projectId, req.user!.tenantId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async save(req: Request, res: Response, next: NextFunction) {
    try {
      const projectId = requireParam(req.params["projectId"], "projectId");
      const data = await projectGraphService.saveSnapshot(
        projectId,
        req.user!.tenantId,
        req.body as ProjectGraphSnapshotPayload,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
};
