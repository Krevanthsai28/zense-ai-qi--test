/**
 * KB Connector Routes
 */

import { Router } from "express";
import { z } from "zod";
import { kbConnectorController } from "./kb-connector.controller.js";
import { validate } from "../../middlewares/validate.middleware.js";

const createConnectorSchema = z.object({
  sourceConfigId: z.string().min(1),
  name: z.string().min(1),
  connectorType: z.enum(["jira", "confluence", "github", "azure-search"]),
  connectorConfig: z.record(z.string(), z.unknown()).optional(),
});

const updateConnectorSchema = z.object({
  name: z.string().min(1).optional(),
  connectorConfig: z.record(z.string(), z.unknown()).optional(),
  isEnabled: z.boolean().optional(),
});

const jiraProjectsPreviewSchema = z.object({
  baseUrl: z.string().url(),
  email: z.string().email(),
  apiToken: z.string().min(1),
});

const router = Router();

// ── Specialized endpoints (must come first to match before /:connectorId) ──
router.get("/jira/projects", kbConnectorController.fetchJiraProjects);
router.post(
  "/jira/projects/preview",
  validate(jiraProjectsPreviewSchema),
  kbConnectorController.fetchJiraProjectsPreview,
);

// ── CRUD endpoints ──────────────────────────────────────────
router.post("/", validate(createConnectorSchema), kbConnectorController.create);
router.get("/", kbConnectorController.list);
router.get("/:connectorId/jira/projects", kbConnectorController.fetchJiraProjectsForConnector);
router.get("/:connectorId", kbConnectorController.getById);
router.patch("/:connectorId", validate(updateConnectorSchema), kbConnectorController.update);
router.delete("/:connectorId", kbConnectorController.delete);

export const kbConnectorRoutes = router;
