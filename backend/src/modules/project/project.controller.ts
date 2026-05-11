import type { Request, Response, NextFunction } from "express";
import { projectService } from "./project.service.js";
import { parsePagination } from "../../shared/pagination/pagination.js";
import { requireParam } from "../../shared/utils/params.util.js";
import { BadRequestError } from "../../core/errors/index.js";
import type { CreateProjectInput, UpdateProjectInput } from "./project.types.js";

function readSectorIdFromQuery(req: Request): string {
  const value = req.query["sectorId"];
  if (typeof value !== "string" || value.length === 0) {
    throw new BadRequestError("sectorId query parameter is required");
  }
  return value;
}

export const projectController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const sectorId = readSectorIdFromQuery(req);
      const pagination = parsePagination(req.query);
      const result = await projectService.list(req.user!.tenantId, {
        sectorId,
        page: pagination.page,
        pageSize: pagination.pageSize,
      });
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = requireParam(req.params["id"], "id");
      const data = await projectService.getById(id, req.user!.tenantId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const input = req.body as CreateProjectInput;
      const data = await projectService.create(input, {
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
      const data = await projectService.update(id, req.body as UpdateProjectInput, {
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
      await projectService.delete(id, req.user!.tenantId);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
};
