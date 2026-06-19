/**
 * RIA Chat Service — backend-proxied
 *
 * Calls the ZenseAI.QI backend at `/api/ria/chat/stream`. The backend resolves
 * the tenant's stored LLM config and forwards to the upstream RIA service
 * (port 8010) with raw keys injected server-side. The browser never sees keys.
 *
 * Auth: httpOnly session cookie (sent via `credentials: "include"`). On a 401
 * the initial connection is retried once after a silent token refresh.
 */

import { fetchWithRefresh } from "@/lib/agentClient";

const DEFAULT_API_BASE_URL = "http://localhost:3001/api";

function getApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_BASE_URL ?? DEFAULT_API_BASE_URL;
}

/* ── Types ─────────────────────────────────────────────────────────────────── */

export interface RiaChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp?: string;
  feedbackId?: string;
  feedbackRating?: "positive" | "negative";
  ragMeta?: RiaRAGMetadata;
}

export interface RiaRAGSource {
  title: string;
  agent_source: string;
  content_type: string;
  relevance_score: number;
  snippet: string;
}

export interface RiaRAGMetadata {
  intent: string;
  rewritten_query: string | null;
  sources: RiaRAGSource[];
  pipeline_ms: number;
  stages: string[];
}

export type RAGMode = "fast" | "balanced" | "thorough";

/**
 * Wire format sent to the backend `/api/ria/chat/stream` endpoint. Field names
 * are camelCase per the project convention; the backend re-encodes to the
 * snake_case shape the upstream RIA service expects.
 */
export interface RiaChatRequest {
  message: string;
  history: RiaChatMessage[];
  pageContext?: string;
  projectId?: string;
  projectContext?: string;
  model?: string;
  ragMode?: RAGMode;
  /** KB domains scoped per-request (sector-aware). */
  kbDomains?: string[];
  lightModel?: string;
}

/* ── Streaming Chat ────────────────────────────────────────────────────────── */

export async function streamRiaChat(
  req: RiaChatRequest,
  onChunk: (text: string) => void,
  onDone: (modelUsed: string) => void,
  onError: (error: string) => void,
  onRAGMetadata?: (meta: RiaRAGMetadata) => void,
): Promise<void> {
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };

    const resp = await fetchWithRefresh(`${getApiBaseUrl()}/ria/chat/stream`, {
      method: "POST",
      credentials: "include",
      headers,
      body: JSON.stringify(req),
    });

    if (!resp.ok || !resp.body) {
      onError("Failed to connect to ZenRia. Please check if the service is running.");
      return;
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        try {
          const payload = JSON.parse(line.slice(6));
          if (payload.type === "rag_metadata") {
            onRAGMetadata?.({
              intent: payload.intent || "",
              rewritten_query: payload.rewritten_query || null,
              sources: payload.sources || [],
              pipeline_ms: payload.pipeline_ms || 0,
              stages: payload.stages || [],
            });
          } else if (payload.type === "chunk") {
            onChunk(payload.content);
          } else if (payload.type === "done") {
            onDone(payload.model_used || "");
          } else if (payload.type === "error") {
            onError(payload.content);
          }
        } catch {
          // Skip malformed chunks
        }
      }
    }
  } catch {
    onError("Unable to reach ZenRia. Is the backend running on port 3001?");
  }
}
