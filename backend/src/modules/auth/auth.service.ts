import { authRepository } from "./auth.repository.js";
import {
  verifyPassword,
  signAccessToken,
  generateOpaqueToken,
  sha256Hex,
  dateAfter,
} from "../../shared/utils/index.js";
import { jwtConfig } from "../../config/jwt.config.js";
import { appConfig } from "../../config/app.config.js";
import { UnauthorizedError, NotFoundError } from "../../core/errors/index.js";
import { logger } from "../../core/logger/index.js";
import type {
  AuthenticatedUser,
  LoginInput,
  LoginContext,
  LoginResult,
  UserDTO,
  AuthTokens,
} from "./auth.types.js";

function toUserDTO(user: {
  id: string;
  email: string;
  name: string;
  role: AuthenticatedUser["role"];
  tenantId: string;
}): UserDTO {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    tenantId: user.tenantId,
  };
}

async function issueTokenPair(args: {
  userId: string;
  tenantId: string;
  role: AuthenticatedUser["role"];
  sessionId: string;
}): Promise<AuthTokens> {
  const accessToken = signAccessToken({
    sub: args.userId,
    tenantId: args.tenantId,
    role: args.role,
    sessionId: args.sessionId,
  });

  const refreshTokenRaw = generateOpaqueToken();
  const refreshExpiresAt = dateAfter(jwtConfig.refreshTtl);

  if (!appConfig.bypassAuth) {
    const refreshTokenHash = sha256Hex(refreshTokenRaw);
    await authRepository.createRefreshToken({
      sessionId: args.sessionId,
      userId: args.userId,
      tokenHash: refreshTokenHash,
      expiresAt: refreshExpiresAt,
    });
  }

  return {
    accessToken,
    refreshToken: refreshTokenRaw,
    accessTokenExpiresAt: dateAfter(jwtConfig.accessTtl).toISOString(),
    refreshTokenExpiresAt: refreshExpiresAt.toISOString(),
  };
}

export const authService = {
  async login(input: LoginInput, ctx: LoginContext = {}): Promise<LoginResult> {
    const expectedEmail = process.env["DEFAULT_ADMIN_EMAIL"] || "admin@local.dev";
    const expectedPassword = process.env["DEFAULT_ADMIN_PASSWORD"] || "admin123";

    if (appConfig.bypassAuth && input.email === expectedEmail && input.password === expectedPassword) {
      const user: UserDTO = {
        id: "local-bypass-user",
        email: expectedEmail,
        name: "Local Dev Admin",
        role: "ADMIN",
        tenantId: "local-bypass-tenant",
      };

      const sessionId = "local-bypass-session";
      const tokens = await issueTokenPair({
        userId: user.id,
        tenantId: user.tenantId,
        role: user.role,
        sessionId,
      });

      logger.info("Bypass login succeeded", { email: user.email, sessionId });
      return { user, ...tokens };
    }

    const user = await authRepository.findUserByEmail(input.email);
    if (!user || !user.isActive || !user.passwordHash) {
      throw new UnauthorizedError("Invalid credentials");
    }

    const ok = await verifyPassword(input.password, user.passwordHash);
    if (!ok) {
      throw new UnauthorizedError("Invalid credentials");
    }

    // Single-active-session policy: stolen credentials can be revoked simply
    // by re-authenticating from a trusted device.
    await authRepository.revokeAllSessionsForUser(user.id);

    const session = await authRepository.createSession({
      userId: user.id,
      tenantId: user.tenantId,
      expiresAt: dateAfter(jwtConfig.refreshTtl),
      userAgent: ctx.userAgent,
      ipAddress: ctx.ipAddress,
    });

    const tokens = await issueTokenPair({
      userId: user.id,
      tenantId: user.tenantId,
      role: user.role,
      sessionId: session.id,
    });

    await authRepository.updateLastLogin(user.id);

    logger.info("User logged in", { userId: user.id, sessionId: session.id });

    return { user: toUserDTO(user), ...tokens };
  },

  async refresh(refreshToken: string): Promise<AuthTokens> {
    if (!refreshToken) throw new UnauthorizedError("Refresh token required");

    const tokenHash = sha256Hex(refreshToken);
    const record = await authRepository.findRefreshTokenByHash(tokenHash);

    if (!record || record.revokedAt || record.expiresAt < new Date()) {
      throw new UnauthorizedError("Invalid or expired refresh token");
    }

    const session = record.session;
    if (session.revokedAt || session.expiresAt < new Date()) {
      throw new UnauthorizedError("Session is no longer active");
    }

    const newRaw = generateOpaqueToken();
    const newHash = sha256Hex(newRaw);

    await authRepository.rotateRefreshToken(record.id, newHash);
    await authRepository.createRefreshToken({
      sessionId: session.id,
      userId: record.userId,
      tokenHash: newHash,
      expiresAt: dateAfter(jwtConfig.refreshTtl),
    });
    await authRepository.touchSession(session.id);

    const accessToken = signAccessToken({
      sub: record.user.id,
      tenantId: record.user.tenantId,
      role: record.user.role,
      sessionId: session.id,
    });

    return {
      accessToken,
      refreshToken: newRaw,
      accessTokenExpiresAt: dateAfter(jwtConfig.accessTtl).toISOString(),
      refreshTokenExpiresAt: dateAfter(jwtConfig.refreshTtl).toISOString(),
    };
  },

  async logout(sessionId: string): Promise<void> {
    if (appConfig.bypassAuth) {
      logger.info("Bypass logout succeeded", { sessionId });
      return;
    }
    await authRepository.revokeSession(sessionId);
    await authRepository.revokeAllRefreshTokensForSession(sessionId);
    logger.info("User logged out", { sessionId });
  },

  async me(userId: string): Promise<UserDTO> {
    if (appConfig.bypassAuth && userId === "local-bypass-user") {
      return {
        id: userId,
        email: process.env["DEFAULT_ADMIN_EMAIL"] || "admin@local.dev",
        name: "Local Dev Admin",
        role: "ADMIN",
        tenantId: "local-bypass-tenant",
      };
    }

    const user = await authRepository.findUserById(userId);
    if (!user || !user.isActive) {
      throw new NotFoundError("User not found");
    }
    return toUserDTO(user);
  },
};
