import type { Request, Response, NextFunction } from "express";
import { customPromptService } from "./custom-prompt.service.js";
import { BadRequestError } from "../../core/errors/index.js";
import type {
  CreateCustomPromptInput,
  UpdateCustomPromptInput,
} from "./custom-prompt.types.js";

export const customPromptController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const { tenantId, userId } = req.user!;
      const data = await customPromptService.listForUser(tenantId, userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const { tenantId, userId } = req.user!;
      const data = await customPromptService.create(
        tenantId,
        userId,
        req.body as CreateCustomPromptInput,
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const { tenantId, userId } = req.user!;
      const idParam = req.params["id"];
      const id = typeof idParam === "string" ? idParam : Array.isArray(idParam) ? idParam[0] : undefined;
      if (!id) throw new BadRequestError("id is required");
      const data = await customPromptService.update(
        tenantId,
        userId,
        id,
        req.body as UpdateCustomPromptInput,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const { tenantId, userId } = req.user!;
      const idParam = req.params["id"];
      const id = typeof idParam === "string" ? idParam : Array.isArray(idParam) ? idParam[0] : undefined;
      if (!id) throw new BadRequestError("id is required");
      await customPromptService.remove(tenantId, userId, id);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },
};
