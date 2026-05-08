/**
 * Game-Xi service — SSE streaming through the Node backend.
 * Backend resolves the tenant's LLM credentials server-side and forwards
 * to the Game-Xi Python service.
 */
import { streamAgent, getCurrentPipelineRunId } from "@/lib/agentClient";
import type { GameXiInput, GameXiReport, ProgressState, Violation } from "../types";

const BASE_URL =
  process.env.NEXT_PUBLIC_GAMEXI_URL ?? "http://localhost:8006";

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
    issues.push("missing title → using rule_id");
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

  sanitized.violations = (report.violations ?? []).map((v, i) =>
    sanitizeViolation(v as unknown as Record<string, unknown>, i),
  );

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
  kbProjectIds?: string[];
}

/**
 * Stream a validation run via the backend SSE pass-through.
 * Requires an active pipeline run.
 */
export function streamValidation(
  input: GameXiInput,
  callbacks: StreamCallbacks,
  override?: LLMOverride,
): AbortController {
  const controller = new AbortController();

  const runId = getCurrentPipelineRunId();
  if (!runId) {
    setTimeout(() => {
      callbacks.onError?.(
        "No active pipeline run — open this agent through a project pipeline.",
      );
    }, 0);
    return controller;
  }

  const body: Record<string, unknown> = {
    ...input,
    llm_temperature: override?.temperature ?? 0.3,
    kb_enabled: (override?.kbProjectIds?.length ?? 0) > 0,
    kb_project_ids: override?.kbProjectIds ?? [],
  };
  if (override?.model) body.llm_model = override.model;

  (async () => {
    try {
      await streamAgent({
        agentCode: "game-xi",
        input: body,
        runId,
        signal: controller.signal,
        onEvent: (ev) => {
          const payload = ev.data as Record<string, unknown> | null;
          if (!payload || typeof payload !== "object" || !("event" in payload)) return;
          const eventName = payload.event as string;
          switch (eventName) {
            case "started":
              callbacks.onStarted?.(payload.task_id as string);
              break;
            case "progress":
              callbacks.onProgress?.({
                stage: payload.stage as string,
                percent: payload.percent as number,
                detail: payload.detail as string | undefined,
              });
              break;
            case "complete":
              callbacks.onComplete?.(sanitizeReport(payload.result as GameXiReport));
              break;
            case "error":
              callbacks.onError?.(payload.detail as string);
              break;
            case "cancelled":
              callbacks.onCancelled?.();
              break;
          }
        },
      });
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        callbacks.onError?.(err instanceof Error ? err.message : "Connection failed");
      }
    }
  })();

  return controller;
}

/**
 * Cancel a running validation task. Calls the upstream Game-Xi service
 * directly since cancellation is a side-channel concern.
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

// ─── Knowledge Base (untouched — direct upstream calls) ──────────────────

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

export async function createKBProject(
  request: KBCreateProjectRequest,
): Promise<{ success: boolean; project?: KBProject; error?: string }> {
  try {
    const res = await fetch(`${BASE_URL}/kb/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    const data = await res.json();
    if (data.error) return { success: false, error: data.error };
    return { success: true, project: data.project };
  } catch (err) {
    console.error("[KB] Failed to create project:", err);
    return { success: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

export async function bulkSaveKBItems(
  request: KBBulkSaveRequest,
): Promise<{ success: boolean; created?: number; updated?: number; skipped?: number; error?: string }> {
  try {
    const res = await fetch(`${BASE_URL}/kb/items/bulk`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    const data = await res.json();
    if (data.error) return { success: false, error: data.error };
    return {
      success: true,
      created: data.items_created ?? data.created,
      updated: data.items_updated,
      skipped: data.items_skipped ?? data.skipped,
    };
  } catch (err) {
    console.error("[KB] Failed to bulk save items:", err);
    return { success: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}
