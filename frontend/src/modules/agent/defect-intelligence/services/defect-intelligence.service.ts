import type { AnalyseRequest, AnalyseResponse, DefectFile, DefectFileType, AnalysisConfig } from "../types";
import { getLLMConfigForProvider, getDefaultLLMConfig } from "@/modules/integrations/services/integration.service";

const BASE_URL =
  process.env.NEXT_PUBLIC_OTHER_AGENTS_URL ?? "http://localhost:8003";

// ─── LLM Model mapping (for display names) ───────────────────────────────────

const MODEL_NAME_MAP: Record<string, string> = {
  "gemini-2.5-flash": "Gemini Flash",
  "gemini-2.5-pro": "Gemini Pro",
  "gemini-2.5-flash-lite": "Gemini Flash Lite",
  "gemini-2.0-flash": "Gemini 2.0 Flash",
  "gemini-2.0-flash-lite": "Gemini 2.0 Flash Lite",
  // Azure models - pass model name directly
  "gpt-4o": "GPT-4o",
  "claude-sonnet-4-20250514": "Claude Sonnet 4",
  "claude-opus-4-20250514": "Claude Opus 4",
};

// ─── File → DefectFile conversion ────────────────────────────────────────────

const EXT_TYPE_MAP: Record<string, DefectFileType> = {
  xlsx: "excel",
  xls: "excel",
  html: "html",
  htm: "html",
  csv: "csv",
  pdf: "pdf",
};

export function getFileType(file: File): DefectFileType | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TYPE_MAP[ext] ?? null;
}

export async function readFileAsDefectFile(file: File): Promise<DefectFile> {
  const type = getFileType(file);
  if (!type) throw new Error(`Unsupported file type: ${file.name}`);

  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    if (type === "excel" || type === "pdf") {
      // Binary — send as base64 data URL
      reader.onload = (e) => {
        resolve({
          name: file.name,
          type,
          content: e.target?.result as string,
          size: file.size,
        });
      };
      reader.readAsDataURL(file);
    } else {
      // Text — send raw content
      reader.onload = (e) => {
        resolve({
          name: file.name,
          type,
          content: e.target?.result as string,
          size: file.size,
        });
      };
      reader.readAsText(file);
    }

    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
  });
}

// ─── Analyse ──────────────────────────────────────────────────────────────────

export async function analyse(
  files: DefectFile[],
  config?: AnalysisConfig
): Promise<AnalyseResponse> {
  // Resolve LLM config from provider ID
  const llmConfig = (config?.providerId ? getLLMConfigForProvider(config.providerId) : null)
    ?? getDefaultLLMConfig();
  const isAzure = llmConfig?.providerId === "azure-foundry";

  // Use either the configured model name or map to display name for Gemini
  const modelName = config?.llm_model 
    ? (MODEL_NAME_MAP[config.llm_model] ?? config.llm_model)
    : (llmConfig?.model ? (MODEL_NAME_MAP[llmConfig.model] ?? llmConfig.model) : "Gemini Flash");

  const req: AnalyseRequest & { llm_provider?: string; llm_api_key?: string; llm_endpoint?: string } = {
    files,
    modelName,
    temperature: config?.llm_temperature ?? 0.3,
    // Add LLM credentials for Azure or other providers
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

  console.log("[Defect-Intelligence] Analysis config:", {
    llm_provider: req.llm_provider,
    modelName: req.modelName,
    temperature: req.temperature,
    hasApiKey: !!req.llm_api_key,
  });

  const res = await fetch(`${BASE_URL}/api/defect-intelligence`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });

  const data = await res.json();

  if (!res.ok || !data.success) {
    throw new Error(data.error ?? `Analysis failed: ${res.status}`);
  }

  // Backend returns structured data at root level, transform to expected format
  // Extract structured analysis fields from the flat response
  // Map backend field names to frontend expected names
  const issueCategories = (data.issueCategories || []).map((cat: any) => ({
    category: cat.category || 'Unknown',
    count: cat.count || 0,
    percentage: cat.percentOfFailures ?? cat.percentage ?? 0, // Backend uses percentOfFailures
    description: cat.primaryRootCause || cat.description || '',
  }));

  // Map failure clusters with defensive defaults
  const failureClusters = (data.failureClusters || []).map((cluster: any, idx: number) => ({
    id: cluster.id || `cluster-${idx}`,
    label: cluster.label || 'Unknown Cluster',
    count: cluster.count ?? 0,
    rootCause: cluster.rootCause || '',
    category: cluster.category || '',
    issueCategory: cluster.issueCategory || 'Uncategorized',
    testCases: cluster.testCases || [],
    suggestedFix: cluster.suggestedFix || '',
    examples: cluster.examples || [],
    impactLevel: cluster.impactLevel || 'Medium',
    percentOfFailures: cluster.percentOfFailures ?? 0,
    percentOfTotal: cluster.percentOfTotal ?? 0,
  }));

  const response: AnalyseResponse = {
    success: data.success,
    htmlReport: data.htmlReport || '',
    markdownReport: data.markdownReport || '',
    savedFiles: data.savedFiles,
    // Extract structured analysis if present
    analysis: data.summary ? {
      summary: data.summary,
      issueCategories,
      failureClusters,
      errorPatterns: data.errorPatterns || [],
      moduleHotspots: data.moduleHotspots || [],
      keyTakeaways: data.keyTakeaways || { primaryFailureModes: [], systemicAnalysis: '', qualityRiskHotspots: '' },
      recommendations: data.recommendations || { quickWins: [], sprintFocus: [], mediumTerm: [] },
      priorityMatrix: data.priorityMatrix || { critical: [], high: [], medium: [], ongoing: [] },
    } : undefined,
  };

  return response;
}

// ─── Health ───────────────────────────────────────────────────────────────────

export async function checkHealth(): Promise<{ status: string }> {
  const res = await fetch(`${BASE_URL}/api/health`);
  if (!res.ok) throw new Error("Other-agents service unreachable");
  return res.json();
}
