import { prisma } from "../../database/db.js";

export const agentRepository = {
  async findAllActive() {
    return prisma.agent.findMany({ where: { isActive: true } });
  },

  async findByCode(code: string) {
    return prisma.agent.findUnique({ where: { code } });
  },

  async findEnabledForTenant(tenantId: string) {
    const tenantAgents = await prisma.tenantAgent.findMany({
      where: { tenantId, isEnabled: true, agent: { isActive: true } },
      include: { agent: true },
    });

    return tenantAgents.map((ta) => ({
      id: ta.agent.id,
      code: ta.agent.code,
      name: ta.agent.name,
      description: ta.agent.description,
      version: ta.agent.version,
      isEnabled: ta.isEnabled,
    }));
  },
};
