import { prisma } from "../../database/db.js";
import type { Prisma } from "../../generated/prisma/client.js";
import type { CreateProjectInput, UpdateProjectInput } from "./project.types.js";

export const PROJECT_DETAIL_INCLUDE = {
  sector: true,
  pipelines: {
    orderBy: { createdAt: "asc" as const },
    include: {
      agents: {
        orderBy: { position: "asc" as const },
        include: { agent: true },
      },
    },
  },
} satisfies Prisma.ProjectInclude;

export const PROJECT_SUMMARY_INCLUDE = {
  sector: true,
  _count: { select: { pipelines: true } },
} satisfies Prisma.ProjectInclude;

export const projectRepository = {
  // ── List (sector-scoped) ────────────────────────────────
  async listForTenantAndSector(args: {
    tenantId: string;
    sectorId: string;
    skip: number;
    take: number;
  }) {
    const where = { tenantId: args.tenantId, sectorId: args.sectorId };
    const [items, total] = await Promise.all([
      prisma.project.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: args.skip,
        take: args.take,
        include: PROJECT_SUMMARY_INCLUDE,
      }),
      prisma.project.count({ where }),
    ]);
    return { items, total };
  },

  // ── Get by id ───────────────────────────────────────────
  findById(id: string, tenantId: string) {
    return prisma.project.findFirst({
      where: { id, tenantId },
      include: PROJECT_DETAIL_INCLUDE,
    });
  },

  findByIdSummary(id: string, tenantId: string) {
    return prisma.project.findFirst({ where: { id, tenantId } });
  },

  // ── Create / update / delete ────────────────────────────
  create(
    args: CreateProjectInput & { tenantId: string },
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? prisma;
    return client.project.create({
      data: {
        tenantId: args.tenantId,
        sectorId: args.sectorId,
        name: args.name,
        ...(args.description !== undefined && { description: args.description }),
        ...(args.status !== undefined && { status: args.status }),
        ...(args.humanInLoop !== undefined && { humanInLoop: args.humanInLoop }),
        ...(args.ownerId !== undefined && { ownerId: args.ownerId }),
      },
      include: PROJECT_SUMMARY_INCLUDE,
    });
  },

  update(
    id: string,
    tenantId: string,
    patch: UpdateProjectInput,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? prisma;
    return client.project.update({
      where: { id, tenantId },
      data: {
        ...(patch.name !== undefined && { name: patch.name }),
        ...(patch.description !== undefined && { description: patch.description }),
        ...(patch.status !== undefined && { status: patch.status }),
        ...(patch.humanInLoop !== undefined && { humanInLoop: patch.humanInLoop }),
        ...(patch.ownerId !== undefined && { ownerId: patch.ownerId }),
      },
      include: PROJECT_SUMMARY_INCLUDE,
    });
  },

  delete(id: string, tenantId: string) {
    return prisma.project.delete({ where: { id, tenantId } });
  },
};
