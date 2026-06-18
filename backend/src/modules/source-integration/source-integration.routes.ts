import { Router } from "express";
import { z } from "zod";
import { sourceIntegrationController } from "./source-integration.controller.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { jiraRoutes } from "./jira/jira.routes.js";

const upsertSchema = z.object({
  apiToken: z.string().min(1).optional(),
  // Stored as `email` historically but the same column carries usernames for
  // providers like TestMu AI. The frontend enforces email format with
  // type="email" on relevant providers; we don't second-guess it here.
  email: z.string().nullable().optional(),
  baseUrl: z.string().url().nullable().optional(),
  extraConfig: z.record(z.string(), z.unknown()).nullable().optional(),
  isEnabled: z.boolean().optional(),
});

const router = Router();

// Provider-specific sub-routers (must be before /:providerCode catch-all)
router.use("/jira", jiraRoutes);

router.get("/providers", sourceIntegrationController.listProviders);
router.get("/", sourceIntegrationController.list);
router.get("/:providerCode", sourceIntegrationController.getOne);
router.put("/:providerCode", validate(upsertSchema), sourceIntegrationController.upsert);
router.delete("/:providerCode", sourceIntegrationController.remove);

export const sourceIntegrationRoutes = router;
