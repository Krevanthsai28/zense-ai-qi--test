import { AppError } from "../../core/errors/index.js";
import type {
  ChatMessage,
  CompletionResponse,
} from "./types.js";

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

/**
 * Google Gemini chat completion via the Generative Language API.
 *
 * Google's request shape:
 *   POST /v1beta/models/{model}:generateContent?key={apiKey}
 *   { contents: [{ role: "user"|"model", parts: [{ text }] }], generationConfig: {...} }
 *
 * System messages are prepended as a "system_instruction" field at top level.
 */
export async function googleCompletion(args: {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<CompletionResponse & { providerCode: "google" }> {
  const url = `${BASE_URL}/models/${encodeURIComponent(args.model)}:generateContent?key=${encodeURIComponent(args.apiKey)}`;

  // Split system messages from user/assistant turns. Gemini treats system
  // separately; the conversation is just user/model turns.
  const systemTexts: string[] = [];
  const turns: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];
  for (const msg of args.messages) {
    if (msg.role === "system") {
      systemTexts.push(msg.content);
    } else {
      turns.push({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [{ text: msg.content }],
      });
    }
  }

  const body: Record<string, unknown> = { contents: turns };
  if (systemTexts.length > 0) {
    body.system_instruction = { parts: [{ text: systemTexts.join("\n\n") }] };
  }
  const generationConfig: Record<string, unknown> = {};
  if (args.temperature !== undefined) generationConfig.temperature = args.temperature;
  if (args.maxTokens !== undefined) generationConfig.maxOutputTokens = args.maxTokens;
  if (Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const text = await response.text();
    if (!response.ok) {
      throw new AppError(
        `Google Gemini upstream ${response.status}: ${text.slice(0, 300)}`,
        502,
      );
    }

    const parsed = JSON.parse(text) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };

    const content = parsed.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    if (!content) {
      throw new AppError("Google Gemini upstream returned no content", 502);
    }

    return {
      providerCode: "google",
      model: args.model,
      content,
      durationMs: Date.now() - startedAt,
      ...(parsed.usageMetadata && {
        usage: {
          ...(parsed.usageMetadata.promptTokenCount !== undefined && {
            promptTokens: parsed.usageMetadata.promptTokenCount,
          }),
          ...(parsed.usageMetadata.candidatesTokenCount !== undefined && {
            completionTokens: parsed.usageMetadata.candidatesTokenCount,
          }),
          ...(parsed.usageMetadata.totalTokenCount !== undefined && {
            totalTokens: parsed.usageMetadata.totalTokenCount,
          }),
        },
      }),
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new AppError("Google Gemini upstream timed out", 504);
    }
    throw new AppError(
      `Google Gemini upstream failed: ${err instanceof Error ? err.message : String(err)}`,
      502,
    );
  } finally {
    clearTimeout(timer);
  }
}
