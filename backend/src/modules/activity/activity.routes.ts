import { Router } from "express";
import { activityController } from "./activity.controller.js";

// Mounted at /api/projects/:projectId/activities (see routes/index.ts)
const router = Router({ mergeParams: true });

router.get("/", activityController.listForProject);

export const activityRoutes = router;
