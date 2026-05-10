import type { Request, Response, NextFunction } from "express";
import { sectorService } from "./sector.service.js";

export const sectorController = {
  async listEnabled(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await sectorService.listEnabledForTenant(req.user!.tenantId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
};
