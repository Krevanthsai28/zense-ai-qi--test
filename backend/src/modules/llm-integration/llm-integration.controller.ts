import type { Request, Response, NextFunction } from "express";
import { llmIntegrationService } from "./llm-integration.service.js";
import { llmValidationService } from "./llm-validation.service.js";
import { requireParam } from "../../shared/utils/params.util.js";
import type { UpsertLLMConfigInput } from "./llm-integration.types.js";
import type {
  ValidateLLMInput,
  AzureDiscoverInput,
  AzureValidateDeploymentsInput,
  GoogleListModelsInput,
} from "./llm-validation.service.js";

export const llmIntegrationController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await llmIntegrationService.listForTenant(req.user!.tenantId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async listProviders(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await llmIntegrationService.listProviders();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async getOne(req: Request, res: Response, next: NextFunction) {
    try {
      const code = requireParam(req.params["providerCode"], "providerCode");
      const data = await llmIntegrationService.getOne(req.user!.tenantId, code);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async upsert(req: Request, res: Response, next: NextFunction) {
    try {
      const code = requireParam(req.params["providerCode"], "providerCode");
      const data = await llmIntegrationService.upsert(
        req.user!.tenantId,
        code,
        req.body as UpsertLLMConfigInput,
        req.user!.userId,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const code = requireParam(req.params["providerCode"], "providerCode");
      await llmIntegrationService.remove(req.user!.tenantId, code);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  },

  async validate(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await llmValidationService.validate(
        req.user!.tenantId,
        req.body as ValidateLLMInput,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async discoverAzureModels(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await llmValidationService.discoverAzureModels(
        req.body as AzureDiscoverInput,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async validateAzureDeployments(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await llmValidationService.validateAzureDeployments(
        req.body as AzureValidateDeploymentsInput,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async listGoogleModels(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await llmValidationService.listGoogleModels(
        req.body as GoogleListModelsInput,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
};
