import { AppError } from "../../core/errors/index.js";
import type {
  ChatMessage,
  CompletionRequest,
  CompletionResponse,
} from "./types.js";

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * OpenAI-compatible chat completion. Used both for direct OpenAI calls and
 * for Azure-Foundry's OpenAI-flavoured endpoints (the only difference is
 * the base URL + auth header).
 */
export async function openaiCompletion(args: {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  /** Override the base URL (for Azure or self-hosted proxies). */
  baseUrl?: string;
  /** When true, use `api-key` header (Azure) instead of `Authorization: Bearer`. */
  useAzureAuth?: boolean;
  timeoutMs?: number;
}): Promise<CompletionResponse & { providerCode: "openai" | "azure-foundry" }> {
  const baseUrl = args.baseUrl ?? "https://api.openai.com/v1";
  const url = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;

  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (args.useAzureAuth) {
    headers["api-key"] = args.apiKey;
  } else {
    headers["authorization"] = `Bearer ${args.apiKey}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    const body: Record<string, unknown> = {
      model: args.model,
      messages: args.messages,
    };
    if (args.temperature !== undefined) body.temperature = args.temperature;
    if (args.maxTokens !== undefined) body.max_tokens = args.maxTokens;

    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const text = await response.text();
    if (!response.ok) {
      throw new AppError(
        `OpenAI-compatible upstream ${response.status}: ${text.slice(0, 300)}`,
        502,
      );
    }

    const parsed = JSON.parse(text) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const content = parsed.choices?.[0]?.message?.content ?? "";
    if (!content) {
      throw new AppError("OpenAI-compatible upstream returned no content", 502);
    }

    return {
      providerCode: args.useAzureAuth ? "azure-foundry" : "openai",
      model: args.model,
      content,
      durationMs: Date.now() - startedAt,
      ...(parsed.usage && {
        usage: {
          ...(parsed.usage.prompt_tokens !== undefined && {
            promptTokens: parsed.usage.prompt_tokens,
          }),
          ...(parsed.usage.completion_tokens !== undefined && {
            completionTokens: parsed.usage.completion_tokens,
          }),
          ...(parsed.usage.total_tokens !== undefined && {
            totalTokens: parsed.usage.total_tokens,
          }),
        },
      }),
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new AppError("OpenAI-compatible upstream timed out", 504);
    }
    throw new AppError(
      `OpenAI-compatible upstream failed: ${err instanceof Error ? err.message : String(err)}`,
      502,
    );
  } finally {
    clearTimeout(timer);
  }
}
