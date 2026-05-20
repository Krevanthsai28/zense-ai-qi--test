export interface AgentOutputDTO {
  id: string;
  projectId: string;
  pipelineRunId: string;
  agentId: string;
  agentCode: string;
  data: unknown;
  validated: boolean;
  validatedAt: string | null;
  validatedBy: string | null;
  errorMessage: string | null;
  durationMs: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface SaveAgentOutputInput {
  agentCode: string;
  data: unknown;
  validated?: boolean | undefined;
  errorMessage?: string | undefined;
  durationMs?: number | undefined;
}

export interface LatestAgentOutputsResult {
  /** keyed by agentCode for ergonomic frontend lookup */
  outputs: Record<string, AgentOutputDTO>;
}
