import { prisma } from "../../database/db.js";
import { agentOutputRepository } from "./agent-output.repository.js";
import { pipelineRunRepository } from "../pipeline-run/pipeline-run.repository.js";
import { activityService } from "../activity/activity.service.js";
import { toAgentOutput } from "./agent-output.mappers.js";
import {
  NotFoundError,
  BadRequestError,
} from "../../core/errors/index.js";
import {
  ActivityType,
  PipelineRunStatus,
} from "../../generated/prisma/client.js";
import type { SaveAgentOutputInput, LatestAgentOutputsResult } from "./agent-output.types.js";

export const agentOutputService = {
  async saveForRun(
    runId: string,
    input: SaveAgentOutputInput,
    ctx: { tenantId: string; userId: string },
  ) {
    const run = await pipelineRunRepository.findByIdSummary(runId, ctx.tenantId);
    if (!run) throw new NotFoundError("Pipeline run not found");
    if (run.status !== PipelineRunStatus.IN_PROGRESS) {
      throw new BadRequestError(`Cannot save output to a ${run.status} run`);
    }

    // Resolve agent UUID from base code (strip sub-path like ":framework-scripts").
    const baseCode = input.agentCode.split(":")[0]!;
    const agent = await prisma.agent.findUnique({
      where: { code: baseCode },
      select: { id: true, code: true, name: true, isActive: true },
    });
    if (!agent || !agent.isActive) {
      throw new BadRequestError(`Unknown or inactive agent code: ${baseCode}`);
    }

    return prisma.$transaction(async (tx) => {
      const output = await agentOutputRepository.create(
        {
          tenantId: ctx.tenantId,
          projectId: run.projectId,
          pipelineRunId: run.id,
          agentId: agent.id,
          agentCode: input.agentCode, // preserve full sub-path code
          data: input.data,
          validated: input.validated ?? false,
          errorMessage: input.errorMessage,
          durationMs: input.durationMs,
        },
        tx,
      );

      await activityService.log(
        {
          projectId: run.projectId,
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          type: ActivityType.AGENT_EXECUTED,
          description: `Agent "${agent.name}" produced output for ${run.runCode}`,
          agentCode: agent.code,
          agentName: agent.name,
          metadata: {
            outputId: output.id,
            runId: run.id,
            runCode: run.runCode,
            durationMs: input.durationMs ?? null,
            validated: output.validated,
          },
        },
        tx,
      );

      return toAgentOutput(output);
    });
  },

  async validate(id: string, ctx: { tenantId: string; userId: string }) {
    const existing = await agentOutputRepository.findById(id, ctx.tenantId);
    if (!existing) throw new NotFoundError("Agent output not found");

    return prisma.$transaction(async (tx) => {
      const updated = await agentOutputRepository.markValidated(id, ctx.userId, tx);
      await activityService.log(
        {
          projectId: existing.projectId,
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          type: ActivityType.AGENT_VALIDATED,
          description: `Agent output for "${existing.agentCode}" validated`,
          agentCode: existing.agentCode,
          metadata: { outputId: id, runId: existing.pipelineRunId },
        },
        tx,
      );
      return toAgentOutput(updated);
    });
  },

  async getLatestForProject(projectId: string, tenantId: string): Promise<LatestAgentOutputsResult> {
    const rows = await agentOutputRepository.findLatestPerAgentForProject(projectId, tenantId);
    const outputs: Record<string, ReturnType<typeof toAgentOutput>> = {};
    for (const row of rows) {
      outputs[row.agentCode] = toAgentOutput(row);
    }
    return { outputs };
  },

  async getHistoryForAgent(
    projectId: string,
    agentCode: string,
    tenantId: string,
    limit: number,
  ) {
    const rows = await agentOutputRepository.findHistoryForAgent({
      projectId,
      tenantId,
      agentCode,
      take: limit,
    });
    return rows.map(toAgentOutput);
  },

  async updateData(
    id: string,
    data: unknown,
    ctx: { tenantId: string },
  ) {
    const existing = await agentOutputRepository.findById(id, ctx.tenantId);
    if (!existing) throw new NotFoundError("Agent output not found");
    const updated = await agentOutputRepository.updateData(id, data);
    return toAgentOutput(updated);
  },
};
