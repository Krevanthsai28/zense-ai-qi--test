"use client";

import { useCallback, useRef, useState } from "react";
import {
  cancelAnalysis,
  readFileAsDefectFile,
  streamAnalyze,
  autoIngestToKB,
} from "../services/defect-intelligence.service";
import type { AnalysisStatus, AnalysisResult, AnalysisConfig } from "../types";

export interface ProgressState {
  stage: string;
  percent: number;
  detail?: string;
}

export interface UseDefectIntelligenceReturn {
  status: AnalysisStatus;
  progress: ProgressState;
  result: AnalysisResult | null;
  error: string | null;
  run: (files: File[], config?: AnalysisConfig) => Promise<void>;
  cancel: () => void;
  reset: () => void;
  setResult: (result: AnalysisResult | null) => void;
}

export function useDefectIntelligence(): UseDefectIntelligenceReturn {
  const [status, setStatus] = useState<AnalysisStatus>("idle");
  const [progress, setProgress] = useState<ProgressState>({ stage: "", percent: 0 });
  const [result, setResultState] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const taskIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const run = useCallback(async (files: File[], config?: AnalysisConfig) => {
    // Abort any existing run
    abortControllerRef.current?.abort();
    taskIdRef.current = null;

    setError(null);
    setResultState(null);
    setProgress({ stage: "Reading files\u2026", percent: 0 });
    setStatus("running");

    try {
      // Read files first
      const defectFiles = await Promise.all(files.map(readFileAsDefectFile));

      // Start SSE stream
      abortControllerRef.current = streamAnalyze(defectFiles, config, {
        onStarted(taskId) {
          taskIdRef.current = taskId;
        },
        onProgress(stage, percent, detail) {
          setProgress({ stage, percent, detail });
        },
        onComplete(res) {
          setResultState(res);
          setStatus("complete");
          // Auto-ingest defect patterns to Knowledge Base (fire and forget)
          autoIngestToKB(res).catch(() => {});
        },
        onError(detail) {
          setError(detail);
          setStatus("error");
        },
        onCancelled() {
          setStatus("cancelled");
        },
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to read files");
      setStatus("error");
    }
  }, []);

  const cancel = useCallback(async () => {
    if (taskIdRef.current) {
      await cancelAnalysis(taskIdRef.current).catch(() => {});
    }
    abortControllerRef.current?.abort();
    setStatus("cancelled");
  }, []);

  const reset = useCallback(() => {
    abortControllerRef.current?.abort();
    taskIdRef.current = null;
    setStatus("idle");
    setProgress({ stage: "", percent: 0 });
    setResultState(null);
    setError(null);
  }, []);

  const setResult = useCallback((res: AnalysisResult | null) => {
    setResultState(res);
    if (res) setStatus("complete");
  }, []);

  return { status, progress, result, error, run, cancel, reset, setResult };
}
