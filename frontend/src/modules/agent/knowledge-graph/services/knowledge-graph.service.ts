import type { KnowledgeFile, KnowledgeFileType, KnowledgeResponse, LLMConfig } from "../types";
import { executeAgent, getCurrentPipelineRunId } from "@/lib/agentClient";

const EXT_TYPE_MAP: Record<string, KnowledgeFileType> = {
  txt: "text",
  html: "html",
  htm: "html",
  json: "json",
  md: "md",
  markdown: "md",
};

export function getFileType(file: File): KnowledgeFileType | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TYPE_MAP[ext] ?? null;
}

export async function readAsKnowledgeFile(file: File): Promise<KnowledgeFile> {
  const type = getFileType(file);
  if (!type) throw new Error(`Unsupported file type: ${file.name}`);

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) =>
      resolve({ name: file.name, type, content: (e.target?.result as string) ?? "", size: file.size });
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
    reader.readAsText(file);
  });
}

/**
 * Run the knowledge-graph agent through the Node backend. LLM credentials
 * are injected server-side; the browser only sends model/temperature.
 */
export async function generate(
  files: KnowledgeFile[],
  config?: LLMConfig,
): Promise<KnowledgeResponse> {
  const body: Record<string, unknown> = {
    files,
    temperature: config?.llm_temperature ?? 0.3,
  };
  if (config?.llm_model) body.modelName = config.llm_model;

  const result = await executeAgent<KnowledgeResponse | { success: false; error: string }>({
    agentCode: "knowledge-graph",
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
    throw new Error((data as { error?: string }).error ?? "Generation failed");
  }
  return data as KnowledgeResponse;
}
