import { prisma } from "../../database/db.js";
import { projectRepository } from "./project.repository.js";
import { activityService } from "../activity/activity.service.js";
import { sectorService } from "../sector/sector.service.js";
import { NotFoundError } from "../../core/errors/index.js";
import { ActivityType } from "../../generated/prisma/client.js";
import { buildPaginatedResult } from "../../shared/pagination/pagination.js";
import { toProjectSummary, toProjectDetail } from "./project.mappers.js";
import type {
  CreateProjectInput,
  UpdateProjectInput,
  ListProjectsParams,
} from "./project.types.js";

export const projectService = {
  async list(tenantId: string, params: ListProjectsParams) {
    // Resolve kebab code → UUID (the assert returns the full sector with id).
    const sector = await sectorService.assertEnabledForTenant(tenantId, params.sectorId);

    const skip = (params.page - 1) * params.pageSize;
    const { items, total } = await projectRepository.listForTenantAndSector({
      tenantId,
      sectorId: sector.id,
      skip,
      take: params.pageSize,
    });
    return buildPaginatedResult(items.map(toProjectSummary), total, {
      page: params.page,
      pageSize: params.pageSize,
    });
  },

  async getById(id: string, tenantId: string) {
    const row = await projectRepository.findById(id, tenantId);
    if (!row) throw new NotFoundError("Project not found");
    return toProjectDetail(row);
  },

  async create(input: CreateProjectInput, ctx: { tenantId: string; userId: string }) {
    // Validate the sector is enabled for the tenant before creating.
    const sector = await sectorService.assertEnabledForTenant(ctx.tenantId, input.sectorId);

    return prisma.$transaction(async (tx) => {
      const project = await projectRepository.create(
        { ...input, sectorId: sector.id, tenantId: ctx.tenantId },
        tx,
      );
      await activityService.log(
        {
          projectId: project.id,
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          type: ActivityType.PROJECT_CREATED,
          description: `Project "${project.name}" created in sector "${sector.name}"`,
          metadata: { sectorId: sector.id, sectorCode: sector.code },
        },
        tx,
      );
      return toProjectSummary(project);
    });
  },

  async update(
    id: string,
    patch: UpdateProjectInput,
    ctx: { tenantId: string; userId: string },
  ) {
    const existing = await projectRepository.findByIdSummary(id, ctx.tenantId);
    if (!existing) throw new NotFoundError("Project not found");

    return prisma.$transaction(async (tx) => {
      const updated = await projectRepository.update(id, ctx.tenantId, patch, tx);
      await activityService.log(
        {
          projectId: updated.id,
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          type: ActivityType.PROJECT_UPDATED,
          description: `Project "${updated.name}" updated`,
          metadata: { changes: patch },
        },
        tx,
      );
      return toProjectSummary(updated);
    });
  },

  async delete(id: string, tenantId: string) {
    const existing = await projectRepository.findByIdSummary(id, tenantId);
    if (!existing) throw new NotFoundError("Project not found");
    await projectRepository.delete(id, tenantId);
  },
};
