import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.length === 0) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

export const jwtConfig = {
  accessSecret: required("JWT_ACCESS_SECRET"),
  refreshSecret: required("JWT_REFRESH_SECRET"),
  accessTtl: process.env["JWT_ACCESS_TTL"] || "15m",
  refreshTtl: process.env["JWT_REFRESH_TTL"] || "30d",
} as const;
