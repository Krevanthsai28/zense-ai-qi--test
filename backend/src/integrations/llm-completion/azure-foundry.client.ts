import { AppError } from "../../core/errors/index.js";
import type { ChatMessage, CompletionResponse } from "./types.js";

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_MAX_TOKENS = 4096;

/**
 * Azure AI Foundry routes per model family:
 *
 * - GPT / Llama / Mistral / others → POST {base}/openai/v1/chat/completions
 *   (OpenAI-compatible body, `api-key` header)
 * - Claude → POST {base}/anthropic/v1/messages
 *   (Anthropic body shape, `Authorization: Bearer` header)
 *
 * The user's stored endpoint may be either the bare resource URL
 * (`https://x-resource.services.ai.azure.com`) or already include
 * `/openai/v1/` from older docs. We normalise to the resource base before
 * appending the family-specific path.
 */
export async function azureFoundryCompletion(args: {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  endpoint: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<CompletionResponse & { providerCode: "azure-foundry" }> {
  const base = normaliseBase(args.endpoint);
  const isClaude = args.model.toLowerCase().includes("claude");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    const primary = isClaude
      ? buildClaudeRequest(args, base)
      : buildOpenAIRequest(args, base);

    let response = await fetch(primary.url, {
      method: "POST",
      headers: primary.headers,
      body: JSON.stringify(primary.body),
      signal: controller.signal,
    });

    let text = await response.text();

    // Fallback: if the multi-model inference path (/openai/v1/) returns 400
    // with "unsupported", retry via the deployment-specific path.  This
    // covers Azure AI resources that don't expose the multi-model API.
    if (
      !isClaude &&
      response.status === 400 &&
      text.toLowerCase().includes("unsupported")
    ) {
      const fallback = buildDeploymentRequest(args, base);
      response = await fetch(fallback.url, {
        method: "POST",
        headers: fallback.headers,
        body: JSON.stringify(fallback.body),
        signal: controller.signal,
      });
      text = await response.text();
      if (!response.ok) {
        throw new AppError(
          `Azure Foundry upstream ${response.status} (${fallback.url}): ${text.slice(0, 300)}`,
          502,
        );
      }
      const { content, usage } = fallback.parser(text);
      if (!content) {
        throw new AppError("Azure Foundry upstream returned no content", 502);
      }
      return {
        providerCode: "azure-foundry" as const,
        model: args.model,
        content,
        durationMs: Date.now() - startedAt,
        ...(usage && { usage }),
      };
    }

    if (!response.ok) {
      throw new AppError(
        `Azure Foundry upstream ${response.status} (${primary.url}): ${text.slice(0, 300)}`,
        502,
      );
    }

    const { content, usage } = primary.parser(text);
    if (!content) {
      throw new AppError("Azure Foundry upstream returned no content", 502);
    }

    return {
      providerCode: "azure-foundry",
      model: args.model,
      content,
      durationMs: Date.now() - startedAt,
      ...(usage && { usage }),
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new AppError("Azure Foundry upstream timed out", 504);
    }
    throw new AppError(
      `Azure Foundry upstream failed: ${err instanceof Error ? err.message : String(err)}`,
      502,
    );
  } finally {
    clearTimeout(timer);
  }
}

function normaliseBase(endpoint: string): string {
  let base = endpoint.trim().replace(/\/+$/, "");
  base = base.replace(/\/openai\/v\d+$/i, "");
  base = base.replace(/\/anthropic\/v\d+$/i, "");
  return base;
}

interface BuiltRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  parser: (text: string) => {
    content: string;
    usage?: {
      promptTokens?: number;
      completionTokens?: number;
      totalTokens?: number;
    };
  };
}

function buildOpenAIRequest(
  args: { apiKey: string; model: string; messages: ChatMessage[]; temperature?: number; maxTokens?: number },
  base: string,
): BuiltRequest {
  const body: Record<string, unknown> = {
    model: args.model,
    messages: args.messages,
  };
  if (args.temperature !== undefined) body.temperature = args.temperature;
  if (args.maxTokens !== undefined) body.max_completion_tokens = args.maxTokens;

  return {
    url: `${base}/openai/v1/chat/completions`,
    headers: {
      "content-type": "application/json",
      "api-key": args.apiKey,
    },
    body,
    parser: parseOpenAIResponse,
  };
}

/**
 * Deployment-specific path — works on both classic Azure OpenAI resources
 * (`openai.azure.com`) **and** Azure AI Foundry resources that expose
 * standard deployments instead of multi-model inference.
 */
function buildDeploymentRequest(
  args: { apiKey: string; model: string; messages: ChatMessage[]; temperature?: number; maxTokens?: number },
  base: string,
): BuiltRequest {
  const body: Record<string, unknown> = {
    messages: args.messages,
  };
  if (args.temperature !== undefined) body.temperature = args.temperature;
  if (args.maxTokens !== undefined) body.max_completion_tokens = args.maxTokens;

  return {
    url: `${base}/openai/deployments/${args.model}/chat/completions?api-version=2024-08-01-preview`,
    headers: {
      "content-type": "application/json",
      "api-key": args.apiKey,
    },
    body,
    parser: parseOpenAIResponse,
  };
}

function parseOpenAIResponse(text: string) {
  const parsed = JSON.parse(text) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  };
  const content = parsed.choices?.[0]?.message?.content ?? "";
  if (!parsed.usage) return { content };
  const usage: NonNullable<BuiltRequest["parser"] extends (s: string) => infer R ? R : never>["usage"] = {};
  if (parsed.usage.prompt_tokens !== undefined) usage.promptTokens = parsed.usage.prompt_tokens;
  if (parsed.usage.completion_tokens !== undefined) usage.completionTokens = parsed.usage.completion_tokens;
  if (parsed.usage.total_tokens !== undefined) usage.totalTokens = parsed.usage.total_tokens;
  return { content, usage };
}

function buildClaudeRequest(
  args: { apiKey: string; model: string; messages: ChatMessage[]; temperature?: number; maxTokens?: number },
  base: string,
): BuiltRequest {
  const systemTexts: string[] = [];
  const turns: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const msg of args.messages) {
    if (msg.role === "system") systemTexts.push(msg.content);
    else turns.push({ role: msg.role, content: msg.content });
  }
  const body: Record<string, unknown> = {
    model: args.model,
    messages: turns,
    max_tokens: args.maxTokens ?? DEFAULT_MAX_TOKENS,
  };
  if (systemTexts.length > 0) body.system = systemTexts.join("\n\n");
  if (args.temperature !== undefined) body.temperature = args.temperature;

  return {
    url: `${base}/anthropic/v1/messages`,
    headers: {
      "content-type": "application/json",
      "anthropic-version": "2023-06-01",
      authorization: `Bearer ${args.apiKey}`,
    },
    body,
    parser: (text) => {
      const parsed = JSON.parse(text) as {
        content?: Array<{ type: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const textBlock = parsed.content?.find((c) => c.type === "text");
      const content = textBlock?.text ?? "";
      if (!parsed.usage) return { content };
      const promptTokens = parsed.usage.input_tokens;
      const completionTokens = parsed.usage.output_tokens;
      const usage: NonNullable<BuiltRequest["parser"] extends (s: string) => infer R ? R : never>["usage"] = {};
      if (promptTokens !== undefined) usage.promptTokens = promptTokens;
      if (completionTokens !== undefined) usage.completionTokens = completionTokens;
      if (promptTokens !== undefined && completionTokens !== undefined) {
        usage.totalTokens = promptTokens + completionTokens;
      }
      return { content, usage };
    },
  };
}
