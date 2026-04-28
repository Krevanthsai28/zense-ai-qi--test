/**
 * Game-Xi service — SSE streaming backend integration.
 * Routes through the connected LLM provider (Azure AI Foundry preferred).
 */
import {
  getDefaultLLMConfig,
  getLLMConfigForProvider,
  getEvaluationLLMConfig,
  hasLLMConfigured,
} from "@/modules/integrations/services/integration.service";
import type { GameXiInput, GameXiReport, ProgressState, Violation } from "../types";

const BASE_URL =
  process.env.NEXT_PUBLIC_GAMEXI_URL ?? "http://localhost:8006";

// Map frontend provider IDs to backend provider strings
const PROVIDER_MAP: Record<string, string> = {
  "azure-foundry": "azure-foundry",
  "gemini": "gemini",
  "google-gemini": "gemini",
  "openai": "openai",
  "claude": "claude",
  "llama": "llama",
  "mistral": "mistral",
  "cohere": "cohere",
};

/* ── Response sanitization ─────────────────────────────────────── */

const VALID_SEVERITIES = new Set(["critical", "serious", "moderate", "minor"]);
const VALID_CATEGORIES = new Set(["visual", "audio", "motor", "cognitive"]);
const VALID_PRIORITIES = new Set(["P0", "P1", "P2", "P3"]);

/**
 * Sanitise a single violation — ensure every field has a valid value.
 * Logs a warning for any malformed entry so devs can debug LLM output.
 */
function sanitizeViolation(v: Record<string, unknown>, idx: number): Violation {
  const raw = { ...v };
  const issues: string[] = [];

  if (!raw.severity || !VALID_SEVERITIES.has(raw.severity as string)) {
    issues.push(`invalid severity "${raw.severity}" → defaulting to "moderate"`);
    raw.severity = "moderate";
  }
  if (!raw.category || !VALID_CATEGORIES.has(raw.category as string)) {
    issues.push(`invalid category "${raw.category}" → defaulting to "visual"`);
    raw.category = "visual";
  }
  if (!raw.priority || !VALID_PRIORITIES.has(raw.priority as string)) {
    issues.push(`invalid priority "${raw.priority}" → defaulting to "P3"`);
    raw.priority = "P3";
  }
  if (!raw.title) {
    issues.push('missing title → using rule_id');
    raw.title = (raw.rule_id as string) ?? `Violation #${idx + 1}`;
  }
  if (!raw.evidence) raw.evidence = "No evidence provided";
  if (!raw.recommendation) raw.recommendation = "Review this rule manually";
  if (raw.risk_score == null || typeof raw.risk_score !== "number") raw.risk_score = 0;

  if (issues.length > 0) {
    console.warn(
      `[Game-Xi] Violation #${idx} (${raw.rule_id ?? "unknown"}) — sanitized: ${issues.join("; ")}`,
    );
  }

  return raw as unknown as Violation;
}

/**
 * Sanitise the full report — validate violations, test cases, and summary.
 */
function sanitizeReport(report: GameXiReport): GameXiReport {
  const sanitized = { ...report };

  // Sanitise violations
  sanitized.violations = (report.violations ?? []).map((v, i) =>
    sanitizeViolation(v as unknown as Record<string, unknown>, i),
  );

  // Sanitise test cases — ensure category/priority exist
  sanitized.test_cases = (report.test_cases ?? []).map((tc, i) => {
    const fixed = { ...tc };
    if (!fixed.category) {
      console.warn(`[Game-Xi] Test case #${i} (${fixed.id}) missing category`);
      fixed.category = "uncategorized";
    }
    if (!fixed.priority) fixed.priority = "P3";
    if (!fixed.title) fixed.title = fixed.id ?? `TC-${i + 1}`;
    return fixed;
  });

  // Ensure summary object exists
  if (!sanitized.summary) {
    sanitized.summary = {
      total_rules: 0,
      rules_passed: 0,
      rules_violated: sanitized.violations.length,
      p0_violations: 0,
      p1_violations: 0,
      p2_violations: 0,
      p3_violations: 0,
      test_cases_generated: sanitized.test_cases.length,
    };
  }

  // Fill missing numeric summary fields
  sanitized.overall_score ??= 0;
  sanitized.test_case_count ??= sanitized.test_cases.length;
  sanitized.total_time_seconds ??= 0;
  sanitized.accessibility_status ??= "needs_attention";

  return sanitized;
}

export interface StreamCallbacks {
  onStarted?: (taskId: string) => void;
  onProgress?: (progress: ProgressState) => void;
  onComplete?: (result: GameXiReport) => void;
  onError?: (detail: string) => void;
  onCancelled?: () => void;
}

export interface LLMOverride {
  model?: string;
  temperature?: number;
  providerId?: string;
  kbProjectIds?: string[];
}

/**
 * Stream a validation run via SSE. Returns an AbortController to cancel.
 *
 * LLM resolution priority:
 *   1. override.model (from UI model selector) + connected provider config
 *   2. getDefaultLLMConfig() (uses Azure AI Foundry first, then Gemini)
 *
 * If no LLM is configured, calls onError immediately.
 */
export function streamValidation(
  input: GameXiInput,
  callbacks: StreamCallbacks,
  override?: LLMOverride,
): AbortController {
  const controller = new AbortController();

  if (!hasLLMConfigured()) {
    setTimeout(() => {
      callbacks.onError?.(
        "No LLM provider is connected. Go to Integrations and connect Azure AI Foundry or another provider before running validation."
      );
    }, 0);
    return controller;
  }

  // Resolve LLM config: use override providerId if specified, otherwise default
  const llm = (override?.providerId ? getLLMConfigForProvider(override.providerId) : null)
    ?? getDefaultLLMConfig();

  // Map provider ID to backend-expected format
  const mappedProvider = llm?.providerId ? (PROVIDER_MAP[llm.providerId] ?? llm.providerId) : "";

  const body = {
    ...input,
    llm_model: override?.model ?? llm?.model ?? "",
    llm_api_key: llm?.apiKey ?? "",
    llm_temperature: override?.temperature ?? 0.3,
    llm_provider: mappedProvider,
    llm_endpoint: llm?.endpoint ?? "",
    llm_deployment_name: llm?.deploymentName ?? "",
    llm_api_version: llm?.apiVersion ?? "",
    kb_enabled: (override?.kbProjectIds?.length ?? 0) > 0,
    kb_project_ids: override?.kbProjectIds ?? [],
    // Evaluation model (LLM-as-a-Judge for risk scoring)
    ...(() => {
      const evalCfg = getEvaluationLLMConfig();
      if (!evalCfg) return {};
      const ep = PROVIDER_MAP[evalCfg.providerId] ?? evalCfg.providerId;
      return {
        eval_llm_provider: ep,
        eval_llm_model: evalCfg.model,
        eval_llm_api_key: evalCfg.apiKey,
        eval_llm_endpoint: evalCfg.providerId === "azure-foundry" ? (evalCfg.endpoint ?? "") : "",
      };
    })(),
  };

  console.log("[Game-Xi] Validation config:", {
    llm_provider: body.llm_provider,
    llm_model: body.llm_model,
    llm_temperature: body.llm_temperature,
    hasApiKey: !!body.llm_api_key,
  });

  (async () => {
    try {
      const response = await fetch(`${BASE_URL}/validate/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text();
        callbacks.onError?.(`Server error ${response.status}: ${text}`);
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        callbacks.onError?.("No response stream");
        return;
      }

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
          try {
            const event = JSON.parse(line.slice(6));
            switch (event.event) {
              case "started":
                callbacks.onStarted?.(event.task_id);
                break;
              case "progress":
                callbacks.onProgress?.({
                  stage: event.stage,
                  percent: event.percent,
                  detail: event.detail,
                });
                break;
              case "complete":
                callbacks.onComplete?.(sanitizeReport(event.result));
                break;
              case "error":
                callbacks.onError?.(event.detail);
                break;
              case "cancelled":
                callbacks.onCancelled?.();
                break;
            }
          } catch {
            // Ignore malformed SSE lines
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        callbacks.onError?.(
          err instanceof Error ? err.message : "Connection failed",
        );
      }
    }
  })();

  return controller;
}

/**
 * Cancel a running validation task.
 */
export async function cancelValidation(taskId: string): Promise<void> {
  await fetch(
    `${BASE_URL}/validate/cancel?task_id=${encodeURIComponent(taskId)}`,
    { method: "POST" },
  );
}

/**
 * Health check.
 */
export async function getHealth(): Promise<Record<string, unknown>> {
  const res = await fetch(`${BASE_URL}/health`);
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
 * Bulk save validation findings to a Knowledge Base project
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
