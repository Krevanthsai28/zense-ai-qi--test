import type { KnowledgeFile, KnowledgeFileType, KnowledgeResponse, LLMConfig } from "../types";
import { getLLMConfigForProvider, getDefaultLLMConfig } from "@/modules/integrations/services/integration.service";

const BASE_URL =
  process.env.NEXT_PUBLIC_OTHER_AGENTS_URL ?? "http://localhost:8003";

const EXT_TYPE_MAP: Record<string, KnowledgeFileType> = {
  txt:      "text",
  html:     "html",
  htm:      "html",
  json:     "json",
  md:       "md",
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

export async function generate(files: KnowledgeFile[], config?: LLMConfig): Promise<KnowledgeResponse> {
  const llmConfig = (config?.providerId ? getLLMConfigForProvider(config.providerId) : null)
    ?? getDefaultLLMConfig();
  const isAzure = llmConfig?.providerId === "azure-foundry";

  const body: Record<string, unknown> = {
    files,
    modelName: config?.llm_model ?? llmConfig?.model,
    temperature: config?.llm_temperature ?? 0.3,
    ...(isAzure && {
      llm_provider: "azure_foundry",
      llm_api_key: llmConfig?.apiKey,
      llm_endpoint: llmConfig?.endpoint,
    }),
    ...(!isAzure && llmConfig?.providerId && {
      llm_provider: llmConfig.providerId,
      llm_api_key: llmConfig?.apiKey,
    }),
  };

  const res = await fetch(`${BASE_URL}/api/knowledge-graph`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error ?? `Generation failed: ${res.status}`);
  }
  return data as KnowledgeResponse;
}
