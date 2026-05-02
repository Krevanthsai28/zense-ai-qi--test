/**
 * RIA Chat Service — v2 (Dynamic RAG)
 *
 * Handles communication with the RIA backend (port 8010).
 * Supports SSE streaming with RAG metadata events (intent, sources, stages).
 */

import type { RiaLLMPayload } from "./ria-config.service";

const RIA_API_URL = process.env.NEXT_PUBLIC_RIA_URL || "http://localhost:8010";

/* ── Types ─────────────────────────────────────────────────────────────────── */

export interface RiaChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp?: string;
  feedbackId?: string;
  feedbackRating?: "positive" | "negative";
  /** RAG metadata attached to assistant messages */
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

export interface RiaChatRequest {
  message: string;
  history: RiaChatMessage[];
  page_context?: string;
  project_id?: string;
  project_context?: string;
  model?: string;
  rag_mode?: RAGMode;
  llm_config?: RiaLLMPayload;
}

/* ── Streaming Chat ────────────────────────────────────────────────────────── */

/**
 * Send a message to RIA and get a streamed response via SSE.
 * Now also emits RAG metadata before the first content chunk.
 */
export async function streamRiaChat(
  req: RiaChatRequest,
  onChunk: (text: string) => void,
  onDone: (modelUsed: string) => void,
  onError: (error: string) => void,
  onRAGMetadata?: (meta: RiaRAGMetadata) => void,
): Promise<void> {
  try {
    const resp = await fetch(`${RIA_API_URL}/api/ria/chat/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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
    onError("Unable to reach ZenRia. Is the service running on port 8010?");
  }
}
