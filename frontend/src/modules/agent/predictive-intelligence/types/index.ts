// ─── File types ───────────────────────────────────────────────────────────────

export type PredictiveFileRole = "requirements" | "testcases" | "sourcecode";

export interface PredictiveFile {
  name: string;
  type: PredictiveFileRole;
  content: string;
  size: number;
}

// ─── Request ──────────────────────────────────────────────────────────────────

export interface PredictiveRequest {
  uploadedFiles: PredictiveFile[];
  sessionData: null;
  selectedSession: null;
}

// ─── Response ─────────────────────────────────────────────────────────────────

export interface PredictiveResponse {
  success: boolean;
  htmlReport: string;
  markdownReport: string;
  savedFiles: { html: string; markdown: string };
}

// ─── UI State ─────────────────────────────────────────────────────────────────

export type AnalysisStatus = "idle" | "running" | "complete" | "error";

export interface LLMConfig {
  providerId?: string;
  llm_model?: string;
  llm_temperature?: number;
}
