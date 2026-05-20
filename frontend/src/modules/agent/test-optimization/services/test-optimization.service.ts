import type { OptimizationFile, OptimizationFileType, OptimizeResponse, LLMConfig } from "../types";
import { executeAgent, getCurrentPipelineRunId } from "@/lib/agentClient";

const EXT_TYPE_MAP: Record<string, OptimizationFileType> = {
  xlsx: "excel",
  xls: "excel",
  html: "html",
  htm: "html",
  txt: "text",
  md: "text",
  csv: "text",
  json: "json",
};

export function getFileType(file: File): OptimizationFileType | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TYPE_MAP[ext] ?? null;
}

export async function readAsOptimizationFile(file: File): Promise<OptimizationFile> {
  const type = getFileType(file);
  if (!type) throw new Error(`Unsupported file type: ${file.name}`);

  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    if (type === "excel") {
      reader.onload = (e) =>
        resolve({ name: file.name, type, content: e.target?.result as string, size: file.size });
      reader.readAsDataURL(file);
    } else {
      reader.onload = (e) =>
        resolve({ name: file.name, type, content: e.target?.result as string, size: file.size });
      reader.readAsText(file);
    }

    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
  });
}

/**
 * Run the test-case-optimization agent through the Node backend.
 *
 * The backend resolves the tenant's LLM credentials server-side and forwards
 * to the upstream Python service. The browser only sends model/temperature
 * (no API keys, no provider routing).
 */
export async function optimise(
  files: OptimizationFile[],
  config?: LLMConfig,
): Promise<OptimizeResponse> {
  const body: Record<string, unknown> = {
    files,
    temperature: config?.llm_temperature ?? 0.3,
  };
  if (config?.llm_model) body.modelName = config.llm_model;

  const result = await executeAgent<OptimizeResponse | { success: false; error: string }>({
    agentCode: "test-optimization",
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
    throw new Error((data as { error?: string }).error ?? "Optimisation failed");
  }
  return data as OptimizeResponse;
}
