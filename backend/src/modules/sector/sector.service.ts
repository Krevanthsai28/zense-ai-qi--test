import { sectorRepository } from "./sector.repository.js";
import { ForbiddenError } from "../../core/errors/index.js";
import type { SectorDTO } from "./sector.types.js";

export const sectorService = {
  async listEnabledForTenant(tenantId: string): Promise<SectorDTO[]> {
    const rows = await sectorRepository.findEnabledForTenant(tenantId);
    return rows.map((r) => ({
      id: r.sector.id,
      code: r.sector.code,
      name: r.sector.name,
      description: r.sector.description,
      isEnabled: r.isEnabled,
    }));
  },

  /**
   * Resolve a sector by id OR code, scoped to the tenant. Throws ForbiddenError
   * if the sector is not enabled for the tenant.
   */
  async assertEnabledForTenant(tenantId: string, sectorIdOrCode: string) {
    // Try id first, then code (cheap fallback).
    let sector = await sectorRepository.findById(sectorIdOrCode);
    if (!sector) sector = await sectorRepository.findByCode(sectorIdOrCode);
    if (!sector) {
      throw new ForbiddenError(`Sector '${sectorIdOrCode}' not found`);
    }
    const grant = await sectorRepository.isEnabledForTenant(tenantId, sector.id);
    if (!grant) {
      throw new ForbiddenError(`Sector '${sector.code}' is not enabled for this tenant`);
    }
    return sector;
  },
};
