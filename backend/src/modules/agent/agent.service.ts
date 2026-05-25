import { agentRepository } from "./agent.repository.js";
import { agentRegistryService } from "./registry/agent-registry.service.js";
import { NotFoundError, ForbiddenError } from "../../core/errors/index.js";

export const agentService = {
  async getEnabledAgents(tenantId: string) {
    return agentRepository.findEnabledForTenant(tenantId);
  },

  async validateAgentForTenant(tenantId: string, agentCode: string) {
    const agent = await agentRegistryService.getAgentByCode(agentCode);
    if (!agent) {
      throw new NotFoundError(`Agent '${agentCode}' not found`);
    }

    const isEnabled = await agentRegistryService.isAgentEnabledForTenant(tenantId, agentCode);
    if (!isEnabled) {
      throw new ForbiddenError(`Agent '${agentCode}' is not enabled for this tenant`);
    }

    return agent;
  },
};
