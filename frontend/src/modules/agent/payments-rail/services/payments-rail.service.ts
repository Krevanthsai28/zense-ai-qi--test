/**
 * Payments Rail QE service — SSE client routed through Common Backend
 * (`/api/pipeline-runs/:runId/agents/payments-rail/stream`). Mirrors DataGeni.
 */
import { streamAgent, getCurrentPipelineRunId } from "@/lib/agentClient";
import { apiClient } from "@/lib/apiClient";
import type {
  AttachmentRef,
  ChatResult,
  ChatSSEEvent,
  ChatTranscriptMessage,
  DeepSpeciStoryLite,
  DetectedContext,
  PaymentsRailBackendConfig,
  PaymentsRailResult,
  PaymentsRailSSEEvent,
  TestScenario,
  UploadResponse,
  UserStoryOut,
} from "../types";

const BASE_URL =
  process.env.NEXT_PUBLIC_PAYMENTS_RAIL_URL ?? "http://localhost:8012";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001/api";

// ─── Config / health ─────────────────────────────────────────────────────────

export async function fetchPaymentsRailConfig(): Promise<PaymentsRailBackendConfig | null> {
  try {
    const r = await fetch(`${BASE_URL}/config`, { credentials: "include" });
    if (!r.ok) return null;
    return (await r.json()) as PaymentsRailBackendConfig;
  } catch {
    return null;
  }
}

export async function checkPaymentsRailHealth(): Promise<boolean> {
  try {
    const r = await fetch(`${API_BASE_URL}/agents/payments-rail/health`, { credentials: "include" });
    return r.ok;
  } catch {
    return false;
  }
}

// ─── SSE Stream ──────────────────────────────────────────────────────────────

export interface StreamGenerateArgs {
  deepspeciStory?: DeepSpeciStoryLite | null;
  prompt?: string | null;
  rails: string[];
  regions: string[];
  messageFormats: string[];
  compliancePacks: string[];
  maxScenarios: number;
  useLLM: boolean;
  llmProvider?: string;
  llmModel?: string;
  llmTemperature?: number;
  kbProjectIds?: string[];
  attachments?: AttachmentRef[];
}

export interface StreamCallbacks {
  onStarted: (taskId: string) => void;
  onProgress: (
    stage: string,
    percent: number,
    detail?: string,
    extra?: Record<string, unknown>,
  ) => void;
  onComplete: (result: PaymentsRailResult) => void;
  onError: (detail: string) => void;
  onCancelled: () => void;
}

export function streamGenerate(
  args: StreamGenerateArgs,
  callbacks: StreamCallbacks,
): AbortController {
  const controller = new AbortController();

  (async () => {
    try {
      const requestBody: Record<string, unknown> = {
        deepspeci_story: args.deepspeciStory ?? null,
        prompt: args.prompt ?? null,
        rails: args.rails,
        regions: args.regions,
        message_formats: args.messageFormats,
        compliance_packs: args.compliancePacks,
        max_scenarios: args.maxScenarios,
        use_llm: args.useLLM,
        kb_project_ids: args.kbProjectIds ?? [],
        attachments: args.attachments ?? [],
      };
      if (args.llmProvider) requestBody.llm_provider = args.llmProvider;
      if (args.llmModel) requestBody.llm_model = args.llmModel;
      if (typeof args.llmTemperature === "number") requestBody.llm_temperature = args.llmTemperature;

      const runId = getCurrentPipelineRunId();

      await streamAgent({
        agentCode: "payments-rail",
        input: requestBody,
        runId: runId ?? undefined,
        signal: controller.signal,
        onEvent: (ev) => {
          const payload = ev.data as PaymentsRailSSEEvent | null;
          if (!payload || typeof payload !== "object" || !("event" in payload)) return;
          switch (payload.event) {
            case "started":
              callbacks.onStarted(payload.task_id);
              break;
            case "progress": {
              const { stage, percent, detail, ...extra } = payload;
              // strip the discriminator from the extras object
              delete (extra as Record<string, unknown>).event;
              callbacks.onProgress(stage, percent, detail, extra);
              break;
            }
            case "complete":
              callbacks.onComplete(payload.result);
              break;
            case "validation_error":
              // Treat backend-side validation rejections like an error so the
              // workspace UI shows the friendly message instead of silently
              // ending the stream.
              callbacks.onError(payload.detail);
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
    await fetch(
      `${API_BASE_URL}/agents/payments-rail/cancel?task_id=${encodeURIComponent(taskId)}`,
      { method: "POST", credentials: "include" },
    );
  } catch {
    /* best-effort */
  }
}

// ─── M6 Attachments ──────────────────────────────────────────────────────────

export async function uploadAttachment(
  file: File,
  kind: string = "existing_test_cases",
): Promise<UploadResponse> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("kind", kind);
  const r = await fetch(`${BASE_URL}/attachments/upload`, {
    method: "POST",
    credentials: "include",
    body: fd,
  });
  if (!r.ok) {
    let detail = `Upload failed (${r.status})`;
    try {
      const j = await r.json();
      detail = j?.detail ?? detail;
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  return (await r.json()) as UploadResponse;
}

export async function deleteAttachment(uploadId: string): Promise<void> {
  try {
    await fetch(`${BASE_URL}/attachments/${encodeURIComponent(uploadId)}`, {
      method: "DELETE",
      credentials: "include",
    });
  } catch {
    /* best-effort */
  }
}

// ─── M7 Knowledge Base projects ──────────────────────────────────────────────

export interface KBProject {
  id: string;
  name: string;
  description?: string;
  domain?: string;
  document_count?: number;
}

export async function fetchKBProjects(): Promise<KBProject[]> {
  try {
    const baseUrl = apiClient.baseUrl().replace(/\/$/, "");
    const r = await fetch(`${baseUrl}/kb/proxy/projects/`, {
      credentials: "include",
    });
    if (!r.ok) return [];
    const data = await r.json();
    const raw = (data?.projects ?? data ?? []) as Record<string, unknown>[];
    // KB API returns { id: UUID, external_id, items_count } — normalise to
    // the shape KnowledgeBaseMultiSelect expects.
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

// ─── M5 Chat (conversational refinement) ────────────────────────────────────

export interface StreamChatArgs {
  transcript: ChatTranscriptMessage[];
  currentScenarios: TestScenario[];
  userStory?: UserStoryOut | null;
  detectedContext?: DetectedContext | null;
  uploadIds?: string[];
  kbProjectIds?: string[];
  useLLM?: boolean;
  llmProvider?: string;
  llmModel?: string;
  llmTemperature?: number;
}

export interface ChatCallbacks {
  onStarted?: (taskId: string) => void;
  onProgress?: (stage: string, percent: number, detail?: string) => void;
  onComplete: (result: ChatResult) => void;
  onError: (detail: string) => void;
  onCancelled?: () => void;
}

/**
 * SSE streaming refinement chat — routed through the Common Backend so the
 * tenant's LLM credentials are injected server-side. Mirrors `streamGenerate`.
 */
export function streamChat(args: StreamChatArgs, callbacks: ChatCallbacks): AbortController {
  const controller = new AbortController();

  (async () => {
    try {
      const body: Record<string, unknown> = {
        transcript: args.transcript,
        current_scenarios: args.currentScenarios,
        user_story: args.userStory ?? null,
        detected_context: args.detectedContext ?? null,
        upload_ids: args.uploadIds ?? [],
        kb_project_ids: args.kbProjectIds ?? [],
        use_llm: args.useLLM ?? true,
      };
      if (args.llmProvider) body.llm_provider = args.llmProvider;
      if (args.llmModel) body.llm_model = args.llmModel;
      if (typeof args.llmTemperature === "number") body.llm_temperature = args.llmTemperature;

      await streamAgent({
        agentCode: "payments-rail",
        subPath: "chat",
        input: body,
        signal: controller.signal,
        onEvent: (ev) => {
          const payload = ev.data as ChatSSEEvent | null;
          if (!payload || typeof payload !== "object" || !("event" in payload)) return;
          switch (payload.event) {
            case "started":
              callbacks.onStarted?.(payload.task_id);
              break;
            case "progress":
              callbacks.onProgress?.(payload.stage, payload.percent, payload.detail);
              break;
            case "complete":
              callbacks.onComplete(payload.result);
              break;
            case "error":
              callbacks.onError(payload.detail);
              break;
            case "cancelled":
              callbacks.onCancelled?.();
              break;
          }
        },
      });
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        callbacks.onCancelled?.();
      } else {
        callbacks.onError((err as Error).message ?? String(err));
      }
    }
  })();

  return controller;
}
