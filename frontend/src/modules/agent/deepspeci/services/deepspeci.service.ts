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
import {
  listKBProjects,
  createKBProject as createKBProjectBackend,
  bulkSaveKBItems as bulkSaveKBItemsBackend,
} from "@/lib/kbClient";

const BASE_URL =
  process.env.NEXT_PUBLIC_DEEPSPECI_URL ?? "http://localhost:8000";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001/api";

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

    const requestBody: Record<string, unknown> = {
      text,
      llm_temperature: config?.llm_temperature ?? 1.0,
      gate_compliance_threshold: config?.gate_compliance_threshold ?? 80,
      max_refinement_attempts: config?.max_refinement_attempts ?? 2,
      kb_enabled: config?.kb_enabled ?? false,
      kb_project_ids: config?.kb_project_ids ?? [],
      kb_connector_ids: config?.kb_connector_ids ?? [],
      required_kb_connector: config?.required_kb_connector ?? null,
    };
    if (config?.llm_model) requestBody.llm_model = config.llm_model;
    if (config?.sector_hint) requestBody.sector_hint = config.sector_hint;

    try {
      await streamAgent({
        agentCode: "deepspeci",
        input: requestBody,
        runId: runId ?? undefined,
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
  await fetch(`${API_BASE_URL}/agents/deepspeci/cancel?task_id=${encodeURIComponent(taskId)}`, {
    method: "POST",
  });
}

// ─── Health / Models ─────────────────────────────────────────────────────────

export async function checkHealth(): Promise<{ status: string; ollama: string }> {
  const res = await fetch(`${API_BASE_URL}/agents/deepspeci/health`);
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

// ─── Knowledge Base (routed through common backend via kbClient) ─────────────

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
export async function createKBProject(
  request: KBCreateProjectRequest,
): Promise<KBCreateProjectResponse> {
  const project = await createKBProjectBackend(request);
  return { success: true, project: project as KBProject };
}

/**
 * Bulk save items (user stories, etc.) to a Knowledge Base project
 * via the common backend. The backend injects embedding credentials.
 */
export async function bulkSaveToKB(
  request: KBBulkSaveRequest,
): Promise<KBBulkSaveResponse> {
  const result = await bulkSaveKBItemsBackend({
    project_id: request.project_id,
    agent_source: request.agent_source ?? "deepspeci",
    items: request.items,
    skip_duplicates: request.skip_duplicates ?? true,
  });
  return {
    success: result.success,
    project_id: result.project_id ?? request.project_id,
    items_created: result.items_created ?? 0,
    items_updated: result.items_updated ?? 0,
    items_skipped: result.items_skipped ?? 0,
    errors: result.errors ?? [],
  };
}
