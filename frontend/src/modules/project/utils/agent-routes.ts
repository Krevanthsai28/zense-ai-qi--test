/**
 * Maps agent IDs that contain colon-based variants to their actual Next.js routes.
 * Standard agent IDs (no colon) resolve to `/agents/{id}`.
 */
import { agents } from "@/modules/agent/types";
import { AVAILABLE_AGENTS } from "@/modules/project/data/available-agents";

const AGENT_ROUTE_MAP: Record<string, string> = {
  // Unified Auto-PlayPilot (Generate New OR Use Existing) — shown in the picker.
  "auto-playpilot": "/agents/auto-playpilot/test-script",
  // Legacy variant ids — kept so old pipelines / templates still route correctly.
  "auto-playpilot:framework-scripts": "/agents/auto-playpilot/test-script",
  "auto-playpilot:test-script": "/agents/auto-playpilot/test-script",
  "auto-playpilot:execution": "/agents/auto-playpilot/test-execution",
};

export function resolveAgentRoute(agentId: string): string {
  return AGENT_ROUTE_MAP[agentId] ?? `/agents/${agentId}`;
}

/** Strip a `:variant` suffix to get the base agent id. */
export function getBaseAgentId(agentId: string): string {
  return agentId.split(":")[0];
}

/** Resolve a friendly display name for an agent id (handles variants).
 *  Looks up the exact variant id (e.g. `auto-playpilot:test-script`) in the
 *  pipeline-builder registry first so variant-specific names like
 *  "Auto-PlayPilot — Scripts (Existing Framework)" are returned. Falls back
 *  to the base agent name from the workspace registry when no variant entry
 *  exists. */
export function getAgentDisplayName(agentId: string): string {
  // 1. Exact variant lookup in AVAILABLE_AGENTS (pipeline builder registry)
  const variant = AVAILABLE_AGENTS.find((a) => a.id === agentId);
  if (variant?.name) {
    // Normalize: collapse newlines (used for icon stacking in cards) and
    // replace the first hyphen-newline boundary with " — " for inline copy.
    return variant.name.replace(/\n/g, " — ").replace(/\s+/g, " ").trim();
  }
  // 2. Fallback to base agent registry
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
  // Prefer exact variant match (e.g. "auto-playpilot:execution") before
  // falling back to base-id match. This matters when a pipeline contains
  // multiple variants of the same base agent (e.g. framework-scripts AND
  // execution) — otherwise the lookup would always return the next agent
  // after the FIRST variant occurrence.
  let idx = pipelineAgentIds.findIndex((id) => id === currentAgentId);
  if (idx < 0) {
    const baseCurrent = getBaseAgentId(currentAgentId);
    idx = pipelineAgentIds.findIndex(
      (id) => getBaseAgentId(id) === baseCurrent,
    );
  }
  if (idx < 0 || idx >= pipelineAgentIds.length - 1) return null;
  return pipelineAgentIds[idx + 1];
}
