"use client";

import { useState, useCallback, useRef } from "react";
import type { AccessibilityInput, AuditReport, AuditProgress, AuditStatus } from "../types";
import { runAccessibilityAudit } from "../services/accessibility.service";

export interface UseAccessibilityAuditReturn {
  status: AuditStatus;
  progress: AuditProgress | null;
  report: AuditReport | null;
  error: string | null;
  run: (input: AccessibilityInput) => Promise<void>;
  cancel: () => void;
  reset: () => void;
  /** Hydrate report directly (e.g., from a saved pipeline run). */
  setReport: (report: AuditReport | null) => void;
  /** Force-set status (e.g., to "complete" when restoring a saved run). */
  setStatus: (status: AuditStatus) => void;
}

const INITIAL_PROGRESS: AuditProgress = {
  phase: "initializing",
  currentPage: 0,
  totalPages: 0,
  message: "Preparing audit...",
};

export function useAccessibilityAudit(): UseAccessibilityAuditReturn {
  const [status, setStatus] = useState<AuditStatus>("idle");
  const [progress, setProgress] = useState<AuditProgress | null>(null);
  const [report, setReport] = useState<AuditReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const run = useCallback(async (input: AccessibilityInput) => {
    // Create new abort controller for this run
    abortControllerRef.current = new AbortController();
    
    setStatus("running");
    setProgress(INITIAL_PROGRESS);
    setReport(null);
    setError(null);

    try {
      const result = await runAccessibilityAudit(input, (prog) => {
        setProgress(prog);
      });

      // Check if cancelled
      if (abortControllerRef.current?.signal.aborted) {
        return;
      }

      setReport(result);
      setStatus("complete");
      setProgress({
        phase: "complete",
        currentPage: result.summary.totalPages,
        totalPages: result.summary.totalPages,
        message: "Audit complete!",
      });
    } catch (err) {
      // Don't show error if cancelled
      if (abortControllerRef.current?.signal.aborted) {
        return;
      }
      
      const message = err instanceof Error ? err.message : "An unexpected error occurred";
      setError(message);
      setStatus("error");
    }
  }, []);

  const cancel = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    setStatus("idle");
    setProgress(null);
    setError(null);
  }, []);

  const reset = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    setStatus("idle");
    setProgress(null);
    setReport(null);
    setError(null);
  }, []);

  return {
    status,
    progress,
    report,
    error,
    run,
    cancel,
    reset,
    setReport,
    setStatus,
  };
}
