/**
 * Generic LLM completion via the Node backend.
 *
 *   POST /api/llm/complete
 *   { prompt? | messages?, model?, providerCode?, temperature?, maxTokens? }
 *
 * The backend resolves the tenant's LLM config (decrypted server-side) and
 * dispatches to the right provider client (google / openai / anthropic /
 * azure-foundry). The browser never sees the API key.
 *
 * For agent execution, use `lib/agentClient.ts` instead — that path persists
 * AgentOutput rows and fires activity logs.
 */

import { apiPost } from "./apiClient";

export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface CompleteArgs {
  /** Either pass a single user prompt OR a structured messages array. */
  prompt?: string;
  messages?: ChatMessage[];
  /** Override the tenant default model. */
  model?: string;
  /**
   * Override the tenant default provider — kebab code: `google`, `openai`,
   * `anthropic`, `azure-foundry`. When omitted, uses the configured default.
   */
  providerCode?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface CompleteResult {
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

/**
 * Run a single chat completion. Throws `ApiRequestError` (from apiClient) on
 * upstream failures — `.message` carries the upstream error payload.
 */
export async function complete(args: CompleteArgs): Promise<CompleteResult> {
  const body: Record<string, unknown> = {};
  if (args.prompt !== undefined) body.prompt = args.prompt;
  if (args.messages !== undefined) body.messages = args.messages;
  if (args.model !== undefined) body.model = args.model;
  if (args.providerCode !== undefined) body.providerCode = args.providerCode;
  if (args.temperature !== undefined) body.temperature = args.temperature;
  if (args.maxTokens !== undefined) body.maxTokens = args.maxTokens;
  return apiPost<CompleteResult>("/llm/complete", body);
}
