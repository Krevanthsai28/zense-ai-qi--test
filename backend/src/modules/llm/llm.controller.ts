import type { Request, Response, NextFunction } from "express";
import { llmService } from "./llm.service.js";
import type { CompleteInput } from "./llm.types.js";

export const llmController = {
  async complete(req: Request, res: Response, next: NextFunction) {
    try {
      const input = req.body as CompleteInput;
      const data = await llmService.complete(req.user!.tenantId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
};
