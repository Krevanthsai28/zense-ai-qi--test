import type { PipelineReport, SecureXiInput } from "../types";
import { getLLMConfigForProvider, getDefaultLLMConfig, getEvaluationLLMConfig } from "@/modules/integrations/services/integration.service";

const BASE_URL =
  process.env.NEXT_PUBLIC_SECUREXI_URL ?? "http://localhost:8004";

// Map our internal provider IDs to secure-xi provider strings
const PROVIDER_MAP: Record<string, string> = {
  claude: "claude",
  openai: "openai",
  gemini: "openai", // Gemini uses OpenAI-compatible endpoint — backend handles it
  "azure-foundry": "azure_foundry",
  grok: "grok",
  llama: "ollama_cli",
  mistral: "ollama_cli",
};

export async function runAnalysis(
  input: SecureXiInput,
  selectedAgents?: string[],
  options?: { providerId?: string; model?: string; temperature?: number; kbProjectIds?: string[] },
): Promise<PipelineReport> {
  // Get LLM config — prefer the user's selected provider, fall back to default
  const llmConfig = (options?.providerId ? getLLMConfigForProvider(options.providerId) : null)
    ?? getDefaultLLMConfig();

  const llmOverride = llmConfig
    ? {
        provider: PROVIDER_MAP[llmConfig.providerId] ?? "openai",
        model: options?.model ?? llmConfig.model,
        api_key: llmConfig.apiKey,
        temperature: options?.temperature ?? 1.0,
        // For Azure: pass endpoint as base_url (secure-xi backend uses base_url for the endpoint)
        ...(llmConfig.endpoint ? { base_url: llmConfig.endpoint } : {}),
      }
    : undefined;

  // Evaluation model (LLM-as-a-Judge for severity/confidence scoring)
  const evalConfig = getEvaluationLLMConfig();
  const evalLlmOverride = evalConfig
    ? {
        provider: PROVIDER_MAP[evalConfig.providerId] ?? "openai",
        model: evalConfig.model,
        api_key: evalConfig.apiKey,
        ...(evalConfig.endpoint ? { base_url: evalConfig.endpoint } : {}),
      }
    : undefined;

  const res = await fetch(`${BASE_URL}/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      tenant_id: "TENANT_DEFAULT",
      payload: input,
      ...(llmOverride ? { llm: llmOverride } : {}),
      ...(evalLlmOverride ? { eval_llm: evalLlmOverride } : {}),
      ...(selectedAgents ? { selected_agents: selectedAgents } : {}),
      kb_enabled: (options?.kbProjectIds?.length ?? 0) > 0,
      kb_project_ids: options?.kbProjectIds ?? [],
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      (err as Record<string, string>).detail ?? `Analysis failed: ${res.status}`,
    );
  }

  return res.json() as Promise<PipelineReport>;
}

export async function checkHealth(): Promise<{ status: string }> {
  const res = await fetch(`${BASE_URL}/health`);
  if (!res.ok) throw new Error("Secure-Xi service unreachable");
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
 * Bulk save security findings to a Knowledge Base project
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
