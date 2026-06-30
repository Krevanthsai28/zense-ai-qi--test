"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  discoverTests as discoverTestsApi,
  startExecution as startExecutionApi,
  cancelExecution as cancelExecutionApi,
  getExecutionDetail,
  streamExecution as streamExecutionApi,
  listExecutionHistory as listExecutionHistoryApi,
} from "../services/auto-playpilot.service";
import type { AgentSseHandle } from "@/lib/agentClient";
import type {
  DiscoveredTest,
  ExecutionOptions,
  ExecutionStatus,
  ExecutionSummary,
  ExecutionHistoryItem,
} from "../types";

export interface ExecutionProgress {
  total: number;
  done: number;
  passed: number;
  failed: number;
  skipped: number;
  currentTest?: string;
}

export interface UseTestExecutionReturn {
  status: ExecutionStatus;
  tests: DiscoveredTest[];
  executionId: string | null;
  progress: ExecutionProgress;
  summary: ExecutionSummary | null;
  error: string | null;
  history: ExecutionHistoryItem[];
  // actions
  discover: (configId: string) => Promise<void>;
  run: (configId: string, selectedFiles: string[], options?: ExecutionOptions) => Promise<string | null>;
  cancel: () => Promise<void>;
  loadDetail: (configId: string, executionId: string) => Promise<void>;
  loadHistory: (configId: string) => Promise<void>;
  restoreFromSaved: (saved: { executionId: string; status: string; totals: { total: number; passed: number; failed: number; skipped: number }; framework?: string; browser?: string; startedAt?: string; finishedAt?: string; durationMs?: number; tests?: Array<{ file?: string | null; title?: string; name?: string; status: string; durationMs?: number; duration?: number; error?: string | null; stack?: string | null }> }) => void;
  reset: () => void;
}

const INITIAL_PROGRESS: ExecutionProgress = { total: 0, done: 0, passed: 0, failed: 0, skipped: 0 };

export function useTestExecution(): UseTestExecutionReturn {
  const [status, setStatus] = useState<ExecutionStatus>("idle");
  const [tests, setTests] = useState<DiscoveredTest[]>([]);
  const [executionId, setExecutionId] = useState<string | null>(null);
  const [progress, setProgress] = useState<ExecutionProgress>(INITIAL_PROGRESS);
  const [summary, setSummary] = useState<ExecutionSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ExecutionHistoryItem[]>([]);

  const esRef = useRef<AgentSseHandle | null>(null);
  const activeConfigRef = useRef<string | null>(null);

  // Cleanup any active SSE on unmount
  useEffect(() => () => { try { esRef.current?.close(); } catch { /* noop */ } }, []);

  const reset = useCallback(() => {
    try { esRef.current?.close(); } catch { /* noop */ }
    esRef.current = null;
    setStatus("idle");
    setTests([]);
    setExecutionId(null);
    setProgress(INITIAL_PROGRESS);
    setSummary(null);
    setError(null);
  }, []);

  const discover = useCallback(async (configId: string) => {
    setError(null);
    try {
      const res = await discoverTestsApi(configId);
      if (!res.success) throw new Error(res.error || "Failed to discover tests");
      setTests(res.tests || []);
    } catch (e) {
      setError((e as Error).message);
      setTests([]);
    }
  }, []);

  const run = useCallback(async (configId: string, selectedFiles: string[], options?: ExecutionOptions) => {
    setError(null);
    setSummary(null);
    // Seed total with file count so the display shows "0/N" immediately
    // instead of "0/?" while the browser installs / tests are discovered.
    // The backend will override with the real scenario count via SSE.
    setProgress({ ...INITIAL_PROGRESS, total: selectedFiles.length });
    setStatus("running");
    activeConfigRef.current = configId;

    try {
      const res = await startExecutionApi(configId, selectedFiles, options);
      if (!res.success) throw new Error(res.error || "Failed to start execution");
      setExecutionId(res.executionId);

      // Subscribe to SSE (refresh-aware; see streamAgentSse).
      try { esRef.current?.close(); } catch { /* noop */ }
      esRef.current = streamExecutionApi(configId, res.executionId, {
        onEvent: (raw) => {
          const data = raw as {
            type?: string;
            total?: number; done?: number; passed?: number; failed?: number; skipped?: number;
            summary?: ExecutionSummary; status?: string; title?: string;
          };
          if (data.type === "status") {
            if (typeof data.total === "number") setProgress((p) => ({ ...p, total: data.total as number }));
            if (typeof data.done === "number") setProgress((p) => ({ ...p, done: data.done as number }));
            if (typeof data.passed === "number") setProgress((p) => ({ ...p, passed: data.passed as number }));
            if (typeof data.failed === "number") setProgress((p) => ({ ...p, failed: data.failed as number }));
            if (typeof data.skipped === "number") setProgress((p) => ({ ...p, skipped: data.skipped as number }));
            if (data.summary) setSummary(data.summary);
            if (data.status && ["complete", "cancelled", "error", "idle"].includes(data.status)) {
              setStatus(data.status as ExecutionStatus);
              try { esRef.current?.close(); } catch { /* noop */ }
              esRef.current = null;
            }
          } else if (data.type === "test") {
            setProgress((p) => ({
              total: data.total ?? p.total,
              done: data.done ?? p.done + 1,
              passed: data.passed ?? p.passed,
              failed: data.failed ?? p.failed,
              skipped: data.skipped ?? p.skipped,
              currentTest: data.title,
            }));
          }
        },
        onError: () => {
          // Swallow transient errors; a terminal status event closes the stream.
        },
      });

      return res.executionId;
    } catch (e) {
      setStatus("error");
      setError((e as Error).message);
      return null;
    }
  }, []);

  const cancel = useCallback(async () => {
    const configId = activeConfigRef.current;
    if (!configId || !executionId) return;
    try {
      await cancelExecutionApi(configId, executionId);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [executionId]);

  const loadDetail = useCallback(async (configId: string, execId: string) => {
    setError(null);
    try {
      const res = await getExecutionDetail(configId, execId);
      if (!res.success) throw new Error(res.error || "Failed to load detail");
      setExecutionId(res.executionId);
      setSummary(res.summary);
      if (res.summary) {
        setStatus(res.summary.status);
        setProgress({
          total: res.summary.totals.total,
          done: res.summary.totals.total,
          passed: res.summary.totals.passed,
          failed: res.summary.totals.failed,
          skipped: res.summary.totals.skipped,
        });
      }
    } catch (e) {
      setError((e as Error).message);
      throw e;
    }
  }, []);

  const loadHistory = useCallback(async (configId: string) => {
    try {
      const res = await listExecutionHistoryApi(configId);
      if (!res.success) throw new Error(res.error || "Failed to load history");
      setHistory(res.runs || []);
    } catch (e) {
      setError((e as Error).message);
      setHistory([]);
    }
  }, []);

  /** Restore state from locally-saved pipeline output when the agent backend is unavailable. */
  const restoreFromSaved = useCallback((saved: { executionId: string; status: string; totals: { total: number; passed: number; failed: number; skipped: number }; framework?: string; browser?: string; startedAt?: string; finishedAt?: string; durationMs?: number; tests?: Array<{ file?: string | null; title?: string; name?: string; status: string; durationMs?: number; duration?: number; error?: string | null; stack?: string | null }> }) => {
    setExecutionId(saved.executionId);
    setStatus(saved.status as ExecutionStatus);
    setProgress({
      total: saved.totals.total,
      done: saved.totals.total,
      passed: saved.totals.passed,
      failed: saved.totals.failed,
      skipped: saved.totals.skipped,
    });
    setSummary({
      executionId: saved.executionId,
      configId: "",
      framework: saved.framework || "playwright",
      browser: saved.browser || "chromium",
      headed: false,
      startedAt: saved.startedAt || new Date().toISOString(),
      finishedAt: saved.finishedAt || new Date().toISOString(),
      durationMs: saved.durationMs || 0,
      status: saved.status as ExecutionStatus,
      totals: saved.totals,
      tests: (saved.tests || []).map((t) => ({
        file: t.file || null,
        title: t.title || t.name || "Unknown",
        status: t.status as "passed" | "failed" | "skipped",
        durationMs: t.durationMs || t.duration || 0,
        error: t.error || null,
        stack: t.stack || null,
      })),
    });
  }, []);

  return {
    status,
    tests,
    executionId,
    progress,
    summary,
    error,
    history,
    discover,
    run,
    cancel,
    loadDetail,
    loadHistory,
    restoreFromSaved,
    reset,
  };
}
