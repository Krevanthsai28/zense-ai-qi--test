/**
 * DataGeni service — SSE client routed through the Common Backend
 * (`/api/pipeline-runs/:runId/agents/datageni/stream`). Mirrors CaseGeni.
 */
import { streamAgent, getCurrentPipelineRunId } from "@/lib/agentClient";
import { apiClient, getAuthToken } from "@/lib/apiClient";
import type { TestCase } from "@/modules/agent/casegeni/types";
import type {
  CompliancePackInfo,
  DataGeniResult,
  DataGeniSSEEvent,
  SchemaSpec,
} from "../types";

const BASE_URL =
  process.env.NEXT_PUBLIC_DATAGENI_URL ?? "http://localhost:8007";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001/api";

const PROVIDER_MAP: Record<string, string> = {
  "azure-foundry": "azure_foundry",
  "google-gemini": "google",
  "gemini": "google",
  openai: "openai",
  ollama: "ollama",
};

// ─── Config / health ─────────────────────────────────────────────────────────

export interface DataGeniBackendConfig {
  compliance_packs: CompliancePackInfo[];
  output_formats: string[];
  max_rows_per_entity: number;
  supported_field_formats: string[];
}

export async function fetchDataGeniConfig(): Promise<DataGeniBackendConfig | null> {
  try {
    const r = await fetch(`${BASE_URL}/config`);
    if (!r.ok) return null;
    return (await r.json()) as DataGeniBackendConfig;
  } catch {
    return null;
  }
}

export async function checkDataGeniHealth(): Promise<boolean> {
  try {
    const r = await fetch(`${API_BASE_URL}/agents/datageni/health`);
    return r.ok;
  } catch {
    return false;
  }
}

// ─── Knowledge Base projects ─────────────────────────────────────────────────

export interface KBProject {
  id: string;
  name: string;
  description?: string;
  domain?: string;
  document_count?: number;
}

/**
 * Fetch available Knowledge Base projects directly from the shared
 * knowledge service. Falls back to an empty list if the service is offline.
 */
export async function fetchKBProjects(): Promise<KBProject[]> {
  try {
    const baseUrl = apiClient.baseUrl().replace(/\/$/, "");
    const token = getAuthToken();
    const r = await fetch(`${baseUrl}/kb/proxy/projects`, {
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
      },
    });
    if (!r.ok) return [];
    const data = await r.json();
    const raw = (data?.projects ?? data ?? []) as Record<string, unknown>[];
    return raw.map((p) => ({
      id: (p.external_id as string) || (p.id as string),
      name: p.name as string,
      description: (p.description as string) ?? undefined,
      domain: (p.domain as string) ?? undefined,
      document_count: (p.items_count as number) ?? (p.document_count as number) ?? 0,
    }));
  } catch {
    return [];
  }
}

// ─── SSE Stream ──────────────────────────────────────────────────────────────

export interface StreamGenerateArgs {
  testCases?: TestCase[];
  proseDescription?: string;
  schemaOverride?: SchemaSpec;
  rowsPerEntity: number;
  seed?: number;
  outputFormats: ("json" | "csv" | "excel")[];
  compliancePacks: string[];
  sectorHint?: string | null;
  useLLM: boolean;
  providerId?: string;
  /** Override the model for the selected provider (LLMPickerValue.model) */
  llmModel?: string;
  /** LLM sampling temperature (LLMPickerValue.temperature) */
  llmTemperature?: number;
  /** Knowledge base project IDs surfaced for downstream backend support */
  kbProjectIds?: string[];
  /** "faker" (default, deterministic) or "llm" (every row via LLM) */
  engine?: "faker" | "llm";
}

export interface StreamCallbacks {
  onStarted: (taskId: string) => void;
  onProgress: (stage: string, percent: number, detail?: string, extra?: Record<string, unknown>) => void;
  onComplete: (result: DataGeniResult) => void;
  onError: (detail: string) => void;
  onCancelled: () => void;
}

export function streamGenerate(args: StreamGenerateArgs, callbacks: StreamCallbacks): AbortController {
  const controller = new AbortController();

  (async () => {
    try {
      // LLM credentials are resolved server-side from agents/.env.
      // Frontend only forwards the selected provider/model hints.
      const mappedProvider = args.providerId
        ? PROVIDER_MAP[args.providerId] ?? args.providerId
        : "google";

      // Compact test case payload — only fields the backend reads
      const testCasesLite =
        args.testCases?.map((tc) => ({
          test_case_id: tc.test_case_id,
          title: tc.title,
          test_data: tc.test_data ?? [],
          preconditions: tc.preconditions ?? [],
          steps: tc.steps ?? [],
          expected_result: tc.expected_result,
          test_case_layer: tc.test_case_layer,
        })) ?? null;

      const requestBody: Record<string, unknown> = {
        test_cases: testCasesLite,
        prose_description: args.proseDescription ?? null,
        schema_override: args.schemaOverride ?? null,
        rows_per_entity: args.rowsPerEntity,
        seed: args.seed ?? null,
        output_formats: args.outputFormats,
        compliance_packs: args.compliancePacks,
        sector_hint: args.sectorHint ?? null,
        use_llm: args.useLLM,
        llm_provider: mappedProvider,
        // LLM credentials (api key / endpoint) are injected by the Common
        // Backend at /api/agents/datageni/stream — DO NOT send sentinel nulls
        // here, those would clobber the backend-injected values.
        llm_model: args.llmModel ?? null,
        llm_temperature: args.llmTemperature ?? 0.4,
        engine: args.engine ?? "faker",
        kb_project_ids: args.kbProjectIds ?? [],
      };

      const runId = getCurrentPipelineRunId();

      await streamAgent({
        agentCode: "datageni",
        input: requestBody,
        runId: runId ?? undefined,
        signal: controller.signal,
        onEvent: (ev) => {
          const payload = ev.data as DataGeniSSEEvent | null;
          if (!payload || typeof payload !== "object" || !("event" in payload)) return;
          switch (payload.event) {
            case "started":
              callbacks.onStarted(payload.task_id);
              break;
            case "progress": {
              const { event: _e, stage, percent, detail, ...extra } = payload;
              callbacks.onProgress(stage, percent, detail, extra);
              break;
            }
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
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        callbacks.onCancelled();
      } else {
        callbacks.onError((err as Error).message ?? String(err));
      }
    }
  })();

  return controller;
}

export async function cancelGenerate(taskId: string): Promise<void> {
  try {
    await fetch(`${API_BASE_URL}/agents/datageni/cancel?task_id=${encodeURIComponent(taskId)}`, {
      method: "POST",
    });
  } catch {
    /* swallow — cancellation is best-effort */
  }
}

// ─── Helpers: download + base64 ──────────────────────────────────────────────

export function downloadTextFile(filename: string, contents: string, mime = "text/plain") {
  const blob = new Blob([contents], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadBase64File(filename: string, base64: string, mime: string) {
  const byteChars = atob(base64);
  const bytes = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++) bytes[i] = byteChars.charCodeAt(i);
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
