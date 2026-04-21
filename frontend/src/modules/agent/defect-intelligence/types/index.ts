// ─── File types accepted by the backend ──────────────────────────────────────

export type DefectFileType = "excel" | "html" | "pdf" | "csv";

export interface DefectFile {
  name: string;
  type: DefectFileType;
  content: string; // base64 data URL for excel/pdf, plain text for html/csv
  size: number;
}

// ─── LLM Configuration ────────────────────────────────────────────────────────

export type LLMModel = 
  | "gemini-2.5-flash"
  | "gemini-2.5-pro"
  | "gemini-2.5-flash-lite"
  | "gemini-2.0-flash"
  | "gemini-2.0-flash-lite";

export interface AnalysisConfig {
  llm_model?: string;
  llm_temperature?: number;
  providerId?: string;
}

export const DEFAULT_CONFIG: AnalysisConfig = {
  llm_model: "gemini-2.5-flash",
  llm_temperature: 0.3,
};

// ─── Request ──────────────────────────────────────────────────────────────────

export interface AnalyseRequest {
  files: DefectFile[];
  modelName?: string;
  temperature?: number;
}

// ─── Structured Analysis Data ─────────────────────────────────────────────────

export interface SummaryData {
  totalCases: number;
  passed: number;
  failed: number;
  blocked: number;
  passRate: number;
  observation: string;
}

export interface IssueCategory {
  category: string;
  count: number;
  percentage: number;
  description: string;
}

export interface TestCase {
  name: string;
  status: string;
  executionTime?: string;
  scenario: string;
  error: string;
}

export interface FailureCluster {
  id: string;
  label: string;
  count: number;
  rootCause: string;
  category: string;
  issueCategory: string;
  testCases: TestCase[];
  suggestedFix: string;
  examples: string[];
  impactLevel: string; // Backend returns string, not strict union
  percentOfFailures: number;
  percentOfTotal: number;
}

export interface ErrorPattern {
  pattern: string;
  count: number;
  affectedTests: string[];
}

export interface ModuleHotspot {
  module: string;
  failureCount: number;
  percentage: number;
}

export interface KeyTakeaways {
  primaryFailureModes: string[];
  systemicAnalysis: string;
  qualityRiskHotspots: string;
}

export interface Recommendations {
  quickWins: string[];
  sprintFocus: string[];
  mediumTerm: string[];
}

export interface PriorityMatrix {
  critical: string[];
  high: string[];
  medium: string[];
  ongoing: string[];
}

export interface StructuredAnalysis {
  summary: SummaryData;
  issueCategories: IssueCategory[];
  failureClusters: FailureCluster[];
  errorPatterns: ErrorPattern[];
  moduleHotspots: ModuleHotspot[];
  keyTakeaways: KeyTakeaways;
  recommendations: Recommendations;
  priorityMatrix: PriorityMatrix;
}

// ─── Response ─────────────────────────────────────────────────────────────────

export interface AnalyseResponse {
  success: boolean;
  htmlReport: string;
  markdownReport: string;
  analysis?: StructuredAnalysis;
  savedFiles: {
    defectIntelligence: { html: string; markdown: string };
    executionRCA: { html: string; markdown: string };
  };
}

// ─── UI State ─────────────────────────────────────────────────────────────────

export type AnalysisStatus = "idle" | "running" | "complete" | "error";
