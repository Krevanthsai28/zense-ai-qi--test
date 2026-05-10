import type { UserRole } from "../../generated/prisma/client.js";

export interface AuthenticatedUser {
  userId: string;
  tenantId: string;
  role: UserRole;
  sessionId: string;
}

export interface UserDTO {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  tenantId: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface LoginContext {
  ipAddress?: string | undefined;
  userAgent?: string | undefined;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  refreshTokenExpiresAt: string;
}

export interface LoginResult extends AuthTokens {
  user: UserDTO;
}
