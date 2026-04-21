"use client";

import { useCallback, useRef, useState } from "react";
import {
  cancelAnalysis,
  streamAnalysis,
} from "../services/deepspeci.service";
import type { AnalysisStatus, DeepSpecResult, GenerationConfig } from "../types";

export interface ProgressState {
  stage: string;
  percent: number;
}

export interface UseDeepSpeciReturn {
  status: AnalysisStatus;
  progress: ProgressState;
  result: DeepSpecResult | null;
  error: string | null;
  analyze: (text: string, config?: GenerationConfig) => void;
  cancel: () => void;
  reset: () => void;
  setResult: (result: DeepSpecResult | null) => void;
}

export function useDeepSpeci(): UseDeepSpeciReturn {
  const [status, setStatus] = useState<AnalysisStatus>("idle");
  const [progress, setProgress] = useState<ProgressState>({ stage: "", percent: 0 });
  const [result, setResult] = useState<DeepSpecResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const taskIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isRunningRef = useRef(false);

  const analyze = useCallback((text: string, config?: GenerationConfig) => {
    // Prevent duplicate requests while one is running
    if (isRunningRef.current) {
      console.log("[DeepSpeci] Ignoring duplicate analyze request — already running");
      return;
    }
    isRunningRef.current = true;

    // Clean up any previous run
    abortControllerRef.current?.abort();
    taskIdRef.current = null;

    setStatus("running");
    setProgress({ stage: "Starting…", percent: 0 });
    setResult(null);
    setError(null);

    abortControllerRef.current = streamAnalysis(text, config, {
      onStarted(taskId) {
        taskIdRef.current = taskId;
      },
      onProgress(stage, percent) {
        setProgress({ stage, percent });
      },
      onComplete(res) {
        isRunningRef.current = false;
        setResult(res);
        setStatus("complete");
      },
      onError(detail) {
        isRunningRef.current = false;
        setError(detail);
        setStatus("error");
      },
      onCancelled() {
        isRunningRef.current = false;
        setStatus("cancelled");
      },
    });
  }, []);

  const cancel = useCallback(async () => {
    // Signal the server first (graceful cancel), then abort the fetch
    if (taskIdRef.current) {
      await cancelAnalysis(taskIdRef.current).catch(() => {});
    }
    abortControllerRef.current?.abort();
    isRunningRef.current = false;
    setStatus("cancelled");
  }, []);

  const reset = useCallback(() => {
    abortControllerRef.current?.abort();
    taskIdRef.current = null;
    isRunningRef.current = false;
    setStatus("idle");
    setProgress({ stage: "", percent: 0 });
    setResult(null);
    setError(null);
  }, []);

  // Used to load previous results from pipeline
  const loadResult = useCallback((res: DeepSpecResult | null) => {
    setResult(res);
    if (res) {
      setStatus("complete");
    }
  }, []);

  return { status, progress, result, error, analyze, cancel, reset, setResult: loadResult };
}
