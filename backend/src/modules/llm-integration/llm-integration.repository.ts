import { prisma } from "../../database/db.js";
import type { Prisma } from "../../generated/prisma/client.js";

export const llmIntegrationRepository = {
  // ── Master providers ───────────────────────────────────
  listProviders() {
    return prisma.lLMProvider.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    });
  },

  findProviderByCode(code: string) {
    return prisma.lLMProvider.findUnique({ where: { code } });
  },

  // ── Tenant configs ─────────────────────────────────────
  listConfigsForTenant(tenantId: string) {
    return prisma.tenantLLMConfig.findMany({
      where: { tenantId },
      include: { provider: true },
      orderBy: { configuredAt: "desc" },
    });
  },

  findConfigForTenantAndProvider(tenantId: string, providerId: string) {
    return prisma.tenantLLMConfig.findUnique({
      where: { tenantId_providerId: { tenantId, providerId } },
      include: { provider: true },
    });
  },

  upsertConfig(
    args: {
      tenantId: string;
      providerId: string;
      apiKeyEncrypted: string;
      apiKeyHint: string;
      model?: string | null | undefined;
      endpoint?: string | null | undefined;
      selectedModels?: string[] | null | undefined;
      embeddingModel?: string | null | undefined;
      embeddingEndpoint?: string | null | undefined;
      evaluationModel?: string | null | undefined;
      isEnabled?: boolean | undefined;
      isDefault?: boolean | undefined;
      isEvaluationDefault?: boolean | undefined;
      configuredBy: string;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? prisma;
    const data = {
      apiKeyEncrypted: args.apiKeyEncrypted,
      apiKeyHint: args.apiKeyHint,
      ...(args.model !== undefined && { model: args.model }),
      ...(args.endpoint !== undefined && { endpoint: args.endpoint }),
      ...(args.selectedModels !== undefined && {
        selectedModels: (args.selectedModels ?? null) as Prisma.InputJsonValue,
      }),
      ...(args.embeddingModel !== undefined && { embeddingModel: args.embeddingModel }),
      ...(args.embeddingEndpoint !== undefined && { embeddingEndpoint: args.embeddingEndpoint }),
      ...(args.evaluationModel !== undefined && { evaluationModel: args.evaluationModel }),
      ...(args.isEnabled !== undefined && { isEnabled: args.isEnabled }),
      ...(args.isDefault !== undefined && { isDefault: args.isDefault }),
      ...(args.isEvaluationDefault !== undefined && {
        isEvaluationDefault: args.isEvaluationDefault,
      }),
      configuredBy: args.configuredBy,
      configuredAt: new Date(),
    };
    return client.tenantLLMConfig.upsert({
      where: { tenantId_providerId: { tenantId: args.tenantId, providerId: args.providerId } },
      update: data,
      create: {
        tenantId: args.tenantId,
        providerId: args.providerId,
        ...data,
      },
      include: { provider: true },
    });
  },

  /** Clear `is_default` on every other tenant row except the given providerId. */
  clearOtherDefaults(tenantId: string, exceptProviderId: string, tx: Prisma.TransactionClient) {
    return tx.tenantLLMConfig.updateMany({
      where: {
        tenantId,
        isDefault: true,
        NOT: { providerId: exceptProviderId },
      },
      data: { isDefault: false },
    });
  },

  clearOtherEvaluationDefaults(
    tenantId: string,
    exceptProviderId: string,
    tx: Prisma.TransactionClient,
  ) {
    return tx.tenantLLMConfig.updateMany({
      where: {
        tenantId,
        isEvaluationDefault: true,
        NOT: { providerId: exceptProviderId },
      },
      data: { isEvaluationDefault: false },
    });
  },

  deleteConfig(tenantId: string, providerId: string) {
    return prisma.tenantLLMConfig.delete({
      where: { tenantId_providerId: { tenantId, providerId } },
    });
  },

  findDefaultConfig(tenantId: string) {
    return prisma.tenantLLMConfig.findFirst({
      where: { tenantId, isEnabled: true, isDefault: true },
      include: { provider: true },
    });
  },

  findEvaluationConfig(tenantId: string) {
    return prisma.tenantLLMConfig.findFirst({
      where: { tenantId, isEnabled: true, isEvaluationDefault: true },
      include: { provider: true },
    });
  },
};
