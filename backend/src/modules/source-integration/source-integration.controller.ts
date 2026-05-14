import type { Request, Response, NextFunction } from "express";
import { sourceIntegrationService } from "./source-integration.service.js";
import { requireParam } from "../../shared/utils/params.util.js";
import type { UpsertSourceConfigInput } from "./source-integration.types.js";

export const sourceIntegrationController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await sourceIntegrationService.listForTenant(req.user!.tenantId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async listProviders(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await sourceIntegrationService.listProviders();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async getOne(req: Request, res: Response, next: NextFunction) {
    try {
      const code = requireParam(req.params["providerCode"], "providerCode");
      const data = await sourceIntegrationService.getOne(req.user!.tenantId, code);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async upsert(req: Request, res: Response, next: NextFunction) {
    try {
      const code = requireParam(req.params["providerCode"], "providerCode");
      const data = await sourceIntegrationService.upsert(
        req.user!.tenantId,
        code,
        req.body as UpsertSourceConfigInput,
        req.user!.userId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const code = requireParam(req.params["providerCode"], "providerCode");
      await sourceIntegrationService.remove(req.user!.tenantId, code);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
};
