// ─── Core test case fields ────────────────────────────────────────────────────

export type Layer = "UI" | "API" | "Database" | "ETL";
export type ScenarioType =
  | "Positive"
  | "Negative"
  | "Edge Case"
  | "Exception Handling"
  | "Security"
  | "Performance"
  | "Compatibility";
export type TestType = "Functional" | "Non-Functional";
export type NonFunctionalType = "Performance" | "Security" | "Compatibility" | "";
export type Priority = "P0" | "P1" | "P2" | "P3";
export type AutomationHint = "Yes" | "No" | "Maybe" | "May be";
export type ReviewGrade = "Excellent" | "Good" | "Acceptable" | "Poor";
export type ReadinessVerdict = "Ready" | "Needs Review" | "At Risk";
export type ExecutionTag =
  | "Smoke"
  | "E2E"
  | "Integration"
  | "Regression"
  | "UAT"
  | "Parity"
  | "Migration";

export type ApprovalStatus = "approved" | "rejected" | "pending";

/**
 * Guidewire-specific metadata emitted on every test case when the active KB
 * connector is Guidewire. Populated by CaseGeni's A5 generator; absent for
 * non-Guidewire runs.
 */
export interface GuidewireMetadata {
  product: string;            // PolicyCenter | BillingCenter | ClaimCenter | ContactManager
  functional_area: string;    // Screen/section under test (e.g. "Policy Info")
  level: string;              // Submission | Policy | Quote | Account | Claim | Invoice | Contact
  transaction_type: string;   // New Submission | Renewal | Rewrite | Cancellation | ...
  state: string;              // Full jurisdiction name (e.g. "California", "United Kingdom")
  test_type: string;          // Mirrors scenario_type (Positive / Negative / Edge Case / Exception Handling / NF subtype)
  lob?: string;               // Line of business (e.g. "Commercial Auto", "Homeowners")
  scenario_prefix?: string;   // Scenario ID in docx format: "PC-SUB-001"
  requirement_ids?: string[]; // All AC IDs covered when one test case consolidates multiple ACs
}

export interface TestCase {
  test_case_id: string;
  story_id: string;
  story_title: string;
  ac_id: string;
  ac_text: string;
  title: string;
  domain: string;
  module: string;
  submodule?: string;
  test_case_layer: Layer;
  test_type: TestType;
  scenario_type: ScenarioType;
  execution_tags: string[];
  non_functional_type?: NonFunctionalType;
  priority: Priority;
  automation_hint: AutomationHint;
  automated?: AutomationHint;
  preconditions: string[];
  test_data: string[];
  steps: string[];
  expected_result: string;
  tags?: string[];
  priority_reason?: string;
  risk_score?: number;
  reviewer_score?: number;
  reviewer_grade?: ReviewGrade | string;
  review_profile?: string;
  // ─── Edit / approval workflow ──────────────────────────────────────────────
  // approval_status defaults to undefined (≈ approved, for backwards compat at
  // pipeline handoff). When the user edits a test case it flips to "pending"
  // and must be re-approved before being sent to downstream agents.
  approval_status?: ApprovalStatus;
  approved_by?: string;
  approved_at?: string;
  edited?: boolean;
  // Domain-specific metadata. Present when the pipeline ran with a matching
  // KB connector (currently Guidewire). Other domains may add their own
  // optional metadata objects following the same naming pattern.
  guidewire_metadata?: GuidewireMetadata;
}

// ─── Domain analysis ──────────────────────────────────────────────────────────

export interface DomainAnalysis {
  primary_domain: string;
  application_or_product: string;
  module_or_submodules: string[];
  user_roles: string[];
  likely_process_flows: string[];
  applicable_regulations: string[];
  domain_test_focus: string[];
  confidence_score: number;
}

// ─── Manifest ─────────────────────────────────────────────────────────────────

export interface Manifest {
  project_state: "Greenfield" | "Brownfield";
  state_driven_focus: string;
  domain_analysis: DomainAnalysis;
  requirements_summary: {
    story_count: number;
    ac_count: number;
  };
  run_config: {
    execution_mode: string;
    reviewer_mode: string;
    selected_layers: string[];
    selected_test_types: string[];
    selected_nf_subtypes?: string[];
    selected_execution_tags?: string[];
    llm_used: boolean;
    max_test_count: number;
    max_per_ac?: number;
  };
}

// ─── Traceability ─────────────────────────────────────────────────────────────

export interface RemovedTestCase {
  id: string;
  title: string;
  layer: string;
  priority: string;
  scenario: string;
  reason: string;
}

export interface TraceabilityMatrixRow {
  story_id: string;
  story_title: string;
  ac_id: string;
  ac_text: string;
  mapped_test_cases: string[];
  removed_test_cases: RemovedTestCase[];
  coverage: "Covered" | "Gap";
}

export interface TraceabilitySummary {
  total_acs: number;
  covered_acs: number;
  uncovered_count: number;
  traceability_coverage_percent: number;
}

export interface Traceability {
  matrix: TraceabilityMatrixRow[];
  summary: TraceabilitySummary;
  readable: Array<Record<string, unknown>>;
}

// ─── Review ───────────────────────────────────────────────────────────────────

export interface DimensionScores {
  traceability?: number;
  clarity?: number;
  correctness?: number;
  completeness?: number;
  business_outcome_focus?: number;
  defect_detection?: number;
  actionability?: number;
  maintainability?: number;
  [key: string]: number | undefined;
}

export interface ReviewerTableRow {
  testCaseId: string;
  acId: string;
  title: string;
  layer: string;
  profile: string;
  grade: ReviewGrade | string;
  score: number;
  humanReview: "Yes" | "No";
  feedback: string;
}

export interface ReviewSummary {
  avg_reviewer_score: number;
  grades: { Excellent: number; Good: number; Acceptable: number; Poor: number };
  tests_needing_human_review: string[];
  traceability_coverage_percent: number;
  scores_by_layer: Record<string, number>;
  scores_by_profile: Record<string, number>;
  profile_dimension_summary: Record<string, DimensionScores>;
  major_common_issues: string[];
  reviewer_table: ReviewerTableRow[];
  reviewer_mode_used: string;
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

export interface DashboardSummary {
  total_acs: number;
  total_tests_before: number;
  total_tests_after: number;
  reduction_percent: number;
  traceability_coverage_percent: number;
  avg_reviewer_score: number;
  automation_readiness_percent: number;
}

export interface DashboardCoverageSnapshot {
  by_layer: Record<string, number>;
  by_scenario_type: Record<string, number>;
  by_priority: Record<string, number>;
  by_test_type?: Record<string, number>;
  by_execution_tags?: Record<string, number>;
}

export interface DashboardQualityGaps {
  acs_without_tests: number;
  acs_missing_negative: number;
  acs_missing_edge: number;
  tests_needing_human_review: number;
  low_quality_tests: number;
}

export interface DashboardFinalVerdict {
  overall_quality_score: number;
  release_readiness: ReadinessVerdict;
  top_recommendations: string[];
}

export interface OptimizationImpact {
  tests_removed: number;
  reduction_percent: number;
  deduplication_reduction_percent: number;
  priority_scoring_reduction_percent: number;
  smoke_count: number;
  functional_count: number;
  non_functional_count: number;
  critical_coverage_preserved: string;
}

export interface Dashboard {
  summary: DashboardSummary;
  coverage_snapshot: DashboardCoverageSnapshot;
  optimization_impact: OptimizationImpact;
  quality_gaps: DashboardQualityGaps;
  final_verdict: DashboardFinalVerdict;
  [key: string]: unknown;
}

// ─── Full result ──────────────────────────────────────────────────────────────

export interface CaseGeniResult {
  manifest: Manifest;
  test_cases: TestCase[];
  traceability: Traceability;
  review_summary: ReviewSummary;
  dashboard: Dashboard;
  rag_context?: string;
  source_issue_keys?: string[];  // Jira source issues for traceability
  llm_errors?: {
    provider: string;
    model: string;
    error_type: "connection" | "auth" | "firewall" | "rate_limit" | "parse" | "timeout" | "unknown";
    error_message: string;
    stage: string;
  }[];
}

// ─── SSE events ───────────────────────────────────────────────────────────────

export type GenerationStatus = "idle" | "running" | "complete" | "error" | "cancelled";

export interface SSEStartedEvent   { event: "started";   task_id: string }
export interface SSEProgressEvent  { event: "progress";  stage: string; percent: number; detail?: string }
export interface SSECompleteEvent  { event: "complete";  result: CaseGeniResult }
export interface SSEErrorEvent     { event: "error";     detail: string }
export interface SSECancelledEvent { event: "cancelled" }

export type SSEEvent =
  | SSEStartedEvent
  | SSEProgressEvent
  | SSECompleteEvent
  | SSEErrorEvent
  | SSECancelledEvent;

// ─── JIRA Integration Types ──────────────────────────────────────────────────

export interface JiraProjectDTO {
  key: string;
  name: string;
  avatarUrl?: string;
}

export interface JiraIssueSummaryDTO {
  key: string;
  summary: string;
  type: string;
  typeIconUrl?: string | null;
  status: string;
  priority?: string;
  assignee?: string;
}

export interface JiraIssueListResponse {
  issues: JiraIssueSummaryDTO[];
  total: number;
  nextPageToken?: string;
}

export interface NormalizedRequirement {
  sourceRef: string;
  title: string;
  description: string;
  acceptanceCriteria: string[];
  priority: string;
  labels: string[];
  storyPoints: number | null;
  attachments: Array<{
    id: string;
    filename: string;
    mimeType: string;
    url: string;
    thumbnailUrl?: string;
    size: number;
  }>;
  comments: Array<{
    id: string;
    author: string;
    body: string;
    created: string;
    attachments: Array<{
      id: string;
      filename: string;
      mimeType: string;
      url: string;
      size: number;
    }>;
    links: Array<{ url: string; text: string }>;
  }>;
  metadata: Record<string, unknown>;
}

export interface BulkNormalizeResponse {
  requirements: NormalizedRequirement[];
  formattedText: string;
  totalImported: number;
}

// ─── Request config ───────────────────────────────────────────────────────────

export type LLMModel = string;

export interface GenerateConfig {
  providerId: string;
  execution_mode: "online";
  reviewer_mode: "online";
  layers: string[];
  test_types: string[];
  nf_subtypes: string[];
  execution_tags: string[];
  max_test_count: number;
  max_per_ac: number;
  use_llm: true;
  llm_model: LLMModel;
  llm_temperature: number;
  // Sector hint for domain detection
  sector_hint?: string;
  // Knowledge Base settings
  kb_enabled: boolean;
  kb_project_ids: string[];
  /** External connector data-source IDs (e.g. Azure AI Search). */
  kb_connector_ids?: string[];
  /** Template-required connector name (e.g. "Guidewire") — enables the
   *  domain-pack prompt hint on the backend. */
  required_kb_connector?: string | null;
}

export const DEFAULT_CONFIG: GenerateConfig = {
  providerId: "",
  execution_mode: "online",
  reviewer_mode: "online",
  layers: ["UI", "API", "Database", "ETL"],
  test_types: ["Functional"],
  nf_subtypes: [],
  execution_tags: ["Smoke", "Regression"],
  max_test_count: 100,
  max_per_ac: 10,
  use_llm: true,
  llm_model: "gemini-2.5-flash",
  llm_temperature: 1.0,
  // KB defaults
  kb_enabled: false,
  kb_project_ids: [],
  kb_connector_ids: [],
  required_kb_connector: null,
};
