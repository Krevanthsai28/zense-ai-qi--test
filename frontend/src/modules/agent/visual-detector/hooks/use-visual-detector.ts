"use client";

import { useCallback, useState } from "react";
import { runVisualDetection } from "../services/visual-detector.service";
import type {
  VisualDetectorInput,
  VisualDetectorResult,
  VisualDetectorStatus,
  ProgressEvent,
} from "../types";
import type { StreamEvent } from "@/lib/agentClient";

export interface UseVisualDetectorReturn {
  status: VisualDetectorStatus;
  progress: ProgressEvent;
  result: VisualDetectorResult | null;
  error: string | null;
  run: (
    input: VisualDetectorInput,
    options?: { model?: string; temperature?: number },
  ) => Promise<void>;
  reset: () => void;
}

const INITIAL_PROGRESS: ProgressEvent = { stage: "", message: "", percent: 0 };

export function useVisualDetector(): UseVisualDetectorReturn {
  const [status, setStatus] = useState<VisualDetectorStatus>("idle");
  const [progress, setProgress] = useState<ProgressEvent>(INITIAL_PROGRESS);
  const [result, setResult] = useState<VisualDetectorResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (
      input: VisualDetectorInput,
      options?: { model?: string; temperature?: number },
    ) => {
      setError(null);
      setResult(null);
      setProgress({ stage: "queued", message: "Starting run...", percent: 0 });
      setStatus("running");

      let sseError: string | null = null;

      const handleEvent = (event: StreamEvent) => {
        if (event.name === "progress" && event.data) {
          const p = event.data as ProgressEvent;
          setProgress(p);
        }
        if (event.name === "error" && event.data) {
          const e = event.data as { code?: string; message?: string };
          sseError = e.message || e.code || "Agent returned an error";
        }
      };

      try {
        const res = await runVisualDetection(input, handleEvent, options);

        // Check if an SSE error event was received
        if (sseError) {
          setError(sseError);
          setStatus("error");
          return;
        }

        if (!res || res.status === "failed") {
          setError(res?.error ?? "Run failed — no result returned");
          setStatus("error");
        } else {
          setProgress({ stage: "completed", message: "Analysis complete", percent: 100 });
          setResult(res);
          setStatus("complete");
        }
      } catch (err: unknown) {
        setError(sseError || (err instanceof Error ? err.message : "Visual detection failed"));
        setStatus("error");
      }
    },
    [],
  );

  const reset = useCallback(() => {
    setStatus("idle");
    setProgress(INITIAL_PROGRESS);
    setResult(null);
    setError(null);
  }, []);

  return { status, progress, result, error, run, reset };
}
