import type { Request, Response, NextFunction } from "express";
import { prisma } from "../database/db.js";
import { appConfig } from "../config/app.config.js";
import { verifyAccessToken } from "../shared/utils/jwt.util.js";
import { UnauthorizedError } from "../core/errors/index.js";
import { AUTH_HEADER, BEARER_PREFIX } from "../core/constants/auth.constants.js";
import type { UserRole } from "../generated/prisma/client.js";

const BYPASS_SESSION_ID = "bypass-session";

async function attachBypassUser(req: Request): Promise<void> {
  const email = process.env["DEFAULT_ADMIN_EMAIL"] || "admin@local.dev";
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.isActive) {
    throw new UnauthorizedError(
      `BYPASS_AUTH=true but admin user '${email}' not found — run \`npm run prisma:seed\``,
    );
  }
  req.user = {
    userId: user.id,
    tenantId: user.tenantId,
    role: user.role,
    sessionId: BYPASS_SESSION_ID,
  };
}

async function attachJwtUser(req: Request): Promise<void> {
  // Prefer the httpOnly cookie set by /auth/login. Fall back to a Bearer
  // header so server-to-server callers and legacy tooling still work.
  let token: string | undefined = req.cookies?.zenseai_access;

  if (!token) {
    const header = req.header(AUTH_HEADER);
    if (header && header.startsWith(BEARER_PREFIX)) {
      token = header.slice(BEARER_PREFIX.length).trim();
    }
  }

  if (!token) throw new UnauthorizedError("Missing authentication");

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    throw new UnauthorizedError("Invalid or expired token");
  }

  const session = await prisma.session.findFirst({
    where: {
      id: payload.sessionId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
  });
  if (!session) throw new UnauthorizedError("Session expired or revoked");

  req.user = {
    userId: payload.sub,
    tenantId: payload.tenantId,
    role: payload.role as UserRole,
    sessionId: payload.sessionId,
  };
}

/**
 * Requires an authenticated user on the request.
 * - When `BYPASS_AUTH=true`: looks up the seeded admin user and attaches it
 *   (used during the migration window so the frontend keeps working without a token).
 * - Otherwise: verifies the Bearer JWT and the underlying session.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    if (appConfig.bypassAuth) {
      await attachBypassUser(req);
    } else {
      await attachJwtUser(req);
    }
    next();
  } catch (err) {
    next(err);
  }
}
