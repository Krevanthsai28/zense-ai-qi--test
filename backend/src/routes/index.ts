import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authRoutes } from "../modules/auth/auth.routes.js";
import { originGuard } from "../middlewares/csrf.middleware.js";
import { agentRoutes } from "../modules/agent/agent.routes.js";
import { getStreamProgress } from "../integrations/ai/upstream-sse.client.js";
import { sectorRoutes } from "../modules/sector/sector.routes.js";
import { executionRoutes } from "../modules/execution/execution.routes.js";
import { projectRoutes } from "../modules/project/project.routes.js";
import { pipelineRoutes } from "../modules/pipeline/pipeline.routes.js";
import { pipelineRunRoutes } from "../modules/pipeline-run/pipeline-run.routes.js";
import { agentOutputRoutes } from "../modules/agent-output/agent-output.routes.js";
import { llmIntegrationRoutes } from "../modules/llm-integration/llm-integration.routes.js";
import { sourceIntegrationRoutes } from "../modules/source-integration/source-integration.routes.js";
import { llmRoutes } from "../modules/llm/llm.routes.js";
import { kbRoutes } from "../modules/kb/kb.routes.js";
import { riaRoutes } from "../modules/ria/ria.routes.js";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { toolProbeRoutes } from "../modules/tool-probe/tool-probe.routes.js";
import { userPreferencesRoutes } from "../modules/user-preferences/user-preferences.routes.js";
import { customPromptRoutes } from "../modules/custom-prompt/custom-prompt.routes.js";

const router = Router();

// CSRF: reject cross-site mutating requests before they hit any route.
router.use(originGuard);

// Auth (public + protected; handled inside the router)
router.use("/auth", authRoutes);

// Integrations (tenant-scoped; one user's config = whole tenant's config)
const integrationsRouter = Router();
integrationsRouter.use("/llm", llmIntegrationRoutes);
integrationsRouter.use("/sources", sourceIntegrationRoutes);

// Generous global limiter for everything past /auth — guards against
// runaway clients while staying well above any realistic interactive usage.
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
});
router.use(apiLimiter);

// Public: stream progress polling (no auth — exposes only stage/percent/updatedAt,
// used as a fallback when corporate proxies buffer the SSE connection).
router.get("/agents/:agentCode/progress/:progressKey", (req, res) => {
  const entry = getStreamProgress(req.params.progressKey!);
  if (!entry) { res.status(204).end(); return; }
  res.json({ stage: entry.stage, percent: entry.percent, updatedAt: entry.updatedAt });
});

// Authenticated API surface
router.use("/agents", requireAuth, agentRoutes);
router.use("/sectors", requireAuth, sectorRoutes);
router.use("/executions", requireAuth, executionRoutes);
router.use("/projects", requireAuth, projectRoutes);
router.use("/pipelines", requireAuth, pipelineRoutes);
router.use("/pipeline-runs", requireAuth, pipelineRunRoutes);
router.use("/agent-outputs", requireAuth, agentOutputRoutes);
router.use("/integrations", requireAuth, integrationsRouter);
router.use("/llm", requireAuth, llmRoutes);
router.use("/kb", requireAuth, kbRoutes);
router.use("/ria", requireAuth, riaRoutes);
router.use("/tools", requireAuth, toolProbeRoutes);
router.use("/users", requireAuth, userPreferencesRoutes);
router.use("/prompts", requireAuth, customPromptRoutes);

export const apiRoutes = router;
