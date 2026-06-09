import { Router } from "express";
import { z } from "zod";
import { customPromptController } from "./custom-prompt.controller.js";
import { validate } from "../../middlewares/validate.middleware.js";

const createSchema = z.object({
  name: z.string().min(1).max(200),
  content: z.string().min(1).max(100_000),
  agentCode: z.string().min(1).max(64).nullable().optional(),
  isShared: z.boolean().optional(),
});

const updateSchema = createSchema.partial();

const router = Router();

router.get("/", customPromptController.list);
router.post("/", validate(createSchema), customPromptController.create);
router.put("/:id", validate(updateSchema), customPromptController.update);
router.delete("/:id", customPromptController.remove);

export const customPromptRoutes = router;
