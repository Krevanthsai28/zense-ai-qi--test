/**
 * Game-Xi hook — manages validation lifecycle state.
 */
"use client";

import { useState, useCallback, useRef } from "react";
import {
  streamValidation,
  cancelValidation,
  type StreamCallbacks,
  type LLMOverride,
} from "../services/game-xi.service";
import type {
  GameXiInput,
  GameXiReport,
  ProgressState,
  ValidationStatus,
} from "../types";

export interface UseGameXiReturn {
  status: ValidationStatus;
  progress: ProgressState;
  result: GameXiReport | null;
  error: string | null;
  run: (input: GameXiInput, llmOverride?: LLMOverride) => void;
  cancel: () => void;
  reset: () => void;
}

export function useGameXi(): UseGameXiReturn {
  const [status, setStatus] = useState<ValidationStatus>("idle");
  const [progress, setProgress] = useState<ProgressState>({
    stage: "",
    percent: 0,
  });
  const [result, setResult] = useState<GameXiReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const controllerRef = useRef<AbortController | null>(null);
  const taskIdRef = useRef<string | null>(null);

  const run = useCallback((input: GameXiInput, llmOverride?: LLMOverride) => {
    setStatus("running");
    setProgress({ stage: "Initializing…", percent: 0 });
    setResult(null);
    setError(null);

    const callbacks: StreamCallbacks = {
      onStarted: (taskId) => {
        taskIdRef.current = taskId;
      },
      onProgress: (p) => {
        setProgress(p);
      },
      onComplete: (r) => {
        setResult(r);
        setStatus("complete");
      },
      onError: (detail) => {
        setError(detail);
        setStatus("error");
      },
      onCancelled: () => {
        setStatus("cancelled");
      },
    };

    controllerRef.current = streamValidation(input, callbacks, llmOverride);
  }, []);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    if (taskIdRef.current) {
      cancelValidation(taskIdRef.current);
    }
    setStatus("cancelled");
  }, []);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    taskIdRef.current = null;
    setStatus("idle");
    setProgress({ stage: "", percent: 0 });
    setResult(null);
    setError(null);
  }, []);

  return { status, progress, result, error, run, cancel, reset };
}
