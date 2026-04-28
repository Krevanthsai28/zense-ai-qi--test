export type KnowledgeFileType = "text" | "html" | "json" | "md";

export interface KnowledgeFile {
  name: string;
  type: KnowledgeFileType;
  content: string;
  size: number;
}

export interface KnowledgeResponse {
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
