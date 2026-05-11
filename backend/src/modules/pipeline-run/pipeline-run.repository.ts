import { prisma } from "../../database/db.js";
import type { Prisma, PipelineRunStatus } from "../../generated/prisma/client.js";
import type { AgentSnapshot } from "./pipeline-run.types.js";

export const pipelineRunRepository = {
  /**
   * Atomically increment the project's run-number counter and return the value
   * that should be used for the new run.
   */
  async claimNextRunNumber(projectId: string, tx: Prisma.TransactionClient): Promise<number> {
    const updated = await tx.project.update({
      where: { id: projectId },
      data: { nextPipelineRunNumber: { increment: 1 } },
      select: { nextPipelineRunNumber: true },
    });
    return updated.nextPipelineRunNumber - 1;
  },

  /** Find the in-progress run for a project, if any. */
  findCurrent(projectId: string, tenantId: string, tx?: Prisma.TransactionClient) {
    const client = tx ?? prisma;
    return client.pipelineRun.findFirst({
      where: { projectId, tenantId, status: "IN_PROGRESS" },
      orderBy: { runNumber: "desc" },
    });
  },

  findById(id: string, tenantId: string) {
    return prisma.pipelineRun.findFirst({
      where: { id, tenantId },
      include: {
        outputs: {
          orderBy: { createdAt: "asc" },
        },
      },
    });
  },

  findByIdSummary(id: string, tenantId: string) {
    return prisma.pipelineRun.findFirst({ where: { id, tenantId } });
  },

  async listForProject(args: { projectId: string; tenantId: string; skip: number; take: number }) {
    const where = { projectId: args.projectId, tenantId: args.tenantId };
    const [items, total] = await Promise.all([
      prisma.pipelineRun.findMany({
        where,
        orderBy: { runNumber: "desc" },
        skip: args.skip,
        take: args.take,
      }),
      prisma.pipelineRun.count({ where }),
    ]);
    return { items, total };
  },

  create(
    args: {
      tenantId: string;
      projectId: string;
      pipelineId?: string | undefined;
      runNumber: number;
      runCode: string;
      agentSnapshot?: AgentSnapshot[] | undefined;
      triggeredBy?: string | undefined;
    },
    tx: Prisma.TransactionClient,
  ) {
    return tx.pipelineRun.create({
      data: {
        tenantId: args.tenantId,
        projectId: args.projectId,
        runNumber: args.runNumber,
        runCode: args.runCode,
        ...(args.pipelineId !== undefined && { pipelineId: args.pipelineId }),
        ...(args.agentSnapshot !== undefined && {
          agentSnapshot: args.agentSnapshot as unknown as Prisma.InputJsonValue,
        }),
        ...(args.triggeredBy !== undefined && { triggeredBy: args.triggeredBy }),
      },
    });
  },

  setStatus(
    id: string,
    status: PipelineRunStatus,
    extra: { completedAt?: Date | undefined } = {},
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? prisma;
    return client.pipelineRun.update({
      where: { id },
      data: {
        status,
        ...(extra.completedAt !== undefined && { completedAt: extra.completedAt }),
      },
    });
  },
};
