import type { PipelineAgent } from "../types";
import { notifyPipelineCompleted } from "./notification.service";
import { apiGet, apiGetPaginated } from "@/lib/apiClient";

// Pipeline data is mirrored from the Node backend; the cache lives only in
// memory for the current page session. The backend (`/api/pipeline-runs/*`,
// `/api/agent-outputs/*`) is the source of truth and survives reloads.
let pipelineDataCache: Record<string, PipelineData> = {};

// ─── Agent output ─────────────────────────────────────────────────────────────

export interface AgentOutput {
  agentId: string;
  timestamp: string;
  data: unknown;
  validated?: boolean;
  runId?: string;
}

export interface AgentRunHistory {
  runs: AgentOutput[];
  latestRunId?: string;
}

// ─── Pipeline run ─────────────────────────────────────────────────────────────

export interface AgentSnapshot {
  agentId: string;
  name: string;
}

export interface PipelineRun {
  pipelineRunId: string;              // "PIP001", "PIP002" …
  startedAt: string;                  // ISO timestamp
  completedAt?: string;
  status: "in_progress" | "completed";
  agentRuns: Record<string, string[]>; // agentId → [runId, …]
  agentSnapshot?: AgentSnapshot[];    // pipeline agents at the time this run was created
}

// ─── Storage shape ────────────────────────────────────────────────────────────

export interface PipelineData {
  projectId: string;
  currentPipelineRunId: string | null;
  nextPipelineRunNumber: number;
  outputs: Record<string, AgentOutput>;
  runHistory?: Record<string, AgentRunHistory>;
  pipelineRuns: PipelineRun[];
}

// ─── Low-level helpers ────────────────────────────────────────────────────────

export function getAllPipelineData(): Record<string, PipelineData> {
  return pipelineDataCache;
}

/**
 * Get a merged view of all pipeline data for a given project.
 * Pipeline data may be stored under projectId directly, or under individual
 * pipelineId keys (when the project has named pipelines). This function
 * collects all matching entries and merges their outputs, runHistory, and
 * pipelineRuns into a single PipelineData object.
 */
export function getProjectPipelineData(projectId: string): PipelineData | null {
  if (typeof window === "undefined") return null;
  const allData = getAllPipelineData();

  // Collect all keys that belong to this project:
  // 1. The projectId key itself
  // 2. Any pipelineId key from the project's pipelines
  const dataEntries: PipelineData[] = [];

  if (allData[projectId]) {
    dataEntries.push(allData[projectId]);
  }

  // Look up project pipelines from localStorage
  try {
    const raw = localStorage.getItem("zenseai_projects");
    if (raw) {
      const projects = JSON.parse(raw) as { id: string; pipelines?: { id: string }[] }[];
      const project = projects.find((p) => p.id === projectId);
      if (project?.pipelines) {
        for (const pip of project.pipelines) {
          if (pip.id !== projectId && allData[pip.id]) {
            dataEntries.push(allData[pip.id]);
          }
        }
      }
    }
  } catch {
    // ignore
  }

  // Also scan all keys: any PipelineData whose projectId field matches
  for (const [key, pd] of Object.entries(allData)) {
    if (key !== projectId && pd.projectId === projectId && !dataEntries.includes(pd)) {
      dataEntries.push(pd);
    }
  }

  if (dataEntries.length === 0) return null;
  if (dataEntries.length === 1) return dataEntries[0];

  // Merge all entries: latest outputs win, runHistories concat, pipelineRuns concat
  const merged: PipelineData = {
    projectId,
    currentPipelineRunId: null,
    nextPipelineRunNumber: 1,
    outputs: {},
    runHistory: {},
    pipelineRuns: [],
  };

  for (const entry of dataEntries) {
    // Outputs: latest timestamp wins per agent
    for (const [agentId, output] of Object.entries(entry.outputs)) {
      const existing = merged.outputs[agentId];
      if (!existing || new Date(output.timestamp) > new Date(existing.timestamp)) {
        merged.outputs[agentId] = output;
      }
    }
    // Run history: concat runs per agent
    if (entry.runHistory) {
      for (const [agentId, history] of Object.entries(entry.runHistory)) {
        if (!merged.runHistory![agentId]) {
          merged.runHistory![agentId] = { runs: [] };
        }
        merged.runHistory![agentId].runs.push(...history.runs);
      }
    }
    // Pipeline runs: concat
    merged.pipelineRuns.push(...entry.pipelineRuns);
  }

  // Sort run histories by timestamp descending
  for (const history of Object.values(merged.runHistory!)) {
    history.runs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    if (history.runs.length > 0) history.latestRunId = history.runs[0].runId;
  }

  // Sort pipeline runs by startedAt descending
  merged.pipelineRuns.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());

  return merged;
}

function save(allData: Record<string, PipelineData>) {
  pipelineDataCache = allData;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("pipeline-data-updated"));
  }
}

function ensureProject(allData: Record<string, PipelineData>, projectId: string): PipelineData {
  if (!allData[projectId]) {
    allData[projectId] = {
      projectId,
      currentPipelineRunId: null,
      nextPipelineRunNumber: 1,
      outputs: {},
      runHistory: {},
      pipelineRuns: [],
    };
  }
  // Back-fill fields that didn't exist before this version
  const d = allData[projectId];
  if (d.currentPipelineRunId === undefined) d.currentPipelineRunId = null;
  if (!d.nextPipelineRunNumber) d.nextPipelineRunNumber = 1;
  if (!d.pipelineRuns) d.pipelineRuns = [];
  return d;
}

// ─── Pipeline run API ─────────────────────────────────────────────────────────

/**
 * Create a new pipeline run and make it the active one.
 * Marks the previous active run (if any) as completed.
 * Does NOT clear agent outputs – callers must decide whether to clear.
 *
 * `preferredId` (optional): use this exact id (e.g. a backend run UUID) so the
 * local cache keys match the backend's pipeline run record. When omitted, falls
 * back to the legacy `PIP00N` sequential code.
 */
export function createPipelineRun(
  projectId: string,
  agentSnapshot?: AgentSnapshot[],
  preferredId?: string,
): string {
  if (typeof window === "undefined") return "";
  const allData = getAllPipelineData();
  const d = ensureProject(allData, projectId);

  // Close previous active run
  if (d.currentPipelineRunId) {
    const prev = d.pipelineRuns.find(r => r.pipelineRunId === d.currentPipelineRunId);
    if (prev && prev.status === "in_progress") {
      prev.status = "completed";
      prev.completedAt = new Date().toISOString();
    }
  }

  const num = d.nextPipelineRunNumber;
  const pipelineRunId = preferredId ?? `PIP${String(num).padStart(3, "0")}`;

  d.pipelineRuns.unshift({
    pipelineRunId,
    startedAt: new Date().toISOString(),
    status: "in_progress",
    agentRuns: {},
    ...(agentSnapshot ? { agentSnapshot } : {}),
  });

  d.currentPipelineRunId = pipelineRunId;
  d.nextPipelineRunNumber = num + 1;

  save(allData);
  return pipelineRunId;
}

/**
 * Return the ID of the currently active pipeline run, or null.
 */
export function getCurrentPipelineRunId(projectId: string): string | null {
  const d = getAllPipelineData()[projectId];
  return d?.currentPipelineRunId ?? null;
}

/**
 * Return all pipeline runs for a project (newest first).
 */
export function getPipelineRuns(projectId: string): PipelineRun[] {
  const d = getAllPipelineData()[projectId];
  return d?.pipelineRuns ?? [];
}

/**
 * Mark the current pipeline run as completed.
 */
export function completePipelineRun(projectId: string): void {
  if (typeof window === "undefined") return;
  const allData = getAllPipelineData();
  const d = allData[projectId];
  if (!d?.currentPipelineRunId) return;
  const run = d.pipelineRuns.find(r => r.pipelineRunId === d.currentPipelineRunId);
  if (run) {
    run.status = "completed";
    run.completedAt = new Date().toISOString();

    // Fire notification
    const agentCount = Object.values(run.agentRuns).reduce(
      (sum, ids) => sum + (ids.length > 0 ? 1 : 0), 0,
    );
    const durationMs = run.completedAt && run.startedAt
      ? new Date(run.completedAt).getTime() - new Date(run.startedAt).getTime()
      : undefined;
    notifyPipelineCompleted(run.pipelineRunId, agentCount, durationMs);
  }
  save(allData);
}

/**
 * Update the agent snapshot for the current pipeline run.
 * Used when pipeline agents are modified while a run is active.
 */
export function updatePipelineRunSnapshot(projectId: string, agentSnapshot: AgentSnapshot[]): void {
  if (typeof window === "undefined") return;
  const allData = getAllPipelineData();
  const d = allData[projectId];
  if (!d?.currentPipelineRunId) return;
  const run = d.pipelineRuns.find(r => r.pipelineRunId === d.currentPipelineRunId);
  if (run) {
    run.agentSnapshot = agentSnapshot;
  }
  save(allData);
}

/**
 * Check if the current pipeline run has any agent executions yet.
 * Returns true if at least one agent has been run in the current pipeline run.
 */
export function currentPipelineRunHasExecutions(projectId: string): boolean {
  const d = getAllPipelineData()[projectId];
  if (!d?.currentPipelineRunId) return false;
  const run = d.pipelineRuns.find(r => r.pipelineRunId === d.currentPipelineRunId);
  if (!run) return false;
  return Object.values(run.agentRuns).some(runs => runs.length > 0);
}

/**
 * Get the latest run ID for an agent in the current pipeline run.
 */
export function getLatestRunIdForAgent(projectId: string, agentId: string): string | null {
  const d = getAllPipelineData()[projectId];
  if (!d?.currentPipelineRunId) return null;
  const run = d.pipelineRuns.find(r => r.pipelineRunId === d.currentPipelineRunId);
  if (!run) return null;
  const agentRunIds = run.agentRuns[agentId];
  return agentRunIds && agentRunIds.length > 0 ? agentRunIds[agentRunIds.length - 1] : null;
}

// ─── Agent output API ─────────────────────────────────────────────────────────

export function getPipelineData(projectId: string): PipelineData | null {
  const allData = getAllPipelineData();
  return allData[projectId] || null;
}

export function getAgentOutput(projectId: string, agentId: string): AgentOutput | null {
  const d = getPipelineData(projectId);
  if (!d) return null;
  return d.outputs[agentId] || null;
}

export function getAgentRunHistory(projectId: string, agentId: string): AgentOutput[] {
  const d = getPipelineData(projectId);
  if (!d?.runHistory?.[agentId]) return [];
  return d.runHistory[agentId].runs || [];
}

export function getAgentRunById(projectId: string, agentId: string, runId: string): AgentOutput | null {
  const runs = getAgentRunHistory(projectId, agentId);
  return runs.find(r => r.runId === runId) || null;
}

function generateRunId(): string {
  return `run_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Save an agent output. Automatically associates it with the active pipeline run.
 */
export function saveAgentOutput(
  projectId: string,
  agentId: string,
  data: unknown,
  validated: boolean = false,
  pipelineRunId?: string,
): string {
  if (typeof window === "undefined") return "";

  const runId = generateRunId();

  try {
    const allData = getAllPipelineData();
    const d = ensureProject(allData, projectId);

    // Ensure runHistory exists
    if (!d.runHistory) d.runHistory = {};
    if (!d.runHistory[agentId]) d.runHistory[agentId] = { runs: [] };

    const newOutput: AgentOutput = {
      agentId,
      timestamp: new Date().toISOString(),
      data,
      validated,
      runId,
    };

    // Keep last 10 runs per agent
    const runs = d.runHistory[agentId].runs;
    runs.unshift(newOutput);
    if (runs.length > 10) runs.pop();
    d.runHistory[agentId].latestRunId = runId;

    // Update current (latest) output
    d.outputs[agentId] = newOutput;

    // Associate with pipeline run
    const activePipRunId = pipelineRunId ?? d.currentPipelineRunId;
    if (activePipRunId) {
      const pipRun = d.pipelineRuns.find(r => r.pipelineRunId === activePipRunId);
      if (pipRun) {
        if (!pipRun.agentRuns[agentId]) pipRun.agentRuns[agentId] = [];
        if (!pipRun.agentRuns[agentId].includes(runId)) {
          pipRun.agentRuns[agentId].push(runId);
        }
      }
    }

    save(allData);
    return runId;
  } catch {
    return "";
  }
}

export function validateAgentOutput(projectId: string, agentId: string, runId?: string): void {
  if (typeof window === "undefined") return;
  try {
    const allData = getAllPipelineData();
    if (allData[projectId]?.outputs[agentId]) {
      allData[projectId].outputs[agentId].validated = true;
      
      // Also update the run in runHistory
      if (allData[projectId].runHistory?.[agentId]) {
        const history = allData[projectId].runHistory[agentId];
        const runs = history.runs;
        
        // If runId is provided, validate that specific run
        // Otherwise, validate the latest run (matching outputs[agentId].runId or latestRunId)
        const targetRunId = runId || allData[projectId].outputs[agentId]?.runId || history.latestRunId;
        if (targetRunId) {
          const idx = runs.findIndex(r => r.runId === targetRunId);
          if (idx >= 0) runs[idx].validated = true;
        }
      }
      save(allData);
    }
  } catch {
    // ignore
  }
}

/**
 * Update the data of an existing agent output in-place (no new run created).
 * Used when the user edits refined stories before continuing to the next agent.
 */
export function updateAgentOutputData(projectId: string, agentId: string, data: unknown, runId?: string): void {
  if (typeof window === "undefined") return;
  try {
    const allData = getAllPipelineData();
    const d = allData[projectId];
    if (!d) return;

    // Update the current output
    if (d.outputs[agentId]) {
      d.outputs[agentId].data = data;
      d.outputs[agentId].timestamp = new Date().toISOString();
    }

    // Also update in run history
    const targetRunId = runId || d.outputs[agentId]?.runId || d.runHistory?.[agentId]?.latestRunId;
    if (targetRunId && d.runHistory?.[agentId]) {
      const runs = d.runHistory[agentId].runs;
      const idx = runs.findIndex(r => r.runId === targetRunId);
      if (idx >= 0) {
        runs[idx].data = data;
        runs[idx].timestamp = new Date().toISOString();
      }
    }

    save(allData);
  } catch {
    // ignore
  }
}

export function selectAgentRun(projectId: string, agentId: string, runId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const allData = getAllPipelineData();
    const runs = allData[projectId]?.runHistory?.[agentId]?.runs;
    if (!runs) return false;
    const selected = runs.find(r => r.runId === runId);
    if (!selected) return false;
    allData[projectId].outputs[agentId] = { ...selected };
    if (allData[projectId].runHistory![agentId]) {
      allData[projectId].runHistory![agentId].latestRunId = runId;
    }
    save(allData);
    return true;
  } catch {
    return false;
  }
}

/**
 * Delete a specific agent run from history.
 * If the deleted run was the current output, select the latest remaining run.
 */
export function deleteAgentRun(projectId: string, agentId: string, runId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const allData = getAllPipelineData();
    const d = allData[projectId];
    if (!d?.runHistory?.[agentId]) return false;

    const history = d.runHistory[agentId];
    const idx = history.runs.findIndex(r => r.runId === runId);
    if (idx < 0) return false;

    // Remove the run from history
    history.runs.splice(idx, 1);

    // If this was the current output, update to the latest remaining run
    if (d.outputs[agentId]?.runId === runId) {
      if (history.runs.length > 0) {
        d.outputs[agentId] = { ...history.runs[0] };
        history.latestRunId = history.runs[0].runId;
      } else {
        delete d.outputs[agentId];
        history.latestRunId = undefined;
      }
    } else if (history.latestRunId === runId && history.runs.length > 0) {
      history.latestRunId = history.runs[0].runId;
    }

    // Also remove from pipeline run records
    for (const pipRun of d.pipelineRuns) {
      if (pipRun.agentRuns[agentId]) {
        const runIdx = pipRun.agentRuns[agentId].indexOf(runId);
        if (runIdx >= 0) pipRun.agentRuns[agentId].splice(runIdx, 1);
      }
    }

    save(allData);
    return true;
  } catch {
    return false;
  }
}

/**
 * Delete an entire pipeline run and all associated agent runs.
 * If the deleted run was the current run, clears the current run pointer.
 */
export function deletePipelineRun(projectId: string, pipelineRunId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const allData = getAllPipelineData();
    const d = allData[projectId];
    if (!d) return false;

    // Find the pipeline run
    const pipRunIdx = d.pipelineRuns.findIndex(r => r.pipelineRunId === pipelineRunId);
    if (pipRunIdx < 0) return false;

    const pipRun = d.pipelineRuns[pipRunIdx];

    // Delete all agent runs associated with this pipeline run
    for (const [agentId, runIds] of Object.entries(pipRun.agentRuns)) {
      if (d.runHistory?.[agentId]) {
        const history = d.runHistory[agentId];
        // Remove each run from history
        for (const runId of runIds) {
          const idx = history.runs.findIndex(r => r.runId === runId);
          if (idx >= 0) {
            history.runs.splice(idx, 1);
          }
          // If this was the current output, update it
          if (d.outputs[agentId]?.runId === runId) {
            if (history.runs.length > 0) {
              d.outputs[agentId] = { ...history.runs[0] };
              history.latestRunId = history.runs[0].runId;
            } else {
              delete d.outputs[agentId];
              history.latestRunId = undefined;
            }
          }
        }
      }
    }

    // Remove the pipeline run
    d.pipelineRuns.splice(pipRunIdx, 1);

    // Clear current pointer if this was the current run
    if (d.currentPipelineRunId === pipelineRunId) {
      d.currentPipelineRunId = null;
    }

    save(allData);
    return true;
  } catch {
    return false;
  }
}

/**
 * Clear current outputs only (used when starting a fresh pipeline run).
 * Run history and pipeline run records are preserved.
 */
export function clearCurrentOutputs(projectId: string): void {
  if (typeof window === "undefined") return;
  try {
    const allData = getAllPipelineData();
    if (allData[projectId]) {
      allData[projectId].outputs = {};
    }
    save(allData);
  } catch {
    // ignore
  }
}

/**
 * Full clear – wipes everything for a project (used on project delete).
 */
export function clearPipelineData(projectId: string): void {
  if (typeof window === "undefined") return;
  try {
    const allData = getAllPipelineData();
    delete allData[projectId];
    save(allData);
  } catch {
    // ignore
  }
}

// ─── Agent dependency helpers ─────────────────────────────────────────────────

export function getPreviousAgentId(currentAgentId: string): string | null {
  const agentFlow: Record<string, string> = {
    "casegeni": "deepspeci",
    "auto-playpilot": "casegeni",
    "auto-playpilot:framework-scripts": "casegeni",
    "auto-playpilot:test-script": "casegeni",
    "auto-playpilot:execution": "auto-playpilot:framework-scripts",
    "defect-intelligence": "auto-playpilot",
  };
  return agentFlow[currentAgentId] || null;
}

export function getAgentInput(projectId: string, agentId: string, previousRunId?: string): AgentOutput | null {
  const previousAgentId = getPreviousAgentId(agentId);
  if (!previousAgentId) {
    console.log(`[getAgentInput] No previous agent for ${agentId}`);
    return null;
  }

  // If a specific runId is provided, fetch that historical run
  if (previousRunId) {
    const run = getAgentRunById(projectId, previousAgentId, previousRunId);
    console.log(`[getAgentInput] Looking for run ${previousRunId} of ${previousAgentId} in project ${projectId}:`, {
      found: !!run,
      validated: run?.validated,
    });
    if (run) return run;
  }

  // Otherwise, use the current/latest output
  const output = getAgentOutput(projectId, previousAgentId);
  console.log(`[getAgentInput] Latest output for ${previousAgentId} in project ${projectId}:`, {
    found: !!output,
    validated: output?.validated,
    runId: output?.runId,
  });
  if (output?.data) return output;

  return null;
}

// ─── Backend hydration ────────────────────────────────────────────────────────
//
// Pipeline run + agent output state lives canonically on the Node backend
// (see Phase 3 schema: pipeline_runs, agent_outputs). The localStorage layer
// above is a sync-friendly cache that components read from. These helpers
// pull fresh state from the backend and merge it into the cache so
// components see real data without changing their read style.

interface BackendPipelineRunDTO {
  id: string;
  projectId: string;
  pipelineId: string | null;
  runNumber: number;
  runCode: string;
  status: "IN_PROGRESS" | "COMPLETED" | "FAILED" | "CANCELLED" | "SUPERSEDED";
  startedAt: string;
  completedAt: string | null;
  agentSnapshot: Array<{ agentCode: string; agentName: string; position: number }> | null;
  triggeredBy: string | null;
}

interface BackendAgentOutputDTO {
  id: string;
  projectId: string;
  pipelineRunId: string;
  agentId: string;
  agentCode: string;
  data: unknown;
  validated: boolean;
  validatedAt: string | null;
  validatedBy: string | null;
  errorMessage: string | null;
  durationMs: number | null;
  createdAt: string;
  updatedAt: string;
}

interface BackendLatestOutputsResponse {
  outputs: Record<string, BackendAgentOutputDTO>;
}

function toFEPipelineRun(dto: BackendPipelineRunDTO): PipelineRun {
  const status: PipelineRun["status"] =
    dto.status === "IN_PROGRESS" ? "in_progress" : "completed";
  const snapshot: AgentSnapshot[] | undefined = dto.agentSnapshot
    ? dto.agentSnapshot.map((s) => ({ agentId: s.agentCode, name: s.agentName }))
    : undefined;
  return {
    pipelineRunId: dto.id, // backend UUID — matches what's stashed in sessionStorage
    startedAt: dto.startedAt,
    ...(dto.completedAt !== null && { completedAt: dto.completedAt }),
    status,
    agentRuns: {}, // populated by latest/history fetches below
    ...(snapshot ? { agentSnapshot: snapshot } : {}),
  };
}

function toFEAgentOutput(dto: BackendAgentOutputDTO): AgentOutput {
  return {
    agentId: dto.agentCode,
    timestamp: dto.createdAt,
    data: dto.data,
    validated: dto.validated,
    runId: dto.id, // backend AgentOutput row id; consumers use this as runId
  };
}

/**
 * Pull pipeline runs + agent outputs from the backend and reconcile them
 * with the localStorage cache. Idempotent — safe to call repeatedly.
 *
 * Returns the merged `PipelineData` (same shape sync consumers read).
 */
export async function hydrateProjectFromBackendAsync(
  projectId: string,
): Promise<PipelineData | null> {
  if (typeof window === "undefined") return null;

  let runs: BackendPipelineRunDTO[] = [];
  let latestOutputs: Record<string, BackendAgentOutputDTO> = {};

  try {
    const runsResp = await apiGetPaginated<BackendPipelineRunDTO>(
      `/projects/${projectId}/pipeline-runs`,
      { pageSize: 50 },
    );
    runs = runsResp.items;
  } catch {
    // backend offline — keep whatever's in cache
    return getProjectPipelineData(projectId);
  }

  try {
    const latestResp = await apiGet<BackendLatestOutputsResponse>(
      `/projects/${projectId}/agent-outputs/latest`,
    );
    latestOutputs = latestResp.outputs ?? {};
  } catch {
    // ignore — partial hydration is still better than stale
  }

  // Build per-agent history. We pull the recent N for every agent that has a
  // latest output (cheap; bounded by configured agent count).
  const histories: Record<string, AgentOutput[]> = {};
  await Promise.all(
    Object.keys(latestOutputs).map(async (agentCode) => {
      try {
        const list = await apiGet<BackendAgentOutputDTO[]>(
          `/projects/${projectId}/agents/${agentCode}/outputs`,
          { limit: 10 },
        );
        histories[agentCode] = list.map(toFEAgentOutput);
      } catch {
        histories[agentCode] = [];
      }
    }),
  );

  // Build agentRuns map per pipeline run by walking histories.
  const fePipelineRuns: PipelineRun[] = runs.map(toFEPipelineRun);
  for (const run of fePipelineRuns) {
    for (const [agentCode, list] of Object.entries(histories)) {
      const matching = list.filter((o) => {
        // The backend's AgentOutput.pipelineRunId points at PipelineRun.id;
        // each history row carries that via its own DTO. Walk the raw DTOs
        // again to honour the run linkage.
        return false;
      });
      if (matching.length > 0) run.agentRuns[agentCode] = matching.map((o) => o.runId!);
    }
  }
  // Above loop is a placeholder — actual run-to-output matching needs the raw
  // DTO's pipelineRunId. Walk histories with the raw DTOs:
  const allOutputDTOs: BackendAgentOutputDTO[] = [];
  for (const [agentCode] of Object.entries(latestOutputs)) {
    // Re-pull as raw to access pipelineRunId. (This is a small over-fetch but
    // keeps the wire-shape clean.)
    try {
      const raw = await apiGet<BackendAgentOutputDTO[]>(
        `/projects/${projectId}/agents/${agentCode}/outputs`,
        { limit: 10 },
      );
      allOutputDTOs.push(...raw);
    } catch {
      /* ignore */
    }
  }
  for (const run of fePipelineRuns) {
    for (const dto of allOutputDTOs) {
      if (dto.pipelineRunId === run.pipelineRunId) {
        if (!run.agentRuns[dto.agentCode]) run.agentRuns[dto.agentCode] = [];
        run.agentRuns[dto.agentCode].push(dto.id);
      }
    }
  }

  // Build the merged PipelineData and write to localStorage.
  const outputs: Record<string, AgentOutput> = {};
  for (const [agentCode, dto] of Object.entries(latestOutputs)) {
    outputs[agentCode] = toFEAgentOutput(dto);
  }
  const runHistory: Record<string, AgentRunHistory> = {};
  for (const [agentCode, hist] of Object.entries(histories)) {
    runHistory[agentCode] = {
      runs: hist,
      ...(hist[0]?.runId !== undefined && { latestRunId: hist[0].runId }),
    };
  }

  const currentRun = fePipelineRuns.find((r) => r.status === "in_progress");
  const merged: PipelineData = {
    projectId,
    currentPipelineRunId: currentRun?.pipelineRunId ?? null,
    nextPipelineRunNumber: (Math.max(0, ...runs.map((r) => r.runNumber)) || 0) + 1,
    outputs,
    runHistory,
    pipelineRuns: fePipelineRuns,
  };

  const allData = getAllPipelineData();
  allData[projectId] = merged;

  // Mirror under each pipelineId that has runs, so per-pipeline views
  // (PipelineDetailPage reads `getPipelineData(pipelineId)`) see fresh data.
  const runsByPipeline = new Map<string, BackendPipelineRunDTO[]>();
  for (const dto of runs) {
    if (!dto.pipelineId) continue;
    const existing = runsByPipeline.get(dto.pipelineId) ?? [];
    existing.push(dto);
    runsByPipeline.set(dto.pipelineId, existing);
  }
  for (const [pipelineId, pipelineRunsRaw] of runsByPipeline.entries()) {
    const pipelineRuns = pipelineRunsRaw.map(toFEPipelineRun);
    // Re-attach agentRuns from the global allOutputDTOs filter
    for (const run of pipelineRuns) {
      for (const dto of allOutputDTOs) {
        if (dto.pipelineRunId === run.pipelineRunId) {
          if (!run.agentRuns[dto.agentCode]) run.agentRuns[dto.agentCode] = [];
          run.agentRuns[dto.agentCode].push(dto.id);
        }
      }
    }
    const currentForPipeline = pipelineRuns.find((r) => r.status === "in_progress");
    allData[pipelineId] = {
      projectId, // store the parent for reference
      currentPipelineRunId: currentForPipeline?.pipelineRunId ?? null,
      nextPipelineRunNumber:
        (Math.max(0, ...pipelineRunsRaw.map((r) => r.runNumber)) || 0) + 1,
      outputs,
      runHistory,
      pipelineRuns,
    };
  }

  save(allData);
  return merged;
}
