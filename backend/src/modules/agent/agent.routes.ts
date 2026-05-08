import { Router } from "express";
import multer from "multer";
import { agentController } from "./agent.controller.js";
import { executionController } from "../execution/execution.controller.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

const router = Router();

// GET /agents — list enabled agents for tenant
router.get("/", agentController.getEnabledAgents);

// POST /agents/:agentCode/execute — one-off JSON execution
router.post("/:agentCode/execute", executionController.executeAgent);

// POST /agents/:agentCode/stream — one-off SSE stream (no pipeline-run persistence)
router.post("/:agentCode/stream", executionController.streamAgent);

// POST /agents/:agentCode/execute-multipart — one-off multipart (no pipeline-run persistence)
router.post("/:agentCode/execute-multipart", upload.any(), executionController.executeAgentMultipart);

export const agentRoutes = router;
