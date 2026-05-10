import type { AgentOutputDTO } from "../modules/agent-output/agent-output.types.js";
import type { PipelineRunStatus } from "../generated/prisma/client.js";

export interface ExecutionContext {
  tenantId: string;
  userId: string;
  correlationId?: string | undefined;
}

export type StepResult =
  | { ok: true; output: AgentOutputDTO }
  | { ok: false; error: string; output: AgentOutputDTO | null };

export interface PipelineExecutionResult {
  runId: string;
  finalStatus: PipelineRunStatus;
  completedSteps: number;
  totalSteps: number;
  failedAgentCode: string | null;
}
