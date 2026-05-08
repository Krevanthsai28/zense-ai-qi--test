import { prisma } from "../../database/db.js";

export const sectorRepository = {
  /** All sectors enabled for a tenant. */
  findEnabledForTenant(tenantId: string) {
    return prisma.tenantSector.findMany({
      where: { tenantId, isEnabled: true, sector: { isActive: true } },
      include: { sector: true },
      orderBy: { sector: { name: "asc" } },
    });
  },

  /** Quick existence check — used by project module to validate sectorId. */
  isEnabledForTenant(tenantId: string, sectorId: string) {
    return prisma.tenantSector.findFirst({
      where: { tenantId, sectorId, isEnabled: true, sector: { isActive: true } },
      select: { id: true, sector: { select: { id: true, code: true, name: true } } },
    });
  },

  findById(sectorId: string) {
    return prisma.sector.findUnique({ where: { id: sectorId } });
  },

  findByCode(code: string) {
    return prisma.sector.findUnique({ where: { code } });
  },
};
