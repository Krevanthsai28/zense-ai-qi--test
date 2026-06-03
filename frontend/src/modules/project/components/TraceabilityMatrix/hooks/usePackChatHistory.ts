"use client";

import { useCallback, useEffect, useState } from "react";

const MAX_HISTORY = 20;

function storageKey(projectId: string): string {
  return `zenseai_pack_chat_history_${projectId}`;
}

export interface UsePackChatHistoryResult {
  history: string[];
  push: (query: string) => void;
  clear: () => void;
}

export function usePackChatHistory(projectId: string): UsePackChatHistoryResult {
  const [history, setHistory] = useState<string[]>([]);

  // Hydrate from localStorage
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(storageKey(projectId));
      if (raw) setHistory(JSON.parse(raw));
    } catch {
      // ignore parse errors
    }
  }, [projectId]);

  const persist = useCallback(
    (next: string[]) => {
      setHistory(next);
      if (typeof window === "undefined") return;
      try {
        window.localStorage.setItem(storageKey(projectId), JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
    },
    [projectId],
  );

  const push = useCallback(
    (query: string) => {
      const trimmed = query.trim();
      if (!trimmed) return;
      setHistory((prev) => {
        const deduped = prev.filter((q) => q.toLowerCase() !== trimmed.toLowerCase());
        const next = [trimmed, ...deduped].slice(0, MAX_HISTORY);
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(storageKey(projectId), JSON.stringify(next));
          } catch {
            // ignore
          }
        }
        return next;
      });
    },
    [projectId],
  );

  const clear = useCallback(() => {
    persist([]);
  }, [persist]);

  return { history, push, clear };
}
