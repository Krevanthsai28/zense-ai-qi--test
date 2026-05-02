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
import { getLLMConfigForProvider, getDefaultLLMConfig, getEvaluationLLMConfig } from "@/modules/integrations/services/integration.service";

const BASE_URL =
  process.env.NEXT_PUBLIC_DEEPSPECI_URL ?? "http://localhost:8000";

// Map frontend provider IDs to backend provider strings
const PROVIDER_MAP: Record<string, string> = {
  "azure-foundry": "azure_foundry",
  "gemini": "google",
  "google-gemini": "google",
  "openai": "openai",
  "claude": "claude",
  "llama": "ollama",
  "mistral": "ollama",
};

// ─── SSE Stream ───────────────────────────────────────────────────────────────

export interface StreamCallbacks {
  onStarted: (taskId: string) => void;
  onProgress: (stage: string, percent: number) => void;
  onComplete: (result: DeepSpecResult) => void;
  onError: (detail: string) => void;
  onCancelled: () => void;
}

/**
 * Opens a POST SSE stream to /process/stream.
 * Returns an AbortController — call `.abort()` to cancel the fetch.
 * For user-visible cancellation, call cancelAnalysis(taskId) instead.
 */
export function streamAnalysis(
  text: string,
  config: GenerationConfig | undefined,
  callbacks: StreamCallbacks,
): AbortController {
  const controller = new AbortController();

  (async () => {
    try {
      // Get LLM config — prefer the user's selected provider, fall back to default
      const llmConfig = (config?.providerId ? getLLMConfigForProvider(config.providerId) : null)
        ?? getDefaultLLMConfig();
      const isAzure = llmConfig?.providerId === "azure-foundry";
      const mappedProvider = llmConfig?.providerId 
        ? (PROVIDER_MAP[llmConfig.providerId] ?? llmConfig.providerId) 
        : "google";

      const requestBody = {
        text,
        llm_model: config?.llm_model ?? llmConfig?.model ?? "gemini-2.5-flash",
        llm_temperature: config?.llm_temperature ?? 1.0,
        llm_api_key: llmConfig?.apiKey ?? "",
        llm_provider: mappedProvider,
        gate_compliance_threshold: config?.gate_compliance_threshold ?? 80,
        max_refinement_attempts: config?.max_refinement_attempts ?? 2,
        // Sector hint for domain detection
        sector_hint: config?.sector_hint || undefined,
        // Knowledge Base settings - supports multiple KB selection
        kb_enabled: config?.kb_enabled ?? false,
        kb_project_ids: config?.kb_project_ids ?? [],
        // Azure AI Foundry — add endpoint when provider is azure
        ...(isAzure && llmConfig?.endpoint && {
          llm_endpoint: llmConfig.endpoint,
        }),
        // Evaluation model (LLM-as-a-Judge for quality scoring)
        ...(() => {
          const evalCfg = getEvaluationLLMConfig();
          if (!evalCfg) return {};
          const ep = PROVIDER_MAP[evalCfg.providerId] ?? evalCfg.providerId;
          const isEvalAzure = evalCfg.providerId === "azure-foundry";
          return {
            eval_llm_provider: ep,
            eval_llm_model: evalCfg.model,
            eval_llm_api_key: evalCfg.apiKey,
            ...(isEvalAzure && evalCfg.endpoint && { eval_llm_endpoint: evalCfg.endpoint }),
          };
        })(),
      };
      
      console.log("[DeepSpeci] Sending config:", {
        gate_compliance_threshold: requestBody.gate_compliance_threshold,
        max_refinement_attempts: requestBody.max_refinement_attempts,
        llm_model: requestBody.llm_model,
        llm_temperature: requestBody.llm_temperature,
        kb_project_ids: requestBody.kb_project_ids,
      });
      
      const response = await fetch(`${BASE_URL}/process/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        callbacks.onError(`Server error: ${response.status}`);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const raw = line.slice(6).trim();
          if (!raw) continue;

          try {
            const event = JSON.parse(raw) as SSEEvent;
            switch (event.event) {
              case "started":
                callbacks.onStarted(event.task_id);
                break;
              case "progress":
                callbacks.onProgress(event.stage, event.percent);
                break;
              case "complete":
                callbacks.onComplete(event.result);
                break;
              case "error":
                callbacks.onError(event.detail);
                break;
              case "cancelled":
                callbacks.onCancelled();
                break;
            }
          } catch {
            // skip malformed lines
          }
        }
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
      callbacks.onError(
        err instanceof Error ? err.message : "Connection failed",
      );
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
