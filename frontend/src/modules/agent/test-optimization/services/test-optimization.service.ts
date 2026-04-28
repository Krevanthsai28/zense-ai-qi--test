import type { OptimizationFile, OptimizationFileType, OptimizeResponse, LLMConfig } from "../types";
import { getLLMConfigForProvider, getDefaultLLMConfig } from "@/modules/integrations/services/integration.service";

const BASE_URL =
  process.env.NEXT_PUBLIC_OTHER_AGENTS_URL ?? "http://localhost:8003";

const EXT_TYPE_MAP: Record<string, OptimizationFileType> = {
  xlsx: "excel",
  xls:  "excel",
  html: "html",
  htm:  "html",
  txt:  "text",
  md:   "text",
  csv:  "text",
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

export async function optimise(files: OptimizationFile[], config?: LLMConfig): Promise<OptimizeResponse> {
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

  const res = await fetch(`${BASE_URL}/api/test-case-optimization`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error ?? `Optimisation failed: ${res.status}`);
  }
  return data as OptimizeResponse;
}
