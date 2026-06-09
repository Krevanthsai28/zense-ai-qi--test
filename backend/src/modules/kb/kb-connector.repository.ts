/**
 * Knowledge Base Connector Repository
 */

import { prisma } from "../../database/db.js";
import type { KBConnector } from "../../generated/prisma/client.js";

export const kbConnectorRepository = {
  async create(data: {
    tenantId: string;
    sourceConfigId: string;
    name: string;
    connectorType: string;
    connectorConfig?: unknown;
    createdBy?: string;
  }): Promise<KBConnector> {
    return prisma.kBConnector.create({
      data: {
        tenantId: data.tenantId,
        sourceConfigId: data.sourceConfigId,
        name: data.name,
        connectorType: data.connectorType,
        connectorConfig: data.connectorConfig,
        createdBy: data.createdBy,
      },
    });
  },

  async findById(id: string): Promise<KBConnector | null> {
    return prisma.kBConnector.findUnique({
      where: { id },
    });
  },

  async findByTenantAndType(
    tenantId: string,
    connectorType: string,
  ): Promise<KBConnector[]> {
    return prisma.kBConnector.findMany({
      where: {
        tenantId,
        connectorType,
      },
    });
  },

  async listByTenant(tenantId: string): Promise<KBConnector[]> {
    return prisma.kBConnector.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
    });
  },

  async listBySourceConfig(sourceConfigId: string): Promise<KBConnector[]> {
    return prisma.kBConnector.findMany({
      where: { sourceConfigId },
      orderBy: { createdAt: "desc" },
    });
  },

  async update(
    id: string,
    data: {
      name?: string;
      connectorConfig?: unknown;
      isEnabled?: boolean;
      lastSyncAt?: Date;
      lastSyncStatus?: string;
      lastSyncErrorMsg?: string;
    },
  ): Promise<KBConnector> {
    return prisma.kBConnector.update({
      where: { id },
      data,
    });
  },

  async delete(id: string): Promise<void> {
    await prisma.kBConnector.delete({
      where: { id },
    });
  },

  async findByTenantSourceAndType(
    tenantId: string,
    sourceConfigId: string,
    connectorType: string,
  ): Promise<KBConnector | null> {
    return prisma.kBConnector.findFirst({
      where: {
        tenantId,
        sourceConfigId,
        connectorType,
      },
    });
  },
};
