/**
 * Impact Analyzer Service
 * Handles all API calls to the Impact Analyzer backend service.
 */

import { streamAgent, executeAgent } from "@/lib/agentClient";
import { listKBProjects } from "@/lib/kbClient";
import { enrichAnalysisWithGraphImpact } from "./graph-impact.service";
import type {
  ImpactAnalyzerRequest,
  AnalysisResult,
  StreamEvent,
} from "../types";

interface KBProject {
  id: string;
  name: string;
  description: string;
}

const AGENT_CODE = "impact-analyzer";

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
  const input: ImpactAnalyzerRequest = {
    change_request: changeRequest,
    llm_model: options?.model,
    llm_temperature: options?.temperature,
    kb_project_ids: options?.kbProjectIds ?? ["global"],
    kb_enabled: (options?.kbProjectIds?.length ?? 0) > 0,
  };

  const result = await executeAgent({ agentCode: AGENT_CODE, input });
  return enrichAnalysisWithGraphImpact(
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
  },
): Promise<AnalysisResult | null> {
  const input: ImpactAnalyzerRequest = {
    change_request: changeRequest,
    llm_model: options?.model,
    llm_temperature: options?.temperature,
    kb_project_ids: options?.kbProjectIds ?? ["global"],
    kb_enabled: (options?.kbProjectIds?.length ?? 0) > 0,
  };

  const result = await streamAgent<AnalysisResult>({
    agentCode: AGENT_CODE,
    input,
    onEvent: (rawEvent) => {
      onEvent(rawEvent.data as StreamEvent);
    },
  });

  if (!result) {
    return null;
  }

  return enrichAnalysisWithGraphImpact(changeRequest, input.kb_project_ids, result);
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
