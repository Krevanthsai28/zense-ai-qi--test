import { Router } from "express";
import { agentController } from "./agent.controller.js";
import { executionController } from "../execution/execution.controller.js";

const router = Router();

// GET /agents — list enabled agents for tenant
router.get("/", agentController.getEnabledAgents);

// POST /agents/:agentCode/execute — execute an agent
router.post("/:agentCode/execute", executionController.executeAgent);

export const agentRoutes = router;
