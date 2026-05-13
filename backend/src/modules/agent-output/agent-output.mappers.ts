import type { AgentOutput } from "../../generated/prisma/client.js";
import type { AgentOutputDTO } from "./agent-output.types.js";

export function toAgentOutput(row: AgentOutput): AgentOutputDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    pipelineRunId: row.pipelineRunId,
    agentId: row.agentId,
    agentCode: row.agentCode,
    data: row.data,
    validated: row.validated,
    validatedAt: row.validatedAt?.toISOString() ?? null,
    validatedBy: row.validatedBy,
    errorMessage: row.errorMessage,
    durationMs: row.durationMs,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
