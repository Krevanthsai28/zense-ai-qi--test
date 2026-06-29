"use client";

import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  cancelGeneration,
  streamGenerate,
} from "../services/casegeni.service";
import type { CaseGeniResult, GenerateConfig, GenerationStatus } from "../types";
import { DEFAULT_CONFIG } from "../types";

export interface ProgressState {
  stage: string;
  percent: number;
  detail?: string;
}

export interface UseCaseGeniReturn {
  status: GenerationStatus;
  progress: ProgressState;
  result: CaseGeniResult | null;
  error: string | null;
  config: GenerateConfig;
  setConfig: Dispatch<SetStateAction<GenerateConfig>>;
  generate: (text: string, sourceIssueKeys?: string[]) => void;
  cancel: () => void;
  reset: () => void;
  setResult: (result: CaseGeniResult | null) => void;
}

export function useCaseGeni(): UseCaseGeniReturn {
  const [status, setStatus] = useState<GenerationStatus>("idle");
  const [progress, setProgress] = useState<ProgressState>({ stage: "", percent: 0 });
  const [result, setResult] = useState<CaseGeniResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<GenerateConfig>(DEFAULT_CONFIG);

  const taskIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const generate = useCallback((text: string, sourceIssueKeys?: string[]) => {
    abortControllerRef.current?.abort();
    taskIdRef.current = null;

    setStatus("running");
    setProgress({ stage: "Starting…", percent: 0, detail: undefined });
    setResult(null);
    setError(null);

    abortControllerRef.current = streamGenerate(text, config, sourceIssueKeys, {
      onStarted(taskId) {
        taskIdRef.current = taskId;
      },
      onProgress(stage, percent, detail) {
        setProgress({ stage, percent, detail });
      },
      onComplete(res) {
        setResult(res);
        setStatus("complete");
      },
      onError(detail) {
        setError(detail);
        setStatus("error");
      },
      onCancelled() {
        setStatus("cancelled");
      },
    });
  }, [config]);

  const cancel = useCallback(async () => {
    if (taskIdRef.current) {
      await cancelGeneration(taskIdRef.current).catch(() => {});
    }
    abortControllerRef.current?.abort();
    setStatus("cancelled");
  }, []);

  const reset = useCallback(() => {
    abortControllerRef.current?.abort();
    taskIdRef.current = null;
    setStatus("idle");
    setProgress({ stage: "", percent: 0 });
    setResult(null);
    setError(null);
  }, []);

  // Used to load previous results from pipeline
  const loadResult = useCallback((res: CaseGeniResult | null) => {
    setResult(res);
    if (res) {
      setStatus("complete");
    }
  }, []);

  return { status, progress, result, error, config, setConfig, generate, cancel, reset, setResult: loadResult };
}
