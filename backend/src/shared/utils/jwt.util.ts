import jwt from "jsonwebtoken";
import type { SignOptions } from "jsonwebtoken";
import { jwtConfig } from "../../config/jwt.config.js";
import { TOKEN_TYPE } from "../../core/constants/auth.constants.js";

export interface AccessTokenPayload {
  sub: string;       // userId
  tenantId: string;
  role: string;
  sessionId: string;
  type: typeof TOKEN_TYPE.ACCESS;
}

export function signAccessToken(payload: Omit<AccessTokenPayload, "type">): string {
  const body: AccessTokenPayload = { ...payload, type: TOKEN_TYPE.ACCESS };
  const expiresIn = jwtConfig.accessTtl as NonNullable<SignOptions["expiresIn"]>;
  return jwt.sign(body, jwtConfig.accessSecret, { expiresIn });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, jwtConfig.accessSecret) as AccessTokenPayload;
  if (decoded.type !== TOKEN_TYPE.ACCESS) {
    throw new Error("Invalid token type");
  }
  return decoded;
}
