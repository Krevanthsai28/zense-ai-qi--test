import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import { probeAll, installTool, checkSystemPrerequisites } from "./tool-probe.service.js";
import type { SecurityToolId } from "./tool-probe.service.js";

const ALLOWED_TOOL_IDS = new Set<SecurityToolId>(["owasp-zap", "burp-suite", "nuclei"]);

const router = Router();

/**
 * GET /api/tools/probe
 *
 * Returns detection status for OWASP ZAP, Burp Suite, and Nuclei.
 * Reflects the environment of the backend server (local or deployed).
 */
router.get("/probe", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await probeAll();
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/tools/prerequisites
 *
 * Checks that all system prerequisites meet minimum version requirements:
 *   Podman Desktop, Python 3.10+, Node.js 18+, Tesseract OCR.
 *
 * Safe for both local and deployed environments — read-only checks only.
 */
router.get("/prerequisites", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await checkSystemPrerequisites();
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/tools/install/:toolId
 *
 * Launches the allowlisted install/start command for the given tool.
 * Streams progress as Server-Sent Events (SSE).
 *
 * Only permitted when NODE_ENV !== "production".
 *
 * SSE messages:
 *   data: {"line":"<output line>"}
 *   data: {"done":true,"success":<bool>,"exitCode":<n>}
 */
router.post(
  "/install/:toolId",
  (req: Request, res: Response, next: NextFunction) => {
    const toolId = req.params["toolId"] as SecurityToolId;

    if (!ALLOWED_TOOL_IDS.has(toolId)) {
      res.status(400).json({ success: false, message: "Unknown tool ID" });
      return;
    }

    if (process.env["NODE_ENV"] === "production") {
      res.status(403).json({ success: false, error: "Auto-install not permitted in production" });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    const send = (payload: unknown) => {
      try { res.write(`data: ${JSON.stringify(payload)}\n\n`); } catch { /* client gone */ }
    };

    let finished = false;
    const emitter = installTool(toolId);

    emitter.on("data", (line: string) => send({ line }));

    emitter.on("exit", ({ code, success, error }: { code: number; success: boolean; error?: string }) => {
      if (!finished) {
        finished = true;
        send({ done: true, success, exitCode: code, error });
        res.end();
      }
    });

    req.on("close", () => { finished = true; });
  },
);

export const toolProbeRoutes = router;
