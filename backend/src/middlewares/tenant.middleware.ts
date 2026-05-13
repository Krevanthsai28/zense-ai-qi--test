import type { Request, Response, NextFunction } from "express";
import { ForbiddenError } from "../core/errors/index.js";

/**
 * Asserts the authenticated user has a tenant context.
 * Mount AFTER authMiddleware on routes that require tenant scoping.
 */
export function requireTenant(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user?.tenantId) {
    return next(new ForbiddenError("Tenant context required"));
  }
  next();
}
