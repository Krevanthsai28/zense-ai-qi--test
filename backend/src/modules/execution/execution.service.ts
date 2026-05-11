import { executionRepository } from "./execution.repository.js";
import { agentService } from "../agent/agent.service.js";
import { getAgent } from "../agent/registry/agent-factory.js";
import { NotFoundError, AppError } from "../../core/errors/index.js";
import { logger } from "../../core/logger/index.js";

export const executionService = {
  async executeAgent(tenantId: string, userId: string, agentCode: string, input: unknown, subPath?: string) {
    // 1. Validate agent exists and is enabled for tenant
    const agent = await agentService.validateAgentForTenant(tenantId, agentCode);

    // 2. Create execution record (PENDING)
    const execution = await executionRepository.create({
      tenantId,
      agentId: agent.id,
      input,
    });

    // 3. Get agent implementation from factory
    const agentImpl = getAgent(agentCode);
    if (!agentImpl) {
      await executionRepository.updateStatus(execution.id, "FAILED", {
        error: `No implementation found for agent '${agentCode}'`,
      });
      throw new AppError(`Agent '${agentCode}' implementation not available`, 501);
    }

    // 4. Execute (mark IN_PROGRESS)
    await executionRepository.updateStatus(execution.id, "IN_PROGRESS", {
      startedAt: new Date(),
    });

    try {
      const result = await agentImpl.execute(input, {
        tenantId,
        userId,
        correlationId: execution.id,
        subPath,
      });

      // 5. Save result and mark COMPLETED
      await executionRepository.updateStatus(execution.id, "COMPLETED", {
        output: result.data,
        endedAt: new Date(),
      });

      return {
        executionId: execution.id,
        data: result.data,
        durationMs: result.durationMs ?? null,
      };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "Unknown error";
      logger.error(`Agent execution failed: ${agentCode}`, { executionId: execution.id, error: errorMessage });

      await executionRepository.updateStatus(execution.id, "FAILED", {
        error: errorMessage,
        endedAt: new Date(),
      });

      throw new AppError(`Agent execution failed: ${errorMessage}`, 500);
    }
  },

  async getExecution(executionId: string, tenantId: string) {
    const execution = await executionRepository.findById(executionId);

    if (!execution || execution.tenantId !== tenantId) {
      throw new NotFoundError("Execution not found");
    }

    return {
      id: execution.id,
      status: execution.status,
      input: execution.input,
      output: execution.output,
      error: execution.error,
      agent: {
        id: execution.agent.id,
        code: execution.agent.code,
        name: execution.agent.name,
      },
      startedAt: execution.startedAt,
      endedAt: execution.endedAt,
      createdAt: execution.createdAt,
    };
  },
};
