import type { Request, Response, NextFunction } from "express";
import { executionService } from "./execution.service.js";
import { BadRequestError } from "../../core/errors/index.js";
import { getRouting, resolveSyncPath, resolveStreamPath } from "../../integrations/ai/agent-routing.js";
import { relaySSE } from "../../integrations/ai/upstream-sse.client.js";
import { forwardMultipartUpstream } from "../../integrations/ai/upstream-multipart.client.js";
import { llmIntegrationService } from "../llm-integration/llm-integration.service.js";
import { mergeLLMConfigIntoBody, buildEmbeddingIntegration } from "../../integrations/ai/llm-injection.js";
import {
  agentNeedsSources,
  resolveAndMergeSourceCreds,
} from "../../integrations/ai/source-injection.js";

export const executionController = {
  async executeAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const { tenantId, userId } = req.user!;
      const agentCode = req.params["agentCode"] as string;
      const { input } = req.body as { input?: unknown };
      const subPath = typeof req.query["subPath"] === "string" ? req.query["subPath"] : undefined;
      const oneOffProgressKey = req.header("x-progress-key")?.trim() || undefined;

      if (!agentCode) {
        throw new BadRequestError("agentCode is required");
      }
      if (!input) {
        throw new BadRequestError("input is required");
      }

      const result = await executionService.executeAgent(tenantId, userId, agentCode, input, subPath);
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },

  /**
   * One-off SSE stream — relays upstream SSE to the client without persisting
   * to a pipeline run. Used when agents are executed individually (not in a
   * pipeline context).
   */
  async streamAgent(req: Request, res: Response, next: NextFunction) {
    const agentCode = req.params["agentCode"] as string;
    try {
      if (!agentCode) throw new BadRequestError("agentCode is required");
      const body = req.body as { input?: unknown };
      if (body.input === undefined) throw new BadRequestError("input is required");
      const subPath = typeof req.query["subPath"] === "string" ? req.query["subPath"] : undefined;
      const oneOffProgressKey = req.header("x-progress-key")?.trim() || undefined;

      const routing = getRouting(agentCode);
      if (!routing) {
        throw new BadRequestError(`Agent '${agentCode}' has no upstream routing`);
      }
      const streamPath = resolveStreamPath(routing, subPath);
      if (!streamPath) {
        throw new BadRequestError(
          subPath
            ? `Agent '${agentCode}' has no stream path '${subPath}'`
            : `Agent '${agentCode}' has no streaming endpoint`,
        );
      }

      const { tenantId } = req.user!;
      const [llm, evalLlm] = await Promise.all([
        llmIntegrationService.getDefaultConfigWithKey(tenantId),
        llmIntegrationService.getEvaluationConfigWithKey(tenantId),
      ]);
      const baseBody =
        typeof body.input === "object" && body.input !== null
          ? (body.input as Record<string, unknown>)
          : { input: body.input };
      let merged = llm ? mergeLLMConfigIntoBody(baseBody, llm, evalLlm) : baseBody;
      if ("kb_project_ids" in merged) {
        const embeddingIntegration = await buildEmbeddingIntegration(tenantId);
        if (embeddingIntegration) {
          merged = { ...merged, embedding_integration: embeddingIntegration };
        }
      }
      if (agentNeedsSources(agentCode)) {
        merged = await resolveAndMergeSourceCreds(agentCode, tenantId, merged);
      }

      await relaySSE({
        baseUrlEnv: routing.baseUrlEnv,
        path: streamPath,
        body: merged,
        res,
        label: subPath ? `${agentCode}:${subPath}` : agentCode,
        ...(oneOffProgressKey ? { progressKey: oneOffProgressKey } : {}),
      });
    } catch (err) {
      if (!res.headersSent) {
        next(err);
      } else {
        try { res.end(); } catch { /* connection likely closed */ }
      }
    }
  },

  /**
   * One-off multipart execute — forwards files + fields to upstream with LLM
   * credentials injected, without persisting to a pipeline run.
   */
  async executeAgentMultipart(req: Request, res: Response, next: NextFunction) {
    try {
      const agentCode = req.params["agentCode"] as string;
      if (!agentCode) throw new BadRequestError("agentCode is required");
      const subPath = typeof req.query["subPath"] === "string" ? req.query["subPath"] : undefined;

      const routing = getRouting(agentCode);
      if (!routing) {
        throw new BadRequestError(`Agent '${agentCode}' has no upstream routing`);
      }
      const path = resolveSyncPath(routing, subPath);
      if (!path) {
        throw new BadRequestError(`Agent '${agentCode}' has no path '${subPath}'`);
      }

      const { tenantId } = req.user!;
      const llm = await llmIntegrationService.getDefaultConfigWithKey(tenantId);
      let fields = (req.body as Record<string, unknown>) ?? {};
      if (agentNeedsSources(agentCode)) {
        fields = await resolveAndMergeSourceCreds(agentCode, tenantId, fields);
      }
      const files = ((req.files as Express.Multer.File[] | undefined) ?? []).map((f) => ({
        fieldname: f.fieldname,
        originalname: f.originalname,
        mimetype: f.mimetype,
        buffer: f.buffer,
      }));

      const result = await forwardMultipartUpstream({
        baseUrlEnv: routing.baseUrlEnv,
        path,
        fields,
        files,
        llm,
        label: agentCode,
      });

      res.json({ success: true, data: { data: result.data, durationMs: result.durationMs } });
    } catch (err) {
      next(err);
    }
  },

  async getExecution(req: Request, res: Response, next: NextFunction) {
    try {
      const { tenantId } = req.user!;
      const executionId = req.params["executionId"] as string;

      if (!executionId) {
        throw new BadRequestError("executionId is required");
      }

      const result = await executionService.getExecution(executionId, tenantId);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
};
