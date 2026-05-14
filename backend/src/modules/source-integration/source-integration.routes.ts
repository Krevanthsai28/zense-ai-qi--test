import { Router } from "express";
import { z } from "zod";
import { sourceIntegrationController } from "./source-integration.controller.js";
import { validate } from "../../middlewares/validate.middleware.js";

const upsertSchema = z.object({
  apiToken: z.string().min(1).optional(),
  email: z.string().email().nullable().optional(),
  baseUrl: z.string().url().nullable().optional(),
  extraConfig: z.record(z.string(), z.unknown()).nullable().optional(),
  isEnabled: z.boolean().optional(),
});

const router = Router();

router.get("/providers", sourceIntegrationController.listProviders);
router.get("/", sourceIntegrationController.list);
router.get("/:providerCode", sourceIntegrationController.getOne);
router.put("/:providerCode", validate(upsertSchema), sourceIntegrationController.upsert);
router.delete("/:providerCode", sourceIntegrationController.remove);

export const sourceIntegrationRoutes = router;
