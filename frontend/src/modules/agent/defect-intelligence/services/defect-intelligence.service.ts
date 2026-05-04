import type { DefectFile, DefectFileType, AnalysisConfig, AnalysisResult, SSEEvent } from "../types";
import { getLLMConfigForProvider, getDefaultLLMConfig, getEvaluationLLMConfig, getConnectedSources } from "@/modules/integrations/services/integration.service";

const BASE_URL =
  process.env.NEXT_PUBLIC_DEFECT_INTELLIGENCE_URL ?? "http://localhost:8011";

const KB_URL =
  process.env.NEXT_PUBLIC_KNOWLEDGE_URL ?? "http://localhost:8009";

// Map frontend provider IDs to backend provider strings
const PROVIDER_MAP: Record<string, string> = {
  "azure-foundry": "azure_foundry",
  "gemini": "google",
  "google-gemini": "google",
  "openai": "openai",
  "claude": "anthropic",
};

// ─── File helpers ─────────────────────────────────────────────────────────────

const EXT_TYPE_MAP: Record<string, DefectFileType> = {
  xlsx: "excel", xls: "excel", html: "html", htm: "html", csv: "csv", pdf: "pdf",
};

export function getFileType(file: File): DefectFileType | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TYPE_MAP[ext] ?? null;
}

export async function readFileAsDefectFile(file: File): Promise<DefectFile> {
  const type = getFileType(file);
  if (!type) throw new Error(`Unsupported file type: ${file.name}`);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    if (type === "excel" || type === "pdf") {
      reader.onload = (e) => resolve({ name: file.name, type, content: e.target?.result as string, size: file.size });
      reader.readAsDataURL(file);
    } else {
      reader.onload = (e) => resolve({ name: file.name, type, content: e.target?.result as string, size: file.size });
      reader.readAsText(file);
    }
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
  });
}

// ─── SSE Stream ───────────────────────────────────────────────────────────────

export interface StreamCallbacks {
  onStarted: (taskId: string) => void;
  onProgress: (stage: string, percent: number, detail?: string) => void;
  onComplete: (result: AnalysisResult) => void;
  onError: (detail: string) => void;
  onCancelled: () => void;
}

/**
 * Opens a POST SSE stream to /analyze/stream.
 * Returns an AbortController — call `.abort()` to cancel the fetch.
 */
export function streamAnalyze(
  files: DefectFile[],
  config: AnalysisConfig | undefined,
  callbacks: StreamCallbacks,
): AbortController {
  const controller = new AbortController();

  (async () => {
    try {
      const llmConfig = (config?.providerId ? getLLMConfigForProvider(config.providerId) : null)
        ?? getDefaultLLMConfig();
      const isAzure = llmConfig?.providerId === "azure-foundry";
      const mappedProvider = llmConfig?.providerId
        ? (PROVIDER_MAP[llmConfig.providerId] ?? llmConfig.providerId)
        : "google";

      // Evaluation model (LLM-as-a-Judge for severity scoring)
      const evalConfig = getEvaluationLLMConfig();
      const evalProvider = evalConfig?.providerId
        ? (PROVIDER_MAP[evalConfig.providerId] ?? evalConfig.providerId)
        : undefined;
      const isEvalAzure = evalConfig?.providerId === "azure-foundry";

      const requestBody = {
        files,
        llm_model: config?.llm_model || llmConfig?.model || "gemini-2.5-flash",
        llm_api_key: llmConfig?.apiKey ?? "",
        llm_temperature: config?.llm_temperature ?? 0.3,
        llm_provider: mappedProvider,
        ...(isAzure && llmConfig?.endpoint && { llm_endpoint: llmConfig.endpoint }),
        // Evaluation model override (for severity scoring)
        ...(evalConfig && {
          eval_llm_provider: evalProvider,
          eval_llm_model: evalConfig.model,
          eval_llm_api_key: evalConfig.apiKey,
          ...(isEvalAzure && evalConfig.endpoint && { eval_llm_endpoint: evalConfig.endpoint }),
        }),
        // Knowledge Base selection
        kb_enabled: config?.kb_enabled ?? false,
        kb_project_ids: config?.kb_project_ids ?? [],
      };

      console.log("[DefectIntel] Sending config:", {
        kb_enabled: requestBody.kb_enabled,
        kb_project_ids: requestBody.kb_project_ids,
      });

      const response = await fetch(`${BASE_URL}/analyze/stream`, {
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
              case "started": callbacks.onStarted(event.task_id); break;
              case "progress": callbacks.onProgress(event.stage, event.percent, event.detail); break;
              case "complete": callbacks.onComplete(event.result); break;
              case "error": callbacks.onError(event.detail); break;
              case "cancelled": callbacks.onCancelled(); break;
            }
          } catch {
            // skip malformed lines
          }
        }
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
      callbacks.onError(err instanceof Error ? err.message : "Connection failed");
    }
  })();

  return controller;
}

// ─── Cancel ──────────────────────────────────────────────────────────────────

export async function cancelAnalysis(taskId: string): Promise<void> {
  await fetch(
    `${BASE_URL}/analyze/cancel?task_id=${encodeURIComponent(taskId)}`,
    { method: "POST" },
  );
}

// ─── Health ───────────────────────────────────────────────────────────────────

export async function checkHealth(): Promise<{ status: string }> {
  const res = await fetch(`${BASE_URL}/health`);
  if (!res.ok) throw new Error("Defect Intelligence service unreachable");
  return res.json();
}

// ─── Knowledge Base ──────────────────────────────────────────────────────────

interface KBProject {
  id: string;
  name: string;
  external_id?: string;
  description?: string;
  domain?: string;
  document_count?: number;
}

export async function fetchKBProjects(): Promise<KBProject[]> {
  try {
    const res = await fetch(`${KB_URL}/api/projects/`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : data.projects ?? [];
  } catch {
    return [];
  }
}

export async function createKBProject(params: {
  external_id: string;
  name: string;
  description?: string;
  domain?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetch(`${KB_URL}/api/projects/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
    if (!res.ok) return { success: false, error: `HTTP ${res.status}` };
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed" };
  }
}

export async function bulkSaveToKB(request: {
  project_id: string;
  agent_source?: string;
  items: { title: string; content: string; content_type?: string; metadata?: Record<string, unknown> }[];
  skip_duplicates?: boolean;
  integration?: Record<string, unknown>;
}): Promise<{ success: boolean; created?: number; skipped?: number; error?: string }> {
  try {
    const body: Record<string, unknown> = {
      project_id: request.project_id,
      agent_source: request.agent_source ?? "defect_intelligence",
      items: request.items,
      skip_duplicates: request.skip_duplicates ?? true,
    };
    if (request.integration) body.integration = request.integration;
    const res = await fetch(`${KB_URL}/api/projects/${request.project_id}/items/bulk`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) return { success: false, error: `HTTP ${res.status}` };
    const data = await res.json();
    return { success: true, created: data.items_created ?? data.created, skipped: data.items_skipped ?? data.skipped };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed" };
  }
}

// ─── KB Feedback ─────────────────────────────────────────────────────────────

export async function submitKBFeedback(params: {
  item_id: string;
  project_id: string;
  query: string;
  is_positive: boolean;
}): Promise<boolean> {
  try {
    const res = await fetch(`${KB_URL}/api/feedback/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...params, agent_source: "defect_intelligence" }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// ─── Auto-ingest defect patterns to KB ───────────────────────────────────────

export async function autoIngestToKB(
  result: AnalysisResult,
  projectId?: string,
): Promise<{ success: boolean; created?: number; error?: string }> {
  const targetProject = projectId || "defect-intelligence-patterns";

  // Ensure project exists
  await createKBProject({
    external_id: targetProject,
    name: "Defect Intelligence — Lessons Learned",
    description: "Auto-ingested defect patterns, root causes, and recommended fixes from Defect Intelligence analysis.",
    domain: "global",
  });

  const items: { title: string; content: string; content_type: string; metadata: Record<string, unknown> }[] = [];

  // Ingest each cluster as a "lesson learned"
  for (const cluster of result.clusters ?? []) {
    if (!cluster.name || !cluster.root_cause) continue;
    items.push({
      title: `Defect Pattern: ${cluster.name}`,
      content: [
        `## Root Cause\n${cluster.root_cause}`,
        `## Category\n${cluster.category}`,
        `## Severity\n${cluster.severity}`,
        `## Affected Tests\n${cluster.affected_count} test cases`,
        `## Recommended Fix\n${cluster.recommended_fix || "None"}`,
        `## Affected Test Cases\n${cluster.affected_test_cases.slice(0, 10).map((tc: string | Record<string, unknown>) => typeof tc === "string" ? tc : (tc as Record<string, string>).name || JSON.stringify(tc)).join("\n")}`,
      ].join("\n\n"),
      content_type: "documentation",
      metadata: {
        source: "defect-intelligence",
        type: "defect_pattern",
        severity: cluster.severity,
        category: cluster.category,
        affected_count: cluster.affected_count,
      },
    });
  }

  // Ingest recurring error signatures
  for (const sig of result.pattern_analysis?.recurring_signatures ?? []) {
    items.push({
      title: `Recurring Error Signature`,
      content: sig,
      content_type: "documentation",
      metadata: { source: "defect-intelligence", type: "error_signature" },
    });
  }

  // Ingest systemic weaknesses
  for (const weakness of result.pattern_analysis?.systemic_weaknesses ?? []) {
    items.push({
      title: `Systemic Weakness`,
      content: weakness,
      content_type: "documentation",
      metadata: { source: "defect-intelligence", type: "systemic_weakness" },
    });
  }

  // Ingest recommendations
  const allRecs = [
    ...(result.recommendations?.quick_wins ?? []).map(r => `[Quick Win] ${r}`),
    ...(result.recommendations?.sprint_focus ?? []).map(r => `[Sprint Focus] ${r}`),
    ...(result.recommendations?.medium_term ?? []).map(r => `[Medium Term] ${r}`),
  ];
  if (allRecs.length > 0) {
    items.push({
      title: "Remediation Recommendations",
      content: allRecs.join("\n\n"),
      content_type: "documentation",
      metadata: { source: "defect-intelligence", type: "recommendations" },
    });
  }

  if (items.length === 0) return { success: true, created: 0 };

  // Build embedding integration config so KB can generate vectors
  // Uses the same LLM provider selected for the agent
  // Only includes embedding config if a model is explicitly configured
  const llmConfig = getDefaultLLMConfig();
  let integration: Record<string, unknown> | undefined;
  
  if (llmConfig?.providerId === "azure-foundry") {
    // For Azure, require explicit embedding model configuration
    // (must match an actual deployment in Azure)
    const extra = getLLMExtraConfig(llmConfig.providerId);
    if (extra?.embeddingModel) {
      integration = {
        embedding_provider: "azure",
        azure_endpoint: extra.embeddingEndpoint || llmConfig.endpoint,
        azure_api_key: llmConfig.apiKey,
        azure_model: extra.embeddingModel,
      };
    }
  } else if (llmConfig?.providerId === "gemini") {
    // For Google, use default Gemini embedding model
    integration = {
      embedding_provider: "google",
      google_api_key: llmConfig.apiKey,
      google_model: "models/gemini-embedding-001",
    };
  }

  return bulkSaveToKB({
    project_id: targetProject,
    agent_source: "defect_intelligence",
    items,
    skip_duplicates: true,
    integration,
  });
}

// ─── Defect Template / Export ────────────────────────────────────────────────

export interface DefectTicket {
  summary: string;
  description: string;
  priority: string;
  labels: string[];
  component: string;
  affectedTests: string[];
}

export function buildDefectTicket(cluster: {
  label?: string;
  name?: string;
  rootCause?: string;
  root_cause?: string;
  suggestedFix?: string;
  recommended_fix?: string;
  impactLevel?: string;
  severity?: string;
  issueCategory?: string;
  category?: string;
  count?: number;
  affected_count?: number;
  testCases?: { name: string }[];
  affected_test_cases?: string[];
}): DefectTicket {
  const name = cluster.label || cluster.name || "Unknown Cluster";
  const rootCause = cluster.rootCause || cluster.root_cause || "Not identified";
  const fix = cluster.suggestedFix || cluster.recommended_fix || "No fix suggested";
  const severity = cluster.impactLevel || cluster.severity || "Medium";
  const category = cluster.issueCategory || cluster.category || "Uncategorized";
  const count = cluster.count ?? cluster.affected_count ?? 0;
  const tests = cluster.testCases?.map(t => t.name) ?? cluster.affected_test_cases ?? [];

  const priorityMap: Record<string, string> = {
    critical: "Highest", high: "High", medium: "Medium", low: "Low",
  };

  return {
    summary: `[Defect Intelligence] ${name}`,
    description: [
      `h2. Root Cause Analysis`,
      rootCause,
      ``,
      `h2. AI-Suggested Fix`,
      fix,
      ``,
      `h2. Details`,
      `* *Category:* ${category}`,
      `* *Severity:* ${severity}`,
      `* *Affected Tests:* ${count}`,
      ``,
      tests.length > 0 ? `h2. Affected Test Cases\n${tests.slice(0, 20).map(t => `* ${t}`).join("\n")}` : "",
      ``,
      `_Generated by ZenseAI.QI — Defect Intelligence_`,
    ].filter(Boolean).join("\n"),
    priority: priorityMap[severity.toLowerCase()] || "Medium",
    labels: ["defect-intelligence", "ai-generated", category.toLowerCase().replace(/\s+/g, "-")],
    component: category,
    affectedTests: tests,
  };
}

export function copyDefectToClipboard(cluster: Parameters<typeof buildDefectTicket>[0]): void {
  const ticket = buildDefectTicket(cluster);
  const text = [
    `Summary: ${ticket.summary}`,
    `Priority: ${ticket.priority}`,
    `Labels: ${ticket.labels.join(", ")}`,
    `Component: ${ticket.component}`,
    ``,
    `--- Description ---`,
    ticket.description,
  ].join("\n");
  navigator.clipboard.writeText(text);
}

export function exportAllDefectsAsCSV(
  clusters: Parameters<typeof buildDefectTicket>[0][],
): void {
  const header = "Summary,Priority,Labels,Component,Description";
  const rows = clusters.map((c) => {
    const t = buildDefectTicket(c);
    const esc = (s: string) => `"${s.replace(/"/g, '""').replace(/\n/g, "\\n")}"`;
    return [esc(t.summary), esc(t.priority), esc(t.labels.join(";")), esc(t.component), esc(t.description)].join(",");
  });
  const csv = [header, ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `defect-intelligence-defects-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportAllDefectsAsJSON(
  clusters: Parameters<typeof buildDefectTicket>[0][],
): void {
  const tickets = clusters.map(buildDefectTicket);
  const json = JSON.stringify({ defects: tickets, exported_at: new Date().toISOString(), source: "ZenseAI.QI — Defect Intelligence" }, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `defect-intelligence-defects-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── Jira Integration ────────────────────────────────────────────────────────

export function getJiraConfig(): { baseUrl: string; email: string; apiToken: string; projectKey: string } | null {
  try {
    const sources = getConnectedSources();
    const jira = sources.find(s => s.id === "jira");
    if (!jira || !jira.email || !jira.apiTokenMasked) return null;
    // Read actual token from localStorage
    const raw = localStorage.getItem("zenseai_source_api_tokens");
    const tokens: Record<string, string> = raw ? JSON.parse(raw) : {};
    const token = tokens["jira"];
    if (!token) return null;
    return {
      baseUrl: (jira as Record<string, unknown>).baseUrl as string || "",
      email: jira.email,
      apiToken: token,
      projectKey: (jira as Record<string, unknown>).projectKey as string || "",
    };
  } catch {
    return null;
  }
}

export async function pushDefectToJira(
  cluster: Parameters<typeof buildDefectTicket>[0],
  projectKey?: string,
): Promise<{ success: boolean; key?: string; url?: string; error?: string }> {
  // Try to use the DeepSpeci Jira proxy (port 8000) since it has the Jira integration
  const DEEPSPECI_URL = process.env.NEXT_PUBLIC_DEEPSPECI_URL ?? "http://localhost:8000";
  const ticket = buildDefectTicket(cluster);
  try {
    const res = await fetch(`${DEEPSPECI_URL}/jira/push`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "CREATE",
        project_key: projectKey || "",
        summary: ticket.summary,
        description: ticket.description,
        issue_type: "Bug",
      }),
    });
    if (!res.ok) {
      const err = await res.text();
      return { success: false, error: `Jira push failed: ${err}` };
    }
    const data = await res.json();
    return { success: true, key: data.key, url: data.url };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Jira connection failed" };
  }
}
