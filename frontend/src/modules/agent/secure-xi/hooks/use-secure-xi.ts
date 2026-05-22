"use client";

import { useCallback, useState } from "react";
import { runAnalysis } from "../services/secure-xi.service";
import type { PipelineReport, SecureXiInput, SecureXiStatus } from "../types";

export interface ProgressState {
  stage: string;
  percent: number;
}

export interface UseSecureXiReturn {
  status: SecureXiStatus;
  progress: ProgressState;
  result: PipelineReport | null;
  error: string | null;
  run: (
    input: SecureXiInput,
    selectedAgents?: string[],
    options?: { model?: string; temperature?: number; kbProjectIds?: string[] },
  ) => Promise<void>;
  reset: () => void;
}

// Simulated progress stages (backend is synchronous, no SSE)
const STAGES: Array<{ stage: string; percent: number }> = [
  { stage: "discovering_assets", percent: 10 },
  { stage: "threat_modeling", percent: 22 },
  { stage: "sast_dast", percent: 34 },
  { stage: "api_testing", percent: 46 },
  { stage: "fuzzing", percent: 58 },
  { stage: "cve_analysis", percent: 70 },
  { stage: "security_strategy", percent: 82 },
  { stage: "remediation", percent: 92 },
];

export function useSecureXi(): UseSecureXiReturn {
  const [status, setStatus] = useState<SecureXiStatus>("idle");
  const [progress, setProgress] = useState<ProgressState>({ stage: "", percent: 0 });
  const [result, setResult] = useState<PipelineReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (
    input: SecureXiInput,
    selectedAgents?: string[],
    options?: { model?: string; temperature?: number; kbProjectIds?: string[] },
  ) => {
    setError(null);
    setResult(null);
    setProgress({ stage: "discovering_assets", percent: 5 });
    setStatus("running");

    let stageIndex = 0;
    const interval = setInterval(() => {
      if (stageIndex < STAGES.length) {
        setProgress(STAGES[stageIndex]);
        stageIndex++;
      }
    }, 2000);

    try {
      const report = await runAnalysis(input, selectedAgents, options);
      clearInterval(interval);
      setProgress({ stage: "complete", percent: 100 });
      setResult(report);
      setStatus("complete");
    } catch (err: unknown) {
      clearInterval(interval);
      setError(err instanceof Error ? err.message : "Analysis failed");
      setStatus("error");
    }
  }, []);

  const reset = useCallback(() => {
    setStatus("idle");
    setProgress({ stage: "", percent: 0 });
    setResult(null);
    setError(null);
  }, []);

  return { status, progress, result, error, run, reset };
}
