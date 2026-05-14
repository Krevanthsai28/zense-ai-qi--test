import { Router } from "express";
import { z } from "zod";
import { riaController } from "./ria.controller.js";
import { validate } from "../../middlewares/validate.middleware.js";

const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string(),
});

const chatSchema = z.object({
  message: z.string().min(1),
  history: z.array(messageSchema).optional(),
  pageContext: z.string().optional(),
  projectId: z.string().optional(),
  projectContext: z.string().optional(),
  model: z.string().optional(),
  ragMode: z.enum(["fast", "balanced", "thorough"]).optional(),
  kbDomains: z.array(z.string()).optional(),
  lightModel: z.string().optional(),
});

const router = Router();
router.get("/health", riaController.health);
router.post("/chat", validate(chatSchema), riaController.chat);
router.post("/chat/stream", validate(chatSchema), riaController.streamChat);

export const riaRoutes = router;
