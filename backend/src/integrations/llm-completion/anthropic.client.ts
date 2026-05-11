import { AppError } from "../../core/errors/index.js";
import type {
  ChatMessage,
  CompletionResponse,
} from "./types.js";

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const BASE_URL = "https://api.anthropic.com/v1";
const ANTHROPIC_VERSION = "2023-06-01";
const DEFAULT_MAX_TOKENS = 4096; // Anthropic requires max_tokens

/**
 * Anthropic Claude chat completion.
 *
 *   POST /v1/messages
 *   headers: x-api-key, anthropic-version
 *   body: { model, system?, messages: [{role, content}], max_tokens }
 */
export async function anthropicCompletion(args: {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<CompletionResponse & { providerCode: "anthropic" }> {
  // Anthropic separates system from the message list.
  const systemTexts: string[] = [];
  const turns: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const msg of args.messages) {
    if (msg.role === "system") {
      systemTexts.push(msg.content);
    } else {
      turns.push({ role: msg.role, content: msg.content });
    }
  }

  const body: Record<string, unknown> = {
    model: args.model,
    messages: turns,
    max_tokens: args.maxTokens ?? DEFAULT_MAX_TOKENS,
  };
  if (systemTexts.length > 0) body.system = systemTexts.join("\n\n");
  if (args.temperature !== undefined) body.temperature = args.temperature;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    const response = await fetch(`${BASE_URL}/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": args.apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const text = await response.text();
    if (!response.ok) {
      throw new AppError(
        `Anthropic upstream ${response.status}: ${text.slice(0, 300)}`,
        502,
      );
    }

    const parsed = JSON.parse(text) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const textBlock = parsed.content?.find((c) => c.type === "text");
    const content = textBlock?.text ?? "";
    if (!content) {
      throw new AppError("Anthropic upstream returned no content", 502);
    }

    const promptTokens = parsed.usage?.input_tokens;
    const completionTokens = parsed.usage?.output_tokens;
    return {
      providerCode: "anthropic",
      model: args.model,
      content,
      durationMs: Date.now() - startedAt,
      ...(parsed.usage && {
        usage: {
          ...(promptTokens !== undefined && { promptTokens }),
          ...(completionTokens !== undefined && { completionTokens }),
          ...(promptTokens !== undefined &&
            completionTokens !== undefined && {
              totalTokens: promptTokens + completionTokens,
            }),
        },
      }),
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new AppError("Anthropic upstream timed out", 504);
    }
    throw new AppError(
      `Anthropic upstream failed: ${err instanceof Error ? err.message : String(err)}`,
      502,
    );
  } finally {
    clearTimeout(timer);
  }
}
