import { Router } from "express";
import { executionController } from "./execution.controller.js";

const router = Router();

// GET /executions/:executionId — get execution result
router.get("/:executionId", executionController.getExecution);

export const executionRoutes = router;
