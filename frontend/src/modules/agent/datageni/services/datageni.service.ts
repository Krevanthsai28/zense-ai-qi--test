/**
 * DataGeni service — SSE client for /generate/stream and config/health helpers.
 * Mirrors the streamGenerate pattern used by CaseGeni.
 */
import {
  getDefaultLLMConfig,
  getLLMConfigForProvider,
} from "@/modules/integrations/services/integration.service";
import type { TestCase } from "@/modules/agent/casegeni/types";
import type {
  CompliancePackInfo,
  DataGeniResult,
  DataGeniSSEEvent,
  SchemaSpec,
} from "../types";

const BASE_URL =
  process.env.NEXT_PUBLIC_DATAGENI_URL ?? "http://localhost:8007";

const KB_BASE_URL =
  process.env.NEXT_PUBLIC_KNOWLEDGE_URL ?? "http://localhost:8009";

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
    const r = await fetch(`${BASE_URL}/health`);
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
    const r = await fetch(`${KB_BASE_URL}/projects`);
    if (!r.ok) return [];
    const data = await r.json();
    return (data?.projects ?? data ?? []) as KBProject[];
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
      const llmConfig =
        (args.providerId ? getLLMConfigForProvider(args.providerId) : null) ??
        getDefaultLLMConfig();

      const mappedProvider = llmConfig?.providerId
        ? PROVIDER_MAP[llmConfig.providerId] ?? llmConfig.providerId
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

      const response = await fetch(`${BASE_URL}/generate/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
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
          llm_model: args.llmModel ?? llmConfig?.model ?? null,
          llm_api_key: llmConfig?.apiKey ?? null,
          llm_endpoint: llmConfig?.endpoint ?? null,
          llm_temperature: args.llmTemperature ?? 0.4,
          engine: args.engine ?? "faker",
          kb_project_ids: args.kbProjectIds ?? [],
        }),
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
            const ev = JSON.parse(raw) as DataGeniSSEEvent;
            switch (ev.event) {
              case "started":
                callbacks.onStarted(ev.task_id);
                break;
              case "progress": {
                const { event: _e, stage, percent, detail, ...extra } = ev;
                callbacks.onProgress(stage, percent, detail, extra);
                break;
              }
              case "complete":
                callbacks.onComplete(ev.result);
                break;
              case "error":
                callbacks.onError(ev.detail);
                break;
              case "cancelled":
                callbacks.onCancelled();
                break;
            }
          } catch (parseErr) {
            console.warn("[datageni] failed to parse SSE chunk", parseErr);
          }
        }
      }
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
    await fetch(`${BASE_URL}/generate/cancel?task_id=${encodeURIComponent(taskId)}`, {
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
