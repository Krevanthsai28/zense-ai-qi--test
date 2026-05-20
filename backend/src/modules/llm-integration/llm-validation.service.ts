import { resolveBaseUrl } from "../../integrations/ai/upstream-http.client.js";
import { llmService } from "../llm/llm.service.js";
import { logger } from "../../core/logger/index.js";

const KB_BASE_URL_ENV = "KNOWLEDGE_BASE_URL";

export interface ValidateLLMInput {
  /** Backend provider code, e.g. "google", "openai", "azure-foundry". */
  providerCode: string;
  model: string;
  /** Optional transit credentials — when omitted, the tenant's stored config is used. */
  apiKey?: string;
  endpoint?: string;
}

export interface ValidateLLMResult {
  status: "ok" | "error";
  message: string;
  latency_ms?: number;
}

export interface AzureDiscoverInput {
  endpoint: string;
  apiKey: string;
}

export interface AzureValidateDeploymentsInput {
  endpoint: string;
  apiKey: string;
  modelIds: string[];
}

export interface GoogleListModelsInput {
  apiKey: string;
}

async function kbPost<T>(path: string, body: unknown): Promise<T> {
  const url = `${resolveBaseUrl(KB_BASE_URL_ENV)}${path}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }
  if (!response.ok) {
    logger.warn(`[llm-validation] POST ${url} → ${response.status}`, {
      bodyPreview: text.slice(0, 300),
    });
    throw new Error(`Validation upstream returned ${response.status}`);
  }
  return parsed as T;
}

export const llmValidationService = {
  /**
   * Validate that the tenant's stored LLM credentials work by issuing a
   * tiny 1-token completion. No upstream KB dependency.
   *
   * Always resolves with a `{status, message}` shape — never throws — so the
   * UI's "test connection" button never sees a 5xx for an LLM-config issue.
   */
  async validate(tenantId: string, input: ValidateLLMInput): Promise<ValidateLLMResult> {
    const startedAt = Date.now();
    try {
      const result = await llmService.complete(tenantId, {
        providerCode: input.providerCode,
        model: input.model,
        messages: [{ role: "user", content: "ping" }],
        maxTokens: 5,
        temperature: 0,
      });
      const latency = Date.now() - startedAt;
      return {
        status: "ok",
        message: `Connected · ${latency}ms`,
        latency_ms: latency,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.info(`[llm-validation] validate failed for ${input.providerCode}`, {
        error: message,
      });
      return { status: "error", message, latency_ms: Date.now() - startedAt };
    }
  },

  /**
   * Discover deployed models from an Azure AI Foundry endpoint via the KB
   * helper. If KB is offline we degrade to an empty list rather than 5xx —
   * the caller can fall back to manual entry.
   */
  async discoverAzureModels(input: AzureDiscoverInput): Promise<unknown> {
    try {
      return await kbPost("/api/integrations/azure/discover-models", {
        endpoint: input.endpoint,
        api_key: input.apiKey,
      });
    } catch (err) {
      logger.warn("[llm-validation] Azure discover unavailable", {
        error: err instanceof Error ? err.message : String(err),
      });
      return { models: [], endpoint_type: "unknown", total: 0 };
    }
  },

  async validateAzureDeployments(input: AzureValidateDeploymentsInput): Promise<unknown> {
    try {
      return await kbPost("/api/integrations/azure/validate-deployments", {
        endpoint: input.endpoint,
        api_key: input.apiKey,
        model_ids: input.modelIds,
      });
    } catch (err) {
      logger.warn("[llm-validation] Azure deployment validation unavailable", {
        error: err instanceof Error ? err.message : String(err),
      });
      // Benefit-of-the-doubt fallback when KB is offline.
      return { deployed: input.modelIds, not_deployed: [] };
    }
  },

  async listGoogleModels(input: GoogleListModelsInput): Promise<unknown> {
    try {
      return await kbPost("/api/integrations/google/list-models", {
        api_key: input.apiKey,
      });
    } catch (err) {
      logger.warn("[llm-validation] Google model list unavailable", {
        error: err instanceof Error ? err.message : String(err),
      });
      return { models: [], total: 0 };
    }
  },
};
