import type {
  ProjectConfig,
  SaveConfigResponse,
  GenerateProjectResponse,
  ListConfigsResponse,
  ListProjectsResponse,
  ApplyFix,
  ApplyFixesResponse,
} from "../types";
import {
  executeAgent,
  executeAgentMultipart,
  getCurrentPipelineRunId,
  getScopeHeaders,
} from "@/lib/agentClient";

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

  const runId = getCurrentPipelineRunId();

  const result = await executeAgentMultipart<SaveConfigResponse>({
    agentCode: "auto-playpilot",
    subPath: "save-config",
    runId: runId ?? undefined,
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
    const res = await fetch(`${BASE_URL}/api/kb/projects`);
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
    const res = await fetch(`${BASE_URL}/api/kb/projects`, {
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
 * Bulk save automation scripts to a Knowledge Base project
 */
export async function bulkSaveKBItems(request: KBBulkSaveRequest): Promise<{ success: boolean; created?: number; updated?: number; skipped?: number; error?: string }> {
  try {
    const res = await fetch(`${BASE_URL}/api/kb/items/bulk`, {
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
