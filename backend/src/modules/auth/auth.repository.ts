import { prisma } from "../../database/db.js";

export const authRepository = {
  // ── Users ───────────────────────────────────────────────
  findUserByEmail(email: string) {
    return prisma.user.findUnique({ where: { email } });
  },

  findUserById(userId: string) {
    return prisma.user.findUnique({ where: { id: userId } });
  },

  updateLastLogin(userId: string) {
    return prisma.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });
  },

  // ── Sessions ────────────────────────────────────────────
  createSession(data: {
    userId: string;
    tenantId: string;
    expiresAt: Date;
    userAgent?: string | undefined;
    ipAddress?: string | undefined;
  }) {
    return prisma.session.create({
      data: {
        userId: data.userId,
        tenantId: data.tenantId,
        expiresAt: data.expiresAt,
        ...(data.userAgent !== undefined && { userAgent: data.userAgent }),
        ...(data.ipAddress !== undefined && { ipAddress: data.ipAddress }),
      },
    });
  },

  findActiveSession(sessionId: string) {
    return prisma.session.findFirst({
      where: {
        id: sessionId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: { user: true },
    });
  },

  touchSession(sessionId: string) {
    return prisma.session.update({
      where: { id: sessionId },
      data: { lastUsedAt: new Date() },
    });
  },

  revokeSession(sessionId: string) {
    return prisma.session.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });
  },

  /**
   * Revoke every active session for a user. Called on each fresh login so a
   * stolen access token (issued before the user re-authenticated) can't be
   * replayed against the underlying session.
   */
  revokeAllSessionsForUser(userId: string) {
    return prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },

  // ── Refresh tokens ──────────────────────────────────────
  createRefreshToken(data: {
    sessionId: string;
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }) {
    return prisma.refreshToken.create({ data });
  },

  findRefreshTokenByHash(tokenHash: string) {
    return prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { session: true, user: true },
    });
  },

  rotateRefreshToken(oldTokenId: string, newTokenHash: string) {
    return prisma.refreshToken.update({
      where: { id: oldTokenId },
      data: { revokedAt: new Date(), replacedByTokenHash: newTokenHash },
    });
  },

  revokeAllRefreshTokensForSession(sessionId: string) {
    return prisma.refreshToken.updateMany({
      where: { sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  },
};
