/* Game-Xi — TypeScript types for the Game Accessibility Testing Agent */

export type ValidationStatus = "idle" | "running" | "complete" | "error" | "cancelled";

export type Severity = "critical" | "serious" | "moderate" | "minor";
export type Priority = "P0" | "P1" | "P2" | "P3";
export type Category = "visual" | "audio" | "motor" | "cognitive";
export type Standard = "XAG" | "GAG" | "ESA";
export type AutomationLevel = "full" | "partial" | "manual";
export type AccessibilityStatus = "good" | "moderate_risk" | "needs_attention";

export interface InputSources {
  feature_description?: string;
  config_file?: Record<string, unknown>;
  metadata_json?: Record<string, unknown>;
  screenshots?: string[];
  runtime_logs?: string;
}

export interface RiskWeights {
  player_impact: number;
  gameplay_impact: number;
  compliance_risk: number;
  discoverability_risk: number;
}

export interface GameXiInput {
  game_title: string;
  platforms: string[];
  game_genre?: string;
  input_sources: InputSources;
  enabled_standards: Standard[];
  enabled_categories: Category[];
  risk_weights?: RiskWeights;
  target_score: number;
}

export interface Violation {
  rule_id: string;
  title: string;
  severity: Severity;
  category: Category;
  priority: Priority;
  risk_score: number;
  evidence: string;
  reasoning?: string;
  recommendation: string;
  automation_status: string;
  source?: string;
  confidence?: number;
  risk_reasoning?: string;
  related_rules?: string[];
}

export interface InsufficientData {
  rule_id: string;
  status: "insufficient_data";
  reason: string;
}

export interface TestCase {
  id: string;
  rule_id: string;
  title: string;
  category: string;
  type: "positive" | "negative";
  preconditions: string[];
  steps: string[];
  expected_result: string;
  priority: string;
  automation_feasibility: AutomationLevel;
  confidence?: number;
}

export interface StandardCoverage {
  total: number;
  tested: number;
  passed: number;
  pass_rate: number;
}

export interface AutomationSummary {
  fully_automatable: number;
  partially_automatable: number;
  manual_only: number;
  total: number;
}

export interface GameXiReport {
  session_id: string;
  game_title: string;
  platforms: string[];
  overall_score: number;
  accessibility_status: AccessibilityStatus;
  target_score: number;
  violations: Violation[];
  violations_by_severity: Record<string, number>;
  violations_by_priority: Record<string, number>;
  test_cases: TestCase[];
  test_case_count: number;
  standards_coverage: Record<string, StandardCoverage>;
  risk_matrix: Record<string, Record<string, number>>;
  automation_classification: {
    fully_automatable: string[];
    partially_automatable: string[];
    manual_only: string[];
    summary: AutomationSummary;
  };
  insufficient_data?: InsufficientData[];
  summary: {
    total_rules: number;
    rules_passed: number;
    rules_violated: number;
    rules_insufficient_data?: number;
    p0_violations: number;
    p1_violations: number;
    p2_violations: number;
    p3_violations: number;
    test_cases_generated: number;
  };
  generation_mode: "online" | "offline";
  stage_timings: Record<string, number>;
  total_time_seconds: number;
  input_confidence?: number;
  input_quality?: string;
  llm_provider_used?: string;
  llm_model_used?: string;
  eval_llm_provider?: string;
  eval_llm_model?: string;
  ai_required?: boolean;
  ai_only_mode?: boolean;
}

export interface ProgressState {
  stage: string;
  percent: number;
  detail?: string;
}

/* Severity badge colours */
export const SEVERITY_COLORS: Record<Severity, string> = {
  critical: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
  serious: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300",
  moderate: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300",
  minor: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
};

export const CATEGORY_COLORS: Record<Category, string> = {
  visual: "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300",
  audio: "bg-cyan-100 text-cyan-800 dark:bg-cyan-900/30 dark:text-cyan-300",
  motor: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
  cognitive: "bg-pink-100 text-pink-800 dark:bg-pink-900/30 dark:text-pink-300",
};

export const PRIORITY_COLORS: Record<Priority, string> = {
  P0: "bg-red-600 text-white",
  P1: "bg-orange-500 text-white",
  P2: "bg-yellow-500 text-black",
  P3: "bg-gray-400 text-white",
};
