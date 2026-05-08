import { Router } from "express";
import { z } from "zod";
import { authController } from "./auth.controller.js";
import { validate } from "../../middlewares/validate.middleware.js";
import { requireAuth } from "../../middlewares/auth.middleware.js";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

const router = Router();

// Public routes
router.post("/login", validate(loginSchema), authController.login);
router.post("/refresh", validate(refreshSchema), authController.refresh);

// Authenticated routes
router.post("/logout", requireAuth, authController.logout);
router.get("/me", requireAuth, authController.me);

export const authRoutes = router;
