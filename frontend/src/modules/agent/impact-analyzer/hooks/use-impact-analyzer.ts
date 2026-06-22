"use client";

import { useState, useCallback, useRef } from "react";
import { streamAnalysis } from "../services/impact-analyzer.service";
import type {
  AnalysisResult,
  AnalysisStatus,
  ProgressState,
  StreamEvent,
  UseImpactAnalyzerReturn,
} from "../types";

const DEFAULT_PROGRESS: ProgressState = { stage: "", percent: 0 };

export function useImpactAnalyzer(): UseImpactAnalyzerReturn {
  const [status, setStatus] = useState<AnalysisStatus>("idle");
  const [progress, setProgress] = useState<ProgressState>(DEFAULT_PROGRESS);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const taskIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isRunningRef = useRef(false);

  const analyze = useCallback((changeRequest: string, config?: any) => {
    // Prevent duplicate requests
    if (isRunningRef.current) {
      console.log("[ImpactAnalyzer] Ignoring duplicate analyze request — already running");
      return;
    }
    isRunningRef.current = true;

    // Clean up any previous run
    abortControllerRef.current?.abort();
    taskIdRef.current = null;

    setStatus("running");
    setProgress(DEFAULT_PROGRESS);
    setError(null);
    setResult(null);

    const handleEvent = (event: StreamEvent) => {
      if (event.type === "start") {
        taskIdRef.current = event.analysis_id || null;
        setProgress({ stage: "initializing", percent: 0 });
      } else if (event.type === "progress") {
        setProgress({
          stage: event.stage || "",
          percent: event.percent || 0,
        });
      } else if (event.type === "complete") {
        if (event.result) {
          setResult(event.result);
          setStatus("complete");
          setProgress({ stage: "complete", percent: 100 });
        }
      } else if (event.type === "error") {
        setError(event.error || "Analysis failed");
        setStatus("error");
      }
    };

    streamAnalysis(changeRequest, handleEvent, {
      model: config?.llm_model,
      temperature: config?.llm_temperature,
      kbProjectIds: config?.kb_project_ids,
    })
      .then((finalResult) => {
        if (finalResult) {
          setResult(finalResult);
          setStatus("complete");
          setProgress({ stage: "complete", percent: 100 });
        }
        isRunningRef.current = false;
      })
      .catch((err) => {
        if (err?.name === "AbortError" || err?.message === "cancelled") {
          console.log("[ImpactAnalyzer] Analysis cancelled");
          setStatus("cancelled");
        } else {
          console.error("[ImpactAnalyzer] Analysis error:", err);
          setError(err.message || "Analysis failed");
          setStatus("error");
        }
        isRunningRef.current = false;
      });
  }, []);

  const cancel = useCallback(() => {
    if (isRunningRef.current) {
      abortControllerRef.current?.abort();
      setStatus("cancelled");
      isRunningRef.current = false;
    }
  }, []);

  const reset = useCallback(() => {
    setStatus("idle");
    setProgress(DEFAULT_PROGRESS);
    setResult(null);
    setError(null);
  }, []);

  return {
    status,
    progress,
    result,
    error,
    analyze,
    cancel,
    reset,
    setResult,
  };
}
