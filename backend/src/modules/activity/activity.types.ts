import type { ActivityType } from "../../generated/prisma/client.js";

export interface ActivityDTO {
  id: string;
  projectId: string;
  type: ActivityType;
  pipelineId: string | null;
  pipelineName: string | null;
  agentCode: string | null;
  agentName: string | null;
  description: string;
  metadata: Record<string, unknown> | null;
  userId: string | null;
  createdAt: string;
}

export interface LogActivityInput {
  projectId: string;
  tenantId: string;
  type: ActivityType;
  description: string;
  userId?: string | undefined;
  pipelineId?: string | undefined;
  pipelineName?: string | undefined;
  agentCode?: string | undefined;
  agentName?: string | undefined;
  metadata?: Record<string, unknown> | undefined;
}
