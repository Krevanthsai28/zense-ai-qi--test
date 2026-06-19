import type {
  AccessibilityInput,
  AuditReport,
  AuditProgress,
  AccessibilityProject,
  Violation,
  AIExecutiveSummary,
  AIRemediation,
  AICodeFixResult,
  AIStatus,
} from "../types";
import { executeAgent, agentProxy, agentProxyUrl, getCurrentPipelineRunId } from "@/lib/agentClient";

// Registry code — every call (incl. the binary report download) goes through
// the backend passthrough proxy (/api/agents/accessibility-intelligence/proxy/...)
// so the frontend never talks to the agent (:8005) directly.
const ACCESSIBILITY_AGENT = "accessibility-intelligence";

/**
 * Run an accessibility audit through the Node backend. The backend resolves
 * the tenant's LLM credentials server-side and forwards to the upstream
 * Accessibility service. Progress callbacks are accepted for API compat
 * but the current backend route is sync-only — no events are emitted.
 */
export async function runAccessibilityAudit(
  input: AccessibilityInput,
  _onProgress?: (progress: AuditProgress) => void,
): Promise<AuditReport> {
  void _onProgress;
  const result = await executeAgent<AuditReport>({
    agentCode: "accessibility-intelligence",
    input,
    runId: getCurrentPipelineRunId() ?? undefined,
  });
  return result.data;
}

/**
 * Get audit status for a running audit
 */
export async function getAuditStatus(auditId: string): Promise<AuditProgress> {
  return agentProxy<AuditProgress>(
    ACCESSIBILITY_AGENT,
    `api/accessibility/audit/${auditId}/status`,
  );
}

/**
 * Get a stored audit report by ID
 */
export async function getAuditReport(reportId: string): Promise<AuditReport> {
  return agentProxy<AuditReport>(ACCESSIBILITY_AGENT, `api/accessibility/reports/${reportId}`);
}

/**
 * List all accessibility projects
 */
export async function listProjects(): Promise<AccessibilityProject[]> {
  return agentProxy<AccessibilityProject[]>(ACCESSIBILITY_AGENT, "api/accessibility/projects");
}

/**
 * Get project details with audit history
 */
export async function getProject(projectId: string): Promise<AccessibilityProject & { audits: AuditReport[] }> {
  return agentProxy<AccessibilityProject & { audits: AuditReport[] }>(
    ACCESSIBILITY_AGENT,
    `api/accessibility/projects/${projectId}`,
  );
}

/**
 * Delete a project and its audit reports
 */
export async function deleteProject(projectId: string): Promise<void> {
  await agentProxy(ACCESSIBILITY_AGENT, `api/accessibility/projects/${projectId}`, {
    method: "DELETE",
  });
}

/**
 * Download audit report in specified format
 */
export function getReportDownloadUrl(reportId: string, format: "html" | "json" | "markdown"): string {
  return agentProxyUrl(
    ACCESSIBILITY_AGENT,
    `api/accessibility/reports/${reportId}/download`,
    { query: { format } },
  );
}

/**
 * Re-run audit for an existing project
 */
export async function rerunAudit(
  projectId: string,
  onProgress?: (progress: AuditProgress) => void
): Promise<AuditReport> {
  void onProgress; // legacy SSE progress not surfaced for re-runs
  return agentProxy<AuditReport>(
    ACCESSIBILITY_AGENT,
    `api/accessibility/projects/${projectId}/rerun`,
    { method: "POST" },
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// AI-POWERED FEATURES
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Check AI status and capabilities
 */
export async function getAIStatus(): Promise<AIStatus> {
  try {
    return await agentProxy<AIStatus>(ACCESSIBILITY_AGENT, "api/accessibility/ai/status");
  } catch {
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
}

/**
 * Generate AI executive summary for an audit report
 */
export async function generateAISummary(report: AuditReport): Promise<AIExecutiveSummary> {
  const data = await agentProxy<{ summary: AIExecutiveSummary }>(
    ACCESSIBILITY_AGENT,
    "api/accessibility/ai/summary",
    { method: "POST", body: { report } },
  );
  return data.summary;
}

/**
 * Generate AI remediation suggestions for a violation
 */
export async function generateAIRemediation(violation: Violation): Promise<AIRemediation> {
  const data = await agentProxy<{ remediation: AIRemediation }>(
    ACCESSIBILITY_AGENT,
    "api/accessibility/ai/remediation",
    { method: "POST", body: { violation } },
  );
  return data.remediation;
}

/**
 * Generate AI remediation for multiple violations
 */
export async function generateBatchRemediation(violations: Violation[]): Promise<Array<{ violationId: string } & AIRemediation>> {
  const data = await agentProxy<{ remediations: Array<{ violationId: string } & AIRemediation> }>(
    ACCESSIBILITY_AGENT,
    "api/accessibility/ai/remediation/batch",
    { method: "POST", body: { violations } },
  );
  return data.remediations;
}

/**
 * Generate AI code fixes for a violation
 */
export async function generateAICodeFix(violation: Violation): Promise<AICodeFixResult> {
  const data = await agentProxy<{ fixes: AICodeFixResult }>(
    ACCESSIBILITY_AGENT,
    "api/accessibility/ai/code-fix",
    { method: "POST", body: { violation } },
  );
  return data.fixes;
}

/**
 * Generate AI code fixes for multiple violations
 */
export async function generateBatchCodeFixes(violations: Violation[]): Promise<Array<{ violationId: string } & AICodeFixResult>> {
  const data = await agentProxy<{ fixes: Array<{ violationId: string } & AICodeFixResult> }>(
    ACCESSIBILITY_AGENT,
    "api/accessibility/ai/code-fix/batch",
    { method: "POST", body: { violations } },
  );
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
    const data = await agentProxy<{ projects?: KBProject[] }>(ACCESSIBILITY_AGENT, "api/kb/projects");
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
    const data = await agentProxy<{ error?: string; project?: KBProject }>(
      ACCESSIBILITY_AGENT,
      "api/kb/projects",
      { method: "POST", body: request },
    );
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
    const data = await agentProxy<{
      error?: string;
      items_created?: number;
      created?: number;
      items_updated?: number;
      items_skipped?: number;
      skipped?: number;
    }>(ACCESSIBILITY_AGENT, "api/kb/items/bulk", { method: "POST", body: request });
    if (data.error) {
      return { success: false, error: data.error };
    }
    return { success: true, created: data.items_created ?? data.created, updated: data.items_updated, skipped: data.items_skipped ?? data.skipped };
  } catch (err) {
    console.error("[KB] Failed to bulk save items:", err);
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}
