import type { AccessibilityInput, AuditReport, AuditProgress, AccessibilityProject, Violation, AIExecutiveSummary, AIRemediation, AICodeFixResult, AIStatus } from "../types";
import { getLLMConfigForProvider, getDefaultLLMConfig } from "@/modules/integrations/services/integration.service";

const API_BASE =
  process.env.NEXT_PUBLIC_ACCESSIBILITY_API_URL ?? "http://localhost:8005";

// Map frontend provider IDs to backend provider strings
const PROVIDER_MAP: Record<string, string> = {
  "azure-foundry": "azure_foundry",
  "gemini": "gemini",
  "google-gemini": "google",
  "openai": "openai",
  "claude": "openai",  // Claude via OpenAI-compatible API
  "llama": "ollama",
  "mistral": "ollama",
};

/**
 * Start an accessibility audit
 */
export async function runAccessibilityAudit(
  input: AccessibilityInput,
  onProgress?: (progress: AuditProgress) => void
): Promise<AuditReport> {
  try {
    // Resolve LLM config from provider ID
    const llmConfig = (input.llm_provider ? getLLMConfigForProvider(input.llm_provider) : null)
      ?? getDefaultLLMConfig();
    const isAzure = llmConfig?.providerId === "azure-foundry";

    // Map provider ID to backend-expected format
    const mappedProvider = llmConfig?.providerId 
      ? (PROVIDER_MAP[llmConfig.providerId] ?? llmConfig.providerId) 
      : "google";

    // Build request body with resolved LLM credentials
    const requestBody = {
      ...input,
      // LLM configuration for backend
      llm_api_key: llmConfig?.apiKey ?? "",
      llm_model: input.llm_model ?? llmConfig?.model ?? "gemini-2.5-flash",
      llm_temperature: input.llm_temperature ?? 1.0,
      llm_provider: mappedProvider,
      // Azure AI Foundry specific - add endpoint
      ...(isAzure && llmConfig?.endpoint && {
        llm_endpoint: llmConfig.endpoint,
      }),
    };

    console.log("[Accessibility] Audit config:", {
      llm_provider: requestBody.llm_provider,
      llm_model: requestBody.llm_model,
      llm_temperature: requestBody.llm_temperature,
      hasApiKey: !!requestBody.llm_api_key,
      scanMode: requestBody.scanMode,
      useAICrawl: requestBody.useAICrawl,
      crawlDepth: requestBody.crawlDepth,
    });

    const response = await fetch(`${API_BASE}/api/accessibility/audit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ message: "Audit failed" }));
      throw new Error(error.message || "Failed to run accessibility audit");
    }

    // If streaming progress is supported
    if (response.headers.get("content-type")?.includes("text/event-stream")) {
      return handleStreamedResponse(response, onProgress);
    }

    return response.json();
  } catch (err) {
    if (err instanceof TypeError && err.message.includes("fetch")) {
      throw new Error(
        `Cannot connect to Accessibility API at ${API_BASE}. Please ensure the backend server is running (cd agents/Accessibility && npm start)`
      );
    }
    throw err;
  }
}

/**
 * Handle SSE streaming for progress updates
 */
async function handleStreamedResponse(
  response: Response,
  onProgress?: (progress: AuditProgress) => void
): Promise<AuditReport> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("No response body");

  const decoder = new TextDecoder();
  let result: AuditReport | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    const chunk = decoder.decode(value);
    const lines = chunk.split("\n");

    for (const line of lines) {
      if (line.startsWith("data: ")) {
        const data = JSON.parse(line.slice(6));
        if (data.type === "progress" && onProgress) {
          onProgress(data.payload);
        } else if (data.type === "complete") {
          result = data.payload;
        }
      }
    }
  }

  if (!result) throw new Error("No audit result received");
  return result;
}

/**
 * Get audit status for a running audit
 */
export async function getAuditStatus(auditId: string): Promise<AuditProgress> {
  const response = await fetch(`${API_BASE}/api/accessibility/audit/${auditId}/status`);
  if (!response.ok) throw new Error("Failed to get audit status");
  return response.json();
}

/**
 * Get a stored audit report by ID
 */
export async function getAuditReport(reportId: string): Promise<AuditReport> {
  const response = await fetch(`${API_BASE}/api/accessibility/reports/${reportId}`);
  if (!response.ok) throw new Error("Failed to get audit report");
  return response.json();
}

/**
 * List all accessibility projects
 */
export async function listProjects(): Promise<AccessibilityProject[]> {
  const response = await fetch(`${API_BASE}/api/accessibility/projects`);
  if (!response.ok) throw new Error("Failed to list projects");
  return response.json();
}

/**
 * Get project details with audit history
 */
export async function getProject(projectId: string): Promise<AccessibilityProject & { audits: AuditReport[] }> {
  const response = await fetch(`${API_BASE}/api/accessibility/projects/${projectId}`);
  if (!response.ok) throw new Error("Failed to get project");
  return response.json();
}

/**
 * Delete a project and its audit reports
 */
export async function deleteProject(projectId: string): Promise<void> {
  const response = await fetch(`${API_BASE}/api/accessibility/projects/${projectId}`, {
    method: "DELETE",
  });
  if (!response.ok) throw new Error("Failed to delete project");
}

/**
 * Download audit report in specified format
 */
export function getReportDownloadUrl(reportId: string, format: "html" | "json" | "markdown"): string {
  return `${API_BASE}/api/accessibility/reports/${reportId}/download?format=${format}`;
}

/**
 * Re-run audit for an existing project
 */
export async function rerunAudit(
  projectId: string,
  onProgress?: (progress: AuditProgress) => void
): Promise<AuditReport> {
  const response = await fetch(`${API_BASE}/api/accessibility/projects/${projectId}/rerun`, {
    method: "POST",
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: "Re-run failed" }));
    throw new Error(error.message || "Failed to re-run audit");
  }

  if (response.headers.get("content-type")?.includes("text/event-stream")) {
    return handleStreamedResponse(response, onProgress);
  }

  return response.json();
}

// ═══════════════════════════════════════════════════════════════════════════════
// AI-POWERED FEATURES
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Check AI status and capabilities
 */
export async function getAIStatus(): Promise<AIStatus> {
  const response = await fetch(`${API_BASE}/api/accessibility/ai/status`);
  if (!response.ok) {
    return {
      enabled: false,
      provider: null,
      model: null,
      features: {
        smartLoginDetection: false,
        executiveSummary: false,
        remediation: false,
        codeFixes: false,
      },
    };
  }
  return response.json();
}

/**
 * Generate AI executive summary for an audit report
 */
export async function generateAISummary(report: AuditReport): Promise<AIExecutiveSummary> {
  const response = await fetch(`${API_BASE}/api/accessibility/ai/summary`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ report }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: "AI summary failed" }));
    throw new Error(error.message || error.error || "Failed to generate AI summary");
  }

  const data = await response.json();
  return data.summary;
}

/**
 * Generate AI remediation suggestions for a violation
 */
export async function generateAIRemediation(violation: Violation): Promise<AIRemediation> {
  const response = await fetch(`${API_BASE}/api/accessibility/ai/remediation`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ violation }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: "AI remediation failed" }));
    throw new Error(error.message || error.error || "Failed to generate AI remediation");
  }

  const data = await response.json();
  return data.remediation;
}

/**
 * Generate AI remediation for multiple violations
 */
export async function generateBatchRemediation(violations: Violation[]): Promise<Array<{ violationId: string } & AIRemediation>> {
  const response = await fetch(`${API_BASE}/api/accessibility/ai/remediation/batch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ violations }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: "AI batch remediation failed" }));
    throw new Error(error.message || error.error || "Failed to generate batch remediation");
  }

  const data = await response.json();
  return data.remediations;
}

/**
 * Generate AI code fixes for a violation
 */
export async function generateAICodeFix(violation: Violation): Promise<AICodeFixResult> {
  const response = await fetch(`${API_BASE}/api/accessibility/ai/code-fix`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ violation }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: "AI code fix failed" }));
    throw new Error(error.message || error.error || "Failed to generate AI code fix");
  }

  const data = await response.json();
  return data.fixes;
}

/**
 * Generate AI code fixes for multiple violations
 */
export async function generateBatchCodeFixes(violations: Violation[]): Promise<Array<{ violationId: string } & AICodeFixResult>> {
  const response = await fetch(`${API_BASE}/api/accessibility/ai/code-fix/batch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ violations }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: "AI batch code fix failed" }));
    throw new Error(error.message || error.error || "Failed to generate batch code fixes");
  }

  const data = await response.json();
  return data.fixes;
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
    const res = await fetch(`${API_BASE}/api/kb/projects`);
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
    const res = await fetch(`${API_BASE}/api/kb/projects`, {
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
 * Bulk save accessibility findings to a Knowledge Base project
 */
export async function bulkSaveKBItems(request: KBBulkSaveRequest): Promise<{ success: boolean; created?: number; updated?: number; skipped?: number; error?: string }> {
  try {
    const res = await fetch(`${API_BASE}/api/kb/items/bulk`, {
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
