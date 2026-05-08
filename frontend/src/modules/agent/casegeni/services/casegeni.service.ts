import type {
  CaseGeniResult,
  GenerateConfig,
  SSEEvent,
} from "../types";
import { streamAgent, getCurrentPipelineRunId } from "@/lib/agentClient";

const BASE_URL =
  process.env.NEXT_PUBLIC_CASEGENI_URL ?? "http://localhost:8001";

// ─── SSE Stream ───────────────────────────────────────────────────────────────

export interface StreamCallbacks {
  onStarted: (taskId: string) => void;
  onProgress: (stage: string, percent: number, detail?: string) => void;
  onComplete: (result: CaseGeniResult) => void;
  onError: (detail: string) => void;
  onCancelled: () => void;
}

/**
 * Stream CaseGeni generation through the Node backend (SSE pass-through).
 * The backend resolves the tenant's LLM credentials server-side; this
 * service only sends the user-facing config (layers, test types, KB
 * settings, model choice).
 *
 * Requires an active pipeline run (the workspace must have set
 * `sessionStorage.pipelineContext` before navigating in).
 */
export function streamGenerate(
  text: string,
  config: GenerateConfig,
  callbacks: StreamCallbacks,
): AbortController {
  const controller = new AbortController();

  (async () => {
    const runId = getCurrentPipelineRunId();
    if (!runId) {
      callbacks.onError(
        "No active pipeline run — open this agent through a project pipeline.",
      );
      return;
    }

    const requestBody: Record<string, unknown> = {
      text,
      execution_mode: "online",
      reviewer_mode: "online",
      layers: config.layers,
      test_types: config.test_types,
      nf_subtypes: config.nf_subtypes ?? [],
      execution_tags: config.execution_tags ?? ["Smoke", "Regression"],
      max_test_count: config.max_test_count,
      max_per_ac: config.max_per_ac ?? 10,
      use_llm: true,
      llm_temperature: config.llm_temperature ?? 1.0,
      kb_enabled: config.kb_enabled ?? false,
      kb_project_ids: config.kb_project_ids ?? [],
    };
    if (config.llm_model) requestBody.llm_model = config.llm_model;
    if (config.sector_hint) requestBody.sector_hint = config.sector_hint;

    try {
      await streamAgent({
        agentCode: "casegeni",
        input: requestBody,
        runId,
        signal: controller.signal,
        onEvent: (ev) => {
          const payload = ev.data as SSEEvent | null;
          if (!payload || typeof payload !== "object" || !("event" in payload)) return;
          switch (payload.event) {
            case "started":
              callbacks.onStarted(payload.task_id);
              break;
            case "progress":
              callbacks.onProgress(payload.stage, payload.percent, payload.detail);
              break;
            case "complete":
              callbacks.onComplete(payload.result);
              break;
            case "error":
              callbacks.onError(payload.detail);
              break;
            case "cancelled":
              callbacks.onCancelled();
              break;
          }
        },
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
      callbacks.onError(err instanceof Error ? err.message : "Connection failed");
    }
  })();

  return controller;
}

// ─── Cancel ──────────────────────────────────────────────────────────────────

export async function cancelGeneration(taskId: string): Promise<void> {
  await fetch(
    `${BASE_URL}/generate/cancel?task_id=${encodeURIComponent(taskId)}`,
    { method: "POST" },
  );
}

// ─── Health / Config ──────────────────────────────────────────────────────────

export async function checkHealth(): Promise<{
  status: string;
  provider: string;
  google: string;
}> {
  const res = await fetch(`${BASE_URL}/health`);
  return res.json();
}

export async function fetchServerConfig(): Promise<{
  layers: string[];
  test_types: string[];
  execution_modes: string[];
  defaults: Record<string, unknown>;
  google_configured: boolean;
}> {
  const res = await fetch(`${BASE_URL}/config`);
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
 * Fetch available Knowledge Base projects from CaseGeni backend
 * (which proxies to the Knowledge service)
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
 * Bulk save test cases to a Knowledge Base project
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

