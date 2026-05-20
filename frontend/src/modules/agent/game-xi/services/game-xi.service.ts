/**
 * Game-Xi service — SSE streaming through the Node backend.
 * Backend resolves the tenant's LLM credentials server-side and forwards
 * to the Game-Xi Python service.
 */
import { streamAgent, getCurrentPipelineRunId } from "@/lib/agentClient";
import {
  listKBProjects,
  createKBProject as createKBProjectBackend,
  bulkSaveKBItems as bulkSaveKBItemsBackend,
} from "@/lib/kbClient";
import type { GameXiInput, GameXiReport, ProgressState, Violation } from "../types";

const BASE_URL =
  process.env.NEXT_PUBLIC_GAMEXI_URL ?? "http://localhost:8006";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001/api";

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
  providerId?: string;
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
        runId: runId ?? undefined,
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
 * Cancel a running validation task via the common backend proxy.
 */
export async function cancelValidation(taskId: string): Promise<void> {
  await fetch(
    `${API_BASE_URL}/agents/game-xi/cancel?task_id=${encodeURIComponent(taskId)}`,
    { method: "POST" },
  );
}

/**
 * Health check via the common backend proxy.
 */
export async function getHealth(): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE_URL}/agents/game-xi/health`);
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
export async function createKBProject(
  request: KBCreateProjectRequest,
): Promise<{ success: boolean; project?: KBProject; error?: string }> {
  try {
    const project = await createKBProjectBackend(request);
    return { success: true, project: project as KBProject };
  } catch (err) {
    console.error("[KB] Failed to create project:", err);
    return { success: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

/**
 * Bulk save items to a Knowledge Base project via the common backend.
 * The backend injects embedding credentials server-side.
 */
export async function bulkSaveKBItems(
  request: KBBulkSaveRequest,
): Promise<{ success: boolean; created?: number; updated?: number; skipped?: number; error?: string }> {
  try {
    const result = await bulkSaveKBItemsBackend({
      project_id: request.project_id,
      agent_source: request.agent_source ?? "game-xi",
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
