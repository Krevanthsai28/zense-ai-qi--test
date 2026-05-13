"use client";

import { useCallback, useState } from "react";
import { readAsPredictiveFile, analyse } from "../services/predictive-intelligence.service";
import type { AnalysisStatus, PredictiveResponse, LLMConfig } from "../types";

export interface FileSet {
  requirements: File[];
  testcases: File[];
  sourcecode: File[];
}

export interface UsePredictiveIntelligenceReturn {
  status: AnalysisStatus;
  result: PredictiveResponse | null;
  error: string | null;
  run: (files: FileSet, config?: LLMConfig) => Promise<void>;
  reset: () => void;
}

export function usePredictiveIntelligence(): UsePredictiveIntelligenceReturn {
  const [status, setStatus] = useState<AnalysisStatus>("idle");
  const [result, setResult] = useState<PredictiveResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (files: FileSet, config?: LLMConfig) => {
    setError(null);
    setResult(null);
    setStatus("running");

    try {
      const [reqFiles, tcFiles, scFiles] = await Promise.all([
        Promise.all(files.requirements.map((f) => readAsPredictiveFile(f, "requirements"))),
        Promise.all(files.testcases.map((f) => readAsPredictiveFile(f, "testcases"))),
        Promise.all(files.sourcecode.map((f) => readAsPredictiveFile(f, "sourcecode"))),
      ]);

      const response = await analyse({
        uploadedFiles: [...reqFiles, ...tcFiles, ...scFiles],
        sessionData: null,
        selectedSession: null,
      }, config);

      setResult(response);
      setStatus("complete");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Analysis failed");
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
