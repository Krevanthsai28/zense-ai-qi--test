import type { Request, Response, NextFunction } from "express";
import { appConfig } from "../config/app.config.js";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function originHostMatches(headerValue: string | undefined, allowed: URL): boolean {
  if (!headerValue) return false;
  try {
    const u = new URL(headerValue);
    return u.protocol === allowed.protocol && u.host === allowed.host;
  } catch {
    return false;
  }
}

/**
 * SameSite=Lax already blocks cross-site POST cookies in modern browsers, but
 * we additionally reject any mutating request whose Origin (or Referer when
 * Origin is missing, e.g. some redirect chains) doesn't match CORS_ORIGIN.
 *
 * Same-origin tools (curl, server-to-server) that send no Origin/Referer pass
 * through — they typically use the Bearer fallback path, which the auth
 * middleware still honors.
 */
export function originGuard(req: Request, res: Response, next: NextFunction): void {
  if (!MUTATING_METHODS.has(req.method)) {
    next();
    return;
  }

  const origin = req.get("origin");
  const referer = req.get("referer");

  // No Origin and no Referer → likely a non-browser client (curl, agent SDK).
  // The auth layer enforces credentials separately; nothing for CSRF to check.
  if (!origin && !referer) {
    next();
    return;
  }

  let allowed: URL;
  try {
    allowed = new URL(appConfig.corsOrigin);
  } catch {
    // Misconfigured CORS_ORIGIN — fail closed in production, log in dev.
    if (appConfig.isProduction) {
      res.status(500).json({ success: false, message: "Server misconfigured" });
      return;
    }
    next();
    return;
  }

  if (originHostMatches(origin, allowed) || originHostMatches(referer, allowed)) {
    next();
    return;
  }

  res.status(403).json({
    success: false,
    message: "Cross-site request rejected (CSRF guard)",
  });
}
