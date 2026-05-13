import type {
  VisualDetectorInput,
  VisualDetectorResult,
} from "../types";
import {
  streamAgent,
  getCurrentPipelineRunId,
  type StreamEvent,
} from "@/lib/agentClient";
import { getConnectedSources } from "@/modules/integrations/services/integration.service";

/**
 * Read the raw Figma token from localStorage connected sources.
 * The integrations page stores the masked token only via `apiTokenMasked`,
 * but we also stash the real token under `_rawToken` at save time.
 * Fallback: return the masked value (won't work for real API calls but
 * surfaces the issue clearly in the agent error).
 */
function getFigmaToken(): string | undefined {
  try {
    const raw = localStorage.getItem("zenseai_source_integrations");
    if (!raw) return undefined;
    const sources = JSON.parse(raw) as Array<Record<string, unknown>>;
    const figma = sources.find((s) => s.id === "figma");
    return (figma?._rawToken as string) || (figma?.apiTokenMasked as string) || undefined;
  } catch {
    return undefined;
  }
}

function getLambdaTestCreds(): { username: string; access_key: string } | undefined {
  try {
    const raw = localStorage.getItem("zenseai_source_integrations");
    if (!raw) return undefined;
    const sources = JSON.parse(raw) as Array<Record<string, unknown>>;
    const lt = sources.find((s) => s.id === "lambdatest");
    if (!lt?.email || !lt?._rawToken) return undefined;
    return { username: lt.email as string, access_key: lt._rawToken as string };
  } catch {
    return undefined;
  }
}

/**
 * Run the visual-detector agent through the Common Backend via SSE streaming.
 * LLM credentials are injected server-side by the backend.
 * Figma token and LambdaTest creds are passed in the payload from localStorage.
 */
export async function runVisualDetection(
  input: VisualDetectorInput,
  onEvent?: (event: StreamEvent) => void,
  options?: { model?: string; temperature?: number },
): Promise<VisualDetectorResult | null> {
  const figmaToken = getFigmaToken();
  const lambdatestCreds = getLambdaTestCreds();

  const payload: Record<string, unknown> = { ...input };
  if (figmaToken) payload.figmaToken = figmaToken;
  if (lambdatestCreds) payload.lambdatest = lambdatestCreds;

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
