import type { PipelineReport, SecureXiInput } from "../types";
import { executeAgent, getCurrentPipelineRunId } from "@/lib/agentClient";

const BASE_URL =
  process.env.NEXT_PUBLIC_SECUREXI_URL ?? "http://localhost:8004";

/**
 * Run the secure-xi agent through the Node backend. The browser sends only
 * the analysis payload + selected agents — LLM credentials are injected
 * server-side from the tenant's default config.
 */
export async function runAnalysis(
  input: SecureXiInput,
  selectedAgents?: string[],
  options?: { model?: string; temperature?: number; kbProjectIds?: string[] },
): Promise<PipelineReport> {
  const body: Record<string, unknown> = {
    tenant_id: "TENANT_DEFAULT",
    payload: input,
    kb_enabled: (options?.kbProjectIds?.length ?? 0) > 0,
    kb_project_ids: options?.kbProjectIds ?? [],
  };
  if (selectedAgents) body.selected_agents = selectedAgents;
  if (options?.model || options?.temperature !== undefined) {
    body.llm = {
      ...(options?.model ? { model: options.model } : {}),
      ...(options?.temperature !== undefined
        ? { temperature: options.temperature }
        : { temperature: 1.0 }),
    };
  }

  const result = await executeAgent<PipelineReport>({
    agentCode: "secure-xi",
    input: body,
    runId: getCurrentPipelineRunId() ?? undefined,
  });
  return result.data;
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
