import type {
  PredictiveFile,
  PredictiveFileRole,
  PredictiveRequest,
  PredictiveResponse,
  LLMConfig,
} from "../types";
import { getLLMConfigForProvider, getDefaultLLMConfig } from "@/modules/integrations/services/integration.service";

const BASE_URL =
  process.env.NEXT_PUBLIC_OTHER_AGENTS_URL ?? "http://localhost:8003";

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

export async function analyse(req: PredictiveRequest, config?: LLMConfig): Promise<PredictiveResponse> {
  const llmConfig = (config?.providerId ? getLLMConfigForProvider(config.providerId) : null)
    ?? getDefaultLLMConfig();
  const isAzure = llmConfig?.providerId === "azure-foundry";

  const body: Record<string, unknown> = {
    ...req,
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

  const res = await fetch(`${BASE_URL}/api/predictive-intelligence`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error ?? `Analysis failed: ${res.status}`);
  }
  return data as PredictiveResponse;
}
