import { Router } from "express";
import { z } from "zod";
import { llmIntegrationController } from "./llm-integration.controller.js";
import { validate } from "../../middlewares/validate.middleware.js";

const upsertSchema = z.object({
  apiKey: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  endpoint: z.string().url().nullable().optional(),
  selectedModels: z.array(z.string().min(1)).nullable().optional(),
  embeddingModel: z.string().min(1).nullable().optional(),
  embeddingEndpoint: z.string().url().nullable().optional(),
  evaluationModel: z.string().min(1).nullable().optional(),
  isEnabled: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  isEvaluationDefault: z.boolean().optional(),
});

const validateSchema = z.object({
  providerCode: z.string().min(1),
  model: z.string().min(1),
  apiKey: z.string().min(1).optional(),
  endpoint: z.string().url().optional(),
});

const azureDiscoverSchema = z.object({
  endpoint: z.string().url(),
  apiKey: z.string().min(1),
});

const azureValidateDeploymentsSchema = z.object({
  endpoint: z.string().url(),
  apiKey: z.string().min(1),
  modelIds: z.array(z.string().min(1)).min(1),
});

const googleListModelsSchema = z.object({
  apiKey: z.string().min(1),
});

const router = Router();

router.get("/providers", llmIntegrationController.listProviders);
router.get("/", llmIntegrationController.list);

// Validation / discovery proxies — credentials never persist; backend just
// relays to the upstream KB which has the provider-specific test logic.
router.post("/validate", validate(validateSchema), llmIntegrationController.validate);
router.post(
  "/azure/discover-models",
  validate(azureDiscoverSchema),
  llmIntegrationController.discoverAzureModels,
);
router.post(
  "/azure/validate-deployments",
  validate(azureValidateDeploymentsSchema),
  llmIntegrationController.validateAzureDeployments,
);
router.post(
  "/google/list-models",
  validate(googleListModelsSchema),
  llmIntegrationController.listGoogleModels,
);

router.get("/:providerCode", llmIntegrationController.getOne);
router.put("/:providerCode", validate(upsertSchema), llmIntegrationController.upsert);
router.delete("/:providerCode", llmIntegrationController.remove);

export const llmIntegrationRoutes = router;
