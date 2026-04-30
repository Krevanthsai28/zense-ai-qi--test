import type {
  ProjectConfig,
  SaveConfigResponse,
  GenerateProjectResponse,
  ListConfigsResponse,
  ListProjectsResponse,
} from "../types";
import { getLLMConfigForProvider, getDefaultLLMConfig } from "@/modules/integrations/services/integration.service";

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

export async function saveConfig(
  config: ProjectConfig,
  testCaseFiles: File[],
  testDataFiles: File[],
  // TODO: backend enhancement needed — API doc files not yet supported by backend
  _apiDocFiles: File[],
): Promise<SaveConfigResponse> {
  const form = new FormData();
  
  // Get LLM config — prefer the user's selected provider, fall back to default
  const llmConfig = (config.llmProviderId ? getLLMConfigForProvider(config.llmProviderId) : null)
    ?? getDefaultLLMConfig();

  // If test case files are provided, force test-script mode so the backend
  // generates real test scripts instead of a framework-only scaffold
  const effectiveMode = testCaseFiles.length > 0 ? "test-script" : config.mode;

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

  // Generation Settings - LLM Model and Temperature (use from integration if not specified)
  form.append("llmModel", config.llmModel ?? llmConfig?.model ?? "gemini-2.5-flash");
  if (config.llmTemperature !== undefined) form.append("llmTemperature", String(config.llmTemperature));
  
  // LLM API Key and Provider from integrations
  if (llmConfig?.apiKey) form.append("llmApiKey", llmConfig.apiKey);
  
  // Send provider ID to backend for proper LLM routing
  if (llmConfig?.providerId) {
    // Map frontend provider IDs to backend provider names
    const providerMap: Record<string, string> = {
      "azure-foundry": "azure_foundry",
      "google-gemini": "google",
      "openai": "openai",
      "ollama": "ollama",
      "anthropic": "openai", // Claude via OpenAI-compatible API
    };
    const backendProvider = providerMap[llmConfig.providerId] || llmConfig.providerId;
    form.append("llmProvider", backendProvider);
    
    // Azure-specific config
    if (llmConfig.providerId === "azure-foundry" && llmConfig.endpoint) {
      form.append("llmEndpoint", llmConfig.endpoint);
    }
  }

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

  // Filepath mode: send local paths instead of uploading files (DLP workaround)
  if (config.filePathMode) {
    form.append("filePathMode", "true");
    (config.testCaseFilePaths ?? []).forEach((p) => form.append("testCaseFilePaths", p));
    (config.testDataFilePaths ?? []).forEach((p) => form.append("testDataFilePaths", p));
  } else {
    testCaseFiles.forEach((f) => form.append("testCaseFiles", f));
    testDataFiles.forEach((f) => form.append("testDataFiles", f));
  }

  // KB retrieval fields
  const kbIds = config.kb_project_ids ?? [];
  form.append("kb_enabled", String(kbIds.length > 0));
  form.append("kb_project_ids", kbIds.length > 0 ? kbIds.join(",") : "global");

  const res = await fetch(`${BASE_URL}/api/save-config`, {
    method: "POST",
    body: form,
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error ?? `Save failed: ${res.status}`);
  }
  return data as SaveConfigResponse;
}

// ─── Generate Project ─────────────────────────────────────────────────────────

export async function generateProject(
  configId: string,
): Promise<GenerateProjectResponse> {
  const res = await fetch(`${BASE_URL}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ configId }),
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error ?? `Generation failed: ${res.status}`);
  }
  return data as GenerateProjectResponse;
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
