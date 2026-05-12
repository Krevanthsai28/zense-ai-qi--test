// Payments Rail QE types — mirrors agents/payments-rail/backend/main.py models.

export type ScenarioCategory =
  | "happy_path"
  | "negative"
  | "boundary"
  | "regulatory"
  | "operational";

export interface Citation {
  doc: string;
  section?: string | null;
  url?: string | null;
}

export interface TestScenario {
  scenario_id: string;
  title: string;
  category: ScenarioCategory;
  rail: string;
  region: string;
  tags: string[];
  given: string;
  when: string;
  then: string;
  rule_references: string[];
  citations: Citation[];
  /** M8 guardrails — Confirmed / Inferred / To be confirmed */
  rail_confidence?: RailConfidence;
  /** M8 guardrails — User input / Static RAG / Dynamic RAG / Attachment */
  source_basis?: SourceBasis[];
  /** Warnings raised by the guardrail validator */
  warnings?: string[];
  /** Upstream provenance — present when chained from DeepSpeci/CaseGeni */
  upstream_story_id?: string | null;
  upstream_test_case_id?: string | null;
  casegeni_priority?: string | null;
  casegeni_scenario_type?: string | null;
}

export type RailConfidence = "Confirmed" | "Inferred" | "To be confirmed";
export type SourceBasis = "User input" | "Static RAG" | "Dynamic RAG" | "Attachment";

export interface UserStoryOut {
  id: string;
  title: string;
  as_a: string;
  i_want: string;
  so_that: string;
  acceptance_criteria: string[];
}

export interface DetectedContext {
  rails: string[];
  regions: string[];
  message_formats: string[];
  compliance_packs: string[];
}

export interface GapAnalysisDuplicate {
  existing_id: string | null;
  existing_title: string;
  generated_id: string;
  generated_title: string;
  similarity: number;
}

export interface GapAnalysisNewCoverage {
  scenario_id: string;
  title: string;
  category: ScenarioCategory;
}

export interface GapAnalysisUncovered {
  external_id: string | null;
  title: string;
  source_row?: number | null;
}

export interface GapAnalysisStats {
  existing_count: number;
  generated_count: number;
  duplicate_count: number;
  new_coverage_count: number;
  uncovered_count: number;
}

export interface GapAnalysis {
  duplicates: GapAnalysisDuplicate[];
  new_coverage: GapAnalysisNewCoverage[];
  uncovered_existing: GapAnalysisUncovered[];
  stats: GapAnalysisStats;
}

export interface KBChunk {
  project_id: string;
  chunk: string;
  source?: string | null;
  score?: number | null;
}

export interface PaymentsRailResult {
  task_id: string;
  user_story: UserStoryOut;
  /** All DeepSpeci-derived stories (or single drafted story when upstream is disabled) */
  user_stories?: UserStoryOut[];
  detected_context: DetectedContext;
  scenarios: TestScenario[];
  scenario_coverage_matrix: Record<string, string[]>;
  gap_analysis?: GapAnalysis | null;
  kb_chunks?: KBChunk[] | null;
  upstream_meta?: UpstreamMeta;
}

export interface UpstreamMeta {
  enabled: boolean;
  deepspeci: { called: boolean; ok: boolean; story_count: number };
  casegeni: { called: boolean; ok: boolean; test_case_count: number };
}

export interface AttachmentRef {
  upload_id: string;
  kind?: string;
}

export interface UploadResponse {
  upload_id: string;
  filename: string;
  test_case_count: number;
  warnings: string[];
  preview: { external_id: string | null; title: string; tags: string[] }[];
}

export interface ChatTranscriptMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface ScenarioPatch {
  action: "add" | "update" | "remove";
  scenario_id: string;
  scenario?: TestScenario;
}

export interface ChatResult {
  assistant_message: string;
  scenario_patches: ScenarioPatch[];
  story_patch?: UserStoryOut | null;
}

export interface DeepSpeciStoryLite {
  id?: string | null;
  title?: string | null;
  refined_requirement?: string | null;
  acceptance_criteria?: string[];
}

export interface PaymentsRailRunConfig {
  rails: string[];
  regions: string[];
  message_formats: string[];
  compliance_packs: string[];
  max_scenarios: number;
  use_llm: boolean;
}

export interface PaymentsRailBackendConfig {
  rails: string[];
  regions: string[];
  rails_by_region?: Record<string, string[]>;
  message_formats: string[];
  compliance_packs: { id: string; name: string; regions: string[] }[];
  scenario_categories: ScenarioCategory[];
  max_scenarios_default: number;
}

// ─── SSE Event shapes ────────────────────────────────────────────────────────

export type PaymentsRailSSEEvent =
  | { event: "started"; task_id: string }
  | {
      event: "progress";
      stage: string;
      percent: number;
      detail?: string;
      [k: string]: unknown;
    }
  | { event: "complete"; result: PaymentsRailResult; task_id?: string }
  | { event: "error"; detail: string }
  | { event: "cancelled"; task_id?: string }
  | { event: "warning"; stage?: string; detail?: string }
  | { event: "validation_error"; task_id?: string; detail: string };

export type ChatSSEEvent =
  | { event: "started"; task_id: string }
  | { event: "progress"; stage: string; percent: number; detail?: string }
  | { event: "complete"; result: ChatResult; task_id?: string }
  | { event: "error"; detail: string }
  | { event: "cancelled"; task_id?: string };
