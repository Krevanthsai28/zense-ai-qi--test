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

const jiraSprintsPreviewSchema = z.object({
  baseUrl: z.string().url(),
  email: z.string().email(),
  apiToken: z.string().min(1),
  projectKey: z.string().min(1),
});

const confluenceSpacesPreviewSchema = z.object({
  baseUrl: z.string().url(),
  email: z.string().email(),
  apiToken: z.string().min(1),
});

const confluencePagesPreviewSchema = z.object({
  baseUrl: z.string().url(),
  email: z.string().email(),
  apiToken: z.string().min(1),
  spaceId: z.string().min(1).optional(),
  spaceKey: z.string().min(1).optional(),
}).refine((value) => Boolean(value.spaceId || value.spaceKey), {
  message: "Either spaceId or spaceKey is required",
});

const router = Router();

// ── Specialized endpoints (must come first to match before /:connectorId) ──
router.get("/jira/projects", kbConnectorController.fetchJiraProjects);
router.get("/jira/sprints", kbConnectorController.fetchJiraSprintsForProject);
router.get("/confluence/spaces", kbConnectorController.fetchConfluenceSpaces);
router.get("/confluence/pages", kbConnectorController.fetchConfluencePages);
router.post(
  "/jira/projects/preview",
  validate(jiraProjectsPreviewSchema),
  kbConnectorController.fetchJiraProjectsPreview,
);
router.post(
  "/jira/sprints/preview",
  validate(jiraSprintsPreviewSchema),
  kbConnectorController.fetchJiraSprintsPreview,
);
router.post(
  "/confluence/spaces/preview",
  validate(confluenceSpacesPreviewSchema),
  kbConnectorController.fetchConfluenceSpacesPreview,
);
router.post(
  "/confluence/pages/preview",
  validate(confluencePagesPreviewSchema),
  kbConnectorController.fetchConfluencePagesPreview,
);

// ── CRUD endpoints ──────────────────────────────────────────
router.post("/", validate(createConnectorSchema), kbConnectorController.create);
router.get("/", kbConnectorController.list);
router.get("/:connectorId/jira/projects", kbConnectorController.fetchJiraProjectsForConnector);
router.get("/:connectorId", kbConnectorController.getById);
router.patch("/:connectorId", validate(updateConnectorSchema), kbConnectorController.update);
router.delete("/:connectorId", kbConnectorController.delete);

export const kbConnectorRoutes = router;
