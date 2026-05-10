import { prisma } from "../../database/db.js";
import { pipelineRepository } from "./pipeline.repository.js";
import { projectRepository } from "../project/project.repository.js";
import { activityService } from "../activity/activity.service.js";
import { toPipeline } from "../project/project.mappers.js";
import { NotFoundError, BadRequestError } from "../../core/errors/index.js";
import { ActivityType } from "../../generated/prisma/client.js";
import type { Prisma } from "../../generated/prisma/client.js";
import type {
  CreatePipelineInput,
  UpdatePipelineInput,
  PipelineAgentInput,
} from "./pipeline.types.js";

/**
 * Resolve agent codes to DB IDs. Sub-path codes like
 * `auto-playpilot:framework-scripts` are mapped to the base agent
 * `auto-playpilot` for DB lookup, then the result map is keyed by the
 * *original* code so callers can use it directly.
 */
async function resolveAgentCodes(codes: string[], tx: Prisma.TransactionClient) {
  const unique = Array.from(new Set(codes));
  // Map original → base code (strip `:subPath` suffix)
  const baseCodeOf = (c: string) => c.split(":")[0]!;
  const baseCodes = Array.from(new Set(unique.map(baseCodeOf)));

  const agents = await tx.agent.findMany({
    where: { code: { in: baseCodes }, isActive: true },
    select: { id: true, code: true },
  });
  if (agents.length !== baseCodes.length) {
    const found = new Set(agents.map((a) => a.code));
    const missing = baseCodes.filter((c) => !found.has(c));
    throw new BadRequestError(`Unknown agent code(s): ${missing.join(", ")}`);
  }
  const baseToId = new Map(agents.map((a) => [a.code, a.id]));
  // Return a map keyed by the original code (including sub-path)
  const byCode = new Map(unique.map((c) => [c, baseToId.get(baseCodeOf(c))!]));
  return byCode;
}

async function replaceAgents(
  pipelineId: string,
  agents: PipelineAgentInput[],
  tx: Prisma.TransactionClient,
) {
  await pipelineRepository.deleteAgents(pipelineId, tx);
  if (agents.length === 0) return;

  const byCode = await resolveAgentCodes(agents.map((a) => a.agentCode), tx);
  await pipelineRepository.insertAgents(
    agents.map((a) => ({
      pipelineId,
      agentId: byCode.get(a.agentCode)!,
      agentCode: a.agentCode, // preserve original code including sub-path
      position: a.position,
      configured: a.configured ?? false,
      config: (a.config as Prisma.InputJsonValue | undefined) ?? null,
    })),
    tx,
  );
}

export const pipelineService = {
  async getById(id: string, tenantId: string) {
    const row = await pipelineRepository.findById(id, tenantId);
    if (!row) throw new NotFoundError("Pipeline not found");
    return toPipeline(row);
  },

  async create(
    projectId: string,
    input: CreatePipelineInput,
    ctx: { tenantId: string; userId: string },
  ) {
    const project = await projectRepository.findByIdSummary(projectId, ctx.tenantId);
    if (!project) throw new NotFoundError("Project not found");

    return prisma.$transaction(async (tx) => {
      const pipeline = await pipelineRepository.create(
        {
          projectId,
          tenantId: ctx.tenantId,
          name: input.name,
          description: input.description,
          status: input.status,
          humanInLoop: input.humanInLoop,
        },
        tx,
      );

      if (input.agents && input.agents.length > 0) {
        await replaceAgents(pipeline.id, input.agents, tx);
      }

      await activityService.log(
        {
          projectId,
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          type: ActivityType.PIPELINE_CREATED,
          description: `Pipeline "${pipeline.name}" created`,
          pipelineId: pipeline.id,
          pipelineName: pipeline.name,
        },
        tx,
      );

      const fresh = await pipelineRepository.findWithDetail(pipeline.id, tx);
      return toPipeline(fresh!);
    });
  },

  async update(
    id: string,
    patch: UpdatePipelineInput,
    ctx: { tenantId: string; userId: string },
  ) {
    const existing = await pipelineRepository.findByIdSummary(id, ctx.tenantId);
    if (!existing) throw new NotFoundError("Pipeline not found");

    return prisma.$transaction(async (tx) => {
      const updated = await pipelineRepository.update(id, ctx.tenantId, patch, tx);

      if (patch.agents !== undefined) {
        await replaceAgents(id, patch.agents, tx);
      }

      await activityService.log(
        {
          projectId: existing.projectId,
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          type: ActivityType.PIPELINE_UPDATED,
          description: `Pipeline "${updated.name}" updated`,
          pipelineId: updated.id,
          pipelineName: updated.name,
          metadata: { changes: patch },
        },
        tx,
      );

      const fresh = await pipelineRepository.findWithDetail(id, tx);
      return toPipeline(fresh!);
    });
  },

  async delete(id: string, tenantId: string) {
    const existing = await pipelineRepository.findByIdSummary(id, tenantId);
    if (!existing) throw new NotFoundError("Pipeline not found");
    await pipelineRepository.delete(id, tenantId);
  },
};
