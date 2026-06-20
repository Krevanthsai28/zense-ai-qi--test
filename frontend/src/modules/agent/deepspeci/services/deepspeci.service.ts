import type {
  DeepSpecResult,
  GenerationConfig,
  JiraCreateResult,
  JiraIssue,
  JiraPushResultEntry,
  JiraPushRow,
  JiraPushPayload,
  JiraStatus,
  JiraProjectDTO,
  JiraIssueListResponse,
  NormalizedRequirement,
  BulkNormalizeResponse,
  KBProject,
  UserStory,
  SSEEvent,
} from "../types";
import { streamAgent, agentProxy, getCurrentPipelineRunId } from "@/lib/agentClient";
import { apiClient } from "@/lib/apiClient";
import {
  listKBProjects,
  createKBProject as createKBProjectBackend,
  bulkSaveKBItems as bulkSaveKBItemsBackend,
} from "@/lib/kbClient";
import { apiGet, apiPost } from "@/lib/apiClient";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001/api";

function resolveApiAssetUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  const base = API_BASE_URL.replace(/\/$/, "");
  const cleanPath = url.startsWith("/") ? url : `/${url}`;
  return `${base}${cleanPath}`;
}

function normalizeRequirementAssetUrls(requirement: NormalizedRequirement): NormalizedRequirement {
  const resolveAttachment = <T extends { url: string; thumbnailUrl?: string }>(attachment: T): T => ({
    ...attachment,
    url: resolveApiAssetUrl(attachment.url),
    ...(attachment.thumbnailUrl ? { thumbnailUrl: resolveApiAssetUrl(attachment.thumbnailUrl) } : {}),
  });

  const metadata = requirement.metadata as Record<string, unknown>;
  const descriptionAttachments = Array.isArray(metadata.descriptionAttachments)
    ? metadata.descriptionAttachments.map((attachment) => resolveAttachment(attachment as {
        url: string;
        thumbnailUrl?: string;
      }))
    : [];

  return {
    ...requirement,
    attachments: requirement.attachments.map(resolveAttachment),
    comments: requirement.comments.map((comment) => ({
      ...comment,
      attachments: comment.attachments.map(resolveAttachment),
    })),
    metadata: {
      ...metadata,
      descriptionAttachments,
    },
  };
}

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
    };
    if (config?.llm_model) requestBody.llm_model = config.llm_model;
    if (config?.sector_hint) requestBody.sector_hint = config.sector_hint;
    if (config?.kb_connector_ids?.length) requestBody.kb_connector_ids = config.kb_connector_ids;
    if (config?.required_kb_connector) requestBody.required_kb_connector = config.required_kb_connector;
    if (config?.jira_source_issues?.length) requestBody.jira_source_issues = config.jira_source_issues;
    if (config?.jira_source_types?.length) requestBody.jira_source_types = config.jira_source_types;
    if (config?.jira_source_meta && Object.keys(config.jira_source_meta).length) requestBody.jira_source_meta = config.jira_source_meta;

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
  await apiClient.request("/agents/deepspeci/cancel", {
    method: "POST",
    query: { task_id: taskId },
  });
}

// ─── Health / Models ─────────────────────────────────────────────────────────

export async function checkHealth(): Promise<{ status: string; ollama: string }> {
  return apiClient.request<{ status: string; ollama: string }>("/agents/deepspeci/health");
}

// ─── Jira (proxied through the backend — never call the agent directly) ───────

export async function getJiraStatus(): Promise<JiraStatus> {
  return agentProxy<JiraStatus>("deepspeci", "jira/status");
}

export async function fetchJiraIssue(issueKey: string): Promise<JiraIssue> {
  // Validate issue key format before making the request
  const trimmed = issueKey.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(trimmed)) {
    throw new Error(`Invalid issue key format: "${issueKey}". Expected format like PROJ-123`);
  }
  try {
    const data = await apiGet<{ title: string; description: string; acceptanceCriteria: string[]; rawText: string }>(
      `/integrations/sources/jira/issues/${encodeURIComponent(trimmed)}`,
    );
    return {
      summary: data.title,
      description: data.rawText || data.description,
      key: trimmed,
    } as JiraIssue;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fetch Jira issue";
    throw new Error(message);
  }
}

export async function pushToJira(
  payload: JiraPushPayload,
): Promise<JiraCreateResult> {
  return agentProxy<JiraCreateResult>("deepspeci", "jira/push", {
    method: "POST",
    body: payload,
  });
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

// ═══════════════════════════════════════════════════════════════════════════════
// Jira Import (via Common Backend — centralized integration)
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Fetch Jira projects for the current tenant's configured Jira integration.
 */
export async function listJiraProjects(query?: string): Promise<JiraProjectDTO[]> {
  const params: Record<string, string> = {};
  if (query) params.query = query;
  return apiGet<JiraProjectDTO[]>("/integrations/sources/jira/projects", params);
}

/**
 * Fetch issues for a Jira project.
 */
export async function listJiraIssues(
  projectKey: string,
  options?: { type?: string; types?: string[]; status?: string; statuses?: string[]; jql?: string; page?: number; pageSize?: number; nextPageToken?: string },
): Promise<JiraIssueListResponse> {
  const params: Record<string, string | number> = {};
  if (options?.type) params.type = options.type;
  if (options?.types?.length) params.types = options.types.join(",");
  if (options?.status) params.status = options.status;
  if (options?.statuses?.length) params.statuses = options.statuses.join(",");
  if (options?.jql) params.jql = options.jql;
  if (options?.page) params.page = options.page;
  if (options?.pageSize) params.pageSize = options.pageSize;
  if (options?.nextPageToken) params.nextPageToken = options.nextPageToken;
  return apiGet<JiraIssueListResponse>(
    `/integrations/sources/jira/projects/${encodeURIComponent(projectKey)}/issues`,
    params,
  );
}

/**
 * Fetch full details for a single Jira issue (description, AC, attachments, linked issues, comments).
 */
export async function getJiraIssueDetail(issueKey: string): Promise<NormalizedRequirement> {
  const detail = await apiGet<NormalizedRequirement>(
    `/integrations/sources/jira/issues/${encodeURIComponent(issueKey)}`,
  );
  return normalizeRequirementAssetUrls(detail);
}

/**
 * Get Jira configuration (base URL, etc.) for the current tenant.
 */
export async function getJiraConfig(): Promise<{ baseUrl: string; email: string } | null> {
  try {
    const response = await apiGet<{
      config: {
        baseUrl: string | null;
        email: string | null;
        isEnabled: boolean;
      } | null;
    }>("/integrations/sources/jira");
    
    if (!response.config || !response.config.isEnabled || !response.config.baseUrl) {
      return null;
    }
    
    return {
      baseUrl: response.config.baseUrl,
      email: response.config.email || "",
    };
  } catch (err) {
    console.warn("[getJiraConfig] Failed to fetch Jira config:", err);
    return null;
  }
}

/**
 * Push refined user stories to Jira as new issues.
 */
export async function pushStoriesToJira(
  rows: JiraPushRow[],
  createRelatedLinks: boolean = false,
  epicName?: string,
  existingEpicKey?: string,
): Promise<{
  results: JiraPushResultEntry[];
  summary: { total: number; created: number; failed: number };
  epicKey?: string;
}> {
  console.log("[pushStoriesToJira] Starting push for", rows.length, "rows");

  if (rows.length === 0) {
    throw new Error("Please select at least one story before pushing to Jira.");
  }

  const issues = rows.map((row) => ({
    projectKey: row.projectKey,
    summary: row.title,
    description: formatStoryDescription({
      story_id: row.storyId,
      title: row.title,
      description: row.description,
      acceptance_criteria: row.acceptanceCriteria,
    } as UserStory),
    issueType: "Story",
    labels: ["deepspeci", "refined"],
    mode: row.mode,
    sourceIssueKey: row.sourceIssueKey,
  }));
  
  console.log("[pushStoriesToJira] Prepared issues:", issues);

  try {
    const response = await apiPost<{
      results: JiraPushResultEntry[];
      summary: { total: number; created: number; failed: number };
      epicKey?: string;
    }>("/integrations/sources/jira/issues/bulk-create", {
      issues,
      createLinks: createRelatedLinks,
      ...(existingEpicKey ? { existingEpicKey } : epicName ? { epicSummary: epicName } : {}),
    });
    
    console.log("[pushStoriesToJira] Response:", response);
    return response;
  } catch (error) {
    console.error("[pushStoriesToJira] API Error:", error);
    throw error;
  }
}

/**
 * Format a story into a Jira-friendly description with acceptance criteria.
 */
function formatStoryDescription(story: UserStory): string {
  const parts: string[] = [];
  parts.push(story.description);
  
  if (story.acceptance_criteria && story.acceptance_criteria.length > 0) {
    parts.push("\n\nAcceptance Criteria:");
    story.acceptance_criteria.forEach((ac, index) => {
      parts.push(`${index + 1}. ${ac}`);
    });
  }
  
  return parts.join("\n");
}

/**
 * Bulk-fetch and normalize Jira issues into requirement format.
 * Returns normalized requirements + formatted text ready for DeepSpeci input.
 */
export async function bulkImportJiraIssues(
  issueKeys: string[],
): Promise<BulkNormalizeResponse> {
  return apiPost<BulkNormalizeResponse>("/integrations/sources/jira/issues/bulk", {
    issueKeys,
  });
}
