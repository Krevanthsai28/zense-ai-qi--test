import { Router } from "express";
import { z } from "zod";
import { projectController } from "./project.controller.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { activityRoutes } from "../activity/activity.routes.js";
import { pipelineProjectRoutes } from "../pipeline/pipeline.routes.js";
import { pipelineRunProjectRoutes } from "../pipeline-run/pipeline-run.routes.js";
import {
  agentOutputProjectRoutes,
  agentOutputProjectAgentRoutes,
} from "../agent-output/agent-output.routes.js";
import { projectGraphRoutes } from "../project-graph/project-graph.routes.js";
import { ProjectStatus } from "../../generated/prisma/client.js";

const projectStatusEnum = z.nativeEnum(ProjectStatus);

const createSchema = z.object({
  // Accept either a sector UUID or its kebab code (e.g. "bfsi"). The service
  // layer (`sectorService.assertEnabledForTenant`) resolves both forms.
  sectorId: z.string().min(1),
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  status: projectStatusEnum.optional(),
  humanInLoop: z.boolean().optional(),
  ownerId: z.string().uuid().optional(),
});

const updateSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  status: projectStatusEnum.optional(),
  humanInLoop: z.boolean().optional(),
  ownerId: z.string().uuid().nullable().optional(),
});

const router = Router();

router.get("/", projectController.list);
router.post("/", validate(createSchema), projectController.create);
router.get("/:id", projectController.getById);
router.patch("/:id", validate(updateSchema), projectController.update);
router.delete("/:id", projectController.delete);

// Nested resources
router.use("/:projectId/activities", activityRoutes);
router.use("/:projectId/pipelines", pipelineProjectRoutes);
router.use("/:projectId/pipeline-runs", pipelineRunProjectRoutes);
router.use("/:projectId/agent-outputs", agentOutputProjectRoutes);
router.use("/:projectId/agents", agentOutputProjectAgentRoutes);
router.use("/:projectId/knowledge-graph", projectGraphRoutes);

export const projectRoutes = router;
