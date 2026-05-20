import { prisma } from "../../database/db.js";
import type { Prisma } from "../../generated/prisma/client.js";

export const sourceIntegrationRepository = {
  listProviders() {
    return prisma.sourceProvider.findMany({
      where: { isActive: true },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    });
  },

  findProviderByCode(code: string) {
    return prisma.sourceProvider.findUnique({ where: { code } });
  },

  listConfigsForTenant(tenantId: string) {
    return prisma.tenantSourceConfig.findMany({
      where: { tenantId },
      include: { provider: true },
      orderBy: { configuredAt: "desc" },
    });
  },

  findConfigForTenantAndProvider(tenantId: string, providerId: string) {
    return prisma.tenantSourceConfig.findUnique({
      where: { tenantId_providerId: { tenantId, providerId } },
      include: { provider: true },
    });
  },

  upsertConfig(
    args: {
      tenantId: string;
      providerId: string;
      apiTokenEncrypted: string;
      apiTokenHint: string;
      email?: string | null | undefined;
      baseUrl?: string | null | undefined;
      extraConfig?: Record<string, unknown> | null | undefined;
      isEnabled?: boolean | undefined;
      configuredBy: string;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? prisma;
    const data = {
      apiTokenEncrypted: args.apiTokenEncrypted,
      apiTokenHint: args.apiTokenHint,
      ...(args.email !== undefined && { email: args.email }),
      ...(args.baseUrl !== undefined && { baseUrl: args.baseUrl }),
      ...(args.extraConfig !== undefined && {
        extraConfig: (args.extraConfig ?? null) as Prisma.InputJsonValue,
      }),
      ...(args.isEnabled !== undefined && { isEnabled: args.isEnabled }),
      configuredBy: args.configuredBy,
      configuredAt: new Date(),
    };
    return client.tenantSourceConfig.upsert({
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

  deleteConfig(tenantId: string, providerId: string) {
    return prisma.tenantSourceConfig.delete({
      where: { tenantId_providerId: { tenantId, providerId } },
    });
  },
};
