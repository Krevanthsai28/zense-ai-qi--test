"use client";

import { useCallback, useRef, useState } from "react";
import {
  analyse,
  readFileAsDefectFile,
} from "../services/defect-intelligence.service";
import type { AnalysisStatus, AnalyseResponse, AnalysisConfig } from "../types";

export interface ProgressState {
  stage: string;
  percent: number;
}

export interface UseDefectIntelligenceReturn {
  status: AnalysisStatus;
  progress: ProgressState;
  result: AnalyseResponse | null;
  error: string | null;
  run: (files: File[], config?: AnalysisConfig) => Promise<void>;
  cancel: () => void;
  reset: () => void;
}

export function useDefectIntelligence(): UseDefectIntelligenceReturn {
  const [status, setStatus] = useState<AnalysisStatus>("idle");
  const [progress, setProgress] = useState<ProgressState>({ stage: "", percent: 0 });
  const [result, setResult] = useState<AnalyseResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelledRef = useRef(false);

  const run = useCallback(async (files: File[], config?: AnalysisConfig) => {
    cancelledRef.current = false;
    setError(null);
    setResult(null);
    setProgress({ stage: "reading_reports", percent: 0 });
    setStatus("running");

    try {
      // Simulate progress stages since the API doesn't support SSE yet
      const stages = [
        { stage: "reading_reports", percent: 10 },
        { stage: "parsing_data", percent: 25 },
        { stage: "clustering_failures", percent: 40 },
        { stage: "analyzing_patterns", percent: 55 },
        { stage: "root_cause_analysis", percent: 70 },
        { stage: "remediation", percent: 85 },
      ];

      // Start progress simulation
      let stageIndex = 0;
      const progressInterval = setInterval(() => {
        if (cancelledRef.current) {
          clearInterval(progressInterval);
          return;
        }
        if (stageIndex < stages.length) {
          setProgress(stages[stageIndex]);
          stageIndex++;
        }
      }, 1500);

      const defectFiles = await Promise.all(files.map(readFileAsDefectFile));
      
      if (cancelledRef.current) {
        clearInterval(progressInterval);
        return;
      }

      const response = await analyse(defectFiles, config);
      clearInterval(progressInterval);

      if (cancelledRef.current) return;

      setProgress({ stage: "generating_report", percent: 100 });
      setResult(response);
      setStatus("complete");
    } catch (err: unknown) {
      if (!cancelledRef.current) {
        setError(err instanceof Error ? err.message : "Analysis failed");
        setStatus("error");
      }
    }
  }, []);

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    setStatus("idle");
    setProgress({ stage: "", percent: 0 });
  }, []);

  const reset = useCallback(() => {
    setStatus("idle");
    setProgress({ stage: "", percent: 0 });
    setResult(null);
    setError(null);
  }, []);

  return { status, progress, result, error, run, cancel, reset };
}
