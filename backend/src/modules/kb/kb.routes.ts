import { Router, json } from "express";
import type { RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import { kbController } from "./kb.controller.js";
import { kbConnectorRoutes } from "./kb-connector.routes.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { AppError, BadRequestError } from "../../core/errors/index.js";

const createProjectSchema = z.object({
  external_id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  domain: z.string().optional(),
});

const bulkSaveItemSchema = z.object({
  title: z.string().min(1),
  content: z.string().min(1),
  content_type: z.string().optional(),
  external_id: z.string().optional(),
  external_url: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const bulkSaveSchema = z.object({
  project_id: z.string().min(1),
  agent_source: z.string().optional(),
  items: z.array(bulkSaveItemSchema).min(1).max(500),
  skip_duplicates: z.boolean().optional(),
});

const ALLOWED_UPLOAD_MIME = new Set([
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",   // XLSX
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document", // DOCX
  "application/vnd.openxmlformats-officedocument.presentationml.presentation", // PPTX
  "application/vnd.ms-powerpoint", // PPT (legacy)
  "application/vnd.ms-excel",      // XLS (legacy)
  "application/msword",            // DOC (legacy)
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

// Browsers report a generic MIME (application/octet-stream) for Office files
// on machines without the matching file association, so the extension is
// checked as a fallback before rejecting.
const ALLOWED_UPLOAD_EXT = new Set([
  ".pdf", ".txt", ".md", ".markdown", ".csv", ".json",
  ".docx", ".doc", ".xlsx", ".xls", ".pptx", ".ppt",
  ".png", ".jpg", ".jpeg", ".gif", ".webp",
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    const dot = file.originalname.lastIndexOf(".");
    const ext = dot >= 0 ? file.originalname.slice(dot).toLowerCase() : "";
    if (ALLOWED_UPLOAD_MIME.has(file.mimetype) || ALLOWED_UPLOAD_EXT.has(ext)) cb(null, true);
    else cb(new BadRequestError(`Unsupported file type: ${file.originalname} (${file.mimetype})`));
  },
});

// Run multer and convert its failures (unsupported type, size/count limits)
// into 400s — otherwise they fall through to the generic 500 handler.
const uploadAny: RequestHandler = (req, res, next) => {
  upload.any()(req, res, (err?: unknown) => {
    if (!err) return next();
    if (err instanceof AppError) return next(err);
    const message = err instanceof Error ? err.message : String(err);
    next(new BadRequestError(`Upload rejected: ${message}`));
  });
};

const router = Router();

// ── Connector management ──────────────────────────────────
router.use("/connectors", kbConnectorRoutes);

// ── Typed helpers (used by kbClient.ts in shared agent flows) ──
router.get("/projects", kbController.listProjects);
router.post("/projects", validate(createProjectSchema), kbController.createProject);
router.post("/items/bulk", json({ limit: "10mb" }), validate(bulkSaveSchema), kbController.bulkSave);
router.post("/generate-sample-stories", json(), kbController.generateSampleStories);
router.post("/enrich-with-web-context", json(), kbController.enrichWithWebContext);

// ── Generic JSON proxy ──
// `*` here captures the whole upstream path. Express 5 surfaces it on
// `req.params[0]`. Method is preserved (GET/POST/PUT/DELETE).
router.all(/^\/proxy\/(.*)$/, kbController.proxyJson);

// ── Multipart upload proxy ──
router.post(/^\/upload-proxy\/(.*)$/, uploadAny, kbController.proxyMultipart);

export const kbRoutes = router;
