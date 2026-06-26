import type { Response as ExpressResponse } from "express";
import { getAgent } from "../modules/agent/registry/agent-factory.js";
import { agentOutputService } from "../modules/agent-output/agent-output.service.js";
import { llmIntegrationService } from "../modules/llm-integration/llm-integration.service.js";
import { getRouting, resolveSyncPath } from "../integrations/ai/agent-routing.js";
import { relaySSE } from "../integrations/ai/upstream-sse.client.js";
import {
  forwardMultipartUpstream,
  type UpstreamFile,
} from "../integrations/ai/upstream-multipart.client.js";
import { mergeLLMConfigIntoBody, buildEmbeddingIntegration } from "../integrations/ai/llm-injection.js";
import {
  agentNeedsSources,
  resolveAndMergeSourceCreds,
} from "../integrations/ai/source-injection.js";
import { logger } from "../core/logger/index.js";
import { AppError, BadRequestError } from "../core/errors/index.js";
import type { ExecutionContext, StepResult } from "./orchestrator.types.js";

/**
 * Run one agent step within a pipeline run:
 *   1. Look up agent implementation in the factory
 *   2. Execute(input, ctx) — the agent resolves its own LLM config etc.
 *   3. Persist an AgentOutput row (success or failure) and fire activity
 *
 * Always returns; never throws. Callers branch on `ok`.
 */
export const stepRunner = {
  /**
   * Stream an agent's SSE output to the given Express response, then persist
   * the final event as an AgentOutput row.
   *
   * The response is written to during the call. Callers MUST NOT also send
   * other headers/bodies after this returns.
   */
  async streamStep(args: {
    runId: string;
    agentCode: string;
    input: unknown;
    ctx: ExecutionContext;
    res: ExpressResponse;
  }): Promise<StepResult> {
    const routing = getRouting(args.agentCode);
    if (!routing) {
      throw new BadRequestError(
        `Agent '${args.agentCode}' has no upstream routing — placeholder or unconfigured`,
      );
    }
    if (!routing.streamPath) {
      throw new BadRequestError(`Agent '${args.agentCode}' has no streaming endpoint`);
    }

    // Resolve tenant LLM + evaluation LLM and inject into request body.
    const llmStart = Date.now();
    const [llm, evalLlm] = await Promise.all([
      llmIntegrationService.getDefaultConfigWithKey(args.ctx.tenantId),
      llmIntegrationService.getEvaluationConfigWithKey(args.ctx.tenantId),
    ]);
    logger.info(`[${args.agentCode}] LLM config resolved in ${Date.now() - llmStart}ms`);

    const baseBody =
      typeof args.input === "object" && args.input !== null
        ? (args.input as Record<string, unknown>)
        : { input: args.input };
    let body = llm ? mergeLLMConfigIntoBody(baseBody, llm, evalLlm) : baseBody;
    
    // Inject embedding integration config if agent uses Knowledge Base
    if (typeof body === "object" && body !== null && "kb_project_ids" in body) {
      const embeddingIntegration = await buildEmbeddingIntegration(args.ctx.tenantId);
      if (embeddingIntegration) {
        logger.info(`[${args.agentCode}] Injecting embedding integration: provider=${embeddingIntegration.embedding_provider}`);
        body = { ...body, embedding_integration: embeddingIntegration };
        logger.info(`[${args.agentCode}] Body now contains embedding_integration: ${typeof body.embedding_integration === "object" ? "✓" : "❌"}`);
        logger.debug(`[${args.agentCode}] embedding_integration value: ${JSON.stringify(embeddingIntegration)}`);
      } else {
        logger.warn(`[${args.agentCode}] KB detected but embedding integration is null (LLM config missing?)`);
      }
    } else {
      if (typeof body === "object" && body !== null) {
        logger.debug(`[${args.agentCode}] No kb_project_ids in body, skipping embedding injection`);
      }
    }
    
    logger.info(`[${args.agentCode}] Final request body keys: ${Object.keys(body as Record<string, any>).join(", ")}`);
    logger.debug(`[${args.agentCode}] Final embedding_integration in body: ${body && typeof body === "object" && "embedding_integration" in body ? JSON.stringify((body as any).embedding_integration) : "NOT PRESENT"}`);
    
    if (agentNeedsSources(args.agentCode)) {
      body = await resolveAndMergeSourceCreds(args.agentCode, args.ctx.tenantId, body);
    }

    const headers: Record<string, string> = {};
    if (args.ctx.correlationId) headers["x-correlation-id"] = args.ctx.correlationId;

    // Progress key allows the frontend to poll for intermediate progress when
    // corporate proxies buffer the SSE connection end-to-end.
    const progressKey = `${args.runId}-${args.agentCode}`;

    const outcome = await relaySSE({
      baseUrlEnv: routing.baseUrlEnv,
      path: routing.streamPath,
      body,
      res: args.res,
      label: args.agentCode,
      headers,
      progressKey,
    });

    if (outcome.kind === "complete") {
      try {
        const output = await agentOutputService.saveForRun(
          args.runId,
          {
            agentCode: args.agentCode,
            data: outcome.finalData,
            durationMs: outcome.durationMs,
          },
          args.ctx,
        );
        return { ok: true, output };
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        logger.error(`Stream succeeded but persisting output failed`, { runId: args.runId, agentCode: args.agentCode, error: errorMessage });
        return { ok: false, error: errorMessage, output: null };
      }
    }

    if (outcome.kind === "aborted") {
      // Client disconnected — don't persist a partial result.
      return { ok: false, error: outcome.errorMessage ?? "Client disconnected", output: null };
    }

    // Upstream error — persist the failure for run history.
    const output = await persistFailure(
      args.runId,
      args.agentCode,
      outcome.errorMessage ?? "Stream failed",
      args.ctx,
      outcome.durationMs,
    );
    return { ok: false, error: outcome.errorMessage ?? "Stream failed", output };
  },

  /**
   * Run an agent step using a multipart upload (file fields + text fields).
   * Mirrors `runStep` but bypasses the JSON IAgent path — multipart bodies
   * are forwarded directly to the upstream agent with LLM creds injected as
   * form fields.
   */
  async runMultipartStep(args: {
    runId: string;
    agentCode: string;
    fields: Record<string, unknown>;
    files: UpstreamFile[];
    subPath?: string | undefined;
    ctx: ExecutionContext;
  }): Promise<StepResult> {
    const routing = getRouting(args.agentCode);
    if (!routing) {
      const error = `Agent '${args.agentCode}' has no upstream routing`;
      const output = await persistFailure(args.runId, args.agentCode, error, args.ctx);
      return { ok: false, error, output };
    }

    const path = resolveSyncPath(routing, args.subPath);
    if (!path) {
      const error = `Agent '${args.agentCode}' has no path '${args.subPath}'`;
      const output = await persistFailure(args.runId, args.agentCode, error, args.ctx);
      return { ok: false, error, output };
    }

    const llm = await llmIntegrationService.getDefaultConfigWithKey(args.ctx.tenantId);
    const startedAt = Date.now();
    let mergedFields = args.fields;
    
    // Inject embedding integration config if agent uses Knowledge Base
    if ("kb_project_ids" in args.fields) {
      const embeddingIntegration = await buildEmbeddingIntegration(args.ctx.tenantId);
      if (embeddingIntegration) {
        mergedFields = { ...mergedFields, embedding_integration: embeddingIntegration };
      }
    }
    
    if (agentNeedsSources(args.agentCode)) {
      mergedFields = await resolveAndMergeSourceCreds(
        args.agentCode,
        args.ctx.tenantId,
        args.fields,
      );
    }

    try {
      const result = await forwardMultipartUpstream({
        baseUrlEnv: routing.baseUrlEnv,
        path,
        fields: mergedFields,
        files: args.files,
        llm,
        label: args.agentCode,
        headers: args.ctx.correlationId
          ? { "x-correlation-id": args.ctx.correlationId }
          : {},
      });

      const output = await agentOutputService.saveForRun(
        args.runId,
        {
          agentCode: args.agentCode,
          data: result.data,
          validated: false,
          durationMs: result.durationMs,
        },
        args.ctx,
      );
      return { ok: true, output };
    } catch (err) {
      const errorMessage = err instanceof AppError ? err.message : err instanceof Error ? err.message : String(err);
      logger.error(`Multipart step '${args.agentCode}' failed in run ${args.runId}`, {
        error: errorMessage,
      });
      const output = await persistFailure(
        args.runId,
        args.agentCode,
        errorMessage,
        args.ctx,
        Date.now() - startedAt,
      );
      return { ok: false, error: errorMessage, output };
    }
  },

  async runStep(args: {
    runId: string;
    agentCode: string;
    input: unknown;
    ctx: ExecutionContext;
  }): Promise<StepResult> {
    const agent = getAgent(args.agentCode);
    if (!agent) {
      const error = `Agent '${args.agentCode}' has no implementation registered`;
      const output = await persistFailure(args.runId, args.agentCode, error, args.ctx);
      return { ok: false, error, output };
    }

    const startedAt = Date.now();
    try {
      const result = await agent.execute(args.input, {
        tenantId: args.ctx.tenantId,
        userId: args.ctx.userId,
        correlationId: args.runId,
      });

      const output = await agentOutputService.saveForRun(
        args.runId,
        {
          agentCode: args.agentCode,
          data: result.data,
          validated: false,
          durationMs: result.durationMs ?? Date.now() - startedAt,
        },
        args.ctx,
      );
      return { ok: true, output };
    } catch (err) {
      const errorMessage = err instanceof AppError ? err.message : err instanceof Error ? err.message : String(err);
      logger.error(`Step '${args.agentCode}' failed in run ${args.runId}`, { error: errorMessage });
      const output = await persistFailure(
        args.runId,
        args.agentCode,
        errorMessage,
        args.ctx,
        Date.now() - startedAt,
      );
      return { ok: false, error: errorMessage, output };
    }
  },
};

async function persistFailure(
  runId: string,
  agentCode: string,
  errorMessage: string,
  ctx: ExecutionContext,
  durationMs?: number,
) {
  try {
    return await agentOutputService.saveForRun(
      runId,
      {
        agentCode,
        data: null,
        errorMessage,
        ...(durationMs !== undefined && { durationMs }),
      },
      ctx,
    );
  } catch (saveErr) {
    // If even persistence failed (e.g., run already completed), don't mask the original error.
    logger.error(`Failed to persist failure output for run ${runId}`, {
      saveErr: saveErr instanceof Error ? saveErr.message : String(saveErr),
    });
    return null;
  }
}
