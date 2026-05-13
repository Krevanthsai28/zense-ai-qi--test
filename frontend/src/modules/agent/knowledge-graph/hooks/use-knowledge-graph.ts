"use client";

import { useCallback, useState } from "react";
import { readAsKnowledgeFile, generate } from "../services/knowledge-graph.service";
import type { AnalysisStatus, KnowledgeResponse, LLMConfig } from "../types";

export interface UseKnowledgeGraphReturn {
  status: AnalysisStatus;
  result: KnowledgeResponse | null;
  error: string | null;
  run: (files: File[], config?: LLMConfig) => Promise<void>;
  reset: () => void;
}

export function useKnowledgeGraph(): UseKnowledgeGraphReturn {
  const [status, setStatus] = useState<AnalysisStatus>("idle");
  const [result, setResult] = useState<KnowledgeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (files: File[], config?: LLMConfig) => {
    setError(null);
    setResult(null);
    setStatus("running");

    try {
      const knowledgeFiles = await Promise.all(files.map(readAsKnowledgeFile));
      const response = await generate(knowledgeFiles, config);
      setResult(response);
      setStatus("complete");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Generation failed");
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
