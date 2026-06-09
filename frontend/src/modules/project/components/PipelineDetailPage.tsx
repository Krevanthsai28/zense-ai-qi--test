"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, GitBranch, Play, Edit, Clock, Settings, ChevronRight,
  ChevronDown, ChevronLeft, Activity, CheckCircle2, AlertCircle, Loader2, Eye,
  Send, UserCheck, History, Tag, RefreshCw, Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getAgentIcon } from "@/modules/agent/agent-icons";
import { resolveAgentRoute } from "../utils/agent-routes";
import type { Project, Pipeline, PipelineAgent } from "../types";
import { toast } from "sonner";
import {
  getProjectAsync,
  updateProjectAsync,
  updatePipelineAsync,
  createPipelineRunAsync,
} from "../services/project.service";
import { logActivity, getProjectActivitiesAsync } from "../services/activity.service";
import {
  getPipelineData, clearCurrentOutputs, createPipelineRun,
  getCurrentPipelineRunId, getPipelineRuns, getAgentRunHistory,
  getAgentRunById, getAgentOutput, updatePipelineRunSnapshot,
  getLatestRunIdForAgent,
  hydrateProjectFromBackendAsync,
  formatDisplayRunId,
  type AgentOutput, type PipelineRun, type AgentSnapshot,
} from "../services/pipeline-data.service";

interface PipelineDetailPageProps {
  projectId: string;
  pipelineId: string;
}

function AgentSnapshotFlow({
  agents,
  pipelineId,
  agentRuns,
  currentAgentOutputs,
}: {
  agents: AgentSnapshot[];
  pipelineId?: string;
  agentRuns?: Record<string, string[]>;
  currentAgentOutputs?: Record<string, AgentOutput>;
}) {
  if (!agents.length) return null;
  return (
    <div className="flex items-center gap-1 flex-wrap">
      {agents.map((agent, i) => {
        const ic = getAgentIcon(agent.agentId);
        // Check validation status - check both currentAgentOutputs AND storage
        let isValidated = false;
        let hasRun = false;

        // Check currentAgentOutputs (for the current/active pipeline run)
        if (currentAgentOutputs && currentAgentOutputs[agent.agentId]) {
          hasRun = true;
          isValidated = currentAgentOutputs[agent.agentId].validated === true;
        }

        // Also check storage for this pipeline run's agent runs
        // This handles the case where validated status is in storage but not in currentAgentOutputs state
        if (pipelineId && agentRuns && agentRuns[agent.agentId]?.length > 0) {
          hasRun = true;
          // Only the latest (last) run determines the agent's status
          const runIds = agentRuns[agent.agentId];
          const lastRunId = runIds[runIds.length - 1];
          const lastRun = getAgentRunById(pipelineId, agent.agentId, lastRunId);
          if (!isValidated && lastRun?.validated === true) {
            isValidated = true;
          }
          // Fallback: if the run wasn't found by ID (stale ID mismatch after
          // backend sync), check the latest output directly.
          if (!isValidated && !lastRun) {
            const latestOutput = getAgentOutput(pipelineId, agent.agentId);
            if (latestOutput?.validated === true) {
              isValidated = true;
            }
          }
        }

        // Check if this agent is "Ready" (previous agent validated, this one hasn't run)
        let isReady = false;
        if (!hasRun) {
          if (currentAgentOutputs) {
            // For current run - check live state
            if (i === 0) {
              isReady = true;
            } else {
              const prevAgent = agents[i - 1];
              const prevOutput = currentAgentOutputs[prevAgent.agentId];
              isReady = prevOutput?.validated === true;
            }
          } else if (pipelineId && agentRuns) {
            // For historical runs - check storage (last run only)
            if (i === 0) {
              isReady = true;
            } else {
              const prevAgent = agents[i - 1];
              const prevRunIds = agentRuns[prevAgent.agentId] ?? [];
              if (prevRunIds.length > 0) {
                const lastId = prevRunIds[prevRunIds.length - 1];
                const lastRun = getAgentRunById(pipelineId, prevAgent.agentId, lastId);
                isReady = lastRun?.validated === true;
              }
            }
          }
        }

        return (
          <div key={agent.agentId} className="flex items-center gap-1">
            <div className={cn(
              "flex items-center gap-1.5 px-2 py-1 rounded-lg border",
              isValidated
                ? "bg-green-50/50 border-green-500/50 dark:bg-green-950/20 dark:border-green-500/50"
                : hasRun
                  ? "bg-amber-50/50 border-amber-500/50 dark:bg-amber-950/20 dark:border-amber-500/50"
                  : isReady
                    ? "bg-primary/5 border-primary/50"
                    : "bg-muted border-border/60"
            )}>
              <div className={cn("w-4 h-4 rounded flex items-center justify-center bg-gradient-to-br shrink-0", ic.gradient)}>
                <ic.Icon className="w-2.5 h-2.5 text-white" />
              </div>
              <span className="text-xs font-medium text-foreground/80 whitespace-pre-line leading-tight">{agent.name}</span>
              {isValidated && <CheckCircle2 className="w-3 h-3 text-green-500" />}
              {hasRun && !isValidated && <AlertCircle className="w-3 h-3 text-amber-500" />}
            </div>
            {i < agents.length - 1 && (
              <ChevronRight className="w-3 h-3 text-muted-foreground shrink-0" />
            )}
          </div>
        );
      })}
    </div>
  );
}

function PipelineRunBadge({ pipelineRunId, className }: { pipelineRunId: string; className?: string }) {
  return (
    <span className={cn(
      "inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono font-medium",
      "bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400",
      className,
    )}>
      <Tag className="w-3 h-3" />{pipelineRunId}
    </span>
  );
}

function formatDate(d: string) {
  return new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function formatRelative(d: string) {
  const date = new Date(d);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((startOfToday.getTime() - startOfDate.getTime()) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return formatDate(d);
}

export function PipelineDetailPage({ projectId, pipelineId }: PipelineDetailPageProps) {
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [pipeline, setPipeline] = useState<Pipeline | null>(null);
  const [agentOutputs, setAgentOutputs] = useState<Record<string, AgentOutput>>({});
  const [currentPipelineRunId, setCurrentPipelineRunId] = useState<string | null>(null);
  const [pipelineRuns, setPipelineRuns] = useState<PipelineRun[]>([]);
  const [expandedPipelineRuns, setExpandedPipelineRuns] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [historyPage, setHistoryPage] = useState(1);
  const [historySearch, setHistorySearch] = useState("");
  const [historyDateFilter, setHistoryDateFilter] = useState("");

  // Helper to resolve a human-readable display ID for a pipeline run
  const displayRunId = (runId: string | null | undefined): string => {
    if (!runId) return "";
    const run = pipelineRuns.find(r => r.pipelineRunId === runId);
    const code = run?.runCode ?? runId;
    return project?.name ? formatDisplayRunId(project.name, code) : code;
  };

  // ── helpers ─────────────────────────────────────────────────────────────────

  const markProjectActive = useCallback(async () => {
    setProject((prev) => {
      if (prev && prev.status !== "active") {
        // Optimistic — fire-and-forget update; UI reverts via reload if it fails.
        void updateProjectAsync(projectId, { status: "active" }).catch(() => {});
        return { ...prev, status: "active" };
      }
      return prev;
    });
    setPipeline((prev) => {
      if (prev && prev.status !== "active") {
        void updatePipelineAsync(pipelineId, { status: "active" }).catch(() => {});
        return { ...prev, status: "active" };
      }
      return prev;
    });
  }, [projectId, pipelineId]);

  const loadData = useCallback(async () => {
    try {
      const p = await getProjectAsync(projectId);
      setProject(p);
      const pip = p?.pipelines?.find((pl) => pl.id === pipelineId) ?? null;
      setPipeline(pip);
    } catch (err) {
      toast.error("Failed to load pipeline", {
        description: err instanceof Error ? err.message : String(err),
      });
    }

    // Hydrate pipeline runs + agent outputs from the backend; the per-pipeline
    // localStorage cache is refreshed in-place so the sync reads below see
    // fresh data without changing their call style.
    await hydrateProjectFromBackendAsync(projectId);
    // Activities — fire-and-forget refresh; sync reads will pick it up.
    void getProjectActivitiesAsync(projectId);

    const data = getPipelineData(pipelineId);
    const activeRunId = getCurrentPipelineRunId(pipelineId);
    setCurrentPipelineRunId(activeRunId);
    setPipelineRuns(getPipelineRuns(pipelineId));

    // Scope agentOutputs to the current pipeline run so outputs from
    // previous/deleted runs don't leak into the active pipeline view.
    if (activeRunId && data) {
      const activeRun = data.pipelineRuns.find(r => r.pipelineRunId === activeRunId);
      if (activeRun) {
        const scoped: Record<string, AgentOutput> = {};
        for (const [agentId, runIds] of Object.entries(activeRun.agentRuns)) {
          if (runIds.length > 0) {
            const lastRunId = runIds[runIds.length - 1];
            const fromHistory = data.runHistory?.[agentId]?.runs.find(r => r.runId === lastRunId);
            if (fromHistory) {
              scoped[agentId] = fromHistory;
            } else if (data.outputs[agentId]?.runId === lastRunId) {
              scoped[agentId] = data.outputs[agentId];
            } else if (data.outputs[agentId]) {
              // Fallback: run ID mismatch (can happen after backend sync patches
              // runHistory IDs but agentRuns still has old local IDs). Use the
              // latest output but strip validated=true — the new run has NOT been
              // validated yet so we must not inherit the prior run's green status.
              scoped[agentId] = { ...data.outputs[agentId], validated: false };
            }
          }
        }
        setAgentOutputs(scoped);
      } else {
        setAgentOutputs({});
      }
    } else {
      setAgentOutputs(data?.outputs ?? {});
    }
    setLoading(false);
  }, [projectId, pipelineId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);
  useEffect(() => {
    const onFocus = () => void loadData();
    const onVis = () => {
      if (document.visibilityState === "visible") void loadData();
    };
    const onPipelineDataUpdated = () => void loadData();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pipeline-data-updated", onPipelineDataUpdated);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pipeline-data-updated", onPipelineDataUpdated);
    };
  }, [loadData]);

  /** Navigate to an agent to execute it — creates pipeline run lazily if needed.
   *  Pipeline run is only created when:
   *  1. forceNewPipeline is true (explicit new run request via "Finish & Start New Pipeline")
   *  2. No current pipeline run exists at all
   *  
   *  Does NOT create a new run if the current run exists but has no executions yet
   *  (this avoids creating multiple empty runs when user clicks Start multiple times)
   */
  const startAgent = useCallback(
    async (agentId: string, forceNewPipeline = false) => {
      let pipRunId = currentPipelineRunId;
      const snapshot: AgentSnapshot[] = (pipeline?.agents ?? []).map((a) => ({
        agentId: a.agentId,
        name: a.name,
      }));

      const needsNewRun = forceNewPipeline || !pipRunId;

      if (needsNewRun) {
        // Create the backend pipeline run (UUID-keyed) — this is what agent
        // execute/stream endpoints look up. The legacy localStorage record is
        // kept for un-migrated UI bits.
        try {
          const beRun = await createPipelineRunAsync(projectId, {
            pipelineId,
            agentSnapshot: snapshot.map((s, i) => ({
              agentCode: s.agentId,
              agentName: s.name,
              position: i,
            })),
          });
          pipRunId = beRun.id;
        } catch (err) {
          toast.error("Failed to start pipeline run", {
            description: err instanceof Error ? err.message : String(err),
          });
          return;
        }
        // Mirror the run locally so the existing pipeline-data.service flows
        // (run history, agent outputs cache) continue to work. We pass the
        // backend UUID so the local key matches the backend run id.
        createPipelineRun(pipelineId, snapshot, pipRunId);
        setCurrentPipelineRunId(pipRunId);
        setPipelineRuns(getPipelineRuns(pipelineId));
        logActivity(projectId, {
          type: "pipeline_run_started",
          pipelineId,
          pipelineName: pipeline?.name,
          description: `Pipeline run started in "${pipeline?.name ?? "pipeline"}"`,
        });
      } else if (pipRunId) {
        updatePipelineRunSnapshot(pipelineId, snapshot);
        setPipelineRuns(getPipelineRuns(pipelineId));
      }

      void markProjectActive();
      sessionStorage.setItem(
        "pipelineContext",
        JSON.stringify({
          projectId,
          projectName: project?.name,
          pipelineId,
          pipelineName: pipeline?.name,
          humanInLoop: pipeline?.humanInLoop ?? project?.humanInLoop,
          pipelineRunId: pipRunId,
          pipelineAgentIds: pipeline?.agents?.map((a) => a.agentId) ?? [],
        }),
      );
      router.push(resolveAgentRoute(agentId));
    },
    [currentPipelineRunId, pipelineId, projectId, project, pipeline, markProjectActive, router],
  );

  /** Open existing agent results — optionally a specific historical run. 
   *  Also passes whether this is the latest run in the current pipeline run.
   */
  const viewAgent = useCallback((agentId: string, selectedRunId?: string, historicalPipelineRunId?: string) => {
    // Check if the selectedRunId is the latest run for this agent in the current pipeline
    const latestRunId = currentPipelineRunId ? getLatestRunIdForAgent(pipelineId, agentId) : null;
    const isLatestRun = selectedRunId ? selectedRunId === latestRunId : true;
    // When viewing a historical run use its pipeline run ID so getRunHistory
    // scopes correctly to that run's agentRuns — not the current pipeline run.
    const effectivePipelineRunId = historicalPipelineRunId ?? currentPipelineRunId ?? undefined;

    sessionStorage.setItem("pipelineContext", JSON.stringify({
      projectId,
      projectName: project?.name,
      pipelineId,
      pipelineName: pipeline?.name,
      viewResults: true,
      humanInLoop: pipeline?.humanInLoop ?? project?.humanInLoop,
      pipelineRunId: effectivePipelineRunId,
      selectedRunId,
      isLatestRun,  // Indicates if this is the latest run (for showing continue buttons)
      pipelineAgentIds: pipeline?.agents?.map(a => a.agentId) ?? [],
    }));
    router.push(resolveAgentRoute(agentId));
  }, [projectId, project, pipelineId, pipeline, currentPipelineRunId, router]);

  const togglePipelineRunExpand = (id: string) => {
    setExpandedPipelineRuns(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  // ── render ──────────────────────────────────────────────────────────────────

  if (loading) return <div className="flex items-center justify-center h-64"><Loader2 className="w-8 h-8 animate-spin text-muted-foreground" /></div>;

  if (!project || !pipeline) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" onClick={() => router.push(`/projects/${projectId}`)}>
          <ArrowLeft className="w-4 h-4 mr-2" />Back to Project
        </Button>
        <div className="rounded-xl border border-border bg-card p-12 text-center">
          <GitBranch className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-lg font-medium">Pipeline not found</p>
        </div>
      </div>
    );
  }

  const pipelineAgents: PipelineAgent[] = pipeline.agents ?? [];
  const completedCount = Object.values(agentOutputs).filter(o => o.validated).length;
  const hasAnyExecution = Object.keys(agentOutputs).length > 0;
  const lastExecTime = Object.values(agentOutputs).reduce((max, o) => {
    const t = o.timestamp ? new Date(o.timestamp).getTime() : 0;
    return t > max ? t : max;
  }, 0);

  return (
    <div className="space-y-6">
      {/* ── Breadcrumb ── */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <button onClick={() => router.push("/projects")} className="hover:text-foreground transition-colors">Projects</button>
        <ChevronRight className="w-3.5 h-3.5" />
        <button onClick={() => router.push(`/projects/${projectId}`)} className="hover:text-foreground transition-colors">{project.name}</button>
        <ChevronRight className="w-3.5 h-3.5" />
        <span className="text-foreground font-medium">{pipeline.name}</span>
      </div>

      {/* ── Header ── */}
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => router.push(`/projects/${projectId}`)}>
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div className="flex items-center gap-3 flex-1">
          <div className="p-2.5 rounded-xl bg-primary/10">
            <GitBranch className="w-6 h-6 text-primary" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-2xl font-bold">{pipeline.name}</h2>
              {pipeline.status === "active" && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 font-medium">Active</span>
              )}
            </div>
            <p className="text-sm text-muted-foreground">{project.name}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 ml-auto">
          {/* Capabilities Stats */}
          <div className="flex items-center gap-3 px-3 py-2 rounded-lg bg-muted/50 border border-border/50">
            <div>
              <div className="text-xs text-muted-foreground uppercase tracking-wide font-medium">Capabilities</div>
              <div className="text-lg font-bold text-foreground">{pipelineAgents.length}</div>
            </div>
            <div className="w-px h-8 bg-border/50" />
            <div>
              <div className="text-xs text-muted-foreground uppercase tracking-wide font-medium">Completed</div>
              <div className="text-lg font-bold text-foreground">{completedCount}</div>
            </div>
          </div>
          
          {/* Last Run */}
          {lastExecTime > 0 && (
            <div className="flex items-center gap-3 px-3 py-2 rounded-lg bg-muted/50 border border-border/50">
              <Clock className="w-4 h-4 text-muted-foreground flex-shrink-0" />
              <div>
                <div className="text-xs text-muted-foreground uppercase tracking-wide font-medium">Last run</div>
                <div className="text-lg font-bold text-foreground">{formatRelative(new Date(lastExecTime).toISOString())}</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Pipeline Panel ── */}
      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-3">
            <GitBranch className="w-5 h-5 text-primary" />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold">{pipeline.name}</h3>
                {currentPipelineRunId && <PipelineRunBadge pipelineRunId={displayRunId(currentPipelineRunId)} />}
              </div>
              <p className="text-sm text-muted-foreground">{pipelineAgents.length} capabilities configured</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Human-in-Loop toggle — only meaningful with 2+ agents (handoff between them) */}
            {pipelineAgents.length > 1 && (
              <>
                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      const next = !pipeline.humanInLoop;
                      setPipeline((prev) => (prev ? { ...prev, humanInLoop: next } : prev));
                      try {
                        await updatePipelineAsync(pipelineId, { humanInLoop: next });
                      } catch (err) {
                        setPipeline((prev) => (prev ? { ...prev, humanInLoop: !next } : prev));
                        toast.error("Failed to update", {
                          description: err instanceof Error ? err.message : String(err),
                        });
                      }
                    }}
                    className={cn("relative inline-flex h-6 w-11 items-center rounded-full transition-colors", pipeline.humanInLoop ? "bg-primary" : "bg-muted")}
                  >
                    <span className={cn("inline-block h-4 w-4 transform rounded-full bg-white transition-transform", pipeline.humanInLoop ? "translate-x-6" : "translate-x-1")} />
                  </button>
                  <div className="flex items-center gap-1.5 text-sm">
                    <UserCheck className={cn("w-4 h-4", pipeline.humanInLoop ? "text-primary" : "text-muted-foreground")} />
                    <span className={cn(pipeline.humanInLoop ? "text-primary font-medium" : "text-muted-foreground")}>HITL</span>
                  </div>
                </div>
                <div className="h-6 w-px bg-border" />
              </>
            )}
            <Button variant="outline" size="sm" onClick={() => router.push(`/projects/${projectId}/pipelines/${pipelineId}/edit`)}>
              <Settings className="w-4 h-4 mr-2" />Edit Pipeline
            </Button>
            {pipelineAgents.length > 0 && (
              hasAnyExecution ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-2"
                    onClick={() => {
                      const ok = window.confirm(
                        "Start a new pipeline run?\n\nThis archives the current run's outputs and resets every agent in this pipeline. Validated results from this run will remain in run history but the workspace will start fresh."
                      );
                      if (!ok) return;
                      const firstAgent = pipelineAgents[0];
                      clearCurrentOutputs(pipelineId);
                      setAgentOutputs({});
                      startAgent(firstAgent.agentId, true);
                    }}
                  >
                    <RefreshCw className="w-4 h-4" />Start New Run
                  </Button>
                  {(() => {
                    const nextIdx = pipelineAgents.findIndex(a => !agentOutputs[a.agentId]?.validated);
                    if (nextIdx < 0) return null;
                    const next = pipelineAgents[nextIdx];
                    const hasOutput = !!agentOutputs[next.agentId];
                    return (
                      <Button size="sm" className="gap-2" onClick={() => (hasOutput ? viewAgent(next.agentId) : startAgent(next.agentId))}>
                        <Send className="w-4 h-4" />Continue Pipeline
                      </Button>
                    );
                  })()}
                </>
              ) : (
                <Button
                  size="sm"
                  variant="default"
                  className="gap-2"
                  onClick={() => startAgent(pipelineAgents[0].agentId)}
                >
                  <Play className="w-4 h-4" />Run Pipeline
                </Button>
              )
            )}
          </div>
        </div>

        {/* Agent flow */}
        {pipelineAgents.length === 0 ? (
          <div className="p-8 text-center">
            <GitBranch className="w-10 h-10 mx-auto text-muted-foreground/50 mb-3" />
            <p className="text-muted-foreground mb-4">No capabilities in this pipeline yet</p>
            <Button variant="outline" onClick={() => router.push(`/projects/${projectId}/pipelines/${pipelineId}/edit`)}>
              <Edit className="w-4 h-4 mr-2" />Add Agents
            </Button>
          </div>
        ) : (
          <div className="p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              {pipelineAgents.map((agent, index) => {
                const ic = getAgentIcon(agent.agentId);
                const output = agentOutputs[agent.agentId];
                const hasResults = !!output;
                const isValidated = output?.validated === true;
                const prevValidated = index === 0 || agentOutputs[pipelineAgents[index - 1]?.agentId]?.validated === true;
                const canContinue = prevValidated && !hasResults;
                // Tile-level click target: View if there are results, otherwise Start when ready.
                const tileActionable = hasResults || canContinue;
                const handleTileClick = () => {
                  if (!tileActionable) return;
                  if (hasResults) {
                    viewAgent(agent.agentId);
                  } else if (canContinue) {
                    startAgent(agent.agentId);
                  }
                };
                // Re-run is destructive when any downstream agent has already been validated.
                const downstreamValidated = pipelineAgents
                  .slice(index + 1)
                  .some(a => agentOutputs[a.agentId]?.validated === true);
                const handleRerun = (e: React.MouseEvent) => {
                  e.stopPropagation();
                  if (downstreamValidated) {
                    const ok = window.confirm(
                      `Re-running "${agent.name}" will leave downstream validated outputs out of sync with the new result. Continue?`
                    );
                    if (!ok) return;
                  }
                  startAgent(agent.agentId);
                };
                return (
                  <div key={agent.id} className="flex items-center gap-3">
                    <div
                      role={tileActionable ? "button" : undefined}
                      tabIndex={tileActionable ? 0 : undefined}
                      onClick={handleTileClick}
                      onKeyDown={tileActionable ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleTileClick();
                        }
                      } : undefined}
                      className={cn(
                        "group relative flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all min-w-[140px]",
                        tileActionable && "cursor-pointer hover:shadow-md hover:-translate-y-0.5",
                        isValidated ? "border-green-500/50 bg-green-50/50 dark:bg-green-950/20"
                          : hasResults ? "border-amber-500/50 bg-amber-50/50 dark:bg-amber-950/20"
                            : canContinue ? "border-primary/50 bg-primary/5"
                              : "border-border bg-card",
                      )}>
                      <div className="relative">
                        <div className={cn("w-12 h-12 rounded-xl flex items-center justify-center bg-gradient-to-br", ic.gradient)}>
                          <ic.Icon className="w-6 h-6 text-white" />
                        </div>
                        {isValidated && (
                          <div className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-green-500 flex items-center justify-center">
                            <CheckCircle2 className="w-3 h-3 text-white" />
                          </div>
                        )}
                        {hasResults && !isValidated && (
                          <div className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-amber-500 flex items-center justify-center">
                            <AlertCircle className="w-3 h-3 text-white" />
                          </div>
                        )}
                      </div>
                      <span className="font-medium text-xs text-center whitespace-pre-line leading-tight max-w-[120px]">{agent.name}</span>
                      <span className={cn("text-xs px-2 py-0.5 rounded-full",
                        isValidated ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                          : hasResults ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                            : canContinue ? "bg-primary/10 text-primary"
                              : "bg-muted text-muted-foreground",
                      )}>
                        {isValidated ? "✓ Completed" : hasResults ? "Pending Review" : canContinue ? "Ready" : "Waiting"}
                      </span>
                      <div className="flex items-center gap-1 mt-1">
                        {hasResults && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs gap-1"
                            onClick={(e) => { e.stopPropagation(); viewAgent(agent.agentId); }}
                          >
                            <Eye className="w-3 h-3" />View
                          </Button>
                        )}
                        {(canContinue || (hasResults && !isValidated)) && (
                          <Button
                            variant={canContinue && !hasResults ? "default" : "outline"}
                            size="sm" className="h-7 text-xs gap-1"
                            onClick={hasResults ? handleRerun : (e) => { e.stopPropagation(); startAgent(agent.agentId); }}
                          >
                            <Play className="w-3 h-3" />{hasResults ? "Re-run" : "Start"}
                          </Button>
                        )}
                      </div>
                    </div>
                    {index < pipelineAgents.length - 1 && (
                      <div className={cn("flex items-center gap-1", isValidated ? "text-green-500" : "text-border")}>
                        <div className={cn("w-8 h-0.5", isValidated ? "bg-green-500" : "bg-border")} />
                        <ChevronRight className="w-4 h-4" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Progress summary + Continue button */}
            {Object.keys(agentOutputs).length > 0 && (
              <div className="mt-4 p-3 rounded-lg bg-muted/50 flex items-center justify-between">
                <div className="flex items-center gap-4 text-sm">
                  <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-green-500" /><span>{completedCount} completed</span></div>
                  <div className="flex items-center gap-2"><AlertCircle className="w-4 h-4 text-amber-500" /><span>{Object.values(agentOutputs).filter(o => !o.validated).length} pending</span></div>
                  <div className="flex items-center gap-2"><Clock className="w-4 h-4 text-muted-foreground" /><span>{pipelineAgents.length - Object.keys(agentOutputs).length} remaining</span></div>
                </div>
                {(() => {
                  const nextIdx = pipelineAgents.findIndex(a => !agentOutputs[a.agentId]?.validated);
                  const next = nextIdx >= 0 ? pipelineAgents[nextIdx] : null;
                  if (!next) return null;
                  // Show "Continue" if next agent has no output yet (needs to be started)
                  if (!agentOutputs[next.agentId]) {
                    return (
                      <Button size="sm" className="gap-2" onClick={() => startAgent(next.agentId)}>
                        <Send className="w-4 h-4" />Continue to {next.name}
                      </Button>
                    );
                  }
                  // Next agent has output but not validated — show Re-run option
                  return (
                    <Button size="sm" variant="outline" className="gap-2" onClick={() => startAgent(next.agentId)}>
                      <Send className="w-4 h-4" />Go to {next.name}
                    </Button>
                  );
                })()}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Pipeline Execution History ── */}
      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-3">
            <History className="w-5 h-5 text-primary" />
            <div>
              <h3 className="font-semibold">Pipeline Execution History</h3>
              <p className="text-sm text-muted-foreground">All pipeline runs for this pipeline</p>
            </div>
          </div>
          {pipelineRuns.length > 0 && (
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Filter by pipeline ID..."
                  value={historySearch}
                  onChange={(e) => { setHistorySearch(e.target.value); setHistoryPage(1); }}
                  className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-border bg-background w-52 focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
              <input
                type="date"
                value={historyDateFilter}
                onChange={(e) => { setHistoryDateFilter(e.target.value); setHistoryPage(1); }}
                className="px-3 py-1.5 text-xs rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary"
              />
              {historyDateFilter && (
                <button
                  onClick={() => { setHistoryDateFilter(""); setHistoryPage(1); }}
                  className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  Clear
                </button>
              )}
            </div>
          )}
        </div>
        {pipelineRuns.length === 0 ? (
          <div className="p-8 text-center">
            <History className="w-10 h-10 mx-auto text-muted-foreground/50 mb-3" />
            <p className="text-muted-foreground">No pipeline runs yet</p>
            <p className="text-sm text-muted-foreground mt-1">Click &quot;Run Pipeline&quot; or &quot;Start&quot; on any capability to begin</p>
          </div>
        ) : (() => {
          const ITEMS_PER_PAGE = 5;
          let filtered = historySearch.trim()
            ? pipelineRuns.filter((r) => {
                const dId = displayRunId(r.pipelineRunId);
                const q = historySearch.trim().toLowerCase();
                return dId.toLowerCase().includes(q) || r.pipelineRunId.toLowerCase().includes(q) || (r.runCode && r.runCode.toLowerCase().includes(q));
              })
            : pipelineRuns;
          if (historyDateFilter) {
            filtered = filtered.filter((r) => {
              // Check if the pipeline started on the selected date
              if (r.startedAt && r.startedAt.startsWith(historyDateFilter)) return true;
              // Check if any agent ran on the selected date
              return Object.entries(r.agentRuns).some(([agentId, runIds]) =>
                runIds.some((runId) => {
                  const run = getAgentRunById(pipelineId, agentId, runId);
                  return run?.timestamp?.startsWith(historyDateFilter);
                })
              );
            });
          }
          const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
          const safePage = Math.min(historyPage, totalPages);
          const paginated = filtered.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

          return (
            <>
              <div className="divide-y divide-border">
                {filtered.length === 0 ? (
                  <div className="p-8 text-center">
                    <Search className="w-8 h-8 mx-auto text-muted-foreground/50 mb-2" />
                    <p className="text-sm text-muted-foreground">No pipeline runs match the applied filters</p>
                  </div>
                ) : paginated.map((pipRun) => {
                  const isExpanded = expandedPipelineRuns.has(pipRun.pipelineRunId);
                  const totalAgentRuns = Object.values(pipRun.agentRuns).reduce((s, ids) => s + ids.length, 0);
                  const agentCount = Object.keys(pipRun.agentRuns).length;
                  const isCurrent = pipRun.pipelineRunId === currentPipelineRunId;

                  // Calculate actual completion status based on agent runs.
                  // "Completed" requires the LATEST run for every agent in the snapshot
                  // to be validated — a new unvalidated re-run must reset status to "Partial".
                  let actualStatus: "in_progress" | "completed" | "partial" = "in_progress";
                  if (pipRun.agentSnapshot && pipRun.agentSnapshot.length > 0) {
                    const snapshotAgentIds = pipRun.agentSnapshot.map(a => a.agentId);
                    const allAgentsRan = snapshotAgentIds.every(agentId =>
                      pipRun.agentRuns[agentId] && pipRun.agentRuns[agentId].length > 0
                    );
                    const allAgentsValidated = snapshotAgentIds.every(agentId => {
                      const runIds = pipRun.agentRuns[agentId] ?? [];
                      if (runIds.length === 0) return false;
                      // Only the latest run must be validated — a subsequent unvalidated
                      // re-run should mark the pipeline as Partial, not Completed.
                      const latestRunId = runIds[runIds.length - 1];
                      const latestRun = getAgentRunById(pipelineId, agentId, latestRunId);
                      return latestRun?.validated === true;
                    });
                    if (allAgentsValidated) {
                      actualStatus = "completed";
                    } else if (allAgentsRan || agentCount > 0) {
                      actualStatus = "partial"; // Some agents ran but not all validated
                    }
                  } else if (pipRun.status === "completed") {
                    // Fallback to stored status if no snapshot
                    actualStatus = "completed";
                  }

                  return (
                    <div key={pipRun.pipelineRunId}>
                      <button onClick={() => togglePipelineRunExpand(pipRun.pipelineRunId)} className="w-full flex items-center justify-between p-4 hover:bg-muted/30 transition-colors text-left">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <PipelineRunBadge pipelineRunId={displayRunId(pipRun.pipelineRunId)} className="shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={cn("text-xs px-2 py-0.5 rounded-full font-medium shrink-0",
                                actualStatus === "completed"
                                  ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                                  : actualStatus === "partial"
                                    ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                                    : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
                              )}>
                                {actualStatus === "completed" ? "Completed" : actualStatus === "partial" ? "Partial" : "In Progress"}
                              </span>
                              {/* {isCurrent && <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium shrink-0">Current</span>} */}
                              {pipRun.agentSnapshot && pipRun.agentSnapshot.length > 0 && (
                                <AgentSnapshotFlow
                                  agents={pipRun.agentSnapshot}
                                  pipelineId={pipelineId}
                                  agentRuns={pipRun.agentRuns}
                                  currentAgentOutputs={isCurrent ? agentOutputs : undefined}
                                />
                              )}
                            </div>
                            <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1 flex-wrap">
                              <span className="flex items-center gap-1 shrink-0"><Clock className="w-3 h-3" />{formatRelative(pipRun.startedAt)}</span>
                              <span>·</span>
                              <span className="shrink-0">{agentCount} capabilit{agentCount !== 1 ? "ies" : "y"} · {totalAgentRuns} run{totalAgentRuns !== 1 ? "s" : ""}</span>
                            </div>
                          </div>
                        </div>
                        <ChevronDown className={cn("w-4 h-4 text-muted-foreground transition-transform shrink-0 ml-2", isExpanded && "rotate-180")} />
                      </button>
                      {isExpanded && (
                        <div className="border-t border-border bg-muted/20">
                          {Object.keys(pipRun.agentRuns).length === 0 ? (
                            <p className="px-8 py-4 text-sm text-muted-foreground">No capability runs recorded.</p>
                          ) : (
                            <div className="divide-y divide-border/60">
                              {pipelineAgents.filter(a => pipRun.agentRuns[a.agentId]?.length > 0).map(agent => {
                                const runIds = pipRun.agentRuns[agent.agentId] ?? [];
                                const ic = getAgentIcon(agent.agentId);
                                return (
                                  <div key={agent.agentId} className="px-8 py-3">
                                    <div className="flex items-center gap-3 mb-2">
                                      <div className={cn("w-7 h-7 rounded-lg flex items-center justify-center bg-gradient-to-br shrink-0", ic.gradient)}>
                                        <ic.Icon className="w-3.5 h-3.5 text-white" />
                                      </div>
                                      <span className="text-sm font-medium whitespace-pre-line leading-tight">{agent.name}</span>
                                      <span className="text-xs text-muted-foreground">{runIds.length} run{runIds.length !== 1 ? "s" : ""}</span>
                                    </div>
                                    <div className="space-y-1.5 ml-10">
                                      {runIds.map((runId, ri) => {
                                        const run = getAgentRunById(pipelineId, agent.agentId, runId);
                                        // If the runId can't be resolved (stale local ID that wasn't
                                        // mapped to the backend UUID), render a clearly-unavailable
                                        // placeholder. DO NOT fall back to the latest output — that
                                        // duplicates the latest run's timestamp + validated flag
                                        // across every stale slot.
                                        if (!run) {
                                          return (
                                            <div
                                              key={`${runId}-${ri}`}
                                              className="flex items-center justify-between py-1.5 px-3 rounded-lg border border-dashed border-border/60 bg-muted/20 opacity-70"
                                              title={`Stale run id: ${runId}`}
                                            >
                                              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                                <span className="font-mono">Run {ri + 1}</span>
                                                <span>·</span>
                                                <span className="italic">Run details unavailable</span>
                                              </div>
                                            </div>
                                          );
                                        }
                                        const isV = run.validated === true;
                                        const d = run.data as Record<string, unknown>;
                                        let summary = "";
                                        if (agent.agentId === "deepspeci") { const s = d?.user_stories as unknown[]; summary = s ? `${s.length} user stories` : ""; }
                                        else if (agent.agentId === "casegeni") { const s = d?.test_cases as unknown[]; summary = s ? `${s.length} test cases` : ""; }
                                        else if (agent.agentId.startsWith("auto-playpilot:framework") || agent.agentId === "auto-playpilot:test-script" || agent.agentId === "auto-playpilot") { const s = d?.filesCreated as unknown[]; summary = s ? `${s.length} files` : "Scripts generated"; }
                                        else if (agent.agentId === "auto-playpilot:execution") { const t = d?.totals as { total?: number; passed?: number; failed?: number } | undefined; summary = t ? `${t.total ?? 0} tests (${t.passed ?? 0} passed, ${t.failed ?? 0} failed)` : "Execution complete"; }
                                        else if (agent.agentId === "defect-intelligence") { const s = d?.summary as { failed?: number } | undefined; summary = s?.failed ? `${s.failed} defects analysed` : "Analysis complete"; }
                                        return (
                                          <div key={`${runId}-${ri}`} className="flex items-center justify-between py-1.5 px-3 rounded-lg border bg-card border-border">
                                            <div className="flex items-center gap-2 text-xs">
                                              <span className="text-muted-foreground font-mono">Run {ri + 1}</span>
                                              <span className="text-muted-foreground">·</span>
                                              <span className="text-muted-foreground">{formatDate(run.timestamp)}</span>
                                              {summary && <><span className="text-muted-foreground">·</span><span>{summary}</span></>}
                                              {isV
                                                ? <span className="px-1.5 py-0.5 rounded bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">Validated</span>
                                                : <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">Pending</span>
                                              }
                                            </div>
                                            <Button variant="ghost" size="sm" className="h-6 text-xs gap-1" onClick={() => viewAgent(agent.agentId, runId, pipRun.pipelineRunId)}>
                                              <Eye className="w-3 h-3" />View
                                            </Button>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {/* Pagination */}
              {filtered.length > ITEMS_PER_PAGE && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-border">
                  <p className="text-xs text-muted-foreground">
                    Showing {(safePage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(safePage * ITEMS_PER_PAGE, filtered.length)} of {filtered.length} run{filtered.length !== 1 ? "s" : ""}
                  </p>
                  <div className="flex items-center gap-1">
                    <button
                      disabled={safePage <= 1}
                      onClick={() => setHistoryPage(safePage - 1)}
                      className={cn(
                        "p-1.5 rounded-lg border border-border transition-colors",
                        safePage <= 1 ? "opacity-40 cursor-not-allowed" : "hover:bg-muted",
                      )}
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    {Array.from({ length: totalPages }, (_, i) => i + 1).map((pg) => (
                      <button
                        key={pg}
                        onClick={() => setHistoryPage(pg)}
                        className={cn(
                          "w-8 h-8 rounded-lg text-xs font-medium transition-colors",
                          pg === safePage
                            ? "bg-primary text-primary-foreground"
                            : "hover:bg-muted text-muted-foreground",
                        )}
                      >
                        {pg}
                      </button>
                    ))}
                    <button
                      disabled={safePage >= totalPages}
                      onClick={() => setHistoryPage(safePage + 1)}
                      className={cn(
                        "p-1.5 rounded-lg border border-border transition-colors",
                        safePage >= totalPages ? "opacity-40 cursor-not-allowed" : "hover:bg-muted",
                      )}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </>
          );
        })()}
      </div>

      {/* ── Agent Execution History ── */}
      {/* <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center gap-3 p-4 border-b border-border">
          <Activity className="w-5 h-5 text-primary" />
          <div>
            <h3 className="font-semibold">Agent Execution History</h3>
            <p className="text-sm text-muted-foreground">All agent runs in this pipeline, sorted by date</p>
          </div>
        </div>
        {(() => {
          const runIdToPipelineRunId: Record<string, string> = {};
          pipelineRuns.forEach(pr => {
            Object.values(pr.agentRuns).forEach(ids => ids.forEach(rid => { runIdToPipelineRunId[rid] = pr.pipelineRunId; }));
          });

          const allRuns: Array<{ agent: PipelineAgent; run: AgentOutput; pipRunId: string | null }> = [];
          pipelineAgents.forEach(agent => {
            getAgentRunHistory(pipelineId, agent.agentId).forEach(run => {
              allRuns.push({ agent, run, pipRunId: run.runId ? (runIdToPipelineRunId[run.runId] ?? null) : null });
            });
          });
          allRuns.sort((a, b) => new Date(b.run.timestamp).getTime() - new Date(a.run.timestamp).getTime());

          if (allRuns.length === 0) {
            return (
              <div className="p-8 text-center">
                <Activity className="w-10 h-10 mx-auto text-muted-foreground/50 mb-3" />
                <p className="text-muted-foreground">No executions yet</p>
                <p className="text-sm text-muted-foreground mt-1">Run agents in this pipeline to see execution history</p>
              </div>
            );
          }

          return (
            <div className="divide-y divide-border max-h-[500px] overflow-y-auto">
              {allRuns.map(({ agent, run, pipRunId }) => {
                const ic = getAgentIcon(agent.agentId);
                const isV = run.validated === true;
                const d = run.data as Record<string, unknown>;
                const dt = new Date(run.timestamp).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
                let summary = "";
                if (agent.agentId === "deepspeci") { const s = d?.user_stories as unknown[]; summary = s ? `${s.length} user stories` : ""; }
                else if (agent.agentId === "casegeni") { const s = d?.test_cases as unknown[]; summary = s ? `${s.length} test cases` : ""; }
                else if (agent.agentId === "auto-playpilot") { const s = d?.filesCreated as unknown[]; summary = s ? `${s.length} files generated` : "Scripts generated"; }
                const isLatest = agentOutputs[agent.agentId]?.runId === run.runId;
                return (
                  <div key={run.runId} className="flex items-center justify-between p-4 hover:bg-muted/30 transition-colors">
                    <div className="flex items-center gap-4">
                      <div className={cn("w-10 h-10 rounded-lg flex items-center justify-center bg-gradient-to-br", ic.gradient)}>
                        <ic.Icon className="w-5 h-5 text-white" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-medium text-sm whitespace-pre-line leading-tight">{agent.name}</p>
                          {pipRunId && <PipelineRunBadge pipelineRunId={displayRunId(pipRunId)} />}
                          {isLatest && <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">Latest</span>}
                          {isV
                            ? <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">Validated</span>
                            : <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">Pending</span>
                          }
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                          <Clock className="w-3 h-3" /><span>{dt}</span>
                          {summary && <><span>•</span><span>{summary}</span></>}
                        </div>
                      </div>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => viewAgent(agent.agentId, run.runId)}>
                      <Eye className="w-4 h-4 mr-2" />View
                    </Button>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div> */}
    </div>
  );
}
