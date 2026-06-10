import {
  executeAgent,
  executeAgentMultipart,
  getCurrentPipelineRunId,
} from "@/lib/agentClient";
import type {
  BrownfieldConfig,
  BrownfieldResult,
  CrawlConfig,
  CrawlResult,
  GreenfieldConfig,
  GreenfieldResult,
  HarCaptureConfig,
  HarCaptureResult,
  LoadProfile,
  LoadProfileConfig,
  ScriptAutomationConfig,
  ScriptAutomationResult,
  ScriptLogicPreview,
} from "../types";

const BASE_URL =
  process.env.NEXT_PUBLIC_PERFXI_URL ?? "http://localhost:8008";

/**
 * Normalise string-list fields that some LLMs (e.g. Claude) return as arrays
 * of objects instead of arrays of strings. Converts each item to a compact
 * string so StringListEditor can render and edit them without crashing.
 */
function normaliseStringArray(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    if (typeof item === "string") return item;
    if (item === null || item === undefined) return "";
    return JSON.stringify(item);
  });
}

function normaliseLogic(preview: ScriptLogicPreview): ScriptLogicPreview {
  const logic = preview.logic;
  if (!logic) return preview;
  return {
    ...preview,
    logic: {
      ...logic,
      correlation_points: normaliseStringArray(logic.correlation_points),
      dynamic_data: normaliseStringArray(logic.dynamic_data),
      edge_cases: normaliseStringArray(logic.edge_cases),
      assumptions: normaliseStringArray(logic.assumptions),
    },
  };
}

function getOptionalRunId(): string | undefined {
  return getCurrentPipelineRunId() ?? undefined;
}

// ─── Greenfield ──────────────────────────────────────────────────────────────

export async function runGreenfield(config: GreenfieldConfig): Promise<GreenfieldResult> {
  if (!config.brdFile && !config.brdFilePath) {
    throw new Error("BRD file or file path is required for the Greenfield flow");
  }

  const form = new FormData();
  if (config.brdFile) {
    form.append("brd", config.brdFile);
  } else if (config.brdFilePath) {
    form.append("brd_path", config.brdFilePath);
  }
  form.append("reset_vector_store", String(config.resetVectorStore));

  // Optional supplementary documents
  if (config.frdFile) form.append("frd", config.frdFile);
  if (config.apiSpecsFile) form.append("api_specs", config.apiSpecsFile);
  if (config.architectureFile) form.append("architecture", config.architectureFile);
  if (config.userStoriesFile) form.append("user_stories", config.userStoriesFile);
  if (config.screenFlowsFile) form.append("screen_flows", config.screenFlowsFile);
  if (config.nfrStrategyFile) form.append("nfr_strategy", config.nfrStrategyFile);
  if (config.additionalContext) form.append("additional_context", config.additionalContext);
  if (config.geography) form.append("geography", config.geography);
  if (config.projectName) form.append("project_name", config.projectName);
  if (config.specifyApplication) form.append("specify_application", config.specifyApplication);

  const kbIds = config.kbProjectIds ?? [];
  form.append("kb_enabled", String(kbIds.length > 0));
  form.append("kb_project_ids", kbIds.length > 0 ? kbIds.join(",") : "global");

  if (config.llmModel) form.append("llm_model", config.llmModel);
  if (config.llmTemperature !== undefined)
    form.append("llm_temperature", String(config.llmTemperature));

  const result = await executeAgentMultipart<GreenfieldResult>({
    agentCode: "perf-xi",
    subPath: "greenfield",
    runId: getOptionalRunId(),
    formData: form,
  });
  return result.data;
}

// ─── Brownfield ──────────────────────────────────────────────────────────────

export async function runBrownfield(config: BrownfieldConfig): Promise<BrownfieldResult> {
  const form = new FormData();
  form.append("source_type", config.sourceType);
  form.append("settings", JSON.stringify(config.settings));
  form.append("persona_mode", config.personaMode ?? "auto");
  if (config.personaMode === "manual" && config.journeys?.length) {
    form.append("journeys", JSON.stringify(config.journeys));
  }

  if (config.sourceType === "file") {
    if (!config.uploadFile) {
      throw new Error("A traffic log file is required for file-based analysis");
    }
    form.append("file", config.uploadFile);
  } else {
    if (!config.apmConfig) {
      throw new Error("APM connection settings are required");
    }
    form.append("apm", JSON.stringify(config.apmConfig));
  }

  const kbIds = config.kbProjectIds ?? [];
  form.append("kb_enabled", String(kbIds.length > 0));
  form.append("kb_project_ids", kbIds.length > 0 ? kbIds.join(",") : "global");

  if (config.llmModel) form.append("llm_model", config.llmModel);
  if (config.llmTemperature !== undefined)
    form.append("llm_temperature", String(config.llmTemperature));

  const result = await executeAgentMultipart<BrownfieldResult>({
    agentCode: "perf-xi",
    subPath: "brownfield",
    runId: getOptionalRunId(),
    formData: form,
  });
  return result.data;
}
// ─── Load Profile ─────────────────────────────────────────────────────────────

export async function generateLoadProfile(config: LoadProfileConfig): Promise<LoadProfile> {
  const body = {
    mode: config.mode,
    target_vu: config.target_vu ?? null,
    observed_tps: config.observed_tps,
    ramp_up_min: config.ramp_up_min,
    steady_state_min: config.steady_state_min,
    ramp_down_min: config.ramp_down_min,
    think_sigma_factor: config.think_sigma_factor ?? 0,
    think_override_min_ms: config.think_override_min_ms ?? null,
    think_override_max_ms: config.think_override_max_ms ?? null,
    persona_model: config.persona_model,
    endpoints: config.endpoints,
  };

  const res = await fetch(`${BASE_URL}/brownfield/load-profile`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const detail = (await res.text().catch(() => "")) || `Load profile generation failed: ${res.status}`;
    throw new Error(detail);
  }

  return res.json() as Promise<LoadProfile>;
}

// ─── Script Automation — Step 1: logic generation (multipart) ─────────────

export async function generateScriptLogic(
  config: ScriptAutomationConfig,
): Promise<ScriptLogicPreview> {
  if (!config.inputFile && !config.inputFilePath) {
    throw new Error("A journey input file or file path is required");
  }

  const form = new FormData();
  form.append("journey_id", config.journeyId);
  form.append("input_kind", config.inputKind);
  if (config.inputFile) {
    form.append("file", config.inputFile);
  } else if (config.inputFilePath) {
    form.append("file_path", config.inputFilePath);
  }
  if (config.testDataFile) form.append("test_data_file", config.testDataFile);
  if (config.baseUrl) form.append("base_url", config.baseUrl);
  // HAR file (WebApp only) — manually uploaded by the user
  if (config.inputKind === "webapp" && config.harFile)
    form.append("har_file", config.harFile);
  if (config.llmModel) form.append("llm_model", config.llmModel);
  if (config.llmTemperature !== undefined)
    form.append("llm_temperature", String(config.llmTemperature));

  const result = await executeAgentMultipart<ScriptLogicPreview>({
    agentCode: "perf-xi",
    subPath: "script-logic",
    runId: getOptionalRunId(),
    formData: form,
  });
  return normaliseLogic(result.data);
}

// ─── Script Automation — HAR capture via Playwright ─────────────────────────

/**
 * Launch headless Chromium on the backend, navigate to appUrl, optionally log in,
 * and record a .har file into the journey workspace.
 * The captured HAR is auto-loaded by Agent 2 on the next generateScriptLogic() call.
 * Credentials are sent over HTTPS and never stored by the frontend.
 */
export async function captureHar(config: HarCaptureConfig): Promise<HarCaptureResult> {
  const body: Record<string, unknown> = {
    journey_id: config.journeyId,
    app_url: config.appUrl,
  };
  if (config.username) body.username = config.username;
  if (config.password) body.password = config.password;
  if (config.timeoutMs) body.timeout_ms = config.timeoutMs;

  const result = await executeAgent<HarCaptureResult>({
    agentCode: "perf-xi",
    subPath: "script-capture-har",
    runId: getOptionalRunId(),
    input: body,
  });
  return result.data;
}

// ─── Script Automation — Step 1.5: crawl enrichment ──────────────────────────

export async function crawlApplication(config: CrawlConfig): Promise<CrawlResult> {
  const body: Record<string, unknown> = {
    journey_id: config.journeyId,
    app_url: config.appUrl,
  };
  // Credentials travel in the request body over HTTPS — never stored
  if (config.username) body.username = config.username;
  if (config.password) body.password = config.password;
  if (config.llmModel) body.llm_model = config.llmModel;
  if (config.llmTemperature !== undefined) body.llm_temperature = config.llmTemperature;

  const result = await executeAgent<CrawlResult>({
    agentCode: "perf-xi",
    subPath: "script-crawl",
    runId: getCurrentPipelineRunId() ?? undefined,
    input: body,
  });
  return result.data;
}

// ─── Script Automation — Step 2: bundle generation (JSON) ─────────────────

export async function generateScriptBundle(
  journeyId: string,
  tool: ScriptAutomationConfig["tool"],
  approvedLogic: Record<string, unknown>,
  options?: { model?: string; temperature?: number },
  crawlEnrichment?: Record<string, unknown>,
): Promise<ScriptAutomationResult> {
  const body: Record<string, unknown> = {
    journey_id: journeyId,
    tool,
    approved_logic: approvedLogic,
  };
  if (crawlEnrichment) body.crawl_enrichment = crawlEnrichment;
  if (options?.model) body.llm_model = options.model;
  if (options?.temperature !== undefined) body.llm_temperature = options.temperature;

  const result = await executeAgent<ScriptAutomationResult>({
    agentCode: "perf-xi",
    subPath: "script-generate",
    runId: getCurrentPipelineRunId() ?? undefined,
    input: body,
  });
  return result.data;
}

// ─── Script Fix — Agent 4: Analyse errors, fix logic, regenerate bundle ─────────────────

export async function fixAndRegenerateScript(
  req: import("../types").ScriptFixRequest,
): Promise<import("../types").ScriptFixResult> {
  const body: Record<string, unknown> = {
    journey_id: req.journeyId,
    tool: req.tool,
    error_logs: req.errorLogs,
    env_config: req.envConfig ?? null,
    approved_logic: req.approvedLogic ?? null,
    jmx_content: req.jmxContent ?? null,
  };
  if (req.llmModel) body.llm_model = req.llmModel;
  if (req.llmTemperature !== undefined) body.llm_temperature = req.llmTemperature;

  const result = await executeAgent<{
    root_cause: string;
    root_cause_severity: string;
    fix_applied: string[];
    journey_id: string;
    tool: string;
    round: string;
    files: import("../types").GeneratedFile[];
    zip_url: string;
    logic_json_url?: string;
    generated_at: string;
  }>({
    agentCode: "perf-xi",
    subPath: "script-fix",
    runId: getCurrentPipelineRunId() ?? undefined,
    input: body,
  });

  const d = result.data;
  return {
    rootCause: d.root_cause,
    rootCauseSeverity: (d.root_cause_severity as import("../types").ScriptFixSeverity) ?? "ERROR",
    fixApplied: Array.isArray(d.fix_applied) ? d.fix_applied : [],
    journeyId: d.journey_id,
    tool: d.tool as import("../types").ScriptTool,
    round: d.round,
    files: d.files ?? [],
    zipUrl: d.zip_url,
    logicJsonUrl: d.logic_json_url,
    generatedAt: d.generated_at,
  };
}

/**
 * Resolve a backend-relative download URL into an absolute URL the
 * browser can fetch directly. Still points at the upstream perf-xi service
 * for static asset downloads — no LLM credentials involved.
 */
export function resolveDownloadUrl(path: string): string {
  if (!path) return "";
  if (/^https?:\/\//i.test(path)) return path;
  return `${BASE_URL}${path.startsWith("/") ? "" : "/"}${path}`;
}

// ─── Health ──────────────────────────────────────────────────────────────────

export async function checkHealth(): Promise<{ status: string }> {
  const res = await fetch(`${BASE_URL}/health`);
  if (!res.ok) throw new Error("Perf-Xi service unreachable");
  return res.json();
}

// ─── Knowledge Base (untouched — direct upstream calls) ──────────────────

export interface KBProject {
  id: string;
  name: string;
  description?: string;
  domain?: string;
  document_count?: number;
}

export interface KBCreateProjectRequest {
  external_id: string;
  name: string;
  description?: string;
  domain?: string;
}

export interface KBBulkSaveItem {
  title: string;
  content: string;
  content_type?: string;
  external_id?: string;
  external_url?: string;
  metadata?: Record<string, unknown>;
}

export interface KBBulkSaveRequest {
  project_id: string;
  agent_source?: string;
  items: KBBulkSaveItem[];
  skip_duplicates?: boolean;
  integration?: {
    embedding_provider?: string;
    azure_endpoint?: string;
    azure_api_key?: string;
    azure_model?: string;
    google_api_key?: string;
    google_model?: string;
  };
}

export async function fetchKBProjects(): Promise<KBProject[]> {
  try {
    const res = await fetch(`${BASE_URL}/kb/projects`);
    if (!res.ok) {
      console.warn(`[KB] Failed to fetch projects: ${res.status}`);
      return [];
    }
    const data = await res.json();
    return data.projects ?? [];
  } catch (err) {
    console.warn("[KB] Failed to fetch projects:", err);
    return [];
  }
}

export async function createKBProject(
  request: KBCreateProjectRequest,
): Promise<{ success: boolean; project?: KBProject; error?: string }> {
  try {
    const res = await fetch(`${BASE_URL}/kb/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    const data = await res.json();
    if (data.error) return { success: false, error: data.error };
    return { success: true, project: data.project };
  } catch (err) {
    console.error("[KB] Failed to create project:", err);
    return { success: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

export async function bulkSaveKBItems(
  request: KBBulkSaveRequest,
): Promise<{ success: boolean; created?: number; updated?: number; skipped?: number; error?: string }> {
  try {
    const res = await fetch(`${BASE_URL}/kb/items/bulk`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    const data = await res.json();
    if (data.error) return { success: false, error: data.error };
    return {
      success: true,
      created: data.items_created ?? data.created,
      updated: data.items_updated,
      skipped: data.items_skipped ?? data.skipped,
    };
  } catch (err) {
    console.error("[KB] Failed to bulk save items:", err);
    return { success: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}
