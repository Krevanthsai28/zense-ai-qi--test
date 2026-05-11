import type { PipelineRun, AgentOutput } from "../../generated/prisma/client.js";
import { toAgentOutput } from "../agent-output/agent-output.mappers.js";
import type {
  PipelineRunDTO,
  PipelineRunDetailDTO,
  AgentSnapshot,
} from "./pipeline-run.types.js";

export function toPipelineRun(row: PipelineRun): PipelineRunDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    pipelineId: row.pipelineId,
    runNumber: row.runNumber,
    runCode: row.runCode,
    status: row.status,
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    agentSnapshot: (row.agentSnapshot as unknown as AgentSnapshot[] | null) ?? null,
    triggeredBy: row.triggeredBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toPipelineRunDetail(
  row: PipelineRun & { outputs: AgentOutput[] },
): PipelineRunDetailDTO {
  return {
    ...toPipelineRun(row),
    outputs: row.outputs.map(toAgentOutput),
  };
}
