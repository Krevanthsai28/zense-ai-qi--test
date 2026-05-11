import type { AgentContext, AgentResult } from "../agent.types.js";

export interface IAgent {
  /**
   * Execute the agent and return a structured result.
   * Implementations should:
   *   - resolve any tenant-scoped config (LLM keys, source tokens)
   *   - call upstream Python/Node services
   *   - never leak credentials in the returned `data`
   */
  execute(input: unknown, context: AgentContext): Promise<AgentResult>;
}
