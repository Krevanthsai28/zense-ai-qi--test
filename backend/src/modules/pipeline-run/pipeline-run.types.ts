import type { PipelineRunStatus } from "../../generated/prisma/client.js";
import type { AgentOutputDTO } from "../agent-output/agent-output.types.js";

export interface AgentSnapshot {
  agentCode: string;
  agentName: string;
  position: number;
}

export interface PipelineRunDTO {
  id: string;
  projectId: string;
  pipelineId: string | null;
  runNumber: number;
  runCode: string; // "PIP001"
  status: PipelineRunStatus;
  startedAt: string;
  completedAt: string | null;
  agentSnapshot: AgentSnapshot[] | null;
  triggeredBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PipelineRunDetailDTO extends PipelineRunDTO {
  outputs: AgentOutputDTO[];
}

export interface CreatePipelineRunInput {
  pipelineId?: string | undefined;
  agentSnapshot?: AgentSnapshot[] | undefined;
}

export interface CompletePipelineRunInput {
  status?: "COMPLETED" | "FAILED" | "CANCELLED" | undefined;
}

export function formatRunCode(runNumber: number): string {
  return `PIP${String(runNumber).padStart(3, "0")}`;
}
