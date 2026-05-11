import { prisma } from "../../database/db.js";
import { llmIntegrationRepository } from "./llm-integration.repository.js";
import { encryptSecret, decryptSecret, maskSecret } from "../../shared/utils/crypto.util.js";
import { NotFoundError, BadRequestError } from "../../core/errors/index.js";
import { toCombined, toLLMConfigDTO, toLLMProviderDTO } from "./llm-integration.mappers.js";
import type {
  LLMProviderWithConfigDTO,
  LLMConfigDTO,
  UpsertLLMConfigInput,
  ResolvedLLMConfig,
} from "./llm-integration.types.js";
import type { LLMProvider, TenantLLMConfig } from "../../generated/prisma/client.js";

export const llmIntegrationService = {
  async listForTenant(tenantId: string): Promise<LLMProviderWithConfigDTO[]> {
    const [providers, configs] = await Promise.all([
      llmIntegrationRepository.listProviders(),
      llmIntegrationRepository.listConfigsForTenant(tenantId),
    ]);
    const configByProviderId = new Map(configs.map((c) => [c.providerId, c]));
    return providers.map((p) => toCombined(p, configByProviderId.get(p.id) ?? null));
  },

  async getOne(tenantId: string, providerCode: string): Promise<LLMProviderWithConfigDTO> {
    const provider = await llmIntegrationRepository.findProviderByCode(providerCode);
    if (!provider) throw new NotFoundError(`LLM provider '${providerCode}' not found`);
    const config = await llmIntegrationRepository.findConfigForTenantAndProvider(
      tenantId,
      provider.id,
    );
    return toCombined(provider, config);
  },

  async upsert(
    tenantId: string,
    providerCode: string,
    input: UpsertLLMConfigInput,
    userId: string,
  ): Promise<LLMConfigDTO> {
    const provider = await llmIntegrationRepository.findProviderByCode(providerCode);
    if (!provider) throw new NotFoundError(`LLM provider '${providerCode}' not found`);

    const existing = await llmIntegrationRepository.findConfigForTenantAndProvider(
      tenantId,
      provider.id,
    );

    // First-time configuration must include an API key.
    if (!existing && !input.apiKey) {
      throw new BadRequestError("apiKey is required when creating a configuration");
    }

    // Validate against effective values (input merged with existing).
    const effectiveEndpoint =
      input.endpoint !== undefined ? input.endpoint : (existing?.endpoint ?? null);
    if (provider.requiresEndpoint && (!effectiveEndpoint || effectiveEndpoint.length === 0)) {
      throw new BadRequestError(`Provider '${providerCode}' requires an endpoint`);
    }

    let apiKeyEncrypted: string;
    let apiKeyHint: string;
    if (input.apiKey) {
      apiKeyEncrypted = encryptSecret(input.apiKey);
      apiKeyHint = maskSecret(input.apiKey);
    } else {
      // No new key — preserve the existing one.
      apiKeyEncrypted = existing!.apiKeyEncrypted;
      apiKeyHint = existing!.apiKeyHint;
    }

    return prisma.$transaction(async (tx) => {
      // Auto-default: when the caller doesn't explicitly set isDefault and
      // the tenant has no default yet, promote this one. Avoids the silent
      // "no default configured → upstream agents fall through with empty
      // credentials" foot-gun.
      let resolvedIsDefault = input.isDefault;
      if (resolvedIsDefault === undefined) {
        const existingDefault = await tx.tenantLLMConfig.findFirst({
          where: { tenantId, isDefault: true, NOT: { providerId: provider.id } },
          select: { id: true },
        });
        if (!existingDefault) resolvedIsDefault = true;
      }

      const upserted = await llmIntegrationRepository.upsertConfig(
        {
          tenantId,
          providerId: provider.id,
          apiKeyEncrypted,
          apiKeyHint,
          model: input.model ?? null,
          endpoint: input.endpoint,
          selectedModels: input.selectedModels,
          embeddingModel: input.embeddingModel,
          embeddingEndpoint: input.embeddingEndpoint,
          evaluationModel: input.evaluationModel,
          isEnabled: input.isEnabled,
          isDefault: resolvedIsDefault,
          isEvaluationDefault: input.isEvaluationDefault,
          configuredBy: userId,
        },
        tx,
      );

      // Enforce single-default per tenant.
      if (resolvedIsDefault === true) {
        await llmIntegrationRepository.clearOtherDefaults(tenantId, provider.id, tx);
      }
      if (input.isEvaluationDefault === true) {
        await llmIntegrationRepository.clearOtherEvaluationDefaults(tenantId, provider.id, tx);
      }

      return toLLMConfigDTO(upserted);
    });
  },

  async remove(tenantId: string, providerCode: string): Promise<void> {
    const provider = await llmIntegrationRepository.findProviderByCode(providerCode);
    if (!provider) throw new NotFoundError(`LLM provider '${providerCode}' not found`);
    const existing = await llmIntegrationRepository.findConfigForTenantAndProvider(
      tenantId,
      provider.id,
    );
    if (!existing) throw new NotFoundError("No configuration to delete");
    await llmIntegrationRepository.deleteConfig(tenantId, provider.id);
  },

  // ── Internal (used by other services in Phase 5) ───────

  /**
   * Resolve the tenant's default LLM config WITH the decrypted API key.
   * NEVER expose this directly via HTTP.
   */
  async getDefaultConfigWithKey(tenantId: string): Promise<ResolvedLLMConfig | null> {
    const row = await llmIntegrationRepository.findDefaultConfig(tenantId);
    return row ? this.toResolved(row) : null;
  },

  async getEvaluationConfigWithKey(tenantId: string): Promise<ResolvedLLMConfig | null> {
    const row = await llmIntegrationRepository.findEvaluationConfig(tenantId);
    return row ? this.toResolved(row) : null;
  },

  toResolved(row: TenantLLMConfig & { provider: LLMProvider }): ResolvedLLMConfig {
    return {
      providerCode: row.provider.code,
      model: row.model ?? row.provider.defaultModel ?? "",
      apiKey: decryptSecret(row.apiKeyEncrypted),
      endpoint: row.endpoint,
      embeddingModel: row.embeddingModel,
      embeddingEndpoint: row.embeddingEndpoint,
      evaluationModel: row.evaluationModel,
    };
  },

  // Expose master providers list (read-only, no tenant data).
  async listProviders() {
    const rows = await llmIntegrationRepository.listProviders();
    return rows.map(toLLMProviderDTO);
  },
};
