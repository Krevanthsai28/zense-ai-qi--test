import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { appConfig } from "./config/app.config.js";
import { errorMiddleware } from "./middlewares/error.middleware.js";
import { apiRoutes } from "./routes/index.js";
import { logger } from "./core/logger/index.js";

const app = express();

// Behind nginx on the same host (see DEPLOYMENT.md). 'loopback' is the strict
// form — only honour X-Forwarded-For when the request came from 127.0.0.1/::1,
// so external callers can't spoof their IP to bypass express-rate-limit. Without
// this, the rate limiter throws ERR_ERL_UNEXPECTED_X_FORWARDED_FOR on every
// proxied request.
app.set("trust proxy", "loopback");

// Security headers
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: ["'self'", appConfig.corsOrigin],
      },
    },
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);

// Global middleware
app.use(cors({ origin: appConfig.corsOrigin, credentials: true }));
// Global JSON limit is 25mb — KB bulk-save runs its own 10mb parser ahead of
// this one (registered inside kb.routes.ts), so this never fires for it.
app.use((req, res, next) => {
  if (req.path === "/api/kb/items/bulk") return next();
  return express.json({ limit: "25mb" })(req, res, next);
});
app.use(cookieParser());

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

// The Playwright HTML report served through the visual-detector-public proxy
// embeds all test data as large inline <script> blocks and must be loadable
// inside an iframe from the frontend (different port). Override Helmet's
// restrictive defaults for those specific public routes only.
app.use("/api/visual-detector-public", (_req, res, next) => {
  res.removeHeader("X-Frame-Options");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self' blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src *;",
  );
  next();
});

// API routes (auth applied per-router in routes/index.ts)
app.use("/api", apiRoutes);

// Error handler (must be last)
app.use(errorMiddleware);

export { app };
