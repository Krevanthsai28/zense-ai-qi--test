import { pipelineRunRepository } from "../modules/pipeline-run/pipeline-run.repository.js";
import { pipelineRunService } from "../modules/pipeline-run/pipeline-run.service.js";
import { pipelineRepository } from "../modules/pipeline/pipeline.repository.js";
import { stepRunner } from "./step-runner.js";
import { NotFoundError, BadRequestError } from "../core/errors/index.js";
import { PipelineRunStatus } from "../generated/prisma/client.js";
import { logger } from "../core/logger/index.js";
import type { ExecutionContext, PipelineExecutionResult } from "./orchestrator.types.js";

/**
 * Sequential pipeline executor. Walks the pipeline's agents in `position` order.
 *
 * Input contract: each step receives `{ ...seedInput, priorOutputs }` where
 * `priorOutputs` is `Record<agentCode, data>` accumulated from earlier steps.
 * Each agent picks what it needs from this envelope.
 *
 * Halts on first failure and marks the run FAILED. Successful completion marks
 * the run COMPLETED.
 */
export const pipelineExecutor = {
  async executeRun(args: {
    runId: string;
    seedInput: unknown;
    ctx: ExecutionContext;
  }): Promise<PipelineExecutionResult> {
    const run = await pipelineRunRepository.findByIdSummary(args.runId, args.ctx.tenantId);
    if (!run) throw new NotFoundError("Pipeline run not found");
    if (run.status !== PipelineRunStatus.IN_PROGRESS) {
      throw new BadRequestError(`Run is ${run.status}, cannot execute`);
    }
    if (!run.pipelineId) {
      throw new BadRequestError("Run has no associated pipeline — cannot orchestrate");
    }

    const pipeline = await pipelineRepository.findById(run.pipelineId, args.ctx.tenantId);
    if (!pipeline) throw new NotFoundError("Pipeline not found");

    const ordered = [...pipeline.agents].sort((a, b) => a.position - b.position);
    const totalSteps = ordered.length;

    if (totalSteps === 0) {
      await pipelineRunService.complete(args.runId, { status: "COMPLETED" }, args.ctx);
      return {
        runId: args.runId,
        finalStatus: PipelineRunStatus.COMPLETED,
        completedSteps: 0,
        totalSteps: 0,
        failedAgentCode: null,
      };
    }

    const seedObject =
      typeof args.seedInput === "object" && args.seedInput !== null
        ? (args.seedInput as Record<string, unknown>)
        : { input: args.seedInput };

    const priorOutputs: Record<string, unknown> = {};
    let completedSteps = 0;

    for (const pa of ordered) {
      const agentCode = pa.agent.code;
      logger.info(`Pipeline ${run.runCode}: starting step ${pa.position} (${agentCode})`);

      const stepInput = { ...seedObject, priorOutputs: { ...priorOutputs } };
      const result = await stepRunner.runStep({
        runId: args.runId,
        agentCode,
        input: stepInput,
        ctx: args.ctx,
      });

      if (!result.ok) {
        await pipelineRunService.complete(args.runId, { status: "FAILED" }, args.ctx);
        return {
          runId: args.runId,
          finalStatus: PipelineRunStatus.FAILED,
          completedSteps,
          totalSteps,
          failedAgentCode: agentCode,
        };
      }

      priorOutputs[agentCode] = result.output.data;
      completedSteps += 1;
    }

    await pipelineRunService.complete(args.runId, { status: "COMPLETED" }, args.ctx);
    return {
      runId: args.runId,
      finalStatus: PipelineRunStatus.COMPLETED,
      completedSteps,
      totalSteps,
      failedAgentCode: null,
    };
  },
};
