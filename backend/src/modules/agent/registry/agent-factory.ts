import type { IAgent } from "./agent.interface.js";
import { PassthroughAgent } from "../implementations/passthrough.agent.js";
import { AGENT_ROUTING } from "../../../integrations/ai/agent-routing.js";

/**
 * Resolve an agent implementation by kebab-case code.
 *
 * Default = `PassthroughAgent` for any agent that has upstream routing.
 * Add specialized implementations here when an agent needs bespoke handling
 * (custom auth, multipart upload, MCP, etc.).
 */
const overrides: Record<string, () => IAgent> = {
  // e.g. "auto-playpilot": () => new AutoPlayPilotAgent(),
};

export function getAgent(agentCode: string): IAgent | undefined {
  const override = overrides[agentCode];
  if (override) return override();
  if (AGENT_ROUTING[agentCode]) return new PassthroughAgent(agentCode);
  return undefined;
}

export function listRoutedAgentCodes(): string[] {
  return Object.keys(AGENT_ROUTING);
}
