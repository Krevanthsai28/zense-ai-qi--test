"use client";

import { useCallback, useState } from "react";
import { readAsOptimizationFile, optimise } from "../services/test-optimization.service";
import type { AnalysisStatus, OptimizeResponse, LLMConfig } from "../types";

export interface UseTestOptimizationReturn {
  status: AnalysisStatus;
  result: OptimizeResponse | null;
  error: string | null;
  run: (files: File[], config?: LLMConfig) => Promise<void>;
  reset: () => void;
}

export function useTestOptimization(): UseTestOptimizationReturn {
  const [status, setStatus] = useState<AnalysisStatus>("idle");
  const [result, setResult] = useState<OptimizeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (files: File[], config?: LLMConfig) => {
    setError(null);
    setResult(null);
    setStatus("running");

    try {
      const optimizationFiles = await Promise.all(files.map(readAsOptimizationFile));
      const response = await optimise(optimizationFiles, config);
      setResult(response);
      setStatus("complete");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Optimisation failed");
      setStatus("error");
    }
  }, []);

  const reset = useCallback(() => {
    setStatus("idle");
    setResult(null);
    setError(null);
  }, []);

  return { status, result, error, run, reset };
}
