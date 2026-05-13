export const AUTH_HEADER = "authorization";
export const BEARER_PREFIX = "Bearer ";

export const TOKEN_TYPE = {
  ACCESS: "access",
  REFRESH: "refresh",
} as const;

export type TokenType = (typeof TOKEN_TYPE)[keyof typeof TOKEN_TYPE];
