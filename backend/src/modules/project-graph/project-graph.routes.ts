import { Router } from "express";
import { z } from "zod";
import { validate } from "../../middlewares/validate.middleware.js";
import { projectGraphController } from "./project-graph.controller.js";

const graphNodeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  type: z.string().min(1),
  group: z.string().optional(),
  size: z.number().optional(),
  score: z.number().optional(),
  hops: z.number().optional(),
  evidence: z.array(z.string()).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const graphEdgeSchema = z.object({
  source: z.string().min(1),
  target: z.string().min(1),
  relationship: z.string().min(1),
  weight: z.number().optional(),
  strength: z.enum(["strong", "weak", "high", "medium", "low"]).optional(),
  score: z.number().optional(),
  confidence: z.number().optional(),
  hops: z.number().optional(),
  isInferred: z.boolean().optional(),
  evidence: z.array(z.string()).optional(),
});

const saveSchema = z.object({
  fingerprint: z.string().min(1),
  source: z.string().optional(),
  schemaVersion: z.string().optional(),
  graph: z.object({
    nodes: z.array(graphNodeSchema),
    edges: z.array(graphEdgeSchema),
    debugSummary: z.record(z.string(), z.unknown()).optional(),
  }),
});

const router = Router({ mergeParams: true });

router.get("/", projectGraphController.getLatest);
router.put("/", validate(saveSchema), projectGraphController.save);

export const projectGraphRoutes = router;
