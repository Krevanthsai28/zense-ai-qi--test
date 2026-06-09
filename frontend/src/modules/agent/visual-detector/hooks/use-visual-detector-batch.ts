"use client";

import { useCallback, useRef, useState } from "react";
import { runVisualDetectionBatch } from "../services/visual-detector.service";
import type {
  VisualDetectorInput,
  VisualDetectorResult,
  ProgressEvent,
} from "../types";
import type { StreamEvent } from "@/lib/agentClient";

export type BatchRunStatus = "queued" | "running" | "complete" | "error" | "cancelled";

export interface BatchRunState {
  /** Original index in the submitted payload array — used for stable display order */
  index: number;
  /** Form input used for this run, so the UI can show label/URL even before SSE assigns a run_id */
  input: VisualDetectorInput;
  /** Server-assigned run id, populated after the `started` SSE event */
  runId: string | null;
  status: BatchRunStatus;
  progress: ProgressEvent;
  result: VisualDetectorResult | null;
  error: string | null;
}

export type BatchStatus = "idle" | "running" | "complete" | "error" | "cancelled";

export interface UseVisualDetectorBatchReturn {
  /** Overall batch status: "running" until every run terminates, then "complete" */
  status: BatchStatus;
  /** Ordered list of per-run states, indexed by submission order */
  runs: BatchRunState[];
  /** Batch-level error (e.g. validation failure before runs started) */
  error: string | null;
  /** Kick off a batch. Resets state and opens an SSE stream. */
  run: (
    inputs: VisualDetectorInput[],
    options?: { model?: string; temperature?: number; maxParallel?: number },
  ) => Promise<void>;
  /** Abort the in-flight batch SSE. Already-started agent subprocesses continue
   *  but their results are discarded; ephemeral artifacts get reaped by the sweeper. */
  cancel: () => void;
  reset: () => void;
}

const INITIAL_PROGRESS: ProgressEvent = { stage: "queued", message: "Waiting…", percent: 0 };

function emptyRunState(index: number, input: VisualDetectorInput): BatchRunState {
  return {
    index,
    input,
    runId: null,
    status: "queued",
    progress: INITIAL_PROGRESS,
    result: null,
    error: null,
  };
}

export function useVisualDetectorBatch(): UseVisualDetectorBatchReturn {
  const [status, setStatus] = useState<BatchStatus>("idle");
  const [runs, setRuns] = useState<BatchRunState[]>([]);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const cancelledRef = useRef(false);

  const run = useCallback(
    async (
      inputs: VisualDetectorInput[],
      options?: { model?: string; temperature?: number; maxParallel?: number },
    ) => {
      if (inputs.length === 0) return;

      // Tear down any previous in-flight batch before starting a new one
      abortRef.current?.abort();
      cancelledRef.current = false;
      const controller = new AbortController();
      abortRef.current = controller;

      // Seed per-input run state in submission order. run_id is populated when
      // the agent's `started` event arrives. We bind run_id to input order via
      // the order of items in `started.run_ids`.
      const initial = inputs.map((input, idx) => emptyRunState(idx, input));
      setRuns(initial);
      setStatus("running");
      setError(null);

      let runIdToIndex = new Map<string, number>();

      const updateByRunId = (
        runId: string,
        mutate: (s: BatchRunState) => BatchRunState,
      ) => {
        setRuns((prev) => {
          const idx = runIdToIndex.get(runId);
          if (idx === undefined) return prev;
          const next = prev.slice();
          next[idx] = mutate(next[idx]!);
          return next;
        });
      };

      const handleEvent = (event: StreamEvent) => {
        if (!event.name) return;
        const data = event.data as Record<string, unknown> | undefined;

        if (event.name === "started" && data) {
          const ids = (data.run_ids as string[]) ?? [];
          runIdToIndex = new Map(ids.map((id, i) => [id, i]));
          setRuns((prev) =>
            prev.map((r, i) => (ids[i] ? { ...r, runId: ids[i]!, status: "running" } : r)),
          );
          return;
        }

        if (event.name === "progress" && data) {
          const runId = data.run_id as string;
          const p: ProgressEvent = {
            stage: (data.stage as string) ?? "",
            message: (data.message as string) ?? "",
            percent: (data.percent as number) ?? 0,
          };
          updateByRunId(runId, (s) => ({ ...s, status: "running", progress: p }));
          return;
        }

        if (event.name === "run_result" && data) {
          const runId = data.run_id as string;
          const isFailed = data.status === "failed";
          const result: VisualDetectorResult = {
            run_id: runId,
            status: (data.status as "completed" | "failed") ?? "failed",
            summary: data.summary as VisualDetectorResult["summary"],
            analysis: data.analysis as VisualDetectorResult["analysis"],
            axe: data.axe as VisualDetectorResult["axe"],
            linkHealth: data.linkHealth as VisualDetectorResult["linkHealth"],
            run: data.run as VisualDetectorResult["run"],
            error: data.error as string | undefined,
          };
          updateByRunId(runId, (s) => ({
            ...s,
            status: isFailed ? "error" : "complete",
            result,
            error: isFailed ? (result.error ?? "Run failed") : null,
            progress: {
              stage: isFailed ? "failed" : "completed",
              message: isFailed ? (result.error ?? "Failed") : "Complete",
              percent: 100,
            },
          }));
          return;
        }

        if (event.name === "error" && data) {
          const e = data as { code?: string; message?: string };
          setError(e.message || e.code || "Batch failed");
          return;
        }
      };

      try {
        await runVisualDetectionBatch(inputs, handleEvent, {
          ...options,
          signal: controller.signal,
        });
        // If the stream closed without an error event, the batch is done.
        // Per-run statuses are already authoritative from `run_result` events.
        setStatus((prev) => (prev === "running" ? "complete" : prev));
      } catch (err: unknown) {
        if (cancelledRef.current) {
          // User-initiated abort — mark all non-terminal runs as cancelled
          setRuns((prev) =>
            prev.map((r) =>
              r.status === "queued" || r.status === "running"
                ? {
                    ...r,
                    status: "cancelled",
                    progress: { stage: "cancelled", message: "Cancelled", percent: r.progress.percent },
                  }
                : r,
            ),
          );
          setStatus("cancelled");
          return;
        }
        const msg = err instanceof Error ? err.message : "Batch streaming failed";
        setError((prev) => prev ?? msg);
        setStatus("error");
      }
    },
    [],
  );

  const cancel = useCallback(() => {
    if (!abortRef.current) return;
    cancelledRef.current = true;
    abortRef.current.abort();
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    cancelledRef.current = false;
    setStatus("idle");
    setRuns([]);
    setError(null);
  }, []);

  return { status, runs, error, run, cancel, reset };
}
