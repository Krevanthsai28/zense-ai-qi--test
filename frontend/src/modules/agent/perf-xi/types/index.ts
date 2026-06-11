// ─── Top-level mode selection ────────────────────────────────────────────────

export type PerfXiMode = "workload" | "script-automation";
export type WorkloadFlow = "greenfield" | "brownfield";

// ─── Greenfield (BRD → Predictive Workload) ─────────────────────────────────

export interface GreenfieldConfig {
  brdFile?: File;
  brdFilePath?: string;
  frdFile?: File;
  apiSpecsFile?: File;
  architectureFile?: File;
  userStoriesFile?: File;
  screenFlowsFile?: File;
  nfrStrategyFile?: File;
  additionalContext?: string;
  geography?: string;
  projectName?: string;
  specifyApplication?: string;
  resetVectorStore: boolean;
  llmProviderId?: string;
  llmModel?: string;
  llmTemperature?: number;
  kbProjectIds?: string[];
}

export interface GreenfieldGapEntry {
  category: string;
  quality: "GREEN" | "AMBER" | "RED";
  items_extracted: number;
  minimum_expected: number;
  avg_relevance: number;
  action: string;
}

// ─── CPM Confidence Score (7-parameter ROC/AUC model from Layer 4) ───────────

export interface CpmConfidenceScore {
  score: number;
  operating_zone: "HIGH" | "MODERATE" | "LOW";
  roc_point: { tpr: number; fpr: number };
  parameter_breakdown: Array<{
    parameter: string;
    source: "BRD" | "DERIVED" | "DEFAULT";
    source_weight: number;
    importance: number;
    contribution: number;
  }>;
  validation_priority: string[];
  interpretation?: string;
}

export interface GreenfieldWorkloadModel {
  traffic_distribution?: {
    monthly_visitors?: { low: number; high: number };
    peak_hour_users?: { low: number; high: number };
    daily_visitors?: { low: number; high: number };
  };
  tps_bands?: {
    system_tps?: { min: number; avg: number; peak: number };
  };
  concurrency_model?: {
    concurrent_sessions?: { mid: number; high: number };
    active_connections?: { low: number; high: number };
    arrival_rate_per_sec?: { mid: number; high: number };
    session_duration_seconds?: number;
    session_duration_minutes?: number;
  };
  campaign_scenario?: {
    uplift_multiplier?: { low: number; high: number };
    campaign_peak_users?: { mid: number; high: number };
    campaign_concurrent_sessions?: { mid: number; high: number };
    campaign_tps?: { mid: number; high: number };
    note?: string;
  };
  hourly_distribution?: {
    peak_hour?: number;
    idle_hour?: number;
    hourly_breakdown?: Record<string, { tps?: number; visitors?: number }>;
  };
  daily_breakdown?: Record<
    string,
    { transactions: number; tps_mean: number; tps_peak_hour: number }
  >;
  transaction_mix?: {
    transactions?: Record<
      string,
      { share_pct: number; tps_mid: number; tps_peak: number; type?: string }
    >;
  };
  model_metadata?: { peak_window?: string };
  // ── CPM dual-path fields (new — populated by Layer 4 WorkloadEngine) ──────
  metadata?: {
    domain?: string;
    portal_type?: string;
    geography?: string;
    model_date?: string;
  };
  step0_domain_classification?: {
    portal_type: string;
    domain: string;
    geography: string;
    geography_tz?: string;
    geography_display?: string;
    peak_concentration: number;
    operational_users?: Array<{ role: string; concurrent: number; provenance?: string }>;
    india_api_ceiling: boolean;
    routing_path: string;
  };
  step1_parameter_block?: Record<string, unknown> & {
    confidence_score?: CpmConfidenceScore;
  };
  step2_steady_state?: {
    total_system_cu: number;
    total_applicant_cu?: number;
    operational_cu?: number;
    backend_tps: number;
    journey_workload: Array<{
      journey: string;
      split_pct: number;
      concurrent_users: number;
      tps: number;
      sla_tier: string;
    }>;
    algorithm?: string;
  };
  step3_burst_workload?: {
    model?: string;
    burst_multiplier: number;
    burst_multiplier_source?: string;
    mau?: number;
    festive_loggedin?: number;
    active_burst_cu?: number;
    total_burst_system_cu?: number;
    burst_applicant_cu?: number;
    steady_cu: number;
    burst_tps: number;
    steady_tps: number;
    burst_amplification_cu?: number;
    burst_amplification_tps?: number;
    journey_burst_breakdown?: Array<{
      journey: string;
      split_pct: number;
      burst_cu: number;
      steady_cu?: number;
      burst_tps: number;
      steady_tps?: number;
      sla_tier?: string;
      burst_flags?: string[];
    }>;
    burst_flags?: string[];
    india_api_ceiling_check?: { triggered: boolean; message: string } | null;
    formula?: string;
    burst_trigger?: string;
  };
  step4_master_workload_table?: Array<{
    journey: string;
    steady_cu: number;
    steady_tps: number;
    burst_cu: number;
    burst_tps: number;
    sla_tier: string;
    burst_flags: string[];
  }>;
  performance_test_targets?: Array<{
    test_type: string;
    concurrent_users: number;
    tps_target: number;
    duration_min: number;
    acceptance_gate: string;
    formula?: string;
  }>;
  confidence_score?: CpmConfidenceScore;
  model_notes?: string;
}

export interface GreenfieldTestScenario {
  scenario_id: string;
  name: string;
  type: string;
  objective: string;
  rationale: string;
  criticality: number;
  workload_profile?: {
    target_tps?: number;
    target_concurrent_users?: number;
    sustain_minutes?: number;
    ramp_up_minutes?: number;
    ramp_down_minutes?: number;
  };
  entry_criteria?: string[];
  exit_criteria?: string[];
  critical_transactions?: string[];
  load_basis?: "avg" | "peak" | "campaign";
}

export interface GreenfieldExplainability {
  executive_summary?: string;
  justification_narrative?: string;
  llm_narrative?: string;
  llm_assumptions_review?: string;
  confidence_section?: string;
  benchmark_rationale?: string;
  confidence_scores?: {
    overall?: {
      label: "HIGH" | "MEDIUM" | "LOW";
      score: number;
      brd_coverage_pct: number;
      benchmark_defaults_pct: number;
      critical_gap_present?: boolean;
    };
    sections?: Record<
      string,
      {
        label: "HIGH" | "MEDIUM" | "LOW";
        score: number;
        gap_quality: string;
        items_extracted: number;
        weight: number;
        critical?: boolean;
      }
    >;
  };
  model_metadata?: {
    application_type?: string;
    primary_pattern?: string;
    generated_at?: string;
    llm_model_used?: string;
  };
  journey_funnel?: Array<{
    journey: string;
    share_pct: number;
    cu: number;
    sess_min: number;
    tps_peak: number;
    sla: string;
    source: string;
  }>;
  parameter_confidence?: {
    score: number | null;
    label: string;
    operating_zone: string;
    roc_point?: { tpr: number; fpr: number };
    parameter_breakdown?: CpmConfidenceScore["parameter_breakdown"];
    validation_priority?: string[];
    source?: string;
  };
}

export interface GreenfieldFlaggedAssumption {
  assumption_id: string;
  category: string;
  name: string;
  value: string;
  original_value: string;
  provenance: string;
  source: string;
  rationale: string;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  requires_review: boolean;
  override_value: string | null;
  override_applied: boolean;
}

export interface GreenfieldResult {
  application_type?: string;
  primary_pattern?: string;
  workload_model: GreenfieldWorkloadModel;
  test_scenarios: GreenfieldTestScenario[];
  test_strategy_summary?: {
    total_scenarios: number;
    estimated_total_duration_hours: number;
    primary_pattern_basis?: string;
  };
  gap_analysis: {
    summary: {
      overall_completeness: string;
      completeness_score: number;
      green: number;
      amber: number;
      red: number;
      total_categories: number;
    };
    categories: Record<string, GreenfieldGapEntry>;
  };
  explainability: GreenfieldExplainability;
  pipeline_summary: {
    sections_read: number;
    chunks_indexed: number;
    extraction_categories: number;
    total_assumptions: number;
    flagged_for_review: number;
  };
  flagged_assumptions?: GreenfieldFlaggedAssumption[];
}

// ─── Brownfield (Real Traffic → Workload Model) ─────────────────────────────

export type BrownfieldSourceType = "apm" | "file";
export type BrownfieldApmTool = "elastic" | "datadog" | "splunk";

export interface BrownfieldApmConfig {
  tool: BrownfieldApmTool;
  // Elastic
  host?: string;
  api_key?: string;
  index_pattern?: string;
  start_time?: string;
  end_time?: string;
  // Datadog
  site?: string;
  app_key?: string;
  service?: string;
  // Splunk
  token?: string;
  index?: string;
}

export interface BrownfieldAnalysisSettings {
  idle_timeout: number;
  bot_filter: boolean;
  min_session: number;
  persona_max_k: number;
}

// ─── Manual persona journey definition ──────────────────────────────────────

export interface JourneyConfig {
  persona: string;
  steps: string[];
  think_time_ms: number;
}

// ─── Load Profile ─────────────────────────────────────────────────────────────

export interface PersonaAllocation {
  name: string;
  traffic_share_pct: number;
  allocated_vus: number;
  pacing_sec: number;
  iteration_rate: number;
  target_tps: number;
  recommended_think_ms: number;
  gaussian_think_ms: number;   // mean + sigma_factor × std  (= recommended_think_ms in auto mode)
  think_time_mean_ms: number;
  think_time_std_ms: number;
  journey_steps: string[];
  step_count: number;
}

export interface RampSchedulePoint {
  time_sec: number;
  total_vus: number;
}

export interface LoadProfile {
  mode: "auto" | "manual";
  total_vus: number;
  ramp_up_sec: number;
  steady_state_sec: number;
  ramp_down_sec: number;
  total_duration_sec: number;
  overall_target_tps: number;
  observed_tps_used: number;
  think_sigma_factor: number;       // Gaussian σ factor used (0 = mean only)
  think_override_min_ms: number | null;  // custom range lower bound (null = use trace data)
  think_override_max_ms: number | null;  // custom range upper bound
  allocations: PersonaAllocation[];
  ramp_schedule: RampSchedulePoint[];
}

export interface LoadProfileConfig {
  mode: "auto" | "manual";
  target_vu?: number;
  observed_tps: number;
  ramp_up_min: number;
  steady_state_min: number;
  ramp_down_min: number;
  think_sigma_factor?: number;       // Gaussian σ factor (0 = mean, 1 = 84th pct, 1.645 = 95th pct)
  think_override_min_ms?: number;    // custom think time lower bound — overrides trace data
  think_override_max_ms?: number;    // custom think time upper bound
  persona_model: BrownfieldResult["persona_model"];
  endpoints: BrownfieldEndpointStat[];
}

// ─── Brownfield config (includes persona mode) ───────────────────────────────

export interface BrownfieldConfig {
  sourceType: BrownfieldSourceType;
  apmConfig?: BrownfieldApmConfig;
  uploadFile?: File;
  uploadFilePath?: string;
  settings: BrownfieldAnalysisSettings;
  personaMode?: "auto" | "manual";
  journeys?: JourneyConfig[];
  llmProviderId?: string;
  llmModel?: string;
  llmTemperature?: number;
  kbProjectIds?: string[];
}

export interface BrownfieldEndpointStat {
  endpoint: string;
  count: number;
  error_count: number;
  error_rate: number;
  mean_ms: number;
  p50_ms: number;
  p90_ms: number;
  p99_ms: number;
  tps_mean: number;
  tps_peak_1h: number;
}

export interface BrownfieldDailyStat {
  date: string;
  count: number;
  tps_mean: number;
  tps_peak: number;
}

export interface BrownfieldPersona {
  name: string;
  sessions: number;
  share: number;
  dominant_path: string[];
  entry: string;
  exit: string;
  avg_steps: number;
  think_times: Record<string, { mean_ms: number; std_ms: number }>;
  concurrency_vu?: number;
}

export interface BrownfieldResult {
  transaction_model: {
    total: number;
    filtered: number;
    bot_count: number;
    error_count: number;
    obs_days: number;
    peak_tps_1h: number;
    peak_hour_label: string;
    peak_hour: number;
    idle_hour: number;
    load_shape: "DIURNAL" | "FLAT" | "SPIKE" | "RAMP" | "UNKNOWN";
    hourly_tps: Record<string, number>;
    daily_stats: BrownfieldDailyStat[];
    peak_day: BrownfieldDailyStat | Record<string, never>;
    endpoints: BrownfieldEndpointStat[];
  };
  persona_model: {
    available: boolean;
    reason?: string;
    total_sessions?: number;
    signal?: string;
    coverage?: number;
    detected_k?: number;
    max_k_searched?: number;
    personas?: BrownfieldPersona[];
  };
  source_type: BrownfieldSourceType;
  generated_at: string;
}

// ─── Script Automation (Journey → Performance Script) ───────────────────────

export type ScriptInputKind = "webapp" | "api" | "ui";
export type ScriptTool = "jmeter" | "k6" | "gatling" | "locust";

export interface ScriptAutomationConfig {
  journeyId: string;
  inputKind: ScriptInputKind;
  inputFile?: File;
  inputFilePath?: string;
  tool: ScriptTool;
  /** Optional CSV test data file */
  testDataFile?: File;
  /** Optional base URL for the application under test */
  baseUrl?: string;
  /** Optional HAR file recorded from browser DevTools (WebApp only) */
  harFile?: File;
  llmProviderId?: string;
  llmModel?: string;
  llmTemperature?: number;
}

// ── Agent 1.5 crawl types ─────────────────────────────────────────────────────

export interface CrawlConfig {
  journeyId: string;
  appUrl: string;
  username?: string;
  password?: string;
  llmModel?: string;
  llmTemperature?: number;
}

export type CrawlStatus = "idle" | "running" | "complete" | "error";

export interface CrawlResult {
  journey_id: string;
  steps_resolved: number;
  steps_unresolved: number;
  crawl_mode: "live" | "inference";
  enrichment: Record<string, unknown>;
  enrichment_url?: string;
}

// ── HAR auto-capture types ────────────────────────────────────────────────────

export interface HarCaptureConfig {
  journeyId: string;
  appUrl: string;
  username?: string;
  password?: string;
  timeoutMs?: number;
}

export interface HarCaptureResult {
  journey_id: string;
  app_url: string;
  entry_count: number;
  har_url: string;
}

// ── Agent 2 output types ─────────────────────────────────────────────────────

export interface ScriptLogicStepRequest {
  method?: string;
  endpoint?: string;
  headers?: Record<string, string>;
  payload?: Record<string, unknown>;
}

/** One step from Agent 2 — covers API, webapp, and UI step schemas */
export interface ScriptLogicStep {
  // API / webapp fields
  number?: number;
  action?: string;
  details?: string;
  think_time?: boolean;
  request?: ScriptLogicStepRequest;
  /** Data-entry interactions for steps with method=NONE */
  form_interactions?: Array<{
    field_name: string;
    locator: string;
    action: string;
    value_source: "csv" | "static" | "extracted";
    csv_column?: string;
    static_value?: string;
    extracted_var?: string;
  }>;
  extract?: Array<string | Record<string, unknown>>;
  validate?: string[];
  use?: string[];
  // UI-specific fields
  step_number?: number;
  transaction_name?: string;
  description?: string;
  page_url?: string;
  interactions?: Array<Record<string, unknown>>;
  form_fields?: Array<Record<string, unknown>>;
  think_time_seconds?: number;
  [key: string]: unknown;
}

/**
 * The full structured JSON produced by Agent 2.
 * Covers the API, webapp, and UI schemas — unused keys are passed through.
 */
export interface ScriptLogicJSON {
  journey_id?: string;
  journey_name?: string;
  input_kind?: string;
  // API / webapp top-level fields
  meta?: Record<string, unknown>;
  analysis?: Record<string, unknown>;
  base_url?: string;
  auth?: Record<string, unknown>;
  default_headers?: Record<string, string>;
  environments?: Array<Record<string, string>>;
  // Step arrays (one or the other, depending on input_kind)
  steps?: ScriptLogicStep[];     // API / webapp
  ui_steps?: ScriptLogicStep[];  // UI
  // Editable review sections
  correlation_points?: string[];
  dynamic_data?: string[];
  edge_cases?: string[];
  assumptions?: string[];
  [key: string]: unknown;
}

/** Response from POST /script-automation/logic */
export interface ScriptLogicPreview {
  journey_id: string;
  input_kind: ScriptInputKind;
  step_count: number;
  logic: ScriptLogicJSON;
  logic_json_url?: string;
}

export interface GeneratedFile {
  filename: string;
  size: number;
  description: string;
  download_url: string;
}

export interface ScriptAutomationResult {
  journey_id: string;
  project_name: string;
  round: string;
  input_kind: ScriptInputKind;
  tool: ScriptTool;
  files: GeneratedFile[];
  zip_url: string;
  logic_json_url?: string;
  generated_at: string;
}

// ─── UI / Run state ──────────────────────────────────────────────────────────

export type PerfXiStatus =
  | "idle"
  | "uploading"
  | "running"
  | "awaiting-approval"
  | "complete"
  | "error";

export interface PerfXiProgress {
  stage: string;
  percent: number;
  log: string[];
}

// ─── Script Fix (Agent 4: JMX Error Analysis & Regeneration) ───────────────────────────

export interface ScriptFixRequest {
  journeyId: string;
  tool: ScriptTool;
  errorLogs: string;
  envConfig?: string;
  approvedLogic?: Record<string, unknown>;
  jmxContent?: string;
  llmModel?: string;
  llmTemperature?: number;
}

export type ScriptFixSeverity = "ERROR" | "WARNING" | "INFO";

export interface ScriptFixResult {
  rootCause: string;
  rootCauseSeverity: ScriptFixSeverity;
  fixApplied: string[];
  journeyId: string;
  tool: ScriptTool;
  round: string;
  files: GeneratedFile[];
  zipUrl: string;
  logicJsonUrl?: string;
  generatedAt: string;
}

export type ScriptFixStatus = "idle" | "running" | "complete" | "error";
