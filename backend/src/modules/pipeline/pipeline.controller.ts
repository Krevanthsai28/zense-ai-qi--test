import type { Request, Response, NextFunction } from "express";
import { pipelineService } from "./pipeline.service.js";
import { requireParam } from "../../shared/utils/params.util.js";
import type { CreatePipelineInput, UpdatePipelineInput } from "./pipeline.types.js";

export const pipelineController = {
  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = requireParam(req.params["id"], "id");
      const data = await pipelineService.getById(id, req.user!.tenantId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async createUnderProject(req: Request, res: Response, next: NextFunction) {
    try {
      const projectId = requireParam(req.params["projectId"], "projectId");
      const input = req.body as CreatePipelineInput;
      const data = await pipelineService.create(projectId, input, {
        tenantId: req.user!.tenantId,
        userId: req.user!.userId,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const id = requireParam(req.params["id"], "id");
      const data = await pipelineService.update(id, req.body as UpdatePipelineInput, {
        tenantId: req.user!.tenantId,
        userId: req.user!.userId,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      const id = requireParam(req.params["id"], "id");
      await pipelineService.delete(id, req.user!.tenantId);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
};
