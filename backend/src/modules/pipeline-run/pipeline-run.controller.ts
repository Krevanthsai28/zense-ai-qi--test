import type { Request, Response, NextFunction } from "express";
import { pipelineRunService } from "./pipeline-run.service.js";
import { parsePagination } from "../../shared/pagination/pagination.js";
import { requireParam } from "../../shared/utils/params.util.js";
import { pipelineExecutor } from "../../orchestrator/pipeline-executor.js";
import { stepRunner } from "../../orchestrator/step-runner.js";
import { BadRequestError } from "../../core/errors/index.js";
import type {
  CreatePipelineRunInput,
  CompletePipelineRunInput,
} from "./pipeline-run.types.js";

export const pipelineRunController = {
  async listForProject(req: Request, res: Response, next: NextFunction) {
    try {
      const projectId = requireParam(req.params["projectId"], "projectId");
      const result = await pipelineRunService.listForProject(
        projectId,
        req.user!.tenantId,
        parsePagination(req.query),
      );
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  },

  async getCurrent(req: Request, res: Response, next: NextFunction) {
    try {
      const projectId = requireParam(req.params["projectId"], "projectId");
      const data = await pipelineRunService.getCurrent(projectId, req.user!.tenantId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async createForProject(req: Request, res: Response, next: NextFunction) {
    try {
      const projectId = requireParam(req.params["projectId"], "projectId");
      const input = req.body as CreatePipelineRunInput;
      const data = await pipelineRunService.createForProject(projectId, input, {
        tenantId: req.user!.tenantId,
        userId: req.user!.userId,
      });
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = requireParam(req.params["id"], "id");
      const data = await pipelineRunService.getById(id, req.user!.tenantId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  async complete(req: Request, res: Response, next: NextFunction) {
    try {
      const id = requireParam(req.params["id"], "id");
      const data = await pipelineRunService.complete(id, req.body as CompletePipelineRunInput, {
        tenantId: req.user!.tenantId,
        userId: req.user!.userId,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  /** Execute the entire pipeline associated with the run, sequentially. */
  async executePipeline(req: Request, res: Response, next: NextFunction) {
    try {
      const id = requireParam(req.params["id"], "id");
      const seedInput = (req.body as { seedInput?: unknown })?.seedInput ?? {};
      const data = await pipelineExecutor.executeRun({
        runId: id,
        seedInput,
        ctx: {
          tenantId: req.user!.tenantId,
          userId: req.user!.userId,
        },
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  /** Execute a single agent in the context of a run. Does not change run status. */
  async executeAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const runId = requireParam(req.params["runId"], "runId");
      const agentCode = requireParam(req.params["agentCode"], "agentCode");
      const body = req.body as { input?: unknown };
      if (body.input === undefined) {
        throw new BadRequestError("input is required");
      }
      const subPath = typeof req.query["subPath"] === "string" ? req.query["subPath"] : undefined;
      const result = await stepRunner.runStep({
        runId,
        agentCode,
        input: body.input,
        ctx: {
          tenantId: req.user!.tenantId,
          userId: req.user!.userId,
          correlationId: runId,
          ...(subPath !== undefined && { subPath }),
        },
      });
      const status = result.ok ? 200 : 502;
      res.status(status).json({
        success: result.ok,
        data: result.ok ? result.output : { error: result.error, output: result.output },
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Execute a single agent with a multipart payload (file uploads + form fields).
   * Multer parses the request; the backend forwards to upstream with LLM
   * credentials injected as form fields. Persists an AgentOutput on success.
   */
  async executeAgentMultipart(req: Request, res: Response, next: NextFunction) {
    try {
      const runId = requireParam(req.params["runId"], "runId");
      const agentCode = requireParam(req.params["agentCode"], "agentCode");
      const subPath = typeof req.query["subPath"] === "string" ? req.query["subPath"] : undefined;

      // multer attaches text fields to req.body and files to req.files.
      const fields = (req.body as Record<string, unknown>) ?? {};
      const files = ((req.files as Express.Multer.File[] | undefined) ?? []).map((f) => ({
        fieldname: f.fieldname,
        originalname: f.originalname,
        mimetype: f.mimetype,
        buffer: f.buffer,
      }));

      const result = await stepRunner.runMultipartStep({
        runId,
        agentCode,
        fields,
        files,
        ...(subPath !== undefined && { subPath }),
        ctx: {
          tenantId: req.user!.tenantId,
          userId: req.user!.userId,
          correlationId: runId,
        },
      });
      const status = result.ok ? 200 : 502;
      res.status(status).json({
        success: result.ok,
        data: result.ok ? result.output : { error: result.error, output: result.output },
      });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Stream a single agent's SSE output to the client.
   * Once the response starts streaming, errors are emitted as SSE error events.
   * The final upstream event is persisted as an AgentOutput.
   */
  async streamAgent(req: Request, res: Response, next: NextFunction) {
    const runId = req.params["runId"];
    const agentCode = req.params["agentCode"];
    try {
      if (typeof runId !== "string" || !runId) throw new BadRequestError("runId is required");
      if (typeof agentCode !== "string" || !agentCode)
        throw new BadRequestError("agentCode is required");
      const body = req.body as { input?: unknown };
      if (body.input === undefined) throw new BadRequestError("input is required");

      await stepRunner.streamStep({
        runId,
        agentCode,
        input: body.input,
        ctx: { tenantId: req.user!.tenantId, userId: req.user!.userId, correlationId: runId },
        res,
      });
      // Response was already ended inside the relay — nothing more to do.
    } catch (err) {
      if (!res.headersSent) {
        next(err);
      } else {
        try {
          res.end();
        } catch {
          // ignore — connection likely already closed
        }
      }
    }
  },
};
