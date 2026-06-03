"use client";

import { useCallback, useState } from "react";
import type { ProjectTraceability } from "../types";
import { runQuery, type PackQueryResult } from "../services/packQuery.service";

export interface PackChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  result?: PackQueryResult;
}

export interface UsePackChatResult {
  messages: PackChatMessage[];
  isThinking: boolean;
  send: (text: string) => Promise<PackQueryResult | null>;
  clear: () => void;
  addToPack: (result: PackQueryResult) => void;
}

const SUGGESTIONS = [
  "Smoke pack for the payments module",
  "All P1 test cases with open defects",
  "Regression suite — unautomated only",
  "Test cases with accessibility findings",
];

export const PACK_CHAT_SUGGESTIONS = SUGGESTIONS;

function newId(): string {
  return `m_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function usePackChat(
  data: ProjectTraceability,
  onAddTcIds: (ids: string[]) => void,
): UsePackChatResult {
  const [messages, setMessages] = useState<PackChatMessage[]>([
    {
      id: "intro",
      role: "assistant",
      text:
        "I retrieve test cases that already exist in your project and assemble them into a pack. " +
        "Tell me what you want (suite type, module, priority, automation status, agent findings) and I will return a candidate list.",
      timestamp: new Date().toISOString(),
    },
  ]);
  const [isThinking, setIsThinking] = useState(false);

  const send = useCallback(
    async (text: string): Promise<PackQueryResult | null> => {
      const trimmed = text.trim();
      if (!trimmed) return null;

      const userMsg: PackChatMessage = {
        id: newId(),
        role: "user",
        text: trimmed,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg]);

      setIsThinking(true);
      try {
        // Deterministic retrieval — no LLM call required, runs synchronously.
        const result = runQuery(trimmed, data.nodes, data.edges);
        const reply: PackChatMessage = {
          id: newId(),
          role: "assistant",
          text: result.explanation,
          timestamp: new Date().toISOString(),
          result,
        };
        setMessages((prev) => [...prev, reply]);
        return result;
      } finally {
        setIsThinking(false);
      }
    },
    [data.nodes, data.edges],
  );

  const clear = useCallback(() => {
    setMessages((prev) => prev.slice(0, 1));
  }, []);

  const addToPack = useCallback(
    (result: PackQueryResult) => {
      if (!result.matchedTcIds.length) return;
      onAddTcIds(result.matchedTcIds);
    },
    [onAddTcIds],
  );

  return { messages, isThinking, send, clear, addToPack };
}
