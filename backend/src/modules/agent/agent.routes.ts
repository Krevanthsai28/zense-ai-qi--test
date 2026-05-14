import { Router } from "express";
import multer from "multer";
import { agentController } from "./agent.controller.js";
import { executionController } from "../execution/execution.controller.js";
import { resolveBaseUrl } from "../../integrations/ai/upstream-http.client.js";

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
