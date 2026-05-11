import type {
  SourceProvider,
  TenantSourceConfig,
} from "../../generated/prisma/client.js";
import type {
  SourceProviderDTO,
  SourceConfigDTO,
  SourceProviderWithConfigDTO,
} from "./source-integration.types.js";

export function toSourceProviderDTO(row: SourceProvider): SourceProviderDTO {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    category: row.category,
    authMethod: row.authMethod,
    requiresBaseUrl: row.requiresBaseUrl,
    requiresEmail: row.requiresEmail,
    isActive: row.isActive,
  };
}

export function toSourceConfigDTO(
  row: TenantSourceConfig & { provider: SourceProvider },
): SourceConfigDTO {
  return {
    id: row.id,
    providerId: row.providerId,
    providerCode: row.provider.code,
    providerName: row.provider.name,
    category: row.provider.category,
    isEnabled: row.isEnabled,
    email: row.email,
    apiTokenHint: row.apiTokenHint,
    baseUrl: row.baseUrl,
    extraConfig: (row.extraConfig as Record<string, unknown> | null) ?? null,
    configuredBy: row.configuredBy,
    configuredAt: row.configuredAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toCombinedSource(
  provider: SourceProvider,
  config: (TenantSourceConfig & { provider: SourceProvider }) | null,
): SourceProviderWithConfigDTO {
  return {
    ...toSourceProviderDTO(provider),
    config: config ? toSourceConfigDTO(config) : null,
  };
}
