import { Router } from "express";
import { z } from "zod";
import { pipelineController } from "./pipeline.controller.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { PipelineStatus } from "../../generated/prisma/client.js";

const pipelineStatusEnum = z.nativeEnum(PipelineStatus);

const agentItemSchema = z.object({
  agentCode: z.string().min(1),
  position: z.number().int().min(0),
  configured: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});

const createSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  status: pipelineStatusEnum.optional(),
  humanInLoop: z.boolean().optional(),
  agents: z.array(agentItemSchema).optional(),
});

const updateSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  status: pipelineStatusEnum.optional(),
  humanInLoop: z.boolean().optional(),
  agents: z.array(agentItemSchema).optional(),
});

// /api/pipelines (top-level routes)
const pipelineRouter = Router();
pipelineRouter.get("/:id", pipelineController.getById);
pipelineRouter.patch("/:id", validate(updateSchema), pipelineController.update);
pipelineRouter.delete("/:id", pipelineController.delete);

export const pipelineRoutes = pipelineRouter;

// Sub-router mounted under /api/projects/:projectId/pipelines
const projectScopedRouter = Router({ mergeParams: true });
projectScopedRouter.post("/", validate(createSchema), pipelineController.createUnderProject);

export const pipelineProjectRoutes = projectScopedRouter;
