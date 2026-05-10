import express from "express";
import cors from "cors";
import { appConfig } from "./config/app.config.js";
import { errorMiddleware } from "./middlewares/error.middleware.js";
import { apiRoutes } from "./routes/index.js";
import { logger } from "./core/logger/index.js";

const app = express();

// Global middleware
app.use(cors({ origin: appConfig.corsOrigin, credentials: true }));
app.use(express.json({ limit: "10mb" }));

// Request logging
app.use((req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    const duration = Date.now() - start;
    const line = `${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`;
    if (res.statusCode >= 400) {
      logger.warn(line);
    } else {
      logger.info(line);
    }
  });
  next();
});

// Health check (public)
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

// API routes (auth applied per-router in routes/index.ts)
app.use("/api", apiRoutes);

// Error handler (must be last)
app.use(errorMiddleware);

export { app };
