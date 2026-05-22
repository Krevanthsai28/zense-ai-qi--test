import { Router } from "express";
import { z } from "zod";
import { agentOutputController } from "./agent-output.controller.js";
import { validate } from "../../middlewares/validate.middleware.js";

const saveSchema = z.object({
  agentCode: z.string().min(1),
  data: z.unknown(),
  validated: z.boolean().optional(),
  errorMessage: z.string().max(2000).optional(),
  durationMs: z.number().int().min(0).optional(),
});

// /api/agent-outputs/:id/validate
// /api/agent-outputs/:id/data
const outputRouter = Router();
outputRouter.patch("/:id/validate", agentOutputController.validate);
outputRouter.patch("/:id/data", agentOutputController.updateData);
export const agentOutputRoutes = outputRouter;

// /api/pipeline-runs/:runId/agent-outputs (mounted under pipeline-run router)
const runScopedRouter = Router({ mergeParams: true });
runScopedRouter.post("/", validate(saveSchema), agentOutputController.saveForRun);
export const agentOutputRunRoutes = runScopedRouter;

// /api/projects/:projectId/agent-outputs/latest
// /api/projects/:projectId/agents/:agentCode/outputs
const projectScopedRouter = Router({ mergeParams: true });
projectScopedRouter.get("/latest", agentOutputController.latestForProject);
export const agentOutputProjectRoutes = projectScopedRouter;

const projectAgentRouter = Router({ mergeParams: true });
projectAgentRouter.get("/:agentCode/outputs", agentOutputController.historyForAgent);
export const agentOutputProjectAgentRoutes = projectAgentRouter;
