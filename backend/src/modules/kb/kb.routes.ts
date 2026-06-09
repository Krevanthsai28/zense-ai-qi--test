import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { kbController } from "./kb.controller.js";
import { kbConnectorRoutes } from "./kb-connector.routes.js";
import { validate } from "../../middlewares/validate.middleware.js";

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
  items: z.array(bulkSaveItemSchema).min(1),
  skip_duplicates: z.boolean().optional(),
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

const router = Router();

// ── Connector management ──────────────────────────────────
router.use("/connectors", kbConnectorRoutes);

// ── Typed helpers (used by kbClient.ts in shared agent flows) ──
router.get("/projects", kbController.listProjects);
router.post("/projects", validate(createProjectSchema), kbController.createProject);
router.post("/items/bulk", validate(bulkSaveSchema), kbController.bulkSave);

// ── Generic JSON proxy ──
// `*` here captures the whole upstream path. Express 5 surfaces it on
// `req.params[0]`. Method is preserved (GET/POST/PUT/DELETE).
router.all(/^\/proxy\/(.*)$/, kbController.proxyJson);

// ── Multipart upload proxy ──
router.post(/^\/upload-proxy\/(.*)$/, upload.any(), kbController.proxyMultipart);

export const kbRoutes = router;
