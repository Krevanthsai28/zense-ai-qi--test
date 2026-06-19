import { sourceIntegrationRepository } from "./source-integration.repository.js";
import { encryptSecret, decryptSecret, maskSecret } from "../../shared/utils/crypto.util.js";
import { NotFoundError, BadRequestError } from "../../core/errors/index.js";
import {
  toCombinedSource,
  toSourceConfigDTO,
  toSourceProviderDTO,
} from "./source-integration.mappers.js";
import type {
  SourceProviderWithConfigDTO,
  SourceConfigDTO,
  UpsertSourceConfigInput,
  ResolvedSourceConfig,
} from "./source-integration.types.js";
import type {
  SourceProvider,
  TenantSourceConfig,
} from "../../generated/prisma/client.js";

export const sourceIntegrationService = {
  async listForTenant(tenantId: string): Promise<SourceProviderWithConfigDTO[]> {
    const [providers, configs] = await Promise.all([
      sourceIntegrationRepository.listProviders(),
      sourceIntegrationRepository.listConfigsForTenant(tenantId),
    ]);
    const byProviderId = new Map(configs.map((c) => [c.providerId, c]));
    return providers.map((p) => toCombinedSource(p, byProviderId.get(p.id) ?? null));
  },

  async listProviders() {
    const rows = await sourceIntegrationRepository.listProviders();
    return rows.map(toSourceProviderDTO);
  },

  async getOne(tenantId: string, providerCode: string): Promise<SourceProviderWithConfigDTO> {
    const provider = await sourceIntegrationRepository.findProviderByCode(providerCode);
    if (!provider) throw new NotFoundError(`Source provider '${providerCode}' not found`);
    const config = await sourceIntegrationRepository.findConfigForTenantAndProvider(
      tenantId,
      provider.id,
    );
    return toCombinedSource(provider, config);
  },

  async upsert(
    tenantId: string,
    providerCode: string,
    input: UpsertSourceConfigInput,
    userId: string,
  ): Promise<SourceConfigDTO> {
    const provider = await sourceIntegrationRepository.findProviderByCode(providerCode);
    if (!provider) throw new NotFoundError(`Source provider '${providerCode}' not found`);

    const existing = await sourceIntegrationRepository.findConfigForTenantAndProvider(
      tenantId,
      provider.id,
    );
    if (!existing && !input.apiToken) {
      throw new BadRequestError("apiToken is required when creating a configuration");
    }

    // Compute effective values (input takes precedence over existing).
    const effectiveEmail = input.email !== undefined ? input.email : (existing?.email ?? null);
    const effectiveBaseUrl =
      input.baseUrl !== undefined ? input.baseUrl : (existing?.baseUrl ?? null);

    if (provider.requiresBaseUrl && (!effectiveBaseUrl || effectiveBaseUrl.length === 0)) {
      throw new BadRequestError(`Provider '${providerCode}' requires a baseUrl`);
    }
    if (provider.requiresEmail && (!effectiveEmail || effectiveEmail.length === 0)) {
      throw new BadRequestError(`Provider '${providerCode}' requires an email`);
    }

    let apiTokenEncrypted: string;
    let apiTokenHint: string;
    if (input.apiToken) {
      apiTokenEncrypted = encryptSecret(input.apiToken);
      apiTokenHint = maskSecret(input.apiToken);
    } else {
      apiTokenEncrypted = existing!.apiTokenEncrypted;
      apiTokenHint = existing!.apiTokenHint;
    }

    const upserted = await sourceIntegrationRepository.upsertConfig({
      tenantId,
      providerId: provider.id,
      apiTokenEncrypted,
      apiTokenHint,
      email: input.email,
      baseUrl: input.baseUrl,
      extraConfig: input.extraConfig,
      isEnabled: input.isEnabled,
      configuredBy: userId,
    });

    return toSourceConfigDTO(upserted);
  },

  async remove(tenantId: string, providerCode: string): Promise<void> {
    const provider = await sourceIntegrationRepository.findProviderByCode(providerCode);
    if (!provider) throw new NotFoundError(`Source provider '${providerCode}' not found`);
    const existing = await sourceIntegrationRepository.findConfigForTenantAndProvider(
      tenantId,
      provider.id,
    );
    if (!existing) throw new NotFoundError("No configuration to delete");
    await sourceIntegrationRepository.deleteConfig(tenantId, provider.id);
  },

  // ── Internal (used by other services) ──────────────────

  async getResolvedConfig(
    tenantId: string,
    providerCode: string,
  ): Promise<ResolvedSourceConfig | null> {
    const provider = await sourceIntegrationRepository.findProviderByCode(providerCode);
    if (!provider) return null;
    const row = await sourceIntegrationRepository.findConfigForTenantAndProvider(
      tenantId,
      provider.id,
    );
    return row ? this.toResolved(row) : null;
  },

  toResolved(row: TenantSourceConfig & { provider: SourceProvider }): ResolvedSourceConfig | null {
    let apiToken: string;
    try {
      apiToken = decryptSecret(row.apiTokenEncrypted);
    } catch {
      // Encrypted value is unreadable (key rotated or data corrupted).
      // Return null so callers treat this as "not configured" and prompt
      // the user to re-enter their credentials.
      return null;
    }
    return {
      providerCode: row.provider.code,
      category: row.provider.category,
      email: row.email,
      apiToken,
      baseUrl: row.baseUrl,
      extraConfig: (row.extraConfig as Record<string, unknown> | null) ?? null,
    };
  },
};
