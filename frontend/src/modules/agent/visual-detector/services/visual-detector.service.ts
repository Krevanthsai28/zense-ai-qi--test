import type {
  VisualDetectorInput,
  VisualDetectorResult,
} from "../types";
import {
  streamAgent,
  getCurrentPipelineRunId,
  type StreamEvent,
} from "@/lib/agentClient";

function buildPayloadFromInput(input: VisualDetectorInput): Record<string, unknown> {
  return { ...input };
}

function buildLLMBlock(options?: { model?: string; temperature?: number }) {
  if (!options?.model && options?.temperature === undefined) return undefined;
  return {
    ...(options?.model ? { model: options.model } : {}),
    ...(options?.temperature !== undefined ? { temperature: options.temperature } : {}),
  };
}

/**
 * Run the visual-detector agent through the Common Backend via SSE streaming.
 * LLM, Figma, and LambdaTest credentials are all injected server-side.
 */
export async function runVisualDetection(
  input: VisualDetectorInput,
  onEvent?: (event: StreamEvent) => void,
  options?: { model?: string; temperature?: number },
): Promise<VisualDetectorResult | null> {
  const body: Record<string, unknown> = {
    tenant_id: "TENANT_DEFAULT",
    payload: buildPayloadFromInput(input),
  };
  const llm = buildLLMBlock(options);
  if (llm) body.llm = llm;

  return streamAgent<VisualDetectorResult>({
    agentCode: "visual-detector",
    input: body,
    runId: getCurrentPipelineRunId() ?? undefined,
    onEvent,
  });
}

/**
 * Run N visual-detector executions in parallel. The agent caps concurrency
 * via its MAX_PARALLEL_RUNS setting. Per-run progress and results arrive as
 * tagged SSE events; the caller reads them via onEvent and routes by run_id.
 *
 * Returns null — the meaningful payload is delivered through `onEvent`, since
 * the final `done` event carries only the batch_id. Callers should accumulate
 * `run_result` events themselves.
 */
export async function runVisualDetectionBatch(
  inputs: VisualDetectorInput[],
  onEvent?: (event: StreamEvent) => void,
  options?: {
    model?: string;
    temperature?: number;
    maxParallel?: number;
    signal?: AbortSignal;
  },
): Promise<unknown> {
  const body: Record<string, unknown> = {
    tenant_id: "TENANT_DEFAULT",
    payloads: inputs.map(buildPayloadFromInput),
  };
  const llm = buildLLMBlock(options);
  if (llm) body.llm = llm;
  if (options?.maxParallel) body.max_parallel = options.maxParallel;

  return streamAgent({
    agentCode: "visual-detector",
    input: body,
    subPath: "batch-stream",
    runId: getCurrentPipelineRunId() ?? undefined,
    onEvent,
    signal: options?.signal,
  });
}
