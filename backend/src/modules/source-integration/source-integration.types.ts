import type { SourceCategory, AuthMethod } from "../../generated/prisma/client.js";

// ─── Public DTOs ─────────────────────────────────────────

export interface SourceProviderDTO {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category: SourceCategory;
  authMethod: AuthMethod;
  requiresBaseUrl: boolean;
  requiresEmail: boolean;
  isActive: boolean;
}

export interface SourceConfigDTO {
  id: string;
  providerId: string;
  providerCode: string;
  providerName: string;
  category: SourceCategory;
  isEnabled: boolean;
  email: string | null;
  apiTokenHint: string;
  baseUrl: string | null;
  extraConfig: Record<string, unknown> | null;
  configuredBy: string | null;
  configuredAt: string;
  updatedAt: string;
}

export interface SourceProviderWithConfigDTO extends SourceProviderDTO {
  config: SourceConfigDTO | null;
}

// ─── Input shapes ────────────────────────────────────────

export interface UpsertSourceConfigInput {
  apiToken?: string | undefined;     // required on first config
  email?: string | null | undefined;
  baseUrl?: string | null | undefined;
  extraConfig?: Record<string, unknown> | null | undefined;
  isEnabled?: boolean | undefined;
}

// ─── Internal ────────────────────────────────────────────

export interface ResolvedSourceConfig {
  providerCode: string;
  category: SourceCategory;
  email: string | null;
  apiToken: string;
  baseUrl: string | null;
  extraConfig: Record<string, unknown> | null;
}
