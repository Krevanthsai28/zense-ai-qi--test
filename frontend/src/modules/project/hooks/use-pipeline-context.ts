"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  getAgentInput,
  saveAgentOutput,
  updateAgentOutputData,
  validateAgentOutput,
  validateAgentOutputAsync,
  completePipelineRun,
  completePipelineRunAsync,
  syncBackendOutputId,
  hydrateProjectFromBackendAsync,
  getAgentOutput,
  getAgentRunHistory,
  getPipelineRuns,
  selectAgentRun,
  deleteAgentRun,
  type AgentOutput,
} from "../services/pipeline-data.service";
import { logActivity } from "../services/activity.service";
import { getProject } from "../services/project.service";

export interface PipelineContext {
  projectId: string;
  projectName: string;
  pipelineId?: string;      // Each pipeline has its own data store key
  pipelineName?: string;
  currentAgentId?: string;
  viewResults?: boolean;
  humanInLoop?: boolean;
  pipelineRunId?: string;   // active pipeline run (PIP001, PIP002 …)
  selectedRunId?: string;   // pre-select a specific run when opening in viewResults mode
  previousRunId?: string;   // runId from previous agent to use as input (for historical run continuation)
  isLatestRun?: boolean;    // true if viewing the latest run (show continue buttons), false for historical runs
  pipelineAgentIds?: string[];  // List of agent IDs configured in this pipeline (e.g. ["deepspeci", "casegeni"])
}

/** Re-read the pipeline's agent list from the project store (localStorage). */
function resolveLivePipelineAgentIds(
  projectId: string,
  pipelineId?: string,
): string[] | null {
  if (!projectId) return null;
  try {
    const project = getProject(projectId);
    if (!project?.pipelines || project.pipelines.length === 0) return null;
    const pipeline = pipelineId
      ? project.pipelines.find((p) => p.id === pipelineId)
      : project.pipelines[0];
    if (!pipeline) return null;
    return pipeline.agents?.map((a) => a.agentId) ?? [];
  } catch {
    return null;
  }
}

export function usePipelineContext() {
  const [context, setContext] = useState<PipelineContext | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const projectIdRef       = useRef<string | null>(null);
  const dataKeyRef         = useRef<string | null>(null); // pipelineId ?? projectId
  const pipelineRunIdRef   = useRef<string | null>(null);
  const contextRef         = useRef<PipelineContext | null>(null);

  useEffect(() => {
    const stored = sessionStorage.getItem("pipelineContext");
    if (stored) {
      try {
        const parsed: PipelineContext = JSON.parse(stored);
        // Re-resolve pipelineAgentIds LIVE from the project store so
        // edits made to the pipeline (agents added/removed/reordered)
        // are reflected immediately without requiring a re-launch from
        // the pipeline page.
        const liveIds = resolveLivePipelineAgentIds(
          parsed.projectId,
          parsed.pipelineId,
        );
        const merged: PipelineContext = liveIds
          ? { ...parsed, pipelineAgentIds: liveIds }
          : parsed;
        setContext(merged);
        contextRef.current       = merged;
        projectIdRef.current     = merged.projectId;
        dataKeyRef.current       = merged.pipelineId ?? merged.projectId;
        pipelineRunIdRef.current = merged.pipelineRunId ?? null;
        // Persist the refreshed list so subsequent reads see the latest.
        if (liveIds) {
          try {
            sessionStorage.setItem("pipelineContext", JSON.stringify(merged));
          } catch {
            // ignore persistence failures
          }
        }

        // Hydrate the in-memory cache from the backend so getRunHistory /
        // getOwnOutput have data even on fresh page loads or direct navigation.
        hydrateProjectFromBackendAsync(merged.projectId)
          .then(() => setHydrated(true))
          .catch(() => setHydrated(true));
      } catch {
        setContext(null);
        contextRef.current       = null;
        projectIdRef.current     = null;
        dataKeyRef.current       = null;
        pipelineRunIdRef.current = null;
        setHydrated(true);
      }
    } else {
      setHydrated(true);
    }
  }, []);

  /**
   * Reset the hook's local state. Does NOT touch sessionStorage — the
   * pipelineContext entry survives so the pipeline run, validated outputs,
   * and view-mode flags remain available when the user navigates back into
   * an agent (via the pipeline view, the browser back button, or a direct
   * URL hit). The pipeline page's `startAgent` / `viewAgent` rewrite the
   * sessionStorage entry on every navigation, so the only path that
   * actually invalidates a run is the explicit "Start New Run" action.
   */
  const clearContext = useCallback(() => {
    setContext(null);
    contextRef.current       = null;
    projectIdRef.current     = null;
    dataKeyRef.current       = null;
    pipelineRunIdRef.current = null;
  }, []);

  /** URL to go back to the pipeline detail page (or project overview if no pipelineId) */
  const backUrl = context
    ? context.pipelineId
      ? `/projects/${context.projectId}/pipelines/${context.pipelineId}`
      : `/projects/${context.projectId}`
    : "/projects";

  const getInputFromPreviousAgent = useCallback((agentId: string): AgentOutput | null => {
    if (!dataKeyRef.current) return null;
    const pipelineAgentIds = contextRef.current?.pipelineAgentIds;
    let explicitPreviousAgentId: string | undefined;

    if (pipelineAgentIds && pipelineAgentIds.length > 0) {
      let currentIndex = pipelineAgentIds.findIndex((id) => id === agentId);
      if (currentIndex < 0) {
        const baseAgentId = agentId.split(":")[0];
        currentIndex = pipelineAgentIds.findIndex((id) => id.split(":")[0] === baseAgentId);
      }
      if (currentIndex <= 0) {
        return null;
      }
      explicitPreviousAgentId = pipelineAgentIds[currentIndex - 1];
    }

    // Check if context has a previousRunId (for historical run viewing)
    const previousRunId = contextRef.current?.previousRunId;
    return getAgentInput(dataKeyRef.current, agentId, previousRunId, explicitPreviousAgentId);
  }, []);

  /** Save agent output and log activity. Syncs backend output ID into cache. */
  const saveOutput = useCallback((agentId: string, data: unknown, validated = false): string => {
    if (!dataKeyRef.current) return "";
    const runId = saveAgentOutput(
      dataKeyRef.current,
      agentId,
      data,
      validated,
      pipelineRunIdRef.current ?? undefined,
    );
    if (runId && projectIdRef.current) {
      logActivity(projectIdRef.current, {
        type: "agent_executed",
        pipelineId: contextRef.current?.pipelineId,
        pipelineName: contextRef.current?.pipelineName,
        agentId,
        description: `${agentId} executed`,
      });
      // Sync the backend-generated output ID into the cache so subsequent
      // validate calls use the correct UUID. Pass dataKey so pipeline-keyed
      // entries (where key = pipelineId ≠ projectId) are also patched.
      syncBackendOutputId(projectIdRef.current, agentId, dataKeyRef.current ?? undefined).catch(() => {});
    }
    return runId;
  }, []);

  const validateOutput = useCallback((agentId: string, runId?: string): void => {
    if (!dataKeyRef.current) return;
    validateAgentOutput(dataKeyRef.current, agentId, runId);
    if (projectIdRef.current) {
      // Persist validation to the backend DB
      validateAgentOutputAsync(projectIdRef.current, agentId, runId).catch(() => {});
      logActivity(projectIdRef.current, {
        type: "agent_validated",
        pipelineId: contextRef.current?.pipelineId,
        pipelineName: contextRef.current?.pipelineName,
        agentId,
        description: `${agentId} output validated`,
      });
    }
  }, []);

  /** Update existing agent output data in-place (no new run). */
  const updateOutput = useCallback((agentId: string, data: unknown, runId?: string): void => {
    if (!dataKeyRef.current) return;
    updateAgentOutputData(dataKeyRef.current, agentId, data, runId);
  }, []);

  const getOwnOutput = useCallback((agentId: string): AgentOutput | null => {
    if (!dataKeyRef.current) return null;
    return getAgentOutput(dataKeyRef.current, agentId);
  }, []);

  const getRunHistory = useCallback((agentId: string): AgentOutput[] => {
    if (!dataKeyRef.current) return [];
    const all = getAgentRunHistory(dataKeyRef.current, agentId);

    // Scope to the current pipeline run so the dropdown only shows runs
    // from this pipeline, not from other pipelines in the same project.
    const runId = pipelineRunIdRef.current;
    if (!runId) return all;
    const runs = getPipelineRuns(dataKeyRef.current);
    const currentRun = runs.find(r => r.pipelineRunId === runId);
    if (!currentRun) return all;
    const allowedIds = new Set(currentRun.agentRuns[agentId] ?? []);
    if (allowedIds.size === 0) return all; // no mapping yet — show all
    return all.filter(r => r.runId && allowedIds.has(r.runId));
  }, []);

  const selectRun = useCallback((agentId: string, runId: string): boolean => {
    if (!dataKeyRef.current) return false;
    return selectAgentRun(dataKeyRef.current, agentId, runId);
  }, []);

  const deleteRun = useCallback((agentId: string, runId: string): boolean => {
    if (!dataKeyRef.current) return false;
    return deleteAgentRun(dataKeyRef.current, agentId, runId);
  }, []);

  /** Mark the current pipeline run as completed (cache + backend). */
  const completePipeline = useCallback((): void => {
    if (!dataKeyRef.current) return;
    const pipelineRunId = pipelineRunIdRef.current;
    completePipelineRun(dataKeyRef.current);
    if (pipelineRunId) {
      completePipelineRunAsync(pipelineRunId).catch(() => {});
    }
  }, []);

  return {
    context,
    /** True once the backend hydration is complete and cache data is available. */
    hydrated,
    backUrl,
    clearContext,
    getInputFromPreviousAgent,
    saveOutput,
    updateOutput,
    validateOutput,
    completePipeline,
    getOwnOutput,
    getRunHistory,
    selectRun,
    deleteRun,
  };
}
