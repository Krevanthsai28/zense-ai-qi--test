import "dotenv/config";

const isProduction = process.env["NODE_ENV"] === "production";

export const appConfig = {
  port: parseInt(process.env["PORT"] || "3001", 10),
  nodeEnv: process.env["NODE_ENV"] || "development",
  isProduction,
  corsOrigin: process.env["CORS_ORIGIN"] || "http://localhost:3000",
  // BYPASS_AUTH is dev-only. The flag is silently ignored in production so a
  // stray env var cannot disable JWT verification on a live deployment.
  bypassAuth: !isProduction && process.env["BYPASS_AUTH"] === "true",
} as const;
