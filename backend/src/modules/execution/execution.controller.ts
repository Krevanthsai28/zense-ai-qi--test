import type { Request, Response, NextFunction } from "express";
import { executionService } from "./execution.service.js";
import { BadRequestError } from "../../core/errors/index.js";

export const executionController = {
  async executeAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const { tenantId, userId } = req.user!;
      const agentCode = req.params["agentCode"] as string;
      const { input } = req.body as { input?: unknown };

      if (!agentCode) {
        throw new BadRequestError("agentCode is required");
      }
      if (!input) {
        throw new BadRequestError("input is required");
      }

      const result = await executionService.executeAgent(tenantId, userId, agentCode, input);
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },

  async getExecution(req: Request, res: Response, next: NextFunction) {
    try {
      const { tenantId } = req.user!;
      const executionId = req.params["executionId"] as string;

      if (!executionId) {
        throw new BadRequestError("executionId is required");
      }

      const result = await executionService.getExecution(executionId, tenantId);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
};
