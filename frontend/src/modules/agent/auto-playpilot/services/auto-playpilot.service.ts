import type {
  ProjectConfig,
  SaveConfigResponse,
  GenerateProjectResponse,
  ListConfigsResponse,
  ListProjectsResponse,
  ApplyFix,
  ApplyFixesResponse,
  DiscoverTestsResponse,
  ExecutionOptions,
  StartExecutionResponse,
  ExecutionDetail,
  ExecutionHistoryResponse,
} from "../types";
import {
  executeAgent,
  executeAgentMultipart,
  getCurrentPipelineRunId,
  getScopeHeaders,
} from "@/lib/agentClient";
import {
  listKBProjects,
  createKBProject as createKBProjectBackend,
  bulkSaveKBItems as bulkSaveKBItemsBackend,
} from "@/lib/kbClient";

const BASE_URL =
  process.env.NEXT_PUBLIC_AUTOPLAYPILOT_URL ?? "http://localhost:8002";

// ─── Health ──────────────────────────────────────────────────────────────────

export async function checkHealth(): Promise<{
  status: string;
  version: string;
  timestamp: string;
}> {
  const res = await fetch(`${BASE_URL}/api/health`);
  if (!res.ok) throw new Error(`Health check failed: ${res.status}`);
  return res.json();
}

// ─── Save Config ─────────────────────────────────────────────────────────────

/**
 * Save the auto-playpilot project configuration through the Node backend.
 * The backend forwards the multipart payload to the upstream service with
 * tenant LLM credentials injected as form fields.
 *
 * NOTE: filePathMode (server-side file reads, a corporate DLP workaround) is
 * not supported through the backend execute-multipart endpoint — files must be
 * provided as `File` objects.
 */
export async function saveConfig(
  config: ProjectConfig,
  testCaseFiles: File[],
  testDataFiles: File[],
  // TODO: backend enhancement needed — API doc files not yet supported by backend
  _apiDocFiles: File[],
): Promise<SaveConfigResponse> {
  if (config.filePathMode) {
    throw new Error(
      "filePathMode is not supported through the backend yet — please attach files directly.",
    );
  }

  const form = new FormData();

  const effectiveMode = config.mode;

  // Auto-generate appName/projectName — backend requires these fields
  const autoName = `${config.framework.toLowerCase()}-${config.language.toLowerCase().replace("#", "sharp")}-${effectiveMode}-${Date.now()}`;
  form.append("appName", autoName);
  form.append("projectName", autoName);

  // Send mode to backend so it knows if test case files are required
  form.append("mode", effectiveMode);

  form.append("framework", config.framework);
  form.append("language", config.language);

  // Backend accepts a single testType — join multi-select for now
  const testType = config.testTypes.length > 0 ? config.testTypes.join(",") : "Web UI";
  form.append("testType", testType);
  // Also send testTypes as array for display purposes
  config.testTypes.forEach((t) => form.append("testTypes", t));

  config.reports.forEach((r) => form.append("reports", r));

  if (config.pipeline) form.append("pipeline", config.pipeline);
  if (config.additionalTesting) form.append("additionalTesting", config.additionalTesting);
  if (config.documentation) form.append("documentation", config.documentation);
  if (config.maintainTestData) form.append("maintainTestData", config.maintainTestData);

  // Repository configuration for CI/CD
  if (config.repoUrl) form.append("repoUrl", config.repoUrl);
  if (config.repoBranch) form.append("repoBranch", config.repoBranch);
  if (config.repoToken) form.append("repoToken", config.repoToken);

  // BDD (Cucumber/Gherkin) support
  if (config.bddEnabled) form.append("bddEnabled", "true");

  // Flow Preview settings (Playwright walk after generation). The whole
  // config is forwarded as a JSON blob so the backend can persist
  // `enabled`, `autoStart`, `recordVideo`, `highlightLocators`,
  // `generateNarrative`, `captureAppSignals`, `autoLogin`, `browser`,
  // `viewport`, `maxTests`, `maxStepsPerTest`, `maxLlmCalls`, etc. Without
  // this the backend always sees `recordVideo=false` (and every other
  // toggle defaulted) regardless of what the user selected in the UI.
  if (config.flowPreview && Object.keys(config.flowPreview).length > 0) {
    form.append("flowPreview", JSON.stringify(config.flowPreview));
  }

  // Existing-framework integration: pass detected profile + LLM insights so
  // the backend can re-use the analysis at generation time (skip already
  // automated tests, follow detected conventions, avoid regenerating files
  // that already exist in the repo).
  if (config.frameworkSource) form.append("frameworkSource", config.frameworkSource);
  if (config.githubRepoUrl) form.append("githubRepoUrl", config.githubRepoUrl);
  if (config.githubBranch) form.append("githubBranch", config.githubBranch);
  if (config.githubToken) form.append("githubToken", config.githubToken);
  if (config.detectedProfile) form.append("detectedProfile", config.detectedProfile);
  if (config.detectedLlmInsights) form.append("detectedLlmInsights", config.detectedLlmInsights);

  // Generation Settings — LLM model/temperature only. Provider + key are
  // injected server-side as `llm_provider` / `llm_api_key` form fields by
  // the backend's multipart relay.
  if (config.llmModel) form.append("llmModel", config.llmModel);
  if (config.llmTemperature !== undefined)
    form.append("llmTemperature", String(config.llmTemperature));

  // Code conversion fields
  // Web UI credentials — always send locatorStrategy so backend validates correctly
  if (config.appUrl) {
    form.append("locatorStrategy", "Application UI");
    form.append("locatorAppUrl", config.appUrl);
    if (config.locatorUsername) form.append("locatorUsername", config.locatorUsername);
    if (config.locatorPassword) form.append("locatorPassword", config.locatorPassword);
  }

  if (config.codeSourceLang) form.append("codeSourceLang", config.codeSourceLang);
  if (config.codeDestLang) form.append("codeDestLang", config.codeDestLang);

  testCaseFiles.forEach((f) => form.append("testCaseFiles", f));
  testDataFiles.forEach((f) => form.append("testDataFiles", f));

  // KB retrieval fields
  const kbIds = config.kb_project_ids ?? [];
  form.append("kb_enabled", String(kbIds.length > 0));
  form.append("kb_project_ids", kbIds.length > 0 ? kbIds.join(",") : "global");

  // Vendor connector locked by the template (e.g. "Guidewire"). Auto-PlayPilot
  // uses this to inject a vendor-specific domain pack (PCF widget ids, screen
  // ids, wait strategies) into the LLM prompt alongside RAG context.
  if (config.requiredKBConnector) {
    form.append("requiredKBConnector", String(config.requiredKBConnector));
  }

  // NOTE: Intentionally NOT passing runId here. `save-config` is an upload
  // preamble that returns a `configId` consumed immediately by the next
  // `generateProject` call — it produces no meaningful agent output. If we
  // persist it as an AgentOutput under the pipeline run, hydration shows two
  // run-history entries per generation (one with 0 files from save-config,
  // one with the real result from generate), which surfaces as a duplicate
  // "Pending Review" row in the UI. Only `generateProject` should persist.
  const result = await executeAgentMultipart<SaveConfigResponse>({
    agentCode: "auto-playpilot",
    subPath: "save-config",
    formData: form,
  });

  const data = result.data;
  if (!data.success) {
    throw new Error(
      (data as { error?: string }).error ?? "Save failed",
    );
  }
  return data;
}

// ─── Generate Project ─────────────────────────────────────────────────────────

/**
 * Trigger project generation via the Node backend. The backend resolves and
 * injects the tenant's LLM credentials server-side. This is the JSON-only
 * trigger; the upstream auto-playpilot service uses the previously-saved
 * config (stored when `saveConfig` was called).
 *
 * NOTE: `saveConfig` (multipart with file uploads) still goes direct to
 * upstream until backend multipart support lands (F5.4).
 */
export async function generateProject(
  configId: string,
  /** Pipeline agent ID including sub-path (e.g. "auto-playpilot:framework-scripts"). */
  pipelineAgentId?: string,
): Promise<GenerateProjectResponse> {
  const result = await executeAgent<GenerateProjectResponse>({
    agentCode: pipelineAgentId ?? "auto-playpilot",
    input: { configId },
    runId: getCurrentPipelineRunId() ?? undefined,
  });
  const data = result.data;
  if (!data || (typeof data === "object" && "success" in data && !data.success)) {
    throw new Error(
      (data as { error?: string })?.error ?? "Generation failed",
    );
  }
  return data as GenerateProjectResponse;
}

// ─── Apply Suggested Fixes (Framework Health) ────────────────────────────────

/**
 * Apply a batch of LLM-suggested fixes by performing verbatim string
 * replacements in the generated project. The backend skips any fix whose
 * `currentCode` no longer matches the on-disk file (defensive — the user
 * might have edited the file since the review was produced).
 */
export async function applyFixes(
  configId: string,
  fixes: ApplyFix[],
): Promise<ApplyFixesResponse> {
  const res = await fetch(
    `${BASE_URL}/api/apply-fixes/${encodeURIComponent(configId)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fixes }),
    },
  );
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Failed to apply fixes: ${res.status} ${err}`);
  }
  return res.json();
}

// ─── Framework Detection (existing repo) ──────────────────────────────────────

export interface DetectFrameworkResponse {
  success: boolean;
  repoUrl?: string;
  branch?: string;
  provider?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  profile: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  llm?: any | null;
  llmError?: string | null;
  error?: string;
}

/**
 * Detect the framework + LLM analysis of an existing repo.
 *
 * Routed through the Common Backend so the tenant's decrypted LLM credentials
 * are injected server-side (the browser never holds the real API key). Use the
 * `useLLM` flag to disable LLM enrichment for a pure heuristic profile.
 */
export async function detectFramework(input: {
  url: string;
  branch?: string;
  token?: string;
  provider?: string;
  useLLM?: boolean;
  llmTemperature?: number;
}): Promise<DetectFrameworkResponse> {
  const result = await executeAgent<DetectFrameworkResponse>({
    agentCode: "auto-playpilot",
    subPath: "detect-framework",
    input,
  });
  const data = result.data;
  if (!data || (typeof data === "object" && "success" in data && !data.success)) {
    throw new Error(
      (data as { error?: string })?.error ?? "Framework detection failed",
    );
  }
  return data as DetectFrameworkResponse;
}

export interface ListBranchesResponse {
  success: boolean;
  provider?: string;
  branches: string[];
  defaultBranch?: string;
  error?: string;
}

/** List remote branches via `git ls-remote --heads`. Routed through the Common Backend. */
export async function listRepoBranches(input: {
  url: string;
  token?: string;
  provider?: string;
}): Promise<ListBranchesResponse> {
  const result = await executeAgent<ListBranchesResponse>({
    agentCode: "auto-playpilot",
    subPath: "list-branches",
    input,
  });
  const data = result.data;
  if (!data || (typeof data === "object" && "success" in data && !data.success)) {
    throw new Error(
      (data as { error?: string })?.error ?? "Failed to list branches",
    );
  }
  return data as ListBranchesResponse;
}

// ─── List Configs ─────────────────────────────────────────────────────────────

export async function listConfigs(): Promise<ListConfigsResponse> {
  const res = await fetch(`${BASE_URL}/api/configs`);
  if (!res.ok) throw new Error(`Failed to fetch configs: ${res.status}`);
  return res.json();
}

// ─── List Projects ────────────────────────────────────────────────────────────

export async function listProjects(): Promise<ListProjectsResponse> {
  const res = await fetch(`${BASE_URL}/api/projects`);
  if (!res.ok) throw new Error(`Failed to fetch projects: ${res.status}`);
  return res.json();
}

// ─── Delete Project ───────────────────────────────────────────────────────────

export async function deleteGeneratedProject(
  projectName: string,
): Promise<{ success: boolean; message?: string; error?: string }> {
  const res = await fetch(`${BASE_URL}/api/project/${encodeURIComponent(projectName)}`, {
    method: "DELETE",
  });
  return res.json();
}

// ─── Delete All Projects ──────────────────────────────────────────────────────

export async function deleteAllGeneratedProjects(): Promise<{
  success: boolean;
  deletedCount?: number;
  error?: string;
}> {
  const res = await fetch(`${BASE_URL}/api/projects`, {
    method: "DELETE",
  });
  return res.json();
}

// ─── Delete Config ────────────────────────────────────────────────────────────

export async function deleteConfig(
  configId: string,
): Promise<{ success: boolean; message?: string; error?: string }> {
  const res = await fetch(`${BASE_URL}/api/config/${encodeURIComponent(configId)}`, {
    method: "DELETE",
  });
  return res.json();
}

// ─── Cleanup All (projects, configs, uploads) ─────────────────────────────────

export async function cleanupAll(): Promise<{
  success: boolean;
  cleaned?: { projects: number; configs: number; uploads: number };
  error?: string;
}> {
  const res = await fetch(`${BASE_URL}/api/cleanup`, {
    method: "DELETE",
  });
  return res.json();
}

// ─── Knowledge Base (routed through common backend via kbClient) ─────────────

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
}

/**
 * Fetch available Knowledge Base projects via the common backend.
 */
export async function fetchKBProjects(): Promise<KBProject[]> {
  try {
    return await listKBProjects() as KBProject[];
  } catch (err) {
    console.warn("[KB] Failed to fetch projects:", err);
    return [];
  }
}

/**
 * Create a new Knowledge Base project via the common backend.
 */
export async function createKBProject(request: KBCreateProjectRequest): Promise<{ success: boolean; project?: KBProject; error?: string }> {
  try {
    const project = await createKBProjectBackend(request);
    return { success: true, project: project as KBProject };
  } catch (err) {
    console.error("[KB] Failed to create project:", err);
    return { success: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

/**
 * Bulk save automation scripts to a Knowledge Base project via the common backend.
 * The backend injects embedding credentials server-side.
 */
export async function bulkSaveKBItems(request: KBBulkSaveRequest): Promise<{ success: boolean; created?: number; updated?: number; skipped?: number; error?: string }> {
  try {
    const result = await bulkSaveKBItemsBackend({
      project_id: request.project_id,
      agent_source: request.agent_source ?? "auto-playpilot",
      items: request.items,
      skip_duplicates: request.skip_duplicates ?? true,
    });
    return {
      success: result.success,
      created: result.items_created,
      updated: result.items_updated,
      skipped: result.items_skipped,
    };
  } catch (err) {
    console.error("[KB] Failed to bulk save items:", err);
    return { success: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

// ─── Flow Preview ────────────────────────────────────────────────────────────
// Live-walk preview against `appUrl`. Scope headers (`x-project-id`,
// `x-pipeline-run-id`) ensure standalone and pipeline runs write to
// different on-disk directories so they don't collide.

import type { PreviewRunManifest, PreviewJobSnapshot } from "../types";

export async function startFlowPreview(
  configId: string,
  llmConfig?: Record<string, unknown> | null,
): Promise<{ success: boolean; jobId?: string; scope?: string; relUrl?: string; error?: string }> {
  const res = await fetch(`${BASE_URL}/api/preview/${encodeURIComponent(configId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getScopeHeaders() },
    body: JSON.stringify({ llm: llmConfig ?? null }),
  });
  return res.json();
}

export async function getFlowPreview(
  configId: string,
): Promise<{
  success: boolean;
  scope?: string;
  relUrl?: string;
  job?: PreviewJobSnapshot | null;
  manifest?: PreviewRunManifest | null;
  error?: string;
}> {
  const res = await fetch(`${BASE_URL}/api/preview/${encodeURIComponent(configId)}`, {
    headers: getScopeHeaders(),
  });
  return res.json();
}

export async function cancelFlowPreview(
  configId: string,
): Promise<{ success: boolean; cancelled?: boolean }> {
  const res = await fetch(`${BASE_URL}/api/preview/${encodeURIComponent(configId)}/cancel`, {
    method: "POST",
    headers: getScopeHeaders(),
  });
  return res.json();
}

/**
 * Rewrite a `.feature` file to fix a failing assertion (e.g. the script
 * asserts an error message that does not match the page's real text).
 * Backend does a literal first-occurrence replacement, guarded against
 * path-traversal and ambiguous matches.
 */
export async function applyFeatureFix(
  configId: string,
  payload: { file: string; oldText: string; newText: string },
): Promise<{ success: boolean; error?: string; file?: string }> {
  const res = await fetch(
    `${BASE_URL}/api/preview/${encodeURIComponent(configId)}/fix-feature`,
    {
      method: "POST",
      headers: { ...getScopeHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  return res.json();
}

/**
 * Open an SSE connection to the preview job. The callback receives one event
 * per progress tick; returns a cleanup function that closes the connection.
 *
 * NOTE: EventSource doesn't support custom headers, so scope must be encoded
 * in the query string. The agent endpoint also reads headers for parity with
 * the POST/GET endpoints — both code paths must keep them in sync.
 */
export function streamFlowPreview(
  configId: string,
  onEvent: (evt: { type: string; [key: string]: unknown }) => void,
): () => void {
  const headers = getScopeHeaders();
  const params = new URLSearchParams();
  if (headers["x-project-id"]) params.set("projectId", headers["x-project-id"]);
  if (headers["x-pipeline-run-id"]) params.set("pipelineRunId", headers["x-pipeline-run-id"]);
  const qs = params.toString();
  const url =
    `${BASE_URL}/api/preview/${encodeURIComponent(configId)}/stream` +
    (qs ? `?${qs}` : "");

  const es = new EventSource(url);
  es.onmessage = (e) => {
    try { onEvent(JSON.parse(e.data)); } catch {}
  };
  es.onerror = () => {
    // Auto-closes on terminal events server-side; treat connection drop as final.
    try { es.close(); } catch {}
  };
  return () => {
    try { es.close(); } catch {}
  };
}

/** Resolve a relative artifact path (from manifest) to a full URL. */
export function previewArtifactUrl(relUrl: string, ...segments: string[]): string {
  const cleaned = segments.map((s) => s.replace(/^\/+|\/+$/g, "")).filter(Boolean).join("/");
  const base = relUrl.replace(/\/+$/, "");
  return `${BASE_URL}${base}${cleaned ? `/${cleaned}` : ""}`;
}

// Suppress unused-warning for the imported helper (used implicitly elsewhere).
void getCurrentPipelineRunId;

// ─── Test Execution Mode ──────────────────────────────────────────────────────
//
// Test Execution endpoints don't require LLM credential injection (Playwright
// is run server-side; no LLM tokens needed), so we call the auto-playpilot
// upstream directly the same way `listConfigs` / `listProjects` do. Pipeline
// scope is propagated via `x-project-id` / `x-pipeline-run-id` headers.

function executionScopeHeaders(): Record<string, string> {
  // Mirror getScopeHeaders() from agentClient without forcing JWT path.
  const headers: Record<string, string> = {};
  try {
    const scope = getScopeHeaders();
    if (scope["x-project-id"]) headers["x-project-id"] = scope["x-project-id"];
    if (scope["x-pipeline-run-id"]) headers["x-pipeline-run-id"] = scope["x-pipeline-run-id"];
  } catch { /* ignore */ }
  return headers;
}

/** List runnable tests in the generated project for a configId. */
export async function discoverTests(configId: string): Promise<DiscoverTestsResponse> {
  const res = await fetch(`${BASE_URL}/api/test-execution/discover/${encodeURIComponent(configId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...executionScopeHeaders() },
    body: JSON.stringify({}),
  });
  if (!res.ok) throw new Error(`Failed to discover tests: ${res.status}`);
  return res.json();
}

/** Clone an external Playwright framework repo and register it as a config. */
export async function cloneRepository(input: {
  url: string;
  branch?: string;
  token?: string;
  provider?: "github" | "azuredevops" | "gitlab" | "bitbucket";
}): Promise<{ success: boolean; configId: string; projectName: string; projectDir: string }> {
  const res = await fetch(`${BASE_URL}/api/test-execution/clone-repo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    throw new Error(data?.error || `Clone failed: ${res.status}`);
  }
  return data;
}

/**
 * Upload a framework as a single .zip OR as a folder (multiple files with relative paths).
 * Pass `zip` for a zip archive, or `files` for a folder selection (input[webkitdirectory]).
 * For folder mode, callers should set each File's relative path via the `name` argument
 * (we derive from `webkitRelativePath` here).
 */
export async function uploadFrameworkFolder(input: {
  zip?: File;
  files?: FileList | File[];
  projectName?: string;
}): Promise<{ success: boolean; configId: string; projectName: string; projectDir: string }> {
  const form = new FormData();
  if (input.projectName) form.append("projectName", input.projectName);
  if (input.zip) {
    form.append("file", input.zip, input.zip.name);
  } else if (input.files) {
    const arr = Array.from(input.files);
    for (const f of arr) {
      // `webkitRelativePath` (when input has `webkitdirectory`) carries the
      // relative path within the picked folder. Fall back to the file name.
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      // Send the relative path as the filename so the server can recreate
      // the directory layout under the new config.
      form.append("files", new File([f], rel, { type: f.type }), rel);
    }
  } else {
    throw new Error("Provide either zip or files for upload");
  }
  const res = await fetch(`${BASE_URL}/api/test-execution/upload-folder`, {
    method: "POST",
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    throw new Error(data?.error || `Upload failed: ${res.status}`);
  }
  return data;
}

/** Start a Playwright execution. Returns an executionId; subscribe via streamExecution. */
export async function startExecution(
  configId: string,
  selectedFiles: string[],
  options?: ExecutionOptions,
): Promise<StartExecutionResponse> {
  const res = await fetch(`${BASE_URL}/api/test-execution/run/${encodeURIComponent(configId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...executionScopeHeaders() },
    body: JSON.stringify({ selectedFiles, options: options ?? {} }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`Failed to start execution: ${res.status} ${txt}`);
  }
  return res.json();
}

/** Cancel a running execution (SIGTERM the spawned Playwright process). */
export async function cancelExecution(configId: string, executionId: string): Promise<{ success: boolean; cancelled: boolean }> {
  const res = await fetch(
    `${BASE_URL}/api/test-execution/cancel/${encodeURIComponent(configId)}/${encodeURIComponent(executionId)}`,
    { method: "POST", headers: { "Content-Type": "application/json", ...executionScopeHeaders() }, body: "{}" },
  );
  if (!res.ok) throw new Error(`Failed to cancel: ${res.status}`);
  return res.json();
}

/** Fetch detail (meta + summary + artifact URLs) for a specific run. */
export async function getExecutionDetail(configId: string, executionId: string): Promise<ExecutionDetail> {
  const params = new URLSearchParams();
  const scope = executionScopeHeaders();
  if (scope["x-project-id"]) params.set("projectId", scope["x-project-id"]);
  if (scope["x-pipeline-run-id"]) params.set("pipelineRunId", scope["x-pipeline-run-id"]);
  const qs = params.toString();
  const res = await fetch(
    `${BASE_URL}/api/test-execution/${encodeURIComponent(configId)}/${encodeURIComponent(executionId)}${qs ? `?${qs}` : ""}`,
  );
  if (!res.ok) throw new Error(`Failed to fetch execution detail: ${res.status}`);
  return res.json();
}

/** List past runs for this configId (newest first, up to 20 retained). */
export async function listExecutionHistory(configId: string): Promise<ExecutionHistoryResponse> {
  const params = new URLSearchParams();
  const scope = executionScopeHeaders();
  if (scope["x-project-id"]) params.set("projectId", scope["x-project-id"]);
  if (scope["x-pipeline-run-id"]) params.set("pipelineRunId", scope["x-pipeline-run-id"]);
  const qs = params.toString();
  const res = await fetch(
    `${BASE_URL}/api/test-execution/history/${encodeURIComponent(configId)}${qs ? `?${qs}` : ""}`,
  );
  if (!res.ok) throw new Error(`Failed to fetch history: ${res.status}`);
  return res.json();
}

/** SSE event source for live progress. Caller should `.close()` when done. */
export function streamExecution(
  configId: string,
  executionId: string,
): EventSource {
  const params = new URLSearchParams();
  const scope = executionScopeHeaders();
  if (scope["x-project-id"]) params.set("projectId", scope["x-project-id"]);
  if (scope["x-pipeline-run-id"]) params.set("pipelineRunId", scope["x-pipeline-run-id"]);
  const qs = params.toString();
  return new EventSource(
    `${BASE_URL}/api/test-execution/stream/${encodeURIComponent(configId)}/${encodeURIComponent(executionId)}${qs ? `?${qs}` : ""}`,
  );
}

/** Build a URL for a given artifact (report.html, execution.log, summary.json). */
export function getExecutionArtifactUrl(
  configId: string,
  executionId: string,
  kind: "report" | "log" | "summary",
): string {
  // Plain browser GETs can't carry x-project-id / x-pipeline-run-id headers,
  // so we must forward pipeline scope as query params or the server falls back
  // to the wrong (standalone) directory and returns "Execution not found".
  const params = new URLSearchParams();
  const scope = executionScopeHeaders();
  if (scope["x-project-id"]) params.set("projectId", scope["x-project-id"]);
  if (scope["x-pipeline-run-id"]) params.set("pipelineRunId", scope["x-pipeline-run-id"]);
  const qs = params.toString();
  return `${BASE_URL}/api/test-execution/artifact/${encodeURIComponent(configId)}/${encodeURIComponent(executionId)}/${kind}${qs ? `?${qs}` : ""}`;
}
