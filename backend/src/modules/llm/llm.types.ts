import type { ChatMessage } from "../../integrations/llm-completion/types.js";

export type { ChatMessage };

export interface CompleteInput {
  /** Either a single prompt string OR a structured messages array. */
  prompt?: string;
  messages?: ChatMessage[];
  /** Override tenant default model. */
  model?: string;
  /** Override tenant default provider (kebab code). When omitted, uses default. */
  providerCode?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface CompleteResultDTO {
  content: string;
  model: string;
  providerCode: string;
  durationMs: number;
  usage: {
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
  } | null;
}
