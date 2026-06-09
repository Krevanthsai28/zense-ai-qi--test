import type { Request, Response, NextFunction } from "express";
import { authService } from "./auth.service.js";
import { UnauthorizedError, BadRequestError } from "../../core/errors/index.js";
import { jwtConfig } from "../../config/jwt.config.js";
import { appConfig } from "../../config/app.config.js";
import { parseDurationMs } from "../../shared/utils/duration.util.js";

function clientContext(req: Request) {
  return {
    ipAddress: req.ip,
    userAgent: req.get("user-agent") || undefined,
  };
}

const COOKIE_OPTS_BASE = {
  httpOnly: true,
  secure: appConfig.isProduction,
  sameSite: "lax" as const,
};

function noStore(res: Response): void {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
}

export const authController = {
  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, password } = req.body as { email: string; password: string };
      const result = await authService.login({ email, password }, clientContext(req));

      res.cookie("zenseai_access", result.accessToken, {
        ...COOKIE_OPTS_BASE,
        path: "/api",
        maxAge: parseDurationMs(jwtConfig.accessTtl),
      });

      res.cookie("zenseai_refresh", result.refreshToken, {
        ...COOKIE_OPTS_BASE,
        path: "/api/auth/refresh",
        maxAge: parseDurationMs(jwtConfig.refreshTtl),
      });

      noStore(res);
      res.json({
        success: true,
        data: {
          user: result.user,
          accessTokenExpiresAt: result.accessTokenExpiresAt,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async refresh(req: Request, res: Response, next: NextFunction) {
    try {
      const refreshToken = req.cookies?.zenseai_refresh;
      if (!refreshToken) throw new BadRequestError("Missing refresh token");
      const tokens = await authService.refresh(refreshToken);

      res.cookie("zenseai_access", tokens.accessToken, {
        ...COOKIE_OPTS_BASE,
        path: "/api",
        maxAge: parseDurationMs(jwtConfig.accessTtl),
      });

      res.cookie("zenseai_refresh", tokens.refreshToken, {
        ...COOKIE_OPTS_BASE,
        path: "/api/auth/refresh",
        maxAge: parseDurationMs(jwtConfig.refreshTtl),
      });

      noStore(res);
      res.json({
        success: true,
        data: { accessTokenExpiresAt: tokens.accessTokenExpiresAt },
      });
    } catch (err) {
      next(err);
    }
  },

  async logout(req: Request, res: Response, next: NextFunction) {
    try {
      const sessionId = req.user?.sessionId;
      if (!sessionId) throw new UnauthorizedError("No active session");
      await authService.logout(sessionId);

      res.clearCookie("zenseai_access", { path: "/api" });
      res.clearCookie("zenseai_refresh", { path: "/api/auth/refresh" });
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
      noStore(res);
      res.json({ success: true, data: user });
    } catch (err) {
      next(err);
    }
  },
};
