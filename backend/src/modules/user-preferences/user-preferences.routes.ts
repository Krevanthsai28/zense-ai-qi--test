import { Router } from "express";
import { z } from "zod";
import { userPreferencesController } from "./user-preferences.controller.js";
import { validate } from "../../middlewares/validate.middleware.js";

const updateSchema = z.object({
  sector: z.string().max(64).nullable().optional(),
  riaConfig: z.record(z.string(), z.unknown()).nullable().optional(),
  riaRagMode: z.string().max(64).nullable().optional(),
  riaChat: z.record(z.string(), z.unknown()).nullable().optional(),
});

const router = Router();

router.get("/me/preferences", userPreferencesController.getMe);
router.put("/me/preferences", validate(updateSchema), userPreferencesController.updateMe);

export const userPreferencesRoutes = router;
