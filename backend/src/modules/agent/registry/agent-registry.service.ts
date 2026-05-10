import { prisma } from "../../../database/db.js";

export const agentRegistryService = {
  async getEnabledAgentsForTenant(tenantId: string) {
    return prisma.tenantAgent.findMany({
      where: { tenantId, isEnabled: true, agent: { isActive: true } },
      include: { agent: true },
    });
  },

  async isAgentEnabledForTenant(tenantId: string, agentCode: string): Promise<boolean> {
    const record = await prisma.tenantAgent.findFirst({
      where: {
        tenantId,
        isEnabled: true,
        agent: { code: agentCode, isActive: true },
      },
    });
    return record !== null;
  },

  async getAgentByCode(agentCode: string) {
    return prisma.agent.findUnique({ where: { code: agentCode } });
  },
};
