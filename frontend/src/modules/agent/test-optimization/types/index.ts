export type OptimizationFileType = "excel" | "html" | "text" | "json";

export interface OptimizationFile {
  name: string;
  type: OptimizationFileType;
  content: string; // base64 data URL for excel, plain text for others
  size: number;
}

export interface OptimizeResponse {
  success: boolean;
  htmlReport: string;
  markdownReport: string;
  savedFiles: { html: string; markdown: string };
}

export type AnalysisStatus = "idle" | "running" | "complete" | "error";

export interface LLMConfig {
  providerId?: string;
  llm_model?: string;
  llm_temperature?: number;
}
