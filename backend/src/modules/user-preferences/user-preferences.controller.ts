import type { Request, Response, NextFunction } from "express";
import { userPreferencesService } from "./user-preferences.service.js";
import { UnauthorizedError } from "../../core/errors/index.js";
import type { UpdateUserPreferencesInput } from "./user-preferences.types.js";

export const userPreferencesController = {
  async getMe(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError("Not authenticated");
      const data = await userPreferencesService.get(userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async updateMe(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError("Not authenticated");
      const data = await userPreferencesService.update(
        userId,
        req.body as UpdateUserPreferencesInput,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
};
