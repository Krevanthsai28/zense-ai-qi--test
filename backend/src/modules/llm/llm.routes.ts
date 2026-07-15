import { Router } from "express";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { llmController } from "./llm.controller.js";
import { validate } from "../../middlewares/validate.middleware.js";

const completeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 150, // Increased from 20 to support batch Knowledge Graph extraction
  standardHeaders: true,
  legacyHeaders: false,
});

const messageSchema = z.object({
  role: z.enum(["system", "user", "assistant"]),
  content: z.string().min(1).max(100_000),
});

const completeSchema = z
  .object({
    prompt: z.string().min(1).max(100_000).optional(),
    messages: z.array(messageSchema).min(1).max(100).optional(),
    model: z.string().min(1).optional(),
    providerCode: z.string().min(1).optional(),
    temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().int().min(1).max(128_000).optional(),
  })
  .refine(
    (v) => v.prompt !== undefined || (v.messages && v.messages.length > 0),
    { message: "Either prompt or messages is required" },
  );

const router = Router();
router.post("/complete", completeLimiter, validate(completeSchema), llmController.complete);

export const llmRoutes = router;
