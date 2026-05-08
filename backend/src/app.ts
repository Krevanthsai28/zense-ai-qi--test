import express from "express";
import cors from "cors";
import { appConfig } from "./config/app.config.js";
import { errorMiddleware } from "./middlewares/error.middleware.js";
import { apiRoutes } from "./routes/index.js";

const app = express();

// Global middleware
app.use(cors({ origin: appConfig.corsOrigin, credentials: true }));
app.use(express.json({ limit: "10mb" }));

// Health check (public)
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

// API routes (auth applied per-router in routes/index.ts)
app.use("/api", apiRoutes);

// Error handler (must be last)
app.use(errorMiddleware);

export { app };
