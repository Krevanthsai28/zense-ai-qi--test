import { prisma } from "../../database/db.js";
import { pipelineRunRepository } from "./pipeline-run.repository.js";
import { projectRepository } from "../project/project.repository.js";
import { activityService } from "../activity/activity.service.js";
import { toPipelineRun, toPipelineRunDetail } from "./pipeline-run.mappers.js";
import { formatRunCode } from "./pipeline-run.types.js";
import { NotFoundError, BadRequestError } from "../../core/errors/index.js";
import { ActivityType, PipelineRunStatus } from "../../generated/prisma/client.js";
import { buildPaginatedResult, type PaginationParams } from "../../shared/pagination/pagination.js";
import type {
  CreatePipelineRunInput,
  CompletePipelineRunInput,
} from "./pipeline-run.types.js";

export const pipelineRunService = {
  async getCurrent(projectId: string, tenantId: string) {
    const project = await projectRepository.findByIdSummary(projectId, tenantId);
    if (!project) throw new NotFoundError("Project not found");
    const row = await pipelineRunRepository.findCurrent(projectId, tenantId);
    return row ? toPipelineRun(row) : null;
  },

  async getById(id: string, tenantId: string) {
    const row = await pipelineRunRepository.findById(id, tenantId);
    if (!row) throw new NotFoundError("Pipeline run not found");
    return toPipelineRunDetail(row);
  },

  async listForProject(projectId: string, tenantId: string, pagination: PaginationParams) {
    const project = await projectRepository.findByIdSummary(projectId, tenantId);
    if (!project) throw new NotFoundError("Project not found");
    const skip = (pagination.page - 1) * pagination.pageSize;
    const { items, total } = await pipelineRunRepository.listForProject({
      projectId,
      tenantId,
      skip,
      take: pagination.pageSize,
    });
    return buildPaginatedResult(items.map(toPipelineRun), total, pagination);
  },

  async createForProject(
    projectId: string,
    input: CreatePipelineRunInput,
    ctx: { tenantId: string; userId: string },
  ) {
    const project = await projectRepository.findByIdSummary(projectId, ctx.tenantId);
    if (!project) throw new NotFoundError("Project not found");

    return prisma.$transaction(async (tx) => {
      // Supersede any prior in-progress run.
      const prior = await pipelineRunRepository.findCurrent(projectId, ctx.tenantId, tx);
      if (prior) {
        await pipelineRunRepository.setStatus(
          prior.id,
          PipelineRunStatus.SUPERSEDED,
          { completedAt: new Date() },
          tx,
        );
      }

      const runNumber = await pipelineRunRepository.claimNextRunNumber(projectId, tx);
      const runCode = formatRunCode(runNumber);

      const created = await pipelineRunRepository.create(
        {
          tenantId: ctx.tenantId,
          projectId,
          pipelineId: input.pipelineId,
          runNumber,
          runCode,
          agentSnapshot: input.agentSnapshot,
          triggeredBy: ctx.userId,
        },
        tx,
      );

      await activityService.log(
        {
          projectId,
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          type: ActivityType.PIPELINE_RUN_STARTED,
          description: `Pipeline run ${runCode} started`,
          pipelineId: input.pipelineId,
          metadata: { runId: created.id, runCode, supersededPriorRunId: prior?.id ?? null },
        },
        tx,
      );

      return toPipelineRun(created);
    });
  },

  async complete(
    id: string,
    input: CompletePipelineRunInput,
    ctx: { tenantId: string; userId: string },
  ) {
    const existing = await pipelineRunRepository.findByIdSummary(id, ctx.tenantId);
    if (!existing) throw new NotFoundError("Pipeline run not found");
    if (existing.status !== PipelineRunStatus.IN_PROGRESS) {
      throw new BadRequestError(`Run is already ${existing.status}`);
    }

    const finalStatus: PipelineRunStatus = input.status ?? PipelineRunStatus.COMPLETED;

    return prisma.$transaction(async (tx) => {
      const updated = await pipelineRunRepository.setStatus(
        id,
        finalStatus,
        { completedAt: new Date() },
        tx,
      );
      await activityService.log(
        {
          projectId: existing.projectId,
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          type: ActivityType.PIPELINE_RUN_COMPLETED,
          description: `Pipeline run ${existing.runCode} ${finalStatus.toLowerCase()}`,
          metadata: { runId: id, runCode: existing.runCode, finalStatus },
        },
        tx,
      );
      return toPipelineRun(updated);
    });
  },
};
