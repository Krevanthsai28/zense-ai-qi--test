/**
 * Common chat-completion contract used across all provider clients.
 *
 * Each provider client is given a resolved `ResolvedLLMConfig` (so it has the
 * raw API key, decrypted server-side) plus a normalised set of messages. It
 * returns the assistant response as a single string.
 */

export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface CompletionRequest {
  messages: ChatMessage[];
  /** Override the provider's default model. Optional. */
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface CompletionResponse {
  content: string;
  /** Model that actually served the request (post-resolution). */
  model: string;
  /** Provider that handled the call (kebab code: "google", "openai", "anthropic", "azure-foundry"). */
  providerCode: string;
  /** Wall-clock duration of the upstream call. */
  durationMs: number;
  /** Optional usage stats when the provider returns them. */
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}
