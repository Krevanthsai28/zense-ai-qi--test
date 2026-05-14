import { prisma } from "../../database/db.js";
import type { ExecutionStatus } from "../../generated/prisma/client.js";

export const executionRepository = {
  async create(data: { tenantId: string; agentId: string; input: unknown }) {
    return prisma.execution.create({
      data: {
        tenantId: data.tenantId,
        agentId: data.agentId,
        input: data.input as any,
      },
    });
  },

  async updateStatus(
    executionId: string,
    status: ExecutionStatus,
    extra?: { output?: unknown; error?: string; startedAt?: Date; endedAt?: Date },
  ) {
    return prisma.execution.update({
      where: { id: executionId },
      data: {
        status,
        ...(extra?.output !== undefined && { output: extra.output as any }),
        ...(extra?.error !== undefined && { error: extra.error }),
        ...(extra?.startedAt !== undefined && { startedAt: extra.startedAt }),
        ...(extra?.endedAt !== undefined && { endedAt: extra.endedAt }),
      },
    });
  },

  async findById(executionId: string) {
    return prisma.execution.findUnique({
      where: { id: executionId },
      include: { agent: true },
    });
  },

  async findByTenant(tenantId: string) {
    return prisma.execution.findMany({
      where: { tenantId },
      include: { agent: true },
      orderBy: { createdAt: "desc" },
    });
  },
};
