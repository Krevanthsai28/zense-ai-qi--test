import { Router } from "express";
import multer from "multer";
import { agentController } from "./agent.controller.js";
import { executionController } from "../execution/execution.controller.js";
import { resolveBaseUrl } from "../../integrations/ai/upstream-http.client.js";
import { assertAllowedUpstreamUrl } from "../../integrations/ai/ssrf-guard.js";
import { getRouting } from "../../integrations/ai/agent-routing.js";
import { getStreamProgress } from "../../integrations/ai/upstream-sse.client.js";
import { llmIntegrationService } from "../llm-integration/llm-integration.service.js";
import { logger } from "../../core/logger/index.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 10 },
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    assertAllowedUpstreamUrl(url);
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
    const healthUrl = `${baseUrl}/health`;
    assertAllowedUpstreamUrl(healthUrl);
    const upstream = await fetch(healthUrl, {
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
    const excelUrl = `${baseUrl}/excel/analyze`;
    assertAllowedUpstreamUrl(excelUrl);
    const upstream = await fetch(excelUrl, {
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

// POST /agents/pdf-validator/compare — multipart proxy forwarding two PDFs to the backend agent
router.post(
  "/pdf-validator/compare",
  upload.fields([{ name: "baseline", maxCount: 1 }, { name: "candidate", maxCount: 1 }]),
  async (req, res) => {
    try {
      const baseUrl = resolveBaseUrl("PDF_VALIDATOR_URL");
      const files = req.files as Record<string, Express.Multer.File[]>;
      const baselineFile  = files["baseline"]?.[0];
      const candidateFile = files["candidate"]?.[0];

      if (!baselineFile || !candidateFile) {
        res.status(400).json({ message: "Both baseline and candidate PDFs are required" });
        return;
      }

      // Resolve tenant LLM credentials (key lives server-side, never in the browser)
      const { tenantId } = req.user!;
      const llm = await llmIntegrationService.getDefaultConfigWithKey(tenantId).catch(() => null);

      // Rebuild multipart form to forward to the Python agent
      const { Blob } = await import("node:buffer") as unknown as { Blob: typeof globalThis.Blob };
      const form = new globalThis.FormData();
      form.append("baseline",  new Blob([new Uint8Array(baselineFile.buffer)],  { type: "application/pdf" }), baselineFile.originalname);
      form.append("candidate", new Blob([new Uint8Array(candidateFile.buffer)], { type: "application/pdf" }), candidateFile.originalname);

      // Forward all text fields (match_level, active_presets, llm_model hint from frontend)
      for (const [key, val] of Object.entries(req.body)) {
        if (typeof val === "string") form.append(key, val);
      }

      // Inject resolved LLM credentials — these override any provider/model hint
      // from the frontend since only the backend holds the decrypted API key.
      if (llm) {
        form.set("llm_provider", llm.providerCode);
        form.set("llm_model",    llm.model);
        form.set("llm_api_key",  llm.apiKey);
        if (llm.endpoint) form.set("llm_endpoint", llm.endpoint);
      }

      // Stream SSE response back to the client
      res.setHeader("Content-Type",  "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("X-Accel-Buffering", "no");

      const compareUrl = `${baseUrl}/compare/stream`;
      assertAllowedUpstreamUrl(compareUrl);
      const upstream = await fetch(compareUrl, {
        method: "POST",
        body: form as unknown as BodyInit,
        signal: AbortSignal.timeout(5 * 60_000),
      });

      if (!upstream.ok) {
        const errText = await upstream.text().catch(() => "");
        res.write(`event: error\ndata: ${JSON.stringify({ message: errText || "Upstream error" })}\n\n`);
        res.end();
        return;
      }

      const body = upstream.body;
      if (!body) { res.end(); return; }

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
    } catch (err) {
      logger.warn("[pdf-validator/compare] proxy failed", { error: err instanceof Error ? err.message : String(err) });
      res.write(`event: error\ndata: ${JSON.stringify({ message: "Proxy error" })}\n\n`);
      res.end();
    }
  },
);

// GET /agents/visual-detector/artifacts/:runId/* — proxy binary artifacts (images, HTML reports)
// This allows the frontend to load Visual Detector assets without calling the agent directly.
router.get("/visual-detector/artifacts/:runId/*path", async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.runId ?? "")) {
      res.status(400).json({ message: "Invalid run ID" });
      return;
    }
    const baseUrl = resolveBaseUrl("VISUAL_DETECTOR_URL");
    const rawPath = req.params.path;
    const artifactPath = Array.isArray(rawPath) ? rawPath.join("/") : (rawPath ?? "");
    if (artifactPath.includes("..")) {
      res.status(400).json({ message: "Invalid path" });
      return;
    }
    const upstreamUrl = `${baseUrl}/api/artifacts/${req.params.runId}/${artifactPath}`;
    assertAllowedUpstreamUrl(upstreamUrl);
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
