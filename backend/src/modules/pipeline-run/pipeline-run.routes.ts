import { Router } from "express";
import { z } from "zod";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { pipelineRunController } from "./pipeline-run.controller.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { agentOutputRunRoutes } from "../agent-output/agent-output.routes.js";

const executeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
});

// In-memory parsing — files are forwarded straight to upstream, never written
// to disk. 50 MB per file should cover BRD docs / log dumps / etc.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 20 },
});

const agentSnapshotSchema = z.object({
  agentCode: z.string().min(1),
  agentName: z.string().min(1),
  position: z.number().int().min(0),
});

const createSchema = z.object({
  pipelineId: z.string().uuid().optional(),
  agentSnapshot: z.array(agentSnapshotSchema).optional(),
});

const completeSchema = z.object({
  status: z.enum(["COMPLETED", "FAILED", "CANCELLED"]).optional(),
});

const executePipelineSchema = z.object({
  seedInput: z.unknown().optional(),
});

const executeAgentSchema = z.object({
  input: z.unknown(),
});

// /api/pipeline-runs (top-level routes)
const runRouter = Router();
runRouter.get("/:id", pipelineRunController.getById);
runRouter.post("/:id/complete", validate(completeSchema), pipelineRunController.complete);
runRouter.post(
  "/:id/execute",
  executeLimiter,
  validate(executePipelineSchema),
  pipelineRunController.executePipeline,
);
runRouter.post(
  "/:runId/agents/:agentCode/execute",
  executeLimiter,
  validate(executeAgentSchema),
  pipelineRunController.executeAgent,
);
runRouter.post(
  "/:runId/agents/:agentCode/stream",
  executeLimiter,
  validate(executeAgentSchema),
  pipelineRunController.streamAgent,
);
runRouter.post(
  "/:runId/agents/:agentCode/execute-multipart",
  executeLimiter,
  upload.any(), // accepts any file fields; text fields land in req.body
  pipelineRunController.executeAgentMultipart,
);
runRouter.use("/:runId/agent-outputs", agentOutputRunRoutes);

export const pipelineRunRoutes = runRouter;

// Sub-router for /api/projects/:projectId/pipeline-runs
const projectScopedRouter = Router({ mergeParams: true });
projectScopedRouter.get("/", pipelineRunController.listForProject);
projectScopedRouter.post("/", validate(createSchema), pipelineRunController.createForProject);
projectScopedRouter.get("/current", pipelineRunController.getCurrent);

export const pipelineRunProjectRoutes = projectScopedRouter;
