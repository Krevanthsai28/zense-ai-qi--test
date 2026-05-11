/**
 * Maps agent IDs that contain colon-based variants to their actual Next.js routes.
 * Standard agent IDs (no colon) resolve to `/agents/{id}`.
 */
import { agents } from "@/modules/agent/types";

const AGENT_ROUTE_MAP: Record<string, string> = {
  "auto-playpilot:framework-scripts": "/agents/auto-playpilot/framework",
  "auto-playpilot:test-script": "/agents/auto-playpilot/test-script",
  "auto-playpilot:execution": "/agents/auto-playpilot",
};

export function resolveAgentRoute(agentId: string): string {
  return AGENT_ROUTE_MAP[agentId] ?? `/agents/${agentId}`;
}

/** Strip a `:variant` suffix to get the base agent id. */
export function getBaseAgentId(agentId: string): string {
  return agentId.split(":")[0];
}

/** Resolve a friendly display name for an agent id (handles variants). */
export function getAgentDisplayName(agentId: string): string {
  const base = getBaseAgentId(agentId);
  const found = agents.find((a) => a.id === base);
  return found?.name ?? base;
}

/**
 * Given the ordered list of agent ids in the active pipeline and the current
 * agent's id, return the id of the next agent in the pipeline (or null when
 * the current agent is the last one or not present).
 *
 * Variant ids (e.g. `auto-playpilot:test-script`) are matched against the
 * current agent's base id so both forms work.
 */
export function getNextAgentInPipeline(
  pipelineAgentIds: string[] | undefined,
  currentAgentId: string,
): string | null {
  if (!pipelineAgentIds || pipelineAgentIds.length === 0) return null;
  const baseCurrent = getBaseAgentId(currentAgentId);
  const idx = pipelineAgentIds.findIndex(
    (id) => getBaseAgentId(id) === baseCurrent,
  );
  if (idx < 0 || idx >= pipelineAgentIds.length - 1) return null;
  return pipelineAgentIds[idx + 1];
}
