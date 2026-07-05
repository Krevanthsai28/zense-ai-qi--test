import type { PipelineAgent } from "../types";
import { notifyPipelineCompleted } from "./notification.service";
import { apiGet, apiGetPaginated, apiPatch, apiPost } from "@/lib/apiClient";
import { getProjectsCache } from "./projects-cache";

// Pipeline data is mirrored from the Node backend; the cache lives only in
// memory for the current page session. The backend (`/api/pipeline-runs/*`,
// `/api/agent-outputs/*`) is the source of truth and survives reloads.
let pipelineDataCache: Record<string, PipelineData> = {};

/** Strip sub-path suffix from agent codes (e.g. "auto-playpilot:framework-scripts" → "auto-playpilot"). */
function baseAgentCode(code: string): string {
  return code.split(":")[0]!;
}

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
  pipelineRunId: string;              // backend UUID (or legacy "PIP001")
  runCode: string;                    // "PIP001", "PIP002" — display-friendly code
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

/**
 * Derive short initials from a project name for display run IDs.
 * "SauceDemo Regression" → "SR", "Mobile Banking App" → "MBA", "api" → "API"
 */
export function getProjectInitials(projectName: string): string {
  const words = projectName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "PRJ";
  if (words.length === 1) {
    // Single word: take up to 3 uppercase chars
    return words[0].slice(0, 3).toUpperCase();
  }
  // Multiple words: first letter of each (max 4)
  return words.slice(0, 4).map(w => w[0].toUpperCase()).join("");
}

/**
 * Build a human-friendly display ID for a pipeline run.
 * e.g. "SR-PIP001", "MBA-PIP003"
 */
export function formatDisplayRunId(projectName: string, runCode: string): string {
  const initials = getProjectInitials(projectName);
  return `${initials}-${runCode}`;
}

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

  // Look up project pipelines from the in-memory cache
  try {
    const projects = getProjectsCache() as unknown as { id: string; pipelines?: { id: string }[] }[];
    const project = projects.find((p) => p.id === projectId);
    if (project?.pipelines) {
      for (const pip of project.pipelines) {
        if (pip.id !== projectId && allData[pip.id]) {
          dataEntries.push(allData[pip.id]);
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

  // Deduplicate and sort run histories by timestamp descending.
  // Duplicates arise when the project-level and pipeline-level cache entries
  // share the same runHistory references (from backend hydration).
  for (const history of Object.values(merged.runHistory!)) {
    const seen = new Set<string | undefined>();
    history.runs = history.runs.filter((r) => {
      if (r.runId && seen.has(r.runId)) return false;
      if (r.runId) seen.add(r.runId);
      return true;
    });
    history.runs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    if (history.runs.length > 0) history.latestRunId = history.runs[0].runId;
  }

  // Deduplicate and sort pipeline runs by startedAt descending
  const seenPipelineRuns = new Set<string>();
  merged.pipelineRuns = merged.pipelineRuns.filter((r) => {
    if (seenPipelineRuns.has(r.pipelineRunId)) return false;
    seenPipelineRuns.add(r.pipelineRunId);
    return true;
  });
  merged.pipelineRuns.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());

  return merged;
}

function save(allData: Record<string, PipelineData>, options: { silent?: boolean } = {}) {
  pipelineDataCache = allData;
  if (typeof window !== "undefined" && !options.silent) {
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
  const runCode = `PIP${String(num).padStart(3, "0")}`;
  const pipelineRunId = preferredId ?? runCode;

  d.pipelineRuns.unshift({
    pipelineRunId,
    runCode,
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
    notifyPipelineCompleted(run.runCode || run.pipelineRunId, agentCount, durationMs);
  }
  save(allData);
}

/**
 * Complete the current pipeline run on the backend.
 */
export async function completePipelineRunAsync(pipelineRunId: string): Promise<void> {
  try {
    await apiPost(`/pipeline-runs/${pipelineRunId}/complete`, { status: "COMPLETED" });
  } catch {
    // Best-effort — cache was already updated synchronously
  }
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
  const output = d.outputs[agentId] || null;
  if (agentId === "deepspeci" && output && !output.data) {
    console.warn('[getAgentOutput] DeepSpeci output has no data field!');
  }
  return output;
}

export function getAgentRunHistory(projectId: string, agentId: string): AgentOutput[] {
  const d = getPipelineData(projectId);
  if (!d?.runHistory?.[agentId]) return [];
  const runs = d.runHistory[agentId].runs || [];
  const seen = new Set<string>();
  return runs.filter((r) => {
    if (!r.runId) return true;
    if (seen.has(r.runId)) return false;
    seen.add(r.runId);
    return true;
  });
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

  if (agentId === "deepspeci") {
    console.log('[saveAgentOutput] Saving DeepSpeci with KB:', { kb_project_ids: (data as any)?.kb_project_ids, kb_enabled: (data as any)?.kb_enabled });
  }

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
 * Validate an agent output on the backend. Tries the direct output ID first;
 * falls back to fetching the latest unvalidated output for the agent.
 */
export async function validateAgentOutputAsync(
  projectId: string,
  agentId: string,
  runId?: string,
): Promise<void> {
  // Resolve the backend output ID: prefer the runId from the cache (which is
  // the backend UUID after hydration), otherwise look up the latest output.
  const outputId = runId
    ?? getAllPipelineData()[projectId]?.outputs[agentId]?.runId
    ?? getAllPipelineData()[projectId]?.outputs[baseAgentCode(agentId)]?.runId;

  // Only call the validate endpoint when we have a real backend UUID.
  // Frontend-generated IDs like "run_<timestamp>_<rand>" are localStorage-only
  // and will always 404 — skip them and go straight to the fallback lookup.
  const isBackendUUID = (id: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

  if (outputId && isBackendUUID(outputId)) {
    try {
      await apiPatch(`/agent-outputs/${outputId}/validate`);
      return;
    } catch {
      // ID found but validate failed; fall through to lookup
    }
  }

  // Fallback: fetch the latest output for this agent and validate it.
  // Try the full code first, then the base code (for older outputs).
  for (const code of [agentId, baseAgentCode(agentId)]) {
    try {
      const outputs = await apiGet<BackendAgentOutputDTO[]>(
        `/projects/${projectId}/agents/${code}/outputs`,
        { limit: 1 },
      );
      if (outputs.length > 0 && !outputs[0].validated) {
        await apiPatch(`/agent-outputs/${outputs[0].id}/validate`);
        return;
      }
    } catch {
      // continue to next code variant
    }
  }
}

/**
 * After an agent finishes, the backend has persisted the output with a UUID.
 * Fetch the latest output for this agent and patch the cache entry so the
 * frontend runId matches the backend ID (required for validate calls).
 */
export async function syncBackendOutputId(
  projectId: string,
  agentId: string,
  dataKey?: string,
): Promise<string | null> {
  // For agents with sub-paths (e.g. "auto-playpilot:execution"), do NOT fall
  // back to the base code. The base code belongs to a different agent variant
  // and its backend ID must never be assigned to this agent's cache entry —
  // that would cause updateAgentOutputData to PATCH the wrong record and
  // silently overwrite the upstream agent's stored output with this one's data.
  const hasSubPath = agentId.includes(":");
  const codesToTry = hasSubPath ? [agentId] : [agentId, baseAgentCode(agentId)];
  const uniqueCodes = [...new Set(codesToTry)];
  let outputs: BackendAgentOutputDTO[] = [];
  for (const code of uniqueCodes) {
    try {
      outputs = await apiGet<BackendAgentOutputDTO[]>(
        `/projects/${projectId}/agents/${code}/outputs`,
        { limit: 1 },
      );
      if (outputs.length > 0) break;
    } catch { /* try next */ }
  }
  try {
    if (outputs.length === 0) return null;
    const backendId = outputs[0].id;

    const allData = getAllPipelineData();
    // Patch all cache keys that might hold this project's data.
    // `dataKey` is the explicit key used when storing (e.g. pipelineId) which
    // may differ from `projectId` — include it so pipeline-keyed entries are
    // patched even when their `d.projectId` field was set to the pipelineId.
    for (const key of Object.keys(allData)) {
      const d = allData[key];
      if (d.projectId !== projectId && key !== projectId && key !== dataKey) continue;
      const oldRunId = d.outputs[agentId]?.runId;
      if (d.outputs[agentId]) {
        d.outputs[agentId].runId = backendId;
      }
      if (d.runHistory?.[agentId]) {
        const latest = d.runHistory[agentId].runs[0];
        if (latest) {
          latest.runId = backendId;
          d.runHistory[agentId].latestRunId = backendId;
        }
      }
      // Also patch agentRuns in pipeline runs so the run ID lookup matches
      if (oldRunId && oldRunId !== backendId) {
        for (const pipRun of d.pipelineRuns) {
          const runs = pipRun.agentRuns[agentId];
          if (runs) {
            const idx = runs.indexOf(oldRunId);
            if (idx >= 0) runs[idx] = backendId;
          }
        }
      }
    }
    save(allData);
    return backendId;
  } catch {
    return null;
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

    // Persist updated data to the backend so it survives hydration.
    // The output's backend UUID is stored as `runId` in the FE model.
    const backendOutputId = d.outputs[agentId]?.runId ?? targetRunId;
    if (backendOutputId) {
      apiPatch(`/agent-outputs/${backendOutputId}/data`, { data }).catch(() => {});
    }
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
    "test-reviewer": "casegeni",
    "datageni": "casegeni",
    "auto-playpilot": "casegeni",
    // Legacy variants — still resolve to casegeni for backwards compatibility.
    "auto-playpilot:framework-scripts": "casegeni",
    "auto-playpilot:test-script": "casegeni",
    "auto-playpilot:execution": "auto-playpilot",
    "defect-intelligence": "auto-playpilot:execution",
    "payments-rail": "deepspeci",
  };
  return agentFlow[currentAgentId] || null;
}

export function getAgentInput(
  projectId: string,
  agentId: string,
  previousRunId?: string,
  explicitPreviousAgentId?: string,
): AgentOutput | null {
  const previousAgentId = explicitPreviousAgentId ?? getPreviousAgentId(agentId);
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
    if (run) return filterUpstreamHandoff(previousAgentId, run);
  }

  // Otherwise, use the current/latest output
  const output = getAgentOutput(projectId, previousAgentId);
  console.log(`[getAgentInput] Latest output for ${previousAgentId} in project ${projectId}:`, {
    found: !!output,
    validated: output?.validated,
    runId: output?.runId,
  });
  if (output?.data) return filterUpstreamHandoff(previousAgentId, output);

  return null;
}

/**
 * When an upstream agent supports per-item approval, only forward approved
 * items to the downstream agent. Items with no approval_status are treated
 * as approved (backward compatibility for outputs generated before the
 * approval workflow shipped).
 *  - CaseGeni filters `data.test_cases` by `approval_status`
 *  - DeepSpeci filters `data.user_stories` by `approval_status`
 */
function filterUpstreamHandoff(previousAgentId: string, output: AgentOutput): AgentOutput {
  if (previousAgentId === "casegeni") {
    const data = output.data as { test_cases?: Array<{ approval_status?: string }> } | undefined;
    if (!data || !Array.isArray(data.test_cases)) return output;
    // If any test case has been explicitly reviewed (approved/rejected/pending),
    // the approval workflow is active — only pass explicitly approved items.
    const workflowActive = data.test_cases.some((tc) => !!tc.approval_status);
    const filtered = workflowActive
      ? data.test_cases.filter((tc) => tc.approval_status === "approved")
      : data.test_cases; // No reviews yet — pass all (backward compat)
    if (filtered.length === data.test_cases.length) return output;
    // Preserve all fields from original data, only replace test_cases
    return { ...output, data: { ...data, test_cases: filtered } };
  }
  if (previousAgentId === "deepspeci") {
    const data = output.data as { user_stories?: Array<{ approval_status?: string }>; kb_project_ids?: string[]; kb_enabled?: boolean; kb_connector_ids?: string[] } | undefined;
    console.log('[filterUpstreamHandoff] DeepSpeci data received:', { 
      hasData: !!data,
      kb_project_ids: data?.kb_project_ids,
      kb_enabled: data?.kb_enabled,
      kb_connector_ids: data?.kb_connector_ids,
      user_stories_count: data?.user_stories?.length
    });
    if (!data || !Array.isArray(data.user_stories)) return output;
    const workflowActive = data.user_stories.some((s) => !!s.approval_status);
    const filtered = workflowActive
      ? data.user_stories.filter((s) => s.approval_status === "approved")
      : data.user_stories;
    if (filtered.length === data.user_stories.length) {
      console.log('[filterUpstreamHandoff] No filtering needed, returning original output with KB config');
      return output;
    }
    // Preserve all fields from original data, only replace user_stories
    // This ensures KB config (kb_project_ids, kb_enabled, kb_connector_ids) is passed through
    const filtered_output = { ...output, data: { ...data, user_stories: filtered } };
    console.log('[filterUpstreamHandoff] Filtering applied, returning with KB config:', {
      kb_project_ids: filtered_output.data.kb_project_ids,
      kb_enabled: filtered_output.data.kb_enabled,
    });
    return filtered_output;
  }
  return output;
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
    runCode: dto.runCode,  // "PIP001" — human-readable run code
    startedAt: dto.startedAt,
    ...(dto.completedAt !== null && { completedAt: dto.completedAt }),
    status,
    agentRuns: {}, // populated by latest/history fetches below
    ...(snapshot ? { agentSnapshot: snapshot } : {}),
  };
}

function toFEAgentOutput(dto: BackendAgentOutputDTO): AgentOutput {
  // The step-runner persists the raw final SSE event which wraps the actual
  // result inside { event: "complete", result: {...} }. Unwrap so consumers
  // (workspace components) see the agent result directly.
  let data = dto.data;
  if (data && typeof data === "object" && "result" in data && "event" in data) {
    data = (data as { result: unknown }).result;
  }
  return {
    agentId: dto.agentCode,
    timestamp: dto.createdAt,
    data,
    validated: dto.validated,
    runId: dto.id, // backend AgentOutput row id; consumers use this as runId
  };
}

// In-flight dedup: concurrent callers for the same projectId share one fetch.
const _hydrationInflight = new Map<string, Promise<PipelineData | null>>();

/**
 * Pull pipeline runs + agent outputs from the backend and reconcile them
 * with the in-memory cache. Deduplicates concurrent calls for the same project.
 *
 * Returns the merged `PipelineData` (same shape sync consumers read).
 */
export function hydrateProjectFromBackendAsync(
  projectId: string,
): Promise<PipelineData | null> {
  if (typeof window === "undefined") return Promise.resolve(null);

  const existing = _hydrationInflight.get(projectId);
  if (existing) return existing;

  const promise = _hydrateProjectImpl(projectId).finally(() => {
    _hydrationInflight.delete(projectId);
  });
  _hydrationInflight.set(projectId, promise);
  return promise;
}

async function _hydrateProjectImpl(
  projectId: string,
): Promise<PipelineData | null> {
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

  // Fetch per-agent histories (once — used for both FE history and run mapping).
  const rawHistories: Record<string, BackendAgentOutputDTO[]> = {};
  const histories: Record<string, AgentOutput[]> = {};
  await Promise.all(
    Object.keys(latestOutputs).map(async (agentCode) => {
      try {
        const list = await apiGet<BackendAgentOutputDTO[]>(
          `/projects/${projectId}/agents/${agentCode}/outputs`,
          { limit: 10 },
        );
        rawHistories[agentCode] = list;
        histories[agentCode] = list.map(toFEAgentOutput);
      } catch {
        rawHistories[agentCode] = [];
        histories[agentCode] = [];
      }
    }),
  );

  // Build agentRuns map per pipeline run using the raw DTOs (has pipelineRunId).
  const fePipelineRuns: PipelineRun[] = runs.map(toFEPipelineRun);
  const allOutputDTOs = Object.values(rawHistories).flat();
  for (const run of fePipelineRuns) {
    for (const dto of allOutputDTOs) {
      if (dto.pipelineRunId === run.pipelineRunId) {
        if (!run.agentRuns[dto.agentCode]) run.agentRuns[dto.agentCode] = [];
        // Avoid duplicates — same output ID can appear if history endpoint returns it multiple times
        if (!run.agentRuns[dto.agentCode].includes(dto.id)) {
          run.agentRuns[dto.agentCode].push(dto.id);
        }
      }
    }
  }

  // Build the merged PipelineData and write to localStorage.
  // Preserve any locally-saved outputs that are NOT in the backend
  // (e.g. auto-playpilot:execution which streams directly to the agent
  // service and doesn't create an AgentOutput row on the common backend).
  const existingData = getPipelineData(projectId);
  const outputs: Record<string, AgentOutput> = { ...(existingData?.outputs ?? {}) };
  for (const [agentCode, dto] of Object.entries(latestOutputs)) {
    const incoming = toFEAgentOutput(dto);
    const local = outputs[agentCode];
    // Guard 1: validateOutput() fires the backend PATCH async and the user
    // often navigates away before it completes. If the local cache already has
    // `validated: true` for the same backend row (matching runId), don't let
    // stale hydration downgrade it back to false.
    if (
      local?.validated === true &&
      incoming.validated === false &&
      local.runId !== undefined &&
      local.runId === incoming.runId
    ) {
      outputs[agentCode] = { ...incoming, validated: true };
    // Guard 2: if the local cache has a NEWER run (different runId, newer
    // timestamp) than what the backend returned, keep the local entry.
    // This prevents hydration from overwriting a fresh re-run (validated:false)
    // with the previous validated run from the backend, which would make the
    // capability card show "✓ Completed" even though the new run is unvalidated.
    } else if (
      local?.runId !== undefined &&
      local.runId !== incoming.runId &&
      local.timestamp &&
      incoming.timestamp &&
      new Date(local.timestamp) > new Date(incoming.timestamp)
    ) {
      // local run is newer — keep it untouched
    } else {
      outputs[agentCode] = incoming;
    }
  }
  const runHistory: Record<string, AgentRunHistory> = { ...(existingData?.runHistory ?? {}) };
  for (const [agentCode, hist] of Object.entries(histories)) {
    // Race-condition guard (mirrors the outputs[] preservation above):
    // `validateOutput()` writes `validated: true` to the local run history
    // and fires `PATCH /agent-outputs/:id/validate` asynchronously. The user
    // typically navigates back to the pipeline view (which triggers this
    // hydration) before that PATCH completes, so the backend still returns
    // `validated: false`. Wholesale-overwriting runHistory would then knock
    // the just-validated run back to "Pending Review" until the next
    // hydration round-trip. Preserve `validated: true` for any backend run
    // whose id matches a locally-validated run.
    const existingHist = existingData?.runHistory?.[agentCode];
    const localValidatedRunIds = new Set<string>();
    if (existingHist) {
      for (const r of existingHist.runs) {
        if (r.validated && r.runId) localValidatedRunIds.add(r.runId);
      }
    }
    const mergedRuns = localValidatedRunIds.size > 0
      ? hist.map((r) =>
          r.runId && localValidatedRunIds.has(r.runId) && r.validated === false
            ? { ...r, validated: true }
            : r,
        )
      : hist;
    runHistory[agentCode] = {
      runs: mergedRuns,
      ...(mergedRuns[0]?.runId !== undefined && { latestRunId: mergedRuns[0].runId }),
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
    // Preserve locally-stored outputs under this pipelineId key that are NOT
    // in the backend (e.g. auto-playpilot:execution which streams directly to
    // the agent service without creating a backend AgentOutput row).
    const existingPipelineData = allData[pipelineId] as PipelineData | undefined;
    const pipelineOutputs: Record<string, AgentOutput> = { ...(existingPipelineData?.outputs ?? {}) };
    for (const [agentCode, incoming] of Object.entries(outputs)) {
      // Race-condition guard (mirrors the projectId-keyed preservation above):
      // `validateOutput()` from agent workspaces writes to `allData[pipelineId]`
      // (because usePipelineContext uses `pipelineId ?? projectId` as the cache
      // key), so the local validated=true lives here — not under the projectId
      // key. Without this guard, the backend's stale `validated: false` would
      // overwrite the freshly-validated row and flip it back to "Pending Review".
      const local = pipelineOutputs[agentCode];
      if (
        local?.validated === true &&
        incoming.validated === false &&
        local.runId !== undefined &&
        local.runId === incoming.runId
      ) {
        pipelineOutputs[agentCode] = { ...incoming, validated: true };
      } else {
        pipelineOutputs[agentCode] = incoming;
      }
    }
    const pipelineRunHistory: Record<string, AgentRunHistory> = { ...(existingPipelineData?.runHistory ?? {}) };
    for (const [agentCode, incomingHist] of Object.entries(runHistory)) {
      const existingHist = pipelineRunHistory[agentCode];
      const localValidatedRunIds = new Set<string>();
      if (existingHist) {
        for (const r of existingHist.runs) {
          if (r.validated && r.runId) localValidatedRunIds.add(r.runId);
        }
      }
      const mergedRuns = localValidatedRunIds.size > 0
        ? incomingHist.runs.map((r) =>
            r.runId && localValidatedRunIds.has(r.runId) && r.validated === false
              ? { ...r, validated: true }
              : r,
          )
        : incomingHist.runs;
      pipelineRunHistory[agentCode] = {
        runs: mergedRuns,
        ...(mergedRuns[0]?.runId !== undefined && { latestRunId: mergedRuns[0].runId }),
      };
    }

    // Also preserve any local agentRuns entries in the current pipeline run
    // that the backend doesn't know about yet.
    if (existingPipelineData?.pipelineRuns) {
      for (const localRun of existingPipelineData.pipelineRuns) {
        const matchingRun = pipelineRuns.find((r) => r.pipelineRunId === localRun.pipelineRunId);
        if (matchingRun) {
          for (const [agentId, localRunIds] of Object.entries(localRun.agentRuns)) {
            for (const rid of localRunIds) {
              // Guard: only add a local run ID if it resolves in the final
              // merged runHistory. This prevents phantom "Run N · Run details
              // unavailable" entries caused by a race condition where hydration
              // fires after saveAgentOutput (which writes a FE-local ID like
              // "run_xxx") but before syncBackendOutputId can patch that ID to
              // the backend UUID. The local ID survives the merge but has no
              // corresponding runHistory entry → un-renderable slot.
              //
              // For local-only agents (e.g. "auto-playpilot:execution" which
              // never creates a backend AgentOutput), pipelineRunHistory is
              // seeded from existingPipelineData.runHistory above, so their
              // run IDs pass this check and are correctly preserved.
              const knownRuns = pipelineRunHistory[agentId]?.runs ?? [];
              if (!knownRuns.some((r) => r.runId === rid)) continue;
              if (!matchingRun.agentRuns[agentId]) matchingRun.agentRuns[agentId] = [];
              if (!matchingRun.agentRuns[agentId].includes(rid)) {
                matchingRun.agentRuns[agentId].push(rid);
              }
            }
          }
        }
      }
    }

    const currentForPipeline = pipelineRuns.find((r) => r.status === "in_progress");
    allData[pipelineId] = {
      projectId, // store the parent for reference
      currentPipelineRunId: currentForPipeline?.pipelineRunId ?? null,
      nextPipelineRunNumber:
        (Math.max(0, ...pipelineRunsRaw.map((r) => r.runNumber)) || 0) + 1,
      outputs: pipelineOutputs,
      runHistory: pipelineRunHistory,
      pipelineRuns,
    };
  }

  // Silent save: listeners on `pipeline-data-updated` (e.g. PipelineDetailPage)
  // call back into the project-load path that triggers this hydration, so
  // dispatching the event here would create an infinite
  // hydrate → listener → loadData → hydrate loop.
  save(allData, { silent: true });
  return merged;
}
