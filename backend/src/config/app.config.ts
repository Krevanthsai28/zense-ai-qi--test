import "dotenv/config";

export const appConfig = {
  port: parseInt(process.env["PORT"] || "3001", 10),
  nodeEnv: process.env["NODE_ENV"] || "development",
  isProduction: process.env["NODE_ENV"] === "production",
  corsOrigin: process.env["CORS_ORIGIN"] || "http://localhost:3000",
  bypassAuth: process.env["BYPASS_AUTH"] === "true",
} as const;
