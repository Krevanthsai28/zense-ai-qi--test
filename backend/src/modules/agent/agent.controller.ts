import type { Request, Response, NextFunction } from "express";
import { agentService } from "./agent.service.js";

export const agentController = {
  async getEnabledAgents(req: Request, res: Response, next: NextFunction) {
    try {
      const tenantId = req.user!.tenantId;
      const agents = await agentService.getEnabledAgents(tenantId);
      res.json({ success: true, data: agents });
    } catch (err) {
      next(err);
    }
  },
};
