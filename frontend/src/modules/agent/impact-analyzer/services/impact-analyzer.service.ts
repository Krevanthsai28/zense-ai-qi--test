/**
 * Impact Analyzer Service
 * Handles all API calls to the Impact Analyzer backend service.
 */

import { streamAgent, executeAgent, getCurrentPipelineRunId } from "@/lib/agentClient";
import { listKBProjects } from "@/lib/kbClient";
import { enrichAnalysisWithGraphImpact } from "./graph-impact.service";
import type {
  ImpactAnalyzerRequest,
  AnalysisResult,
  StreamEvent,
  CoverageGap,
  GeneratedTestCase,
  ImpactPriority,
} from "../types";
import type { StreamEvent as AgentStreamEvent } from "@/lib/agentClient";

interface KBProject {
  id: string;
  name: string;
  description: string;
}

const AGENT_CODE = "impact-analyzer";
const GRAPH_ENRICHMENT_TIMEOUT_MS = (() => {
  const configured = Number(process.env.NEXT_PUBLIC_IMPACT_ANALYZER_GRAPH_ENRICH_TIMEOUT_MS);
  if (Number.isFinite(configured) && configured > 0) {
    return configured;
  }
  return 30000; // 30s safeguard; return base stream result if enrichment is slow
})();

function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "AbortError" || error.message === "cancelled";
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, timeoutMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, timeoutMs);

    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

async function enrichAnalysisSafely(
  changeRequest: string,
  kbProjectIds: string[] | undefined,
  baseResult: AnalysisResult,
): Promise<AnalysisResult> {
  try {
    return await withTimeout(
      enrichAnalysisWithGraphImpact(changeRequest, kbProjectIds, baseResult),
      GRAPH_ENRICHMENT_TIMEOUT_MS,
      "GRAPH_ENRICHMENT_TIMEOUT",
    );
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }

    if (error instanceof Error && error.message === "GRAPH_ENRICHMENT_TIMEOUT") {
      console.warn("[Impact Analyzer] Graph enrichment timed out; returning base stream result.");
      return baseResult;
    }

    console.warn("[Impact Analyzer] Graph enrichment failed; returning base stream result.", error);
    return baseResult;
  }
}

/**
 * Execute impact analysis synchronously via HTTP.
 */
export async function runAnalysis(
  changeRequest: string,
  options?: {
    model?: string;
    temperature?: number;
    kbProjectIds?: string[];
  },
): Promise<AnalysisResult> {
  const runId = getCurrentPipelineRunId();
  const input: ImpactAnalyzerRequest = {
    change_request: changeRequest,
    llm_model: options?.model,
    llm_temperature: options?.temperature,
    kb_project_ids: options?.kbProjectIds ?? ["global"],
    kb_enabled: (options?.kbProjectIds?.length ?? 0) > 0,
  };

  const result = await executeAgent({ agentCode: AGENT_CODE, input, runId: runId ?? undefined });
  return enrichAnalysisSafely(
    changeRequest,
    input.kb_project_ids,
    result.data as AnalysisResult,
  );
}

/**
 * Stream impact analysis with progress updates.
 * Calls the backend and emits events to the caller.
 */
export async function streamAnalysis(
  changeRequest: string,
  onEvent: (event: StreamEvent) => void,
  options?: {
    model?: string;
    temperature?: number;
    kbProjectIds?: string[];
    signal?: AbortSignal;
  },
): Promise<AnalysisResult | null> {
  const runId = getCurrentPipelineRunId();
  const input: ImpactAnalyzerRequest = {
    change_request: changeRequest,
    llm_model: options?.model,
    llm_temperature: options?.temperature,
    kb_project_ids: options?.kbProjectIds ?? ["global"],
    kb_enabled: (options?.kbProjectIds?.length ?? 0) > 0,
  };

  let completedResult: AnalysisResult | null = null;
  let streamError: string | null = null;

  await streamAgent<unknown>({
    agentCode: AGENT_CODE,
    input,
    runId: runId ?? undefined,
    signal: options?.signal,
    onEvent: (rawEvent) => {
      const rawPayload = rawEvent.data as Record<string, unknown> | null;
      const normalizedType =
        (rawPayload?.type as string | undefined)
        ?? (rawPayload?.event as string | undefined)
        ?? (rawEvent.name ?? undefined)
        ?? "progress";

      const payload = {
        ...(rawPayload ?? {}),
        type: normalizedType,
      } as StreamEvent;

      onEvent(payload);

      if (payload?.type === "complete" && payload.result) {
        completedResult = payload.result;
      }

      if (payload?.type === "error") {
        streamError = payload.error || "Impact Analyzer stream failed";
      }
    },
  });

  if (!completedResult) {
    if (streamError) {
      throw new Error(streamError);
    }
    throw new Error("Impact Analyzer stream ended without a completion payload.");
  }

  if (options?.signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }

  onEvent({
    type: "progress",
    stage: "enriching_graph_impact",
    percent: 95,
  });

  const enrichStartedAt = Date.now();
  const enrichmentHeartbeat = setInterval(() => {
    const elapsedSeconds = Math.floor((Date.now() - enrichStartedAt) / 1000);
    onEvent({
      type: "progress",
      stage: `enriching_graph_impact (${elapsedSeconds}s)`,
      percent: 95,
    });
  }, 5000);

  let enriched: AnalysisResult;
  try {
    enriched = await enrichAnalysisSafely(changeRequest, input.kb_project_ids, completedResult);
  } finally {
    clearInterval(enrichmentHeartbeat);
  }

  onEvent({
    type: "progress",
    stage: "finalizing_results",
    percent: 99,
  });

  return enriched;
}

/**
 * Fetch available Knowledge Base projects via the common backend.
 */
export async function fetchKBProjects(): Promise<KBProject[]> {
  try {
    const projects = await listKBProjects() as KBProject[];
    console.log('[Impact Analyzer] Fetched KB projects:', projects?.length || 0);
    return projects || [];
  } catch (err) {
    console.warn("[Impact Analyzer] Failed to fetch KB projects:", err);
    // Return a default global project even if fetch fails
    return [
      {
        id: "global",
        name: "Global Standards",
        description: "Cross-industry standards and best practices",
      },
    ];
  }
}

/**
 * Export analysis result to CSV format.
 */
export function exportAnalysisAsCSV(result: AnalysisResult): void {
  const rows: Record<string, unknown>[] = [];

  // Export impacted test cases
  if (result.impacted_test_cases && result.impacted_test_cases.length > 0) {
    result.impacted_test_cases.forEach((tc) => {
      rows.push({
        "Type": "Impacted Test",
        "Test Case ID": tc.test_case_id,
        "Title": tc.test_case_title,
        "Priority": tc.priority,
        "Priority Rank": tc.priority_rank ?? "",
        "Priority Reason": tc.priority_reason ?? "",
        "Impact Level": tc.impact_level,
        "Reason": tc.impact_reason,
        "Excluded": tc.excluded_from_primary_regression ? "Yes" : "No",
      });
    });
  }

  // Export generated test cases if any
  if (result.generated_test_cases && result.generated_test_cases.length > 0) {
    result.generated_test_cases.forEach((tc) => {
      rows.push({
        "Type": "Generated Test",
        "Test Case ID": tc.test_case_id,
        "Title": tc.test_case_title,
        "Description": tc.description,
        "Priority": tc.priority || "Not Set",
        "Priority Rank": tc.priority_rank ?? "",
        "Priority Reason": tc.priority_reason ?? "",
        "Generated By": tc.generated_by || "",
      });
    });
  }

  if (rows.length === 0) {
    alert("No data to export");
    return;
  }

  // Convert to CSV
  const keys = Array.from(new Set(rows.flatMap(Object.keys)));
  const escape = (v: unknown) => {
    const s = Array.isArray(v) ? v.join(" | ") : String(v ?? "");
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [
    keys.join(","),
    ...rows.map((r) => keys.map((k) => escape(r[k])).join(",")),
  ].join("\n");

  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `impact-analysis-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Export analysis result to JSON format.
 */
export function exportAnalysisAsJSON(result: AnalysisResult): void {
  const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `impact-analysis-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── Priority mapping from CaseGeni P0/P1/P2/P3 → ImpactPriority ────────────

function mapCaseGeniPriority(p: string): ImpactPriority {
  const n = (p ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (n.includes("p0") || n.includes("mandatory")) return "Mandatory";
  if (n.includes("p1") || n.includes("high")) return "High";
  if (n.includes("p3") || n.includes("low") || n.includes("exclusion")) return "Low";
  return "Medium";
}

/**
 * Generate test cases from CR-Specific BDD scenarios by calling CaseGeni.
 * Formats the BDD Given/When/Then blocks as requirements text and streams
 * through the CaseGeni agent (via Common Backend).
 */
export async function generateFromBDDScenarios(
  changeRequest: string,
  bddGaps: CoverageGap[],
  options?: {
    kbProjectIds?: string[];
    llmApiKey?: string;
    llmProvider?: string;
  },
): Promise<GeneratedTestCase[]> {
  const normalizeText = (value: unknown): string =>
    String(value ?? "").replace(/\s+/g, " ").trim();

  const isInstructionalOrPolicyText = (value: unknown): boolean => {
    const text = normalizeText(value).toLowerCase();
    if (!text) return false;

    const policyTerms = [
      "test case title",
      "instructional language",
      "outcome-only title",
      "wording in the title",
      "empty title",
      "empty test case",
      "guidance wording",
      "required-field validation message",
      "maximum-length title",
    ];
    if (policyTerms.some((term) => text.includes(term))) return true;

    if (/^(accept|reject)\b/.test(text) && text.includes("title")) return true;
    return false;
  };

  const firstValidText = (...candidates: unknown[]): string | undefined => {
    for (const candidate of candidates) {
      const cleaned = normalizeText(candidate);
      if (cleaned && !isInstructionalOrPolicyText(cleaned)) return cleaned;
    }
    return undefined;
  };

  const runId = getCurrentPipelineRunId();
  const scenarioUnits = bddGaps
    .flatMap((gap) => (gap.bdd_scenarios ?? []).map((scenario, scenarioIndex) => ({
      gap,
      scenario,
      scenarioIndex,
    })));

  if (scenarioUnits.length === 0) {
    return [];
  }

  try {
    const listify = (value: unknown): string[] | undefined => {
      if (Array.isArray(value)) {
        const cleaned = value.map((x) => String(x ?? "").trim()).filter(Boolean);
        return cleaned.length > 0 ? cleaned : undefined;
      }
      if (typeof value === "string" && value.trim()) return [value.trim()];
      return undefined;
    };

    const mappedCases: GeneratedTestCase[] = [];

    for (const unit of scenarioUnits) {
      const thenLines = (unit.scenario.then ?? []).map((t) => `    And ${t}`).join("\n");
      const scenarioBlock =
        `### ${unit.gap.description} (Severity: ${unit.gap.severity})\n\n` +
        `  Scenario: ${unit.scenario.title}\n` +
        `    Given ${unit.scenario.given}\n` +
        `    When ${unit.scenario.when}\n` +
        `${thenLines}`;

      const inputText =
        `# CR-Specific BDD Test Scenarios\n\n` +
        `**Change Request:** ${changeRequest}\n\n` +
        `## BDD Scenario to Convert into Test Cases\n\n` +
        `## Generation Constraints\n` +
        `- Generate only UI-layer functional test cases.\n` +
        `- Exclude exception-handling scenarios.\n` +
        `- Generate between 6 and 8 test cases for this single scenario.\n\n` +
        `- Do NOT generate policy/configuration validation checklist items.\n` +
        `- Reject instructional/meta wording in titles (e.g., accept/reject instruction text).\n` +
        `- Generate executable business-behavior test cases only.\n\n` +
        scenarioBlock;

      const requestBody: Record<string, unknown> = {
        text: inputText,
        execution_mode: "online",
        reviewer_mode: "online",
        layers: ["UI"],
        test_types: ["Functional"],
        nf_subtypes: [],
        execution_tags: ["Regression", "Smoke"],
        max_test_count: 8,
        max_per_ac: 8,
        use_llm: true,
        llm_temperature: 1.0,
        kb_enabled: false,
        kb_project_ids: options?.kbProjectIds ?? [],
      };

      if (options?.llmApiKey) requestBody.llm_api_key = options.llmApiKey;
      if (options?.llmProvider) requestBody.llm_provider = options.llmProvider;

      let completedTestCases: unknown[] = [];
      await streamAgent<Record<string, unknown>>({
        agentCode: "casegeni",
        input: requestBody,
        runId: runId ?? undefined,
        onEvent: (ev: AgentStreamEvent) => {
          const payload = ev.data as Record<string, unknown> | null;
          if (!payload || typeof payload !== "object") return;
          if ((payload as Record<string, unknown>).event === "complete") {
            const result = (payload as Record<string, unknown>).result as Record<string, unknown> | undefined;
            if (result && Array.isArray(result.test_cases)) {
              completedTestCases = result.test_cases as unknown[];
            }
          }
        },
      });

      const scenarioCases = completedTestCases.flatMap((tc: unknown, idx: number) => {
      const t = tc as Record<string, unknown>;
      const layer = ((t.test_case_layer as string) ?? (t.layer as string) ?? "").trim();
      const scenarioType = ((t.scenario_type as string) ?? "").trim();
      if (layer && layer.toLowerCase() !== "ui") return [];

      const rawSteps = t.steps as unknown[] | undefined;
      const steps: string[] = Array.isArray(rawSteps)
        ? rawSteps.slice(0, 8).map((s) => {
            if (typeof s === "string") return s;
            const obj = s as Record<string, unknown>;
            const step = (obj.step ?? obj.action ?? obj.description ?? "") as string;
            const exp = (obj.expected ?? obj.expected_result ?? "") as string;
            return exp ? `${step} → ${exp}` : step;
          }).map((line) => normalizeText(line)).filter((line) => line && !isInstructionalOrPolicyText(line))
        : [];

      const expectedResult = firstValidText(t.expected_result, t.expected);

      const ac: string[] =
        steps.length > 0
          ? steps
          : (expectedResult ? [expectedResult] : []);

      const title = firstValidText(t.title, t.test_case_title);
      const description = firstValidText(t.objective, t.description, t.ac_text) ?? "";
      if (!title) return [];
      if (ac.length === 0 && !description) return [];

      return [{
        test_case_id:
          (t.test_case_id as string)
          || `BDD-${String(mappedCases.length + idx + 1).padStart(4, "0")}`,
        test_case_title: title,
        description,
        preconditions: listify(t.preconditions),
        test_data: listify(t.test_data),
        expected_result: expectedResult,
        acceptance_criteria: ac,
        priority: mapCaseGeniPriority((t.priority as string) ?? "P2"),
        generated_by: "casegeni",
        source: "bdd_generated" as const,
        scenario_type: (t.scenario_type as string) ?? "Positive",
        layer: (t.test_case_layer as string) ?? "UI",
      } satisfies GeneratedTestCase];
      }).slice(0, 8);

      mappedCases.push(...scenarioCases);
    }

    return mappedCases;
  } catch (err) {
    console.warn("[ImpactAnalyzer] generateFromBDDScenarios error:", err);
    return [];
  }
}
