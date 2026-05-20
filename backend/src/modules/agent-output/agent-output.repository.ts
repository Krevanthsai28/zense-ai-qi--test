import { prisma } from "../../database/db.js";
import type { Prisma } from "../../generated/prisma/client.js";

export const agentOutputRepository = {
  create(
    args: {
      tenantId: string;
      projectId: string;
      pipelineRunId: string;
      agentId: string;
      agentCode: string;
      data: unknown;
      validated: boolean;
      errorMessage?: string | undefined;
      durationMs?: number | undefined;
    },
    tx: Prisma.TransactionClient,
  ) {
    return tx.agentOutput.create({
      data: {
        tenantId: args.tenantId,
        projectId: args.projectId,
        pipelineRunId: args.pipelineRunId,
        agentId: args.agentId,
        agentCode: args.agentCode,
        data: args.data as Prisma.InputJsonValue,
        validated: args.validated,
        ...(args.errorMessage !== undefined && { errorMessage: args.errorMessage }),
        ...(args.durationMs !== undefined && { durationMs: args.durationMs }),
      },
    });
  },

  findById(id: string, tenantId: string) {
    return prisma.agentOutput.findFirst({ where: { id, tenantId } });
  },

  markValidated(id: string, userId: string, tx?: Prisma.TransactionClient) {
    const client = tx ?? prisma;
    return client.agentOutput.update({
      where: { id },
      data: {
        validated: true,
        validatedAt: new Date(),
        validatedBy: userId,
      },
    });
  },

  /**
   * Latest output per agent for a project (Postgres DISTINCT ON via Prisma `distinct`).
   */
  findLatestPerAgentForProject(projectId: string, tenantId: string) {
    return prisma.agentOutput.findMany({
      where: { projectId, tenantId },
      orderBy: [{ agentId: "asc" }, { createdAt: "desc" }],
      distinct: ["agentId"],
    });
  },

  findHistoryForAgent(args: {
    projectId: string;
    tenantId: string;
    agentCode: string;
    take: number;
  }) {
    return prisma.agentOutput.findMany({
      where: {
        projectId: args.projectId,
        tenantId: args.tenantId,
        agentCode: args.agentCode,
      },
      orderBy: { createdAt: "desc" },
      take: args.take,
    });
  },

  updateData(id: string, data: unknown) {
    return prisma.agentOutput.update({
      where: { id },
      data: { data: data as Prisma.InputJsonValue },
    });
  },
};
