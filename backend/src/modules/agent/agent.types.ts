export interface AgentDTO {
  id: string;
  code: string;
  name: string;
  description: string | null;
  version: string;
  isEnabled: boolean;
}

export interface AgentContext {
  tenantId: string;
  userId: string;
  /**
   * Optional correlation tag — set to executionId when called from /api/executions,
   * to pipelineRunId when called from the orchestrator. Used for upstream log lines.
   */
  correlationId?: string | undefined;
  /**
   * Optional alt-path key — selects a named entry from the agent's
   * `routing.altPaths` (e.g. perf-xi has greenfield/brownfield/script-*).
   * Falls back to `syncPath` when omitted or unknown.
   */
  subPath?: string | undefined;
}

export interface AgentResult {
  success: boolean;
  data: unknown;
  error?: string | undefined;
  durationMs?: number | undefined;
}
