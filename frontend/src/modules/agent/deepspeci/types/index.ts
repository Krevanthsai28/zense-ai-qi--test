// ─── User Stories ────────────────────────────────────────────────────────────

export type StoryApprovalStatus = "pending" | "approved" | "rejected";

export interface ACQualityDetail {
  ac: string;
  valid: boolean;
  severity?: "ok" | "warning" | "error";
  format_score?: number;
  issues: string[];
}

export interface ACQuality {
  total: number;
  weak: number;
  warning?: number;
  strong: number;
  refinement_confidence?: "refined" | "minor_improvements";
  details: ACQualityDetail[];
}

export interface UserStory {
  story_id: string;
  title: string;
  description: string;
  acceptance_criteria: string[];
  ac_quality?: ACQuality;
  _refinement_error?: string;
  _ac_generation_error?: string;
  // Story approval status for KB save + pipeline handoff
  approval_status?: StoryApprovalStatus;
  approved_by?: string;
  approved_at?: string;
  edited?: boolean;
}

export interface ImprovementNote {
  story_id: string;
  changes: string;
}

export interface InvestCompliance {
  story_id: string;
  independent: boolean;
  negotiable: boolean;
  valuable: boolean;
  estimable: boolean;
  small: boolean;
  testable: boolean;
  issues: string[];
}

export interface TestabilityReport {
  story_id: string;
  score: number;
  issues: string[];
}

// ─── Quality Gates ────────────────────────────────────────────────────────────

export interface Gate6CsDimensions {
  clarity: number;
  completeness: number;
  consistency: number;
  correctness: number;
  checkable: number;
  context: number;
}

export interface GateResult {
  score: number;
  pass: boolean;
  dimensions?: Gate6CsDimensions;
  checks?: Array<{ check: string; status: "pass" | "fail"; applicable?: boolean; evidence?: string }>;
  issues?: string[];
  suggestions?: string[];
  reasoning?: string | string[];
  confidence?: number;
  skipped_checks?: number;
  categories?: {
    data_classification: string[];
    access_control: string[];
    data_protection: string[];
    audit_monitoring: string[];
  };
  duplicates?: Array<{ story_id: string; duplicate_of: string }>;
  per_story?: Array<{ story_id: string; risk_level: string; issues?: string[] }>;
  status?: QualityStatus;
}

export interface GateResults {
  overall_score: number;
  overall_pass: boolean;
  gates_passed: number;
  gates_total: number;
  gate_results: {
    gate_1_6cs?: GateResult;
    gate_2_regulatory?: GateResult;
    gate_3_moscow?: GateResult;
    gate_4_okr?: GateResult;
    gate_5_feasibility?: GateResult;
    gate_6_security?: GateResult;
    gate_7_duplicate?: GateResult;
    gate_8_test_readiness?: GateResult;
    gate_9_risk?: GateResult;
  };
  blocking_gates: string[];
}

export interface GateComparison {
  gate_id: string;
  gate_name: string;
  pre_score: number;
  post_score: number;
  delta: number;
  pre_pass: boolean;
  post_pass: boolean;
}

// ─── Structured API Response Types ────────────────────────────────────────────

export type QualityStatus = "green" | "amber" | "red";

export interface GateStatusEntry {
  name: string;
  pre_score: number;
  post_score: number;
  delta: number;
  status: QualityStatus;
  reasoning: string;
}

export interface TraceabilityData {
  improvements: string[];
  issues: (string | IssueDetail)[];
  issues_detailed?: IssueDetail[];
  issue_tracker?: IssueTrackerEntry[];
  jira_push_events?: JiraPushTraceEvent[];
  golden_checklist_reasoning: string[];
  golden_checklist_adjustment: number;
  golden_checklist_dimensions?: ChecklistDimension[];
  gate_traceability?: GateTraceEntry[];
  domain_routing?: DomainRouting;
  classification?: ClassificationResult;
}

export interface JiraPushTraceEvent {
  action: "create" | "update";
  sourceIssueKey?: string;
  targetIssueKey: string;
  linked: boolean;
  commentedOnSource: boolean;
  descriptionTraceAdded: boolean;
}

export interface IssueTrackerEntry {
  issue_id: string;
  source: string;
  gate_id: string;
  description: string;
  detected_in: "pre-refinement" | "post-refinement";
  resolved_in: "post-refinement" | null;
  fix_applied: boolean;
  score_impact: number;
  severity: "high" | "medium" | "low";
}

export interface ClassificationResult {
  primary_domains: string[];
  secondary_domains: string[];
  selected_gates: string[];
  rejected_gates: string[];
  reasoning: Record<string, string>;
  confidence: number;
}

export interface ChecklistDimension {
  dimension: string;
  score: number;
  weight: number;
  weighted_score: number;
  penalties: number;
  boosts: number;
  rules: ChecklistRule[];
  per_story: Array<Record<string, unknown>>;
}

export interface ChecklistRule {
  rule: string;
  status: "pass" | "fail";
  evidence: string;
  impact: number;
}

export interface IssueDetail {
  gate: string;
  gate_id: string;
  issue: string;
  severity: "high" | "medium" | "low";
}

export interface GateTraceEntry {
  name: string;
  gate_id: string;
  pre_score: number;
  post_score: number;
  delta: number;
  status: QualityStatus;
  applicability: "required" | "optional" | "skip";
  reasoning: string[];
}

export interface DomainRouting {
  domain: string;
  gate_applicability: Record<string, "required" | "optional" | "skip">;
  skipped_gates: string[];
}

export interface GoldenChecklistResult {
  checklist_score: number;
  penalties: number;
  boosts: number;
  reasoning: string[];
  invest_results?: Record<string, boolean>;
  usqs_results?: Record<string, boolean>;
  clear_smart_results?: Record<string, boolean>;
  who_what_why_results?: Record<string, boolean>;
}

// ─── AC Approvals ─────────────────────────────────────────────────────────────

export interface ACApprovals {
  thumbsUp: Record<string, number[]>;   // storyId → approved AC indices
  thumbsDown: Record<string, number[]>; // storyId → rejected AC indices
}

// ─── Main Result ──────────────────────────────────────────────────────────────

export interface DeepSpecResult {
  // Metadata
  raw_input?: string;
  extracted_text?: string;
  document_type: string;
  domain: string;
  total_time_seconds: number;

  // Scores
  pre_refinement_score: number;
  validation_score: number;
  llm_pre_score: number;
  llm_post_score: number;
  overall_quality_score: number;
  improvement_score: number;
  improvement_percentage: number;

  // Stories
  user_stories: UserStory[];
  original_stories?: UserStory[];
  improvement_notes?: ImprovementNote[];
  invest_compliance?: InvestCompliance[];

  // Quality gates
  pre_gate_results?: GateResults;
  post_gate_results?: GateResults;
  gate_comparison?: GateComparison[];

  // Diagnostic reports
  ambiguity_report?: string[];
  conflict_report?: string[];
  testability_report?: TestabilityReport[];
  duplication_report?: string[];
  testability_issues?: string[];
  critique_feedback?: string;
  validation_passed?: boolean;

  // Timing
  stage_timings?: Record<string, number>;
  refinement_count?: number;

  // Structured scoring (new API contract)
  overall_score?: number;
  post_score?: number;
  gate_compliance_score?: number;
  checklist_score?: number;
  threshold?: number;
  status?: QualityStatus;
  gates?: GateStatusEntry[];
  traceability?: TraceabilityData;
  golden_checklist_result?: GoldenChecklistResult;

  // Gate Compliance Refinement
  refinement_metadata?: {
    target_threshold: number;
    achieved_score: number;
    attempts_made: number;
    max_attempts: number;
    threshold_met: boolean;
    can_regenerate: boolean;  // true if threshold not met after max attempts
  };

  // AC review approvals (set by user in Results Dashboard)
  ac_approvals?: ACApprovals;

  // LLM metadata reported by the pipeline
  ai_metadata?: {
    model: string;
    provider: string;
    /** Evaluation model used for quality scoring; equals model when no separate eval model is configured */
    eval_model?: string;
    /** True when eval_model is the same as the main model (no separate eval model configured) */
    eval_model_is_default?: boolean;
  };

  // LLM Error Tracking
  llm_errors?: {
    provider: string;
    model: string;
    error_type: "connection" | "auth" | "firewall" | "rate_limit" | "parse" | "timeout" | "unknown";
    error_message: string;
    stage: string;
    fallback_used: boolean;
  }[];
  llm_warnings?: string[];

  // Knowledge Base context used during analysis
  rag_context?: string;

  // Jira source tracking for creating Related links when pushing back
  jira_source_issues?: string[];  // Array of Jira issue keys (e.g., ["ZQ-30", "ZQ-31"])
  jira_source_types?: string[];   // Parallel array of issue types ("Epic", "Story", etc.)
  jira_source_meta?: Record<string, JiraSourceMeta>;  // Full issue details keyed by Jira key
}

export interface JiraPushRow {
  storyId: string;
  title: string;
  description: string;
  acceptanceCriteria: string[];
  projectKey: string;
  mode: "create" | "update";
  sourceIssueKey?: string;
}

export interface JiraPushResultEntry {
  key: string;
  id: string;
  success: boolean;
  error?: string;
  mode?: "create" | "update";
  sourceIssueKey?: string;
  linked?: boolean;
  commentedOnSource?: boolean;
  descriptionTraceAdded?: boolean;
}

// ─── SSE Events ───────────────────────────────────────────────────────────────

export type AnalysisStatus = "idle" | "running" | "complete" | "error" | "cancelled";

export interface SSEStartedEvent {
  event: "started";
  task_id: string;
}

export interface SSEProgressEvent {
  event: "progress";
  stage: string;
  percent: number;
}

export interface SSECompleteEvent {
  event: "complete";
  result: DeepSpecResult;
}

export interface SSEErrorEvent {
  event: "error";
  detail: string;
}

export interface SSECancelledEvent {
  event: "cancelled";
}

export type SSEEvent =
  | SSEStartedEvent
  | SSEProgressEvent
  | SSECompleteEvent
  | SSEErrorEvent
  | SSECancelledEvent;

// ─── Jira ─────────────────────────────────────────────────────────────────────

export interface JiraStatus {
  configured: boolean;
  connected?: boolean;
  server?: string;
  user?: string;
  error?: string;
  message?: string;
}

export interface JiraIssue {
  key: string;
  summary: string;
  description: string;
  status: string;
  issue_type: string;
  source: "REST" | "MCP";
}

export interface JiraCreateResult {
  key: string;
  url: string;
  status: string;
}

/** Lightweight snapshot of a Jira issue's metadata stored alongside the result for offline display. */
export interface JiraSourceMeta {
  summary: string;
  type: string;
  status?: string | null;
  priority?: string | null;
  labels?: string[];
}

export interface JiraPushPayload {
  mode?: "CREATE" | "UPDATE";
  issue_id?: string;
  project_key?: string;
  summary: string;
  description: string;
  issue_type?: string;
}

// ─── Jira Integration (new — via Common Backend) ──────────────────────────────

export interface JiraProjectDTO {
  id: string;
  key: string;
  name: string;
  type: string;
  avatarUrl: string | null;
}

export interface JiraIssueSummaryDTO {
  key: string;
  summary: string;
  type: string;
  typeIconUrl: string | null;
  parentKey?: string | null;
  parentSummary?: string | null;
  parentType?: string | null;
  priority: string | null;
  status: string | null;
  assignee: string | null;
  storyPoints: number | null;
  labels: string[];
  created: string | null;
  updated: string | null;
}

export interface JiraIssueListResponse {
  issues: JiraIssueSummaryDTO[];
  total: number;
  page: number;
  pageSize: number;
  nextPageToken?: string;
  isLast: boolean;
}

export interface NormalizedRequirement {
  title: string;
  description: string;
  acceptanceCriteria: string[];
  comments: Array<{
    id: string;
    author: string;
    body: string;
    created: string | null;
    links: Array<{
      url: string;
      text: string;
    }>;
    attachments: Array<{
      id: string;
      filename: string;
      mimeType: string;
      url: string;
      thumbnailUrl?: string;
      size: number;
    }>;
  }>;
  labels: string[];
  priority: string | null;
  storyPoints: number | null;
  attachments: Array<{
    id: string;
    filename: string;
    mimeType: string;
    url: string;
    thumbnailUrl?: string;
    size: number;
  }>;
  imageLinks: string[];
  metadata: Record<string, unknown>;
  rawText: string;
  source: string;
  sourceRef: string;
}

export interface BulkNormalizeResponse {
  requirements: NormalizedRequirement[];
  formattedText: string;
  totalImported: number;
}

// ─── Generation Settings ──────────────────────────────────────────────────────

export type LLMModel = string;

export interface GenerationConfig {
  providerId: string;
  llm_model: LLMModel;
  llm_temperature: number;
  gate_compliance_threshold: number;  // 0-100%, target quality gate score
  max_refinement_attempts: number;    // max iterations to reach threshold
  // Knowledge Base settings
  kb_enabled: boolean;                // whether to use knowledge base
  kb_project_id: string;              // primary KB ID (for backward compat)
  kb_project_ids: string[];           // array of selected KB IDs (can include "global")
  kb_include_global: boolean;         // include global knowledge (standards, guidelines)
  /** External connector data-source IDs (e.g. Azure AI Search). */
  kb_connector_ids?: string[];
  /** Template-required connector name (e.g. "Guidewire") — enables the
   *  domain-pack prompt hint on the backend. */
  required_kb_connector?: string | null;
  // Sector hint for domain detection
  sector_hint?: string;               // e.g. "bfsi", "mcs", "hls", "tmt"
  // Jira source issue tracking (for linking back when pushing to Jira)
  jira_source_issues?: string[];      // array of source Jira issue keys
  jira_source_types?: string[];       // parallel array of issue types ("Epic", "Story", ...)
  jira_source_meta?: Record<string, JiraSourceMeta>;  // issue details keyed by Jira key
}

export interface KnowledgeBase {
  id: string;
  external_id?: string;
  name: string;
  description?: string;
  domain?: string;
  document_count: number;
  created_at?: string;
}

/** @deprecated Use KnowledgeBase instead */
export type KBProject = KnowledgeBase;

export const DEFAULT_GENERATION_CONFIG: GenerationConfig = {
  providerId: "",  // populated at runtime from getDefaultLLMPickerValue()
  llm_model: "gemini-2.5-flash",
  llm_temperature: 1.0,
  gate_compliance_threshold: 80,
  max_refinement_attempts: 2,
  // Knowledge Base defaults
  kb_enabled: false,
  kb_project_id: "",
  kb_project_ids: [],
  kb_include_global: false,
  kb_connector_ids: [],
  required_kb_connector: null,
};
