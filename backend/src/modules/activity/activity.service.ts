import { activityRepository } from "./activity.repository.js";
import type { Prisma } from "../../generated/prisma/client.js";
import type { ActivityDTO, LogActivityInput } from "./activity.types.js";
import { buildPaginatedResult, type PaginationParams } from "../../shared/pagination/pagination.js";

function toDTO(row: {
  id: string;
  projectId: string;
  type: ActivityDTO["type"];
  pipelineId: string | null;
  pipelineName: string | null;
  agentCode: string | null;
  agentName: string | null;
  description: string;
  metadata: unknown;
  userId: string | null;
  createdAt: Date;
}): ActivityDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    type: row.type,
    pipelineId: row.pipelineId,
    pipelineName: row.pipelineName,
    agentCode: row.agentCode,
    agentName: row.agentName,
    description: row.description,
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
    userId: row.userId,
    createdAt: row.createdAt.toISOString(),
  };
}

export const activityService = {
  /** Log an activity. Pass `tx` to participate in a parent transaction. */
  log(input: LogActivityInput, tx?: Prisma.TransactionClient) {
    return activityRepository.create(input, tx);
  },

  async listForProject(projectId: string, tenantId: string, pagination: PaginationParams) {
    const skip = (pagination.page - 1) * pagination.pageSize;
    const { items, total } = await activityRepository.listForProject({
      projectId,
      tenantId,
      skip,
      take: pagination.pageSize,
    });
    return buildPaginatedResult(items.map(toDTO), total, pagination);
  },
};
