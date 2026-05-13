import { prisma } from "../../database/db.js";
import type { Prisma } from "../../generated/prisma/client.js";
import type { LogActivityInput } from "./activity.types.js";

export const activityRepository = {
  create(input: LogActivityInput, tx?: Prisma.TransactionClient) {
    const client = tx ?? prisma;
    return client.projectActivity.create({
      data: {
        projectId: input.projectId,
        tenantId: input.tenantId,
        type: input.type,
        description: input.description,
        ...(input.userId !== undefined && { userId: input.userId }),
        ...(input.pipelineId !== undefined && { pipelineId: input.pipelineId }),
        ...(input.pipelineName !== undefined && { pipelineName: input.pipelineName }),
        ...(input.agentCode !== undefined && { agentCode: input.agentCode }),
        ...(input.agentName !== undefined && { agentName: input.agentName }),
        ...(input.metadata !== undefined && { metadata: input.metadata as Prisma.InputJsonValue }),
      },
    });
  },

  async listForProject(args: {
    projectId: string;
    tenantId: string;
    skip: number;
    take: number;
  }) {
    const where = { projectId: args.projectId, tenantId: args.tenantId };
    const [items, total] = await Promise.all([
      prisma.projectActivity.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: args.skip,
        take: args.take,
      }),
      prisma.projectActivity.count({ where }),
    ]);
    return { items, total };
  },
};
