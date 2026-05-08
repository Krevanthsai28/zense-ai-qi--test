import { prisma } from "../../database/db.js";
import type { Prisma } from "../../generated/prisma/client.js";
import type {
  CreatePipelineInput,
  UpdatePipelineInput,
} from "./pipeline.types.js";

export const PIPELINE_DETAIL_INCLUDE = {
  agents: {
    orderBy: { position: "asc" as const },
    include: { agent: true },
  },
} satisfies Prisma.PipelineInclude;

export const pipelineRepository = {
  findById(id: string, tenantId: string) {
    return prisma.pipeline.findFirst({
      where: { id, tenantId },
      include: PIPELINE_DETAIL_INCLUDE,
    });
  },

  findByIdSummary(id: string, tenantId: string) {
    return prisma.pipeline.findFirst({ where: { id, tenantId } });
  },

  create(
    args: Pick<CreatePipelineInput, "name" | "description" | "status" | "humanInLoop"> & {
      projectId: string;
      tenantId: string;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? prisma;
    return client.pipeline.create({
      data: {
        projectId: args.projectId,
        tenantId: args.tenantId,
        name: args.name,
        ...(args.description !== undefined && { description: args.description }),
        ...(args.status !== undefined && { status: args.status }),
        ...(args.humanInLoop !== undefined && { humanInLoop: args.humanInLoop }),
      },
    });
  },

  update(
    id: string,
    tenantId: string,
    patch: Pick<UpdatePipelineInput, "name" | "description" | "status" | "humanInLoop">,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? prisma;
    return client.pipeline.update({
      where: { id, tenantId },
      data: {
        ...(patch.name !== undefined && { name: patch.name }),
        ...(patch.description !== undefined && { description: patch.description }),
        ...(patch.status !== undefined && { status: patch.status }),
        ...(patch.humanInLoop !== undefined && { humanInLoop: patch.humanInLoop }),
      },
    });
  },

  delete(id: string, tenantId: string) {
    return prisma.pipeline.delete({ where: { id, tenantId } });
  },

  // ── Pipeline agents ────────────────────────────────────
  deleteAgents(pipelineId: string, tx: Prisma.TransactionClient) {
    return tx.pipelineAgent.deleteMany({ where: { pipelineId } });
  },

  insertAgents(
    rows: { pipelineId: string; agentId: string; agentCode?: string; position: number; configured: boolean; config: Prisma.InputJsonValue | null }[],
    tx: Prisma.TransactionClient,
  ) {
    if (rows.length === 0) return Promise.resolve({ count: 0 });
    return tx.pipelineAgent.createMany({
      data: rows.map((r) => ({
        pipelineId: r.pipelineId,
        agentId: r.agentId,
        ...(r.agentCode !== undefined && { agentCode: r.agentCode }),
        position: r.position,
        configured: r.configured,
        ...(r.config !== null && { config: r.config }),
      })),
    });
  },

  findWithDetail(id: string, tx: Prisma.TransactionClient) {
    return tx.pipeline.findUnique({ where: { id }, include: PIPELINE_DETAIL_INCLUDE });
  },
};
