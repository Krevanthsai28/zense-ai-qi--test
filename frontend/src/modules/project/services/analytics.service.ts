/**
 * ZenseAI.QI — Analytics Data Service
 *
 * Computes dashboard metrics from localStorage pipeline data + KB API.
 */

import {
  getAllPipelineData,
  getProjectPipelineData,
  type PipelineData,
  type PipelineRun,
  type AgentOutput,
} from "./pipeline-data.service";

const PROJECTS_KEY = "zenseai_projects";

// ── Types ─────────────────────────────────────────────────────────

export interface KBGrowthPoint {
  date: string;          // YYYY-MM-DD
  count: number;         // items created that day
  cumulative: number;    // running total
}

export interface KBStatsData {
  totalItems: number;
  itemsByType: Record<string, number>;
  itemsBySource: Record<string, number>;
  connectorsCount: number;
}

export interface AgentExecSummary {
  agentId: string;
  agentName: string;
  totalRuns: number;
  recentRuns: {
    runId: string;
    timestamp: string;
    projectId: string;
    projectName: string;
    pipelineRunId?: string;
    pipelineRunCode?: string;
    validated: boolean;
  }[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  status: string;
  pipelineCount: number;
  totalRuns: number;
  totalAgentExecutions: number;
  lastExecution?: string;
  createdAt: string;
}

export interface PipelineRunSummary {
  pipelineRunId: string;
  runCode?: string;
  projectId: string;
  projectName: string;
  startedAt: string;
  completedAt?: string;
  status: string;
  agentCount: number;
  durationMs?: number;
}

// ── KB Analytics (via backend proxy) ─────────────────────────────
// All KB calls go through `/api/kb/proxy/...` on the ZenseAI.QI backend so
// raw embedding keys never leave the server.

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:3001/api";
const TOKEN_STORAGE_KEY = "zenseai_api_token";

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (typeof window !== "undefined") {
    try {
      const stored = window.localStorage.getItem(TOKEN_STORAGE_KEY);
      if (stored) headers["Authorization"] = `Bearer ${stored}`;
    } catch { /* ignore */ }
  }
  if (!headers["Authorization"] && process.env.NEXT_PUBLIC_API_TOKEN) {
    headers["Authorization"] = `Bearer ${process.env.NEXT_PUBLIC_API_TOKEN}`;
  }
  return headers;
}

function kbProxyUrl(upstreamPath: string): string {
  const stripped = upstreamPath.replace(/^\/api\//, "");
  return `${API_BASE_URL}/kb/proxy/${stripped}`;
}

export async function fetchKBStats(projectId: string): Promise<KBStatsData | null> {
  try {
    const res = await fetch(kbProxyUrl(`/api/projects/${projectId}/stats`), {
      headers: authHeaders(),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      totalItems: data.total_items ?? 0,
      itemsByType: data.items_by_type ?? {},
      itemsBySource: data.items_by_source ?? {},
      connectorsCount: data.connectors_count ?? 0,
    };
  } catch {
    return null;
  }
}

export async function fetchKBGrowth(projectId: string): Promise<KBGrowthPoint[]> {
  try {
    const res = await fetch(kbProxyUrl(`/api/analytics/kb-growth/${projectId}`), {
      headers: authHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.points ?? []).map((p: { date: string; count: number; cumulative: number }) => ({
      date: p.date,
      count: p.count,
      cumulative: p.cumulative,
    }));
  } catch {
    return [];
  }
}

export async function fetchFeedbackStats(projectId: string) {
  try {
    const res = await fetch(kbProxyUrl(`/api/feedback/stats/${projectId}`), {
      headers: authHeaders(),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ── Agent Usage (from localStorage) ──────────────────────────────

export function getAgentExecutionSummaries(projectIds?: string[]): AgentExecSummary[] {
  if (typeof window === "undefined") return [];

  const projects = getProjectsMap();

  // Collect all runs per agent across all projects
  const agentMap: Record<string, AgentExecSummary> = {};

  for (const [projectId, proj] of Object.entries(projects)) {
    if (projectIds && !projectIds.includes(projectId)) continue;
    const pd = getProjectPipelineData(projectId);
    if (!pd?.runHistory) continue;
    const projectName = proj.name || projectId;

    for (const [agentId, history] of Object.entries(pd.runHistory)) {
      if (!agentMap[agentId]) {
        agentMap[agentId] = {
          agentId,
          agentName: formatAgentName(agentId),
          totalRuns: 0,
          recentRuns: [],
        };
      }
      const summary = agentMap[agentId];

      for (const run of history.runs) {
        summary.totalRuns++;
        const pipMatch = findPipelineRunForAgent(pd, agentId, run.runId || "");
        summary.recentRuns.push({
          runId: run.runId || "",
          timestamp: run.timestamp,
          projectId,
          projectName,
          pipelineRunId: pipMatch?.pipelineRunId || undefined,
          pipelineRunCode: pipMatch?.runCode || undefined,
          validated: run.validated ?? false,
        });
      }
    }
  }

  // Sort recent runs by timestamp desc, keep top 20
  for (const summary of Object.values(agentMap)) {
    summary.recentRuns.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );
    summary.recentRuns = summary.recentRuns.slice(0, 20);
  }

  return Object.values(agentMap).sort((a, b) => b.totalRuns - a.totalRuns);
}

// ── Project & Pipeline Stats (from localStorage) ─────────────────

export function getProjectSummaries(): ProjectSummary[] {
  if (typeof window === "undefined") return [];

  const projects = getProjectsMap();
  const summaries: ProjectSummary[] = [];

  for (const [id, proj] of Object.entries(projects)) {
    const pd = getProjectPipelineData(id);
    const runs = pd?.pipelineRuns ?? [];
    let totalAgentExecs = 0;
    for (const run of runs) {
      totalAgentExecs += Object.values(run.agentRuns).reduce(
        (sum, ids) => sum + ids.length,
        0,
      );
    }

    summaries.push({
      id,
      name: proj.name,
      status: proj.status,
      pipelineCount: proj.pipelineCount ?? (proj.pipelines?.length ?? 0),
      totalRuns: runs.length,
      totalAgentExecutions: totalAgentExecs,
      lastExecution: runs[0]?.startedAt,
      createdAt: proj.createdAt,
    });
  }

  return summaries.sort(
    (a, b) =>
      new Date(b.lastExecution || b.createdAt).getTime() -
      new Date(a.lastExecution || a.createdAt).getTime(),
  );
}

export function getPipelineRunSummaries(projectIds?: string[]): PipelineRunSummary[] {
  if (typeof window === "undefined") return [];

  const projects = getProjectsMap();
  const summaries: PipelineRunSummary[] = [];

  for (const [projectId, proj] of Object.entries(projects)) {
    if (projectIds && !projectIds.includes(projectId)) continue;
    const pd = getProjectPipelineData(projectId);
    if (!pd) continue;
    const projectName = proj.name || projectId;
    for (const run of pd.pipelineRuns) {
      const agentCount = Object.values(run.agentRuns).reduce(
        (sum, ids) => sum + (ids.length > 0 ? 1 : 0),
        0,
      );
      let durationMs: number | undefined;
      if (run.completedAt && run.startedAt) {
        durationMs =
          new Date(run.completedAt).getTime() -
          new Date(run.startedAt).getTime();
      }
      summaries.push({
        pipelineRunId: run.pipelineRunId,
        runCode: run.runCode,
        projectId,
        projectName,
        startedAt: run.startedAt,
        completedAt: run.completedAt,
        status: run.status,
        agentCount,
        durationMs,
      });
    }
  }

  return summaries.sort(
    (a, b) =>
      new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
  );
}

// ── Helpers ───────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getProjectsMap(): Record<string, any> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(PROJECTS_KEY);
    if (!raw) return {};
    const list = JSON.parse(raw);
    const map: Record<string, unknown> = {};
    for (const p of list) {
      map[p.id] = p;
    }
    return map;
  } catch {
    return {};
  }
}

function findPipelineRunForAgent(
  pd: PipelineData,
  agentId: string,
  runId: string,
): { pipelineRunId: string; runCode?: string } | null {
  for (const pipRun of pd.pipelineRuns) {
    if (pipRun.agentRuns[agentId]?.includes(runId)) {
      return { pipelineRunId: pipRun.pipelineRunId, runCode: pipRun.runCode };
    }
  }
  return null;
}

function formatAgentName(agentId: string): string {
  const names: Record<string, string> = {
    deepspeci: "DeepSpeci",
    casegeni: "CaseGeni",
    "auto-playpilot": "Auto-PlayPilot",
    "secure-xi": "Secure-Xi",
    "perf-xi": "Perf-Xi",
    "game-xi": "Game-Xi",
    accessibility: "Accessibility",
    "defect-intelligence": "Defect Intelligence",
    "predictive-intelligence": "Predictive Intelligence",
    "test-optimization": "Test Optimization",
    "knowledge-graph": "Knowledge Graph",
  };
  return names[agentId] || agentId;
}
