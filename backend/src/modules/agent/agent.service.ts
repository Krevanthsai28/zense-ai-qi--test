import { agentRepository } from "./agent.repository.js";
import { agentRegistryService } from "./registry/agent-registry.service.js";
import { NotFoundError, ForbiddenError } from "../../core/errors/index.js";

export const agentService = {
  async getEnabledAgents(tenantId: string) {
    return agentRepository.findEnabledForTenant(tenantId);
  },

  async validateAgentForTenant(tenantId: string, agentCode: string) {
    // Sub-path variants like "auto-playpilot:framework-scripts" share the
    // same base agent record in the registry. The colon segment is a
    // routing hint (handled separately via getRouting()/altPaths and the
    // `subPath` parameter), not an independent agent. Strip it so
    // registered sub-flows don't 404 on registry / permission lookup.
    const baseCode = agentCode.split(":")[0]!;

    const agent = await agentRegistryService.getAgentByCode(baseCode);
    if (!agent) {
      throw new NotFoundError(`Agent '${agentCode}' not found`);
    }

    const isEnabled = await agentRegistryService.isAgentEnabledForTenant(tenantId, baseCode);
    if (!isEnabled) {
      throw new ForbiddenError(`Agent '${agentCode}' is not enabled for this tenant`);
    }

    return agent;
  },
};
