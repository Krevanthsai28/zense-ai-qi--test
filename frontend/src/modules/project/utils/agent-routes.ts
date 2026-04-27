/**
 * Maps agent IDs that contain colon-based variants to their actual Next.js routes.
 * Standard agent IDs (no colon) resolve to `/agents/{id}`.
 */
const AGENT_ROUTE_MAP: Record<string, string> = {
  "auto-playpilot:framework-scripts": "/agents/auto-playpilot/framework",
  "auto-playpilot:test-script": "/agents/auto-playpilot/test-script",
  "auto-playpilot:execution": "/agents/auto-playpilot",
};

export function resolveAgentRoute(agentId: string): string {
  return AGENT_ROUTE_MAP[agentId] ?? `/agents/${agentId}`;
}
