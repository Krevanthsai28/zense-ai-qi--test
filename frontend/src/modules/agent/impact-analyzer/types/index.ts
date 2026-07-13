// ─── Core Types ──────────────────────────────────────────────────────────

export type AnalysisStatus = "idle" | "running" | "complete" | "error" | "cancelled";
export type ImpactPriority = "Mandatory" | "High" | "Medium" | "Low" | "Exclusions";

// ─── Request/Response Types ──────────────────────────────────────────────────

export interface ImpactAnalyzerRequest {
  change_request: string;
  llm_model?: string;
  llm_temperature?: number;
  llm_provider?: string;
  llm_api_key?: string;
  llm_endpoint?: string;
  kb_project_ids?: string[];
  kb_enabled?: boolean;
}

export interface TraceNodeRef {
  id: string;
  label: string;
  type: string;
}

export interface GraphTraceSegment {
  fromId: string;
  fromLabel: string;
  fromType: string;
  relationship: string;
  toId: string;
  toLabel: string;
  toType: string;
  traversedForward: boolean;
  score?: number;
  confidence?: number;
  hops?: number;
  isInferred?: boolean;
}

// ─── Impacted Test Cases ─────────────────────────────────────────────────────

export interface ImpactedTestCase {
  test_case_id: string;
  test_case_title: string;
  test_case_summary?: string;
  test_case_scenario?: string;
  test_case_description?: string;
  preconditions?: string[];
  test_data?: string[];
  expected_result?: string;
  test_steps?: string[];
  priority: ImpactPriority;
  impact_level: "High" | "Medium" | "Low";
  impact_reason: string;
  impact_primary_reason?: string;
  impact_evidence?: string[];
  why_not_lower?: string;
  why_not_higher?: string;
  impact_decision_source?: "knowledge_base" | "llm_rerank" | "graph" | string;
  linked_requirement_id?: string;
  linked_requirement_title?: string;
  linked_user_story_ids?: string[];
  linked_business_capabilities?: string[];
  linked_acceptance_criteria_ids?: string[];
  linked_defect_ids?: string[];
  linked_business_rules?: string[];
  linked_system_operation_ids?: string[];
  coverage_type: string;
  trace_path?: GraphTraceSegment[];
  trace_nodes?: TraceNodeRef[];
  trace_summary?: string;
  source_project_id?: string;
  impact_score?: number;
  priority_score?: number;
  priority_rank?: number;
  priority_reason?: string;
  priority_factors?: string[];
  excluded_from_primary_regression?: boolean;
  exclusion_reason?: string;
}

export interface ImpactedTestCaseWithExpanded extends ImpactedTestCase {
  isExpanded?: boolean;
}

// ─── Coverage and Gaps ───────────────────────────────────────────────────────

export interface BDDScenario {
  title: string;
  given: string;
  when: string;
  then: string[];
}

export interface CoverageGap {
  gap_id: string;
  description: string;
  affected_area: string;
  severity: "High" | "Medium" | "Low";
  suggested_test_count: number;
  bdd_scenarios?: BDDScenario[];
  is_cr_specific?: boolean;
}

export interface SummaryStats {
  total_impacted_test_cases: number;
  high_impact_count: number;
  medium_impact_count: number;
  low_impact_count: number;
  coverage_percentage: number;
  coverage_gaps: CoverageGap[];
  cr_specific_scenarios?: CoverageGap[];
  optimization_opportunities: string[];
  key_findings?: string[];
}

// ─── Generated Test Cases ────────────────────────────────────────────────────

export interface GeneratedTestCase {
  test_case_id: string;
  test_case_title: string;
  description: string;
  preconditions?: string[];
  test_data?: string[];
  expected_result?: string;
  acceptance_criteria: string[];
  priority: ImpactPriority;
  generated_by: string;
  /** "bdd_generated" = came from CR-Specific BDD scenarios; "coverage_gap" = came from coverage gap analysis */
  source?: "bdd_generated" | "coverage_gap";
  scenario_type?: string;
  layer?: string;
  priority_rank?: number;
  priority_reason?: string;
  approval_status?: "approved" | "rejected" | "pending";
}

export interface TestCaseTreeNode {
  id: string;
  title: string;
  type: "existing" | "generated";
  priority: ImpactPriority;
  children?: TestCaseTreeNode[];
  impactLevel?: "High" | "Medium" | "Low";
}

// ─── Full Analysis Result ────────────────────────────────────────────────────

export interface AnalysisResult {
  analysis_id: string;
  change_request: string;
  impacted_test_cases: ImpactedTestCase[];
  summary_stats: SummaryStats;
  generated_test_cases?: GeneratedTestCase[];
  timestamp?: string;
}

// ─── Progress and State ──────────────────────────────────────────────────────

export interface ProgressState {
  stage: string;
  percent: number;
}

export interface StreamEvent {
  type: "start" | "progress" | "complete" | "error";
  analysis_id?: string;
  stage?: string;
  percent?: number;
  result?: AnalysisResult;
  error?: string;
  count?: number;
}

// ─── Hook Return Types ───────────────────────────────────────────────────────

export interface UseImpactAnalyzerReturn {
  status: AnalysisStatus;
  progress: ProgressState;
  result: AnalysisResult | null;
  error: string | null;
  analyze: (changeRequest: string, config?: ImpactAnalyzerRequest) => void;
  cancel: () => void;
  reset: () => void;
  setResult: (result: AnalysisResult | null) => void;
}
