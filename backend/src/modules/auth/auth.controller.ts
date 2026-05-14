import type { Request, Response, NextFunction } from "express";
import { authService } from "./auth.service.js";
import { UnauthorizedError, BadRequestError } from "../../core/errors/index.js";

function clientContext(req: Request) {
  return {
    ipAddress: req.ip,
    userAgent: req.get("user-agent") || undefined,
  };
}

export const authController = {
  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, password } = req.body as { email: string; password: string };
      const result = await authService.login({ email, password }, clientContext(req));
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },

  async refresh(req: Request, res: Response, next: NextFunction) {
    try {
      const { refreshToken } = req.body as { refreshToken: string };
      if (!refreshToken) throw new BadRequestError("refreshToken is required");
      const tokens = await authService.refresh(refreshToken);
      res.json({ success: true, data: tokens });
    } catch (err) {
      next(err);
    }
  },

  async logout(req: Request, res: Response, next: NextFunction) {
    try {
      const sessionId = req.user?.sessionId;
      if (!sessionId) throw new UnauthorizedError("No active session");
      await authService.logout(sessionId);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },

  async me(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError("Not authenticated");
      const user = await authService.me(userId);
      res.json({ success: true, data: user });
    } catch (err) {
      next(err);
    }
  },
};
