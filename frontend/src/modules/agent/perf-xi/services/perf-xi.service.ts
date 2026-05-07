import { getLLMConfigForProvider, getDefaultLLMConfig, getEvaluationLLMConfig } from "@/modules/integrations/services/integration.service";
import { proxyUpload } from "@/lib/proxy-upload";
import type {
  BrownfieldConfig,
  BrownfieldResult,
  GreenfieldConfig,
  GreenfieldResult,
  LoadProfile,
  LoadProfileConfig,
  ScriptAutomationConfig,
  ScriptAutomationResult,
  ScriptLogicPreview,
} from "../types";

const BASE_URL =
  process.env.NEXT_PUBLIC_PERFXI_URL ?? "http://localhost:8008";

// Map our internal provider IDs to perf-xi backend provider strings.
// Backend perf-xi (greenfield_workload/layer2/llm_client.py) supports:
//   anthropic | openai | google | github_copilot | ollama | azure_foundry
const PROVIDER_MAP: Record<string, string> = {
  claude: "anthropic",
  openai: "openai",
  gemini: "google",
  "azure-foundry": "azure_foundry",
  llama: "ollama",
  mistral: "ollama",
  cohere: "openai",
};

/**
 * Append LLM override fields directly onto a FormData object.
 * Mirrors the pattern used by DeepSpeci — individual named fields, not a JSON blob.
 */
function appendLLMFields(
  form: FormData,
  providerId?: string,
  modelOverride?: string,
  tempOverride?: number,
): void {
  const cfg = (providerId ? getLLMConfigForProvider(providerId) : null) ?? getDefaultLLMConfig();
  if (!cfg) return;

  const model = modelOverride ?? cfg.model;
  const temperature = tempOverride ?? 1.0;
  const isAzure = cfg.providerId === "azure-foundry";

  form.append("llm_provider", PROVIDER_MAP[cfg.providerId] ?? "openai");
  form.append("llm_model", model);
  form.append("llm_api_key", cfg.apiKey);
  form.append("llm_temperature", String(temperature));

  if (isAzure && cfg.endpoint) {
    form.append("llm_endpoint", cfg.endpoint);
  }

  // Evaluation model (LLM-as-a-Judge for confidence scoring)
  const evalCfg = getEvaluationLLMConfig();
  if (evalCfg) {
    const PROV_MAP: Record<string, string> = { claude: "anthropic", openai: "openai", gemini: "google", "azure-foundry": "azure_foundry", llama: "ollama", mistral: "ollama" };
    form.append("eval_llm_provider", PROV_MAP[evalCfg.providerId] ?? "openai");
    form.append("eval_llm_model", evalCfg.model);
    form.append("eval_llm_api_key", evalCfg.apiKey);
    if (evalCfg.providerId === "azure-foundry" && evalCfg.endpoint) {
      form.append("eval_llm_endpoint", evalCfg.endpoint);
    }
  }
}

/**
 * Build LLM fields as a plain Record (for use with the proxy BFF).
 */
function buildLLMFields(
  providerId?: string,
  modelOverride?: string,
  tempOverride?: number,
): Record<string, string> {
  const cfg = (providerId ? getLLMConfigForProvider(providerId) : null) ?? getDefaultLLMConfig();
  if (!cfg) return {};

  const model = modelOverride ?? cfg.model;
  const temperature = tempOverride ?? 1.0;
  const isAzure = cfg.providerId === "azure-foundry";

  const fields: Record<string, string> = {
    llm_provider: PROVIDER_MAP[cfg.providerId] ?? "openai",
    llm_model: model,
    llm_api_key: cfg.apiKey,
    llm_temperature: String(temperature),
  };

  if (isAzure && cfg.endpoint) {
    fields.llm_endpoint = cfg.endpoint;
  }

  const evalCfg = getEvaluationLLMConfig();
  if (evalCfg) {
    const PROV_MAP: Record<string, string> = { claude: "anthropic", openai: "openai", gemini: "google", "azure-foundry": "azure_foundry", llama: "ollama", mistral: "ollama" };
    fields.eval_llm_provider = PROV_MAP[evalCfg.providerId] ?? "openai";
    fields.eval_llm_model = evalCfg.model;
    fields.eval_llm_api_key = evalCfg.apiKey;
    if (evalCfg.providerId === "azure-foundry" && evalCfg.endpoint) {
      fields.eval_llm_endpoint = evalCfg.endpoint;
    }
  }

  return fields;
}

async function parseError(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { detail?: string; error?: string };
    return body.detail ?? body.error ?? fallback;
  } catch {
    return fallback;
  }
}

// ─── Greenfield ──────────────────────────────────────────────────────────────

export async function runGreenfield(config: GreenfieldConfig): Promise<GreenfieldResult> {
  // Filepath mode: proxy through BFF (server-to-server, bypasses DLP)
  if (config.brdFilePath) {
    const kbIds = config.kbProjectIds ?? [];
    return proxyUpload<GreenfieldResult>({
      targetUrl: `${BASE_URL}/greenfield/run`,
      files: { brd: config.brdFilePath },
      fields: {
        reset_vector_store: String(config.resetVectorStore),
        kb_enabled: String(kbIds.length > 0),
        kb_project_ids: kbIds.length > 0 ? kbIds.join(",") : "global",
        ...buildLLMFields(config.llmProviderId, config.llmModel, config.llmTemperature),
      },
    });
  }

  if (!config.brdFile) {
    throw new Error("BRD file is required for the Greenfield flow");
  }

  const form = new FormData();
  form.append("brd", config.brdFile);
  form.append("reset_vector_store", String(config.resetVectorStore));
  appendLLMFields(form, config.llmProviderId, config.llmModel, config.llmTemperature);

  // KB retrieval fields
  const kbIds = config.kbProjectIds ?? [];
  form.append("kb_enabled", String(kbIds.length > 0));
  form.append("kb_project_ids", kbIds.length > 0 ? kbIds.join(",") : "global");

  const res = await fetch(`${BASE_URL}/greenfield/run`, {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    throw new Error(await parseError(res, `Greenfield run failed: ${res.status}`));
  }

  return res.json() as Promise<GreenfieldResult>;
}

// ─── Brownfield ──────────────────────────────────────────────────────────────

export async function runBrownfield(config: BrownfieldConfig): Promise<BrownfieldResult> {
  // Filepath mode: proxy through BFF
  if (config.sourceType === "file" && config.uploadFilePath) {
    const bfKbIds = config.kbProjectIds ?? [];
    const proxyFields: Record<string, string> = {
      source_type: config.sourceType,
      settings: JSON.stringify(config.settings),
      persona_mode: config.personaMode ?? "auto",
      kb_enabled: String(bfKbIds.length > 0),
      kb_project_ids: bfKbIds.length > 0 ? bfKbIds.join(",") : "global",
      ...buildLLMFields(config.llmProviderId, config.llmModel, config.llmTemperature),
    };
    if (config.personaMode === "manual" && config.journeys?.length) {
      proxyFields.journeys = JSON.stringify(config.journeys);
    }
    return proxyUpload<BrownfieldResult>({
      targetUrl: `${BASE_URL}/brownfield/analyze`,
      files: { file: config.uploadFilePath },
      fields: proxyFields,
    });
  }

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

  appendLLMFields(form, config.llmProviderId, config.llmModel, config.llmTemperature);

  // KB retrieval fields
  const bfKbIds = config.kbProjectIds ?? [];
  form.append("kb_enabled", String(bfKbIds.length > 0));
  form.append("kb_project_ids", bfKbIds.length > 0 ? bfKbIds.join(",") : "global");

  const res = await fetch(`${BASE_URL}/brownfield/analyze`, {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    throw new Error(await parseError(res, `Brownfield analysis failed: ${res.status}`));
  }

  return res.json() as Promise<BrownfieldResult>;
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
    throw new Error(await parseError(res, `Load profile generation failed: ${res.status}`));
  }

  return res.json() as Promise<LoadProfile>;
}

// ─── Script Automation ───────────────────────────────────────────────────────

/**
 * Normalise string-list fields that some LLMs (e.g. Claude) return as arrays
 * of objects instead of arrays of strings.  Converts each item to a compact
 * string so StringListEditor can render and edit them without crashing.
 */
function normaliseStringArray(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    if (typeof item === "string") return item;
    if (item === null || item === undefined) return "";
    // Object → compact JSON so the user can see and edit the value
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
      dynamic_data:        normaliseStringArray(logic.dynamic_data),
      edge_cases:          normaliseStringArray(logic.edge_cases),
      assumptions:         normaliseStringArray(logic.assumptions),
    },
  };
}

/**
 * Step 1: upload the journey input + generate the script logic preview
 * (Agent 2 in the backend prompt orchestrator).
 */
export async function generateScriptLogic(
  config: ScriptAutomationConfig,
): Promise<ScriptLogicPreview> {
  // Filepath mode: proxy through BFF
  if (config.inputFilePath) {
    const data = await proxyUpload<ScriptLogicPreview>({
      targetUrl: `${BASE_URL}/script-automation/logic`,
      files: { file: config.inputFilePath },
      fields: {
        journey_id: config.journeyId,
        input_kind: config.inputKind,
        ...buildLLMFields(config.llmProviderId, config.llmModel, config.llmTemperature),
      },
    });
    return normaliseLogic(data);
  }

  if (!config.inputFile) {
    throw new Error("A journey input file is required");
  }

  const form = new FormData();
  form.append("journey_id", config.journeyId);
  form.append("input_kind", config.inputKind);
  form.append("file", config.inputFile);
  appendLLMFields(form, config.llmProviderId, config.llmModel, config.llmTemperature);

  const res = await fetch(`${BASE_URL}/script-automation/logic`, {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    throw new Error(await parseError(res, `Script logic generation failed: ${res.status}`));
  }

  const data = await res.json() as ScriptLogicPreview;
  return normaliseLogic(data);
}

/**
 * Step 2: after the user APPROVES the script logic (with optional edits),
 * generate the tool-specific script bundle (Agent 3).
 * `approvedLogic` is the full, possibly-edited Agent 2 JSON that the user approved.
 */
export async function generateScriptBundle(
  journeyId: string,
  tool: ScriptAutomationConfig["tool"],
  approvedLogic: Record<string, unknown>,
  options?: { providerId?: string; model?: string; temperature?: number },
): Promise<ScriptAutomationResult> {
  const cfg = (options?.providerId ? getLLMConfigForProvider(options.providerId) : null)
    ?? getDefaultLLMConfig();
  const isAzure = cfg?.providerId === "azure-foundry";

  const body: Record<string, unknown> = {
    journey_id:    journeyId,
    tool,
    approved_logic: approvedLogic,
    ...(cfg
      ? {
          llm_provider:    PROVIDER_MAP[cfg.providerId] ?? "openai",
          llm_model:       options?.model ?? cfg.model,
          llm_api_key:     cfg.apiKey,
          llm_temperature: options?.temperature ?? 1.0,
          ...(isAzure && cfg.endpoint && {
            llm_endpoint: cfg.endpoint,
          }),
        }
      : {}),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 660_000); // 11 min — slightly beyond backend 600s timeout

  const res = await fetch(`${BASE_URL}/script-automation/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: controller.signal,
  }).catch((err: unknown) => {
    clearTimeout(timer);
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error("Script generation timed out (>10 min). Try reducing the number of endpoints or use a faster model.");
    }
    throw err;
  });
  clearTimeout(timer);

  if (!res.ok) {
    throw new Error(await parseError(res, `Script bundle generation failed: ${res.status}`));
  }

  return res.json() as Promise<ScriptAutomationResult>;
}

/**
 * Resolve a backend-relative download URL into an absolute URL the
 * browser can fetch directly.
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

// ─── Knowledge Base ───────────────────────────────────────────────────────────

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

/**
 * Fetch available Knowledge Base projects
 */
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

/**
 * Create a new Knowledge Base project
 */
export async function createKBProject(request: KBCreateProjectRequest): Promise<{ success: boolean; project?: KBProject; error?: string }> {
  try {
    const res = await fetch(`${BASE_URL}/kb/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    const data = await res.json();
    if (data.error) {
      return { success: false, error: data.error };
    }
    return { success: true, project: data.project };
  } catch (err) {
    console.error("[KB] Failed to create project:", err);
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}

/**
 * Bulk save performance findings to a Knowledge Base project
 */
export async function bulkSaveKBItems(request: KBBulkSaveRequest): Promise<{ success: boolean; created?: number; updated?: number; skipped?: number; error?: string }> {
  try {
    const res = await fetch(`${BASE_URL}/kb/items/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    const data = await res.json();
    if (data.error) {
      return { success: false, error: data.error };
    }
    return { success: true, created: data.items_created ?? data.created, updated: data.items_updated, skipped: data.items_skipped ?? data.skipped };
  } catch (err) {
    console.error("[KB] Failed to bulk save items:", err);
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}
