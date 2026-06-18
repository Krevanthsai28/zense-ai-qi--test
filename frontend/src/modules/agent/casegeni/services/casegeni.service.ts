import type {
  CaseGeniResult,
  GenerateConfig,
  SSEEvent,
  JiraProjectDTO,
  JiraIssueSummaryDTO,
  JiraIssueListResponse,
  NormalizedRequirement,
  BulkNormalizeResponse,
} from "../types";
import { streamAgent, getCurrentPipelineRunId } from "@/lib/agentClient";
import {
  listKBProjects,
  createKBProject as createKBProjectBackend,
  bulkSaveKBItems as bulkSaveKBItemsBackend,
} from "@/lib/kbClient";
import { apiGet, apiPost } from "@/lib/apiClient";

const BASE_URL =
  process.env.NEXT_PUBLIC_CASEGENI_URL ?? "http://localhost:8001";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001/api";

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
  sourceIssueKeys: string[] | undefined,
  callbacks: StreamCallbacks,
): AbortController {
  const controller = new AbortController();

  (async () => {
    const runId = getCurrentPipelineRunId();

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
      // Connector data-source IDs (Azure AI Search etc.) routed explicitly so
      // backend Step-3 retrieval runs even without the legacy "connector::"
      // prefix convention in kb_project_ids.
      kb_connector_ids: config.kb_connector_ids ?? [],
      // Template-required connector name (e.g. "Guidewire") triggers the
      // domain-pack prompt hint in CaseGeni's A5 generator.
      required_kb_connector: config.required_kb_connector ?? null,
    };
    if (config.llm_model) requestBody.llm_model = config.llm_model;
    if (config.sector_hint) requestBody.sector_hint = config.sector_hint;
    if (sourceIssueKeys && sourceIssueKeys.length > 0) {
      requestBody.source_issue_keys = sourceIssueKeys;
    }

    // Debug: log KB settings being sent
    console.log('[CaseGeni] Sending KB config:', {
      kb_enabled: requestBody.kb_enabled,
      kb_project_ids: requestBody.kb_project_ids,
      kb_connector_ids: requestBody.kb_connector_ids,
      required_kb_connector: requestBody.required_kb_connector,
    });

    try {
      await streamAgent({
        agentCode: "casegeni",
        input: requestBody,
        runId: runId ?? undefined,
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
              // Debug: log KB context in result
              console.log('[CaseGeni] Result rag_context:', {
                present: !!payload.result?.rag_context,
                length: (payload.result?.rag_context as string)?.length,
                preview: (payload.result?.rag_context as string)?.substring(0, 200),
              });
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
    `${API_BASE_URL}/agents/casegeni/cancel?task_id=${encodeURIComponent(taskId)}`,
    { method: "POST" },
  );
}

// ─── Health / Config ──────────────────────────────────────────────────────────

export async function checkHealth(): Promise<{
  status: string;
  provider: string;
  google: string;
}> {
  const res = await fetch(`${API_BASE_URL}/agents/casegeni/health`);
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
 * Bulk save test cases to a Knowledge Base project via the common backend.
 * The backend injects embedding credentials server-side.
 */
export async function bulkSaveKBItems(request: KBBulkSaveRequest): Promise<{ success: boolean; created?: number; updated?: number; skipped?: number; error?: string }> {
  try {
    const result = await bulkSaveKBItemsBackend({
      project_id: request.project_id,
      agent_source: request.agent_source ?? "casegeni",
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

// ─── JIRA Integration ────────────────────────────────────────────────────────────────────────────────

export async function listJiraProjects(query?: string): Promise<JiraProjectDTO[]> {
  return apiGet<JiraProjectDTO[]>("/integrations/sources/jira/projects", { query });
}

export async function listJiraIssues(
  projectKey: string,
  filters?: {
    types?: string[];
    statuses?: string[];
    search?: string;
    pageSize?: number;
    pageToken?: string;
  }
): Promise<JiraIssueListResponse> {
  return apiGet<JiraIssueListResponse>(
    `/integrations/sources/jira/projects/${projectKey}/issues`,
    {
      types: filters?.types?.join(","),
      statuses: filters?.statuses?.join(","),
      search: filters?.search,
      pageSize: filters?.pageSize,
      pageToken: filters?.pageToken,
    }
  );
}

export async function bulkImportJiraIssues(
  issueKeys: string[]
): Promise<BulkNormalizeResponse> {
  return apiPost<BulkNormalizeResponse>("/integrations/sources/jira/issues/bulk", {
    issueKeys,
  });
}

export async function getJiraIssueDetail(issueKey: string): Promise<NormalizedRequirement> {
  return apiGet<NormalizedRequirement>(`/integrations/sources/jira/issues/${issueKey}`);
}

