import type {
  VisualDetectorInput,
  VisualDetectorResult,
} from "../types";
import {
  streamAgent,
  getCurrentPipelineRunId,
  type StreamEvent,
} from "@/lib/agentClient";

/**
 * Run the visual-detector agent through the Common Backend via SSE streaming.
 * Figma + LambdaTest credentials are resolved from the backend's encrypted
 * source-integration store and injected into the upstream payload server-side
 * (see backend/src/integrations/ai/source-injection.ts). LLM credentials are
 * injected by the same path.
 */
export async function runVisualDetection(
  input: VisualDetectorInput,
  onEvent?: (event: StreamEvent) => void,
  options?: { model?: string; temperature?: number },
): Promise<VisualDetectorResult | null> {
  const payload: Record<string, unknown> = { ...input };

  const body: Record<string, unknown> = {
    tenant_id: "TENANT_DEFAULT",
    payload,
  };
  if (options?.model || options?.temperature !== undefined) {
    body.llm = {
      ...(options?.model ? { model: options.model } : {}),
      ...(options?.temperature !== undefined
        ? { temperature: options.temperature }
        : {}),
    };
  }

  return streamAgent<VisualDetectorResult>({
    agentCode: "visual-detector",
    input: body,
    runId: getCurrentPipelineRunId() ?? undefined,
    onEvent,
  });
}
