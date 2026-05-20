import type {
  PredictiveFile,
  PredictiveFileRole,
  PredictiveRequest,
  PredictiveResponse,
  LLMConfig,
} from "../types";
import { executeAgent, getCurrentPipelineRunId } from "@/lib/agentClient";

// ─── File reading ─────────────────────────────────────────────────────────────

export async function readAsPredictiveFile(
  file: File,
  role: PredictiveFileRole,
): Promise<PredictiveFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) =>
      resolve({
        name: file.name,
        type: role,
        content: (e.target?.result as string) ?? "",
        size: file.size,
      });
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
    reader.readAsText(file);
  });
}

// ─── Analyse ──────────────────────────────────────────────────────────────────

/**
 * Run the predictive-intelligence agent through the Node backend.
 * The browser sends only model/temperature; the backend resolves and
 * injects the tenant's LLM credentials server-side.
 */
export async function analyse(
  req: PredictiveRequest,
  config?: LLMConfig,
): Promise<PredictiveResponse> {
  const body: Record<string, unknown> = {
    ...req,
    temperature: config?.llm_temperature ?? 0.3,
  };
  if (config?.llm_model) body.modelName = config.llm_model;

  const result = await executeAgent<PredictiveResponse | { success: false; error: string }>({
    agentCode: "predictive-intelligence",
    input: body,
    runId: getCurrentPipelineRunId() ?? undefined,
  });

  const data = result.data;
  if (
    data &&
    typeof data === "object" &&
    "success" in data &&
    (data as { success: unknown }).success === false
  ) {
    throw new Error((data as { error?: string }).error ?? "Analysis failed");
  }
  return data as PredictiveResponse;
}
