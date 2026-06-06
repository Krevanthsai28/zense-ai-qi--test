import { Router } from "express";
import multer from "multer";
import { agentController } from "./agent.controller.js";
import { executionController } from "../execution/execution.controller.js";
import { resolveBaseUrl } from "../../integrations/ai/upstream-http.client.js";
import { getRouting } from "../../integrations/ai/agent-routing.js";
import { getStreamProgress } from "../../integrations/ai/upstream-sse.client.js";
import { logger } from "../../core/logger/index.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

const router = Router();

// GET /agents — list enabled agents for tenant
router.get("/", agentController.getEnabledAgents);

// POST /agents/:agentCode/execute — one-off JSON execution
router.post("/:agentCode/execute", executionController.executeAgent);

// POST /agents/:agentCode/stream — one-off SSE stream (no pipeline-run persistence)
router.post("/:agentCode/stream", executionController.streamAgent);

// POST /agents/:agentCode/execute-multipart — one-off multipart (no pipeline-run persistence)
router.post("/:agentCode/execute-multipart", upload.any(), executionController.executeAgentMultipart);

// GET /agents/:agentCode/progress/:progressKey — read in-memory progress for an active stream.
// Used by the frontend as a fallback when corporate proxies buffer the SSE connection.
router.get("/:agentCode/progress/:progressKey", (req, res) => {
  const entry = getStreamProgress(req.params.progressKey!);
  if (!entry) {
    res.status(204).end();
    return;
  }
  res.json({ stage: entry.stage, percent: entry.percent, updatedAt: entry.updatedAt });
});

// POST /agents/:agentCode/cancel — proxy cancel request to upstream agent
router.post("/:agentCode/cancel", async (req, res) => {
  try {
    const agentCode = req.params.agentCode!;
    const routing = getRouting(agentCode);
    if (!routing?.cancelPath) {
      res.status(404).json({ message: `No cancel endpoint for agent '${agentCode}'` });
      return;
    }
    const baseUrl = resolveBaseUrl(routing.baseUrlEnv);
    const taskId = (req.query["task_id"] as string) ?? (req.body as Record<string, unknown>)?.task_id ?? "";
    const qs = taskId ? `?task_id=${encodeURIComponent(taskId)}` : "";
    const url = `${baseUrl}${routing.cancelPath}${qs}`;
    const upstream = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    const text = await upstream.text();
    let data: unknown = null;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    res.status(upstream.status).json(data);
  } catch (err) {
    logger.warn("[agent-cancel] proxy failed", { error: err instanceof Error ? err.message : String(err) });
    res.status(502).json({ message: "Cancel proxy failed" });
  }
});

// GET /agents/:agentCode/health — proxy health check to upstream agent
router.get("/:agentCode/health", async (req, res) => {
  try {
    const agentCode = req.params.agentCode!;
    const routing = getRouting(agentCode);
    if (!routing) {
      res.status(404).json({ message: `Unknown agent '${agentCode}'` });
      return;
    }
    const baseUrl = resolveBaseUrl(routing.baseUrlEnv);
    const upstream = await fetch(`${baseUrl}/health`, {
      signal: AbortSignal.timeout(5_000),
    });
    const text = await upstream.text();
    let data: unknown = null;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    res.status(upstream.status).json(data);
  } catch (err) {
    res.status(502).json({ status: "error", message: "Agent unreachable" });
  }
});

// POST /agents/:agentCode/excel/analyze — proxy JSON request to agent sub-path (no SSE)
router.post("/:agentCode/excel/analyze", async (req, res) => {
  try {
    const agentCode = req.params.agentCode!;
    const routing = getRouting(agentCode);
    if (!routing) {
      res.status(404).json({ message: `Unknown agent '${agentCode}'` });
      return;
    }
    const baseUrl = resolveBaseUrl(routing.baseUrlEnv);
    const upstream = await fetch(`${baseUrl}/excel/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await upstream.text();
    let data: unknown = null;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    res.status(upstream.status).json(data);
  } catch (err) {
    logger.warn("[agent-excel-analyze] proxy failed", { error: err instanceof Error ? err.message : String(err) });
    res.status(502).json({ group_col: null, title_col: null, ac_col: null, reasoning: "proxy error" });
  }
});

// GET /agents/visual-detector/artifacts/:runId/* — proxy binary artifacts (images, HTML reports)
// This allows the frontend to load Visual Detector assets without calling the agent directly.
router.get("/visual-detector/artifacts/:runId/*path", async (req, res) => {
  try {
    const baseUrl = resolveBaseUrl("VISUAL_DETECTOR_URL");
    const artifactPath = req.params.path ?? "";
    const upstreamUrl = `${baseUrl}/api/artifacts/${req.params.runId}/${artifactPath}`;
    const upstream = await fetch(upstreamUrl, { signal: AbortSignal.timeout(30_000) });
    if (!upstream.ok) {
      res.status(upstream.status).json({ message: "Artifact not found" });
      return;
    }
    const contentType = upstream.headers.get("content-type");
    if (contentType) res.setHeader("content-type", contentType);
    const contentLength = upstream.headers.get("content-length");
    if (contentLength) res.setHeader("content-length", contentLength);
    // Pipe the response body (binary-safe for images)
    const body = upstream.body;
    if (body) {
      const reader = (body as ReadableStream<Uint8Array>).getReader();
      const pump = async () => {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(Buffer.from(value));
        }
        res.end();
      };
      await pump();
    } else {
      res.end();
    }
  } catch (err) {
    res.status(502).json({ message: "Failed to proxy artifact" });
  }
});

export const agentRoutes = router;
