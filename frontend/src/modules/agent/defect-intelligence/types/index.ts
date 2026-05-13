// ─── File types accepted by the backend ──────────────────────────────────────

export type DefectFileType = "excel" | "html" | "pdf" | "csv";

export interface DefectFile {
  name: string;
  type: DefectFileType;
  content: string;
  size: number;
}

// ─── LLM Configuration ────────────────────────────────────────────────────────

export interface AnalysisConfig {
  llm_model?: string;
  llm_temperature?: number;
  providerId?: string;
  kb_enabled?: boolean;
  kb_project_ids?: string[];
}

export const DEFAULT_CONFIG: AnalysisConfig = {
  llm_model: "gemini-2.5-flash",
  llm_temperature: 0.3,
  kb_enabled: false,
  kb_project_ids: [],
};

// ─── SSE Event Types ──────────────────────────────────────────────────────────

export type SSEEvent =
  | { event: "started"; task_id: string }
  | { event: "progress"; stage: string; percent: number; detail?: string }
  | { event: "complete"; result: AnalysisResult }
  | { event: "error"; detail: string }
  | { event: "cancelled" };

// ─── Structured Analysis Data ─────────────────────────────────────────────────

export interface SummaryData {
  total: number;
  passed: number;
  failed: number;
  blocked: number;
  pass_rate: number;
  observation?: string;
}

export interface IssueCategory {
  category: string;
  count: number;
  percentage: number;
  description: string;
}

export interface TestCaseDetail {
  name: string;
  status: string;
  error: string;
  scenario: string;
}

export interface FailureCluster {
  name: string;
  root_cause: string;
  category: string;
  severity: string;
  affected_count: number;
  affected_test_cases: (string | TestCaseDetail)[];
  recommended_fix: string;
  percent_of_failures?: number;
  percent_of_total?: number;
  needs_review?: boolean;
  is_unclustered?: boolean;
}

export interface ErrorPattern {
  pattern: string;
  occurrences: number;
  impact: string;
}

export interface ModuleHotspot {
  module: string;
  failure_count: number;
}

export interface KeyTakeaways {
  primary_failure_modes: string[];
  systemic_analysis: string[];
  quality_risk_hotspots: string[];
}

export interface Recommendations {
  quick_wins: string[];
  sprint_focus: string[];
  medium_term: string[];
}

export interface PriorityMatrix {
  critical: string[];
  high: string[];
  medium: string[];
  ongoing: string[];
}

export interface PatternAnalysis {
  recurring_signatures: string[];
  systemic_weaknesses: string[];
  module_correlations: string[];
  environmental_factors: string[];
  risk_heat_map: string[];
}

export interface AIMetadata {
  model: string;
  provider: string;
  eval_model?: string | null;
  eval_provider?: string | null;
  agents_used: string[];
}

export interface AnalysisResult {
  summary: SummaryData;
  categories: IssueCategory[];
  clusters: FailureCluster[];
  error_patterns: ErrorPattern[];
  module_hotspots: ModuleHotspot[];
  takeaways: KeyTakeaways;
  recommendations: Recommendations;
  priority_matrix: PriorityMatrix;
  pattern_analysis: PatternAnalysis;
  reports: {
    html: string;
    markdown: string;
  };
  raw_analysis: string;
  ai_metadata?: AIMetadata;
}

// ─── UI State ─────────────────────────────────────────────────────────────────

/** Transformed response shape passed to ResultsDashboard (camelCase UI format). */
export interface AnalyseResponse {
  success?: boolean;
  htmlReport?: string;
  markdownReport: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  analysis: Record<string, any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  __rawResult?: any;
}

export type AnalysisStatus = "idle" | "running" | "complete" | "error" | "cancelled";
