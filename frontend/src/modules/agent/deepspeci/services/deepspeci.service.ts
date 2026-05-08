import type {
  DeepSpecResult,
  GenerationConfig,
  JiraCreateResult,
  JiraIssue,
  JiraPushPayload,
  JiraStatus,
  KBProject,
  SSEEvent,
} from "../types";
import { streamAgent, getCurrentPipelineRunId } from "@/lib/agentClient";

const BASE_URL =
  process.env.NEXT_PUBLIC_DEEPSPECI_URL ?? "http://localhost:8000";

// ─── SSE Stream ───────────────────────────────────────────────────────────────

export interface StreamCallbacks {
  onStarted: (taskId: string) => void;
  onProgress: (stage: string, percent: number) => void;
  onComplete: (result: DeepSpecResult) => void;
  onError: (detail: string) => void;
  onCancelled: () => void;
}

/**
 * Stream DeepSpeci analysis through the Node backend (which injects the
 * tenant's LLM credentials server-side). Frontend sends only the user-facing
 * configuration — model choice, temperature, gate thresholds, KB settings.
 *
 * Requires an active pipeline run (the workspace must have set
 * `sessionStorage.pipelineContext` before navigating in). Falls back to a
 * console error if no run is available.
 *
 * Returns an AbortController — `.abort()` cancels the upstream fetch.
 */
export function streamAnalysis(
  text: string,
  config: GenerationConfig | undefined,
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
      llm_temperature: config?.llm_temperature ?? 1.0,
      gate_compliance_threshold: config?.gate_compliance_threshold ?? 80,
      max_refinement_attempts: config?.max_refinement_attempts ?? 2,
      kb_enabled: config?.kb_enabled ?? false,
      kb_project_ids: config?.kb_project_ids ?? [],
    };
    if (config?.llm_model) requestBody.llm_model = config.llm_model;
    if (config?.sector_hint) requestBody.sector_hint = config.sector_hint;

    try {
      await streamAgent({
        agentCode: "deepspeci",
        input: requestBody,
        runId,
        signal: controller.signal,
        onEvent: (ev) => {
          // The backend forwards upstream SSE verbatim. DeepSpeci uses an
          // `{ event: "...", ... }` JSON envelope under the `data:` field.
          const payload = ev.data as SSEEvent | null;
          if (!payload || typeof payload !== "object" || !("event" in payload)) return;
          switch (payload.event) {
            case "started":
              callbacks.onStarted(payload.task_id);
              break;
            case "progress":
              callbacks.onProgress(payload.stage, payload.percent);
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

export async function cancelAnalysis(taskId: string): Promise<void> {
  await fetch(`${BASE_URL}/process/cancel?task_id=${encodeURIComponent(taskId)}`, {
    method: "POST",
  });
}

// ─── Health / Models ─────────────────────────────────────────────────────────

export async function checkHealth(): Promise<{ status: string; ollama: string }> {
  const res = await fetch(`${BASE_URL}/health`);
  return res.json();
}

// ─── Jira ─────────────────────────────────────────────────────────────────────

export async function getJiraStatus(): Promise<JiraStatus> {
  const res = await fetch(`${BASE_URL}/jira/status`);
  return res.json();
}

export async function fetchJiraIssue(issueKey: string): Promise<JiraIssue> {
  const res = await fetch(`${BASE_URL}/jira/fetch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ issue_key: issueKey }),
  });
  if (!res.ok) throw new Error(`Jira fetch failed: ${res.status}`);
  return res.json();
}

export async function pushToJira(
  payload: JiraPushPayload,
): Promise<JiraCreateResult> {
  const res = await fetch(`${BASE_URL}/jira/push`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Jira push failed: ${res.status}`);
  return res.json();
}

// ─── Knowledge Base ───────────────────────────────────────────────────────────

/**
 * Fetch available Knowledge Base projects from DeepSpeci backend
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

// ─── Knowledge Base Save Operations ───────────────────────────────────────────

export interface KBCreateProjectRequest {
  external_id: string;
  name: string;
  description?: string;
  domain?: string;
}

export interface KBCreateProjectResponse {
  success: boolean;
  project: KBProject;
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

export interface KBBulkSaveResponse {
  success: boolean;
  project_id: string;
  items_created: number;
  items_updated: number;
  items_skipped: number;
  errors: string[];
}

/**
 * Create a new Knowledge Base project
 */
export async function createKBProject(
  request: KBCreateProjectRequest
): Promise<KBCreateProjectResponse> {
  const res = await fetch(`${BASE_URL}/kb/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  
  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: "Failed to create project" }));
    throw new Error(error.detail || `Failed to create project: ${res.status}`);
  }
  
  return res.json();
}

/**
 * Bulk save items (user stories, etc.) to a Knowledge Base project
 */
export async function bulkSaveToKB(
  request: KBBulkSaveRequest
): Promise<KBBulkSaveResponse> {
  const res = await fetch(`${BASE_URL}/kb/items/bulk`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      project_id: request.project_id,
      agent_source: request.agent_source ?? "deepspeci",
      items: request.items,
      skip_duplicates: request.skip_duplicates ?? true,
      ...(request.integration ? { integration: request.integration } : {}),
    }),
  });
  
  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: "Failed to save items" }));
    throw new Error(error.detail || `Failed to save items: ${res.status}`);
  }
  
  return res.json();
}
