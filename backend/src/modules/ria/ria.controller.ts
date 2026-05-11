import type { Request, Response, NextFunction } from "express";
import { riaService } from "./ria.service.js";
import type { RiaChatInput } from "./ria.types.js";

export const riaController = {
  async chat(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await riaService.chat(req.user!.tenantId, req.body as RiaChatInput);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async streamChat(req: Request, res: Response, next: NextFunction) {
    try {
      await riaService.streamChat(req.user!.tenantId, req.body as RiaChatInput, res);
    } catch (err) {
      // relaySSE only reaches here when headers haven't been sent yet.
      next(err);
    }
  },

  async health(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await riaService.health();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
};
