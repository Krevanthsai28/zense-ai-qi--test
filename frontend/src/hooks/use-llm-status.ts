"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  validateLLMProvider,
  type LLMHealthStatus,
  type LLMHealthResult,
} from "@/modules/integrations/services/integration.service";

// In-memory cache to avoid repeated pings within a short window
const cache = new Map<string, { result: LLMHealthResult; ts: number }>();
const CACHE_TTL_OK_MS = 5 * 60 * 1000;  // 5 min for successful checks
const CACHE_TTL_ERR_MS = 30 * 1000;      // 30s for errors (retry sooner)

function cacheKey(providerId: string, model: string) {
  return `${providerId}::${model}`;
}

/**
 * Hook that validates the selected LLM provider/model on mount and on change.
 * Returns { status, message, latencyMs, recheck }.
 */
export function useLLMStatus(providerId: string, model: string) {
  const [status, setStatus] = useState<LLMHealthStatus>("idle");
  const [message, setMessage] = useState("");
  const [latencyMs, setLatencyMs] = useState<number | undefined>();
  const abortRef = useRef<AbortController | null>(null);

  const check = useCallback(async (pid: string, m: string) => {
    if (!pid || !m) {
      setStatus("idle");
      setMessage("");
      return;
    }

    const key = cacheKey(pid, m);
    const cached = cache.get(key);
    if (cached && Date.now() - cached.ts < (cached.result.status === "ok" ? CACHE_TTL_OK_MS : CACHE_TTL_ERR_MS)) {
      setStatus(cached.result.status);
      setMessage(cached.result.message);
      setLatencyMs(cached.result.latencyMs);
      return;
    }

    setStatus("checking");
    setMessage("Checking…");
    setLatencyMs(undefined);

    try {
      const result = await validateLLMProvider(pid, m);
      cache.set(key, { result, ts: Date.now() });
      setStatus(result.status);
      setMessage(result.message);
      setLatencyMs(result.latencyMs);
    } catch {
      setStatus("error");
      setMessage("Validation failed");
    }
  }, []);

  useEffect(() => {
    check(providerId, model);
    return () => abortRef.current?.abort();
  }, [providerId, model, check]);

  const recheck = useCallback(() => {
    const key = cacheKey(providerId, model);
    cache.delete(key);
    check(providerId, model);
  }, [providerId, model, check]);

  return { status, message, latencyMs, recheck };
}
