"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  FolderOpen,
  GitBranch,
  Play,
  Edit,
  Trash2,
  Calendar,
  Clock,
  User,
  Settings,
  ChevronRight,
  ChevronDown,
  Plus,
  Activity,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
  Send,
  UserCheck,
  AlertTriangle,
  History,
  Tag,
  RefreshCw,
  Network,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { getAgentIcon } from "@/modules/agent/agent-icons";
import { resolveAgentRoute } from "../utils/agent-routes";
import type { Project, PipelineAgent } from "../types";
import {
  getProjectAsync,
  updateProjectAsync,
  deleteProjectAsync,
  createPipelineRunAsync,
} from "../services/project.service";
import {
  getPipelineData,
  clearPipelineData,
  clearCurrentOutputs,
  createPipelineRun,
  getCurrentPipelineRunId,
  getPipelineRuns,
  getAgentRunHistory,
  getAgentRunById,
  deletePipelineRun,
  hydrateProjectFromBackendAsync,
  formatDisplayRunId,
  type AgentOutput,
  type PipelineRun,
} from "../services/pipeline-data.service";
import { TraceabilityMatrix } from "./TraceabilityMatrix";

interface ProjectDetailProps {
  projectId: string;
}

const STATUS_COLORS = {
  active: {
    bg: "bg-green-50/80 dark:bg-green-950/40",
    ring: "ring-green-200/50 dark:ring-green-700/40",
    text: "text-green-600 dark:text-green-400",
    badge: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  },
  draft: {
    bg: "bg-yellow-50/80 dark:bg-yellow-950/40",
    ring: "ring-yellow-200/50 dark:ring-yellow-700/40",
    text: "text-yellow-600 dark:text-yellow-400",
    badge: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  },
  archived: {
    bg: "bg-gray-50/80 dark:bg-gray-800/40",
    ring: "ring-gray-200/50 dark:ring-gray-700/40",
    text: "text-gray-500 dark:text-gray-400",
    badge: "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400",
  },
};

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatRelativeTime(dateStr: string) {
  const date = new Date(dateStr);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((startOfToday.getTime() - startOfDate.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays} days ago`;
  return formatDate(dateStr);
}

function PipelineRunBadge({ pipelineRunId, className }: { pipelineRunId: string; className?: string }) {
  return (
    <span className={cn(
      "inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono font-medium",
      "bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400",
      className
    )}>
      <Tag className="w-3 h-3" />
      {pipelineRunId}
    </span>
  );
}

export function ProjectDetail({ projectId }: ProjectDetailProps) {
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [agentOutputs, setAgentOutputs] = useState<Record<string, AgentOutput>>({});
  const [currentPipelineRunId, setCurrentPipelineRunId] = useState<string | null>(null);
  const [pipelineRuns, setPipelineRuns] = useState<PipelineRun[]>([]);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [expandedPipelineRuns, setExpandedPipelineRuns] = useState<Set<string>>(new Set());
  const [pipelineHistoryPage, setPipelineHistoryPage] = useState(1);
  const [activeTab, setActiveTab] = useState<"pipelines" | "traceability">("pipelines");

  // Helper to resolve a human-readable display ID for a pipeline run
  const displayRunId = (runId: string | null | undefined): string => {
    if (!runId) return "";
    const run = pipelineRuns.find(r => r.pipelineRunId === runId);
    const code = run?.runCode ?? runId;
    return project?.name ? formatDisplayRunId(project.name, code) : code;
  };

  // ── helpers ────────────────────────────────────────────────────────────────

  const markProjectActive = async () => {
    if (!project || project.status === "active") return;
    try {
      await updateProjectAsync(projectId, { status: "active" });
      setProject((prev) => (prev ? { ...prev, status: "active" } : prev));
    } catch {
      // Silent — non-critical UX
    }
  };

  const loadData = async () => {
    try {
      const found = await getProjectAsync(projectId);
      setProject(found);
    } catch (err) {
      toast.error("Failed to load project", {
        description: err instanceof Error ? err.message : String(err),
      });
    }

    // Pull fresh pipeline runs + agent outputs from the backend so the sync
    // localStorage reads below see real data.
    await hydrateProjectFromBackendAsync(projectId);

    const pipelineData = getPipelineData(projectId);
    if (pipelineData) {
      setAgentOutputs(pipelineData.outputs);
    } else {
      setAgentOutputs({});
    }

    setCurrentPipelineRunId(getCurrentPipelineRunId(projectId));
    setPipelineRuns(getPipelineRuns(projectId));
    setLoading(false);
  };

  /** Navigate into an agent in "start/rerun" mode — creates pipeline run if needed. */
  const startAgent = async (agentId: string, forceNewPipeline = false) => {
    let pipRunId = currentPipelineRunId;

    if (forceNewPipeline || !pipRunId) {
      try {
        const beRun = await createPipelineRunAsync(projectId, {});
        pipRunId = beRun.id;
      } catch (err) {
        toast.error("Failed to start pipeline run", {
          description: err instanceof Error ? err.message : String(err),
        });
        return;
      }
      // Mirror locally with the backend UUID so legacy reads stay aligned.
      createPipelineRun(projectId, undefined, pipRunId);
      setCurrentPipelineRunId(pipRunId);
      setPipelineRuns(getPipelineRuns(projectId));
    }

    void markProjectActive();
    sessionStorage.setItem("pipelineContext", JSON.stringify({
      projectId,
      projectName: project?.name,
      humanInLoop: project?.humanInLoop,
      pipelineRunId: pipRunId,
      pipelineAgentIds: pipelineAgents?.map(a => a.agentId) ?? [],
    }));
    router.push(resolveAgentRoute(agentId));
  };

  /** View existing results for an agent (optionally a specific run). */
  const viewAgent = (agentId: string, selectedRunId?: string, historicalPipelineRunId?: string) => {
    // When viewing a historical run use its pipeline run ID so getRunHistory
    // in the agent workspace scopes to that run's agentRuns, not the current one.
    const effectivePipelineRunId = historicalPipelineRunId ?? currentPipelineRunId ?? undefined;
    sessionStorage.setItem("pipelineContext", JSON.stringify({
      projectId,
      projectName: project?.name,
      viewResults: true,
      humanInLoop: project?.humanInLoop,
      pipelineRunId: effectivePipelineRunId,
      selectedRunId,
      pipelineAgentIds: pipelineAgents?.map(a => a.agentId) ?? [],
    }));
    router.push(resolveAgentRoute(agentId));
  };

  // ── lifecycle ──────────────────────────────────────────────────────────────

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    const onFocus = () => void loadData();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible") void loadData();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const handleDeleteProject = async () => {
    setIsDeleting(true);
    try {
      await deleteProjectAsync(projectId);
      toast.success("Project deleted", {
        description: `"${project?.name}" has been permanently removed.`,
      });
      router.push("/projects");
    } catch (err) {
      toast.error("Failed to delete project", {
        description: err instanceof Error ? err.message : String(err),
      });
      setIsDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="space-y-6">
        <Button variant="ghost" onClick={() => router.push("/projects")}>
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back to Projects
        </Button>
        <div className="rounded-xl border border-border bg-card p-12 text-center">
          <FolderOpen className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-lg font-medium">Project not found</p>
          <p className="text-sm text-muted-foreground mt-1">
            The project you&apos;re looking for doesn&apos;t exist or has been deleted.
          </p>
        </div>
      </div>
    );
  }

  const colors = STATUS_COLORS[project.status];
  const pipeline = project.pipelines?.[0];
  const pipelineAgents: PipelineAgent[] = pipeline?.agents || [];

  const completedCount = Object.values(agentOutputs).filter(o => o.validated).length;
  const hasAnyExecution = Object.keys(agentOutputs).length > 0;

  const lastExecutionTime = Object.values(agentOutputs).reduce((latest, output) => {
    if (!output.timestamp) return latest;
    const t = new Date(output.timestamp).getTime();
    return t > latest ? t : latest;
  }, 0);

  const togglePipelineRunExpand = (id: string) => {
    setExpandedPipelineRuns(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  // ── render ─────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start gap-4">
        <Button variant="ghost" size="icon" onClick={() => router.push("/projects")}>
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div className="flex-1">
          <div className="flex items-center gap-3 mb-2">
            <div className={cn("p-2.5 rounded-xl ring-1 inline-flex", colors.bg, colors.ring)}>
              <FolderOpen className={cn("w-6 h-6", colors.text)} />
            </div>
            <div>
              <h2 className="text-2xl font-bold">{project.name}</h2>
              <p className="text-sm text-muted-foreground">{project.description}</p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={cn("inline-flex items-center px-3 py-1 rounded-full text-sm font-medium capitalize", colors.badge)}>
            {project.status === "active" ? "Active" : project.status}
          </span>
          <Button variant="outline" size="sm" onClick={() => router.push(`/projects/${projectId}/edit`)}>
            <Edit className="w-4 h-4 mr-2" />
            Edit
          </Button>
          <Button variant="outline" size="sm" className="text-destructive hover:text-destructive hover:bg-destructive/10 transition-colors" onClick={() => setShowDeleteDialog(true)}>
            <Trash2 className="w-4 h-4 mr-2" />
            Delete
          </Button>
        </div>
      </div>

      {/* Delete Dialog */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-destructive" />
              </div>
              <div>
                <DialogTitle>Delete Project</DialogTitle>
                <DialogDescription>This action cannot be undone.</DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <div className="py-4">
            <p className="text-sm text-muted-foreground">
              Are you sure you want to delete <span className="font-medium text-foreground">&quot;{project?.name}&quot;</span>? This will permanently remove:
            </p>
            <ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">
              <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-destructive" />All pipeline configurations</li>
              <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-destructive" />All capability execution history and outputs</li>
              <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-destructive" />Generated test cases and reports (CaseGeni)</li>
              <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-destructive" />Generated test scripts and projects (Auto-PlayPilot)</li>
              <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-destructive" />Refined user stories (DeepSpeci)</li>
            </ul>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setShowDeleteDialog(false)} disabled={isDeleting}>Cancel</Button>
            <Button variant="destructive" onClick={handleDeleteProject} disabled={isDeleting} className="gap-2">
              {isDeleting ? <><Loader2 className="w-4 h-4 animate-spin" />Deleting...</> : <><Trash2 className="w-4 h-4" />Delete Project</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-blue-100 dark:bg-blue-900/30">
              <GitBranch className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <p className="text-2xl font-bold">{project.pipelineCount}</p>
              <p className="text-xs text-muted-foreground">Pipelines</p>
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-purple-100 dark:bg-purple-900/30">
              <Activity className="w-5 h-5 text-purple-600 dark:text-purple-400" />
            </div>
            <div>
              <p className="text-2xl font-bold">{pipelineAgents.length}</p>
              <p className="text-xs text-muted-foreground">Capabilities in Pipeline</p>
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-green-100 dark:bg-green-900/30">
              <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
            </div>
            <div>
              <p className="text-2xl font-bold">{completedCount}</p>
              <p className="text-xs text-muted-foreground">Completed</p>
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-100 dark:bg-amber-900/30">
              <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <p className="text-sm font-medium">
                {lastExecutionTime > 0 ? formatRelativeTime(new Date(lastExecutionTime).toISOString()) : "Never"}
              </p>
              <p className="text-xs text-muted-foreground">Last Execution</p>
            </div>
          </div>
        </div>
      </div>

      {/* ── Tab Navigation ── */}
      <div className="flex items-center gap-2 border-b border-border pb-0">
        <button
          onClick={() => setActiveTab("pipelines")}
          className={cn(
            "flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors",
            activeTab === "pipelines"
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          <GitBranch className="w-4 h-4" />
          Pipelines
        </button>
        <button
          onClick={() => setActiveTab("traceability")}
          className={cn(
            "flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors",
            activeTab === "traceability"
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          <Network className="w-4 h-4" />
          Traceability Matrix
        </button>
      </div>

      {/* ── Tab Content ── */}
      {activeTab === "traceability" ? (
        <TraceabilityMatrix
          projectId={projectId}
          projectName={project?.name || ""}
        />
      ) : (
      <>
      {/* ── Main Pipeline Panel ── */}
      <div className="rounded-xl border border-border bg-card">
        {/* Pipeline header */}
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-3">
            <GitBranch className="w-5 h-5 text-primary" />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold">{pipeline?.name || "Main Pipeline"}</h3>
                {currentPipelineRunId && (
                  <PipelineRunBadge pipelineRunId={displayRunId(currentPipelineRunId)} />
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                {pipelineAgents.length} agents configured
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Human in Loop toggle — only meaningful with 2+ agents (handoff between them) */}
            {pipelineAgents.length > 1 && (
              <>
                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      const next = !project.humanInLoop;
                      setProject({ ...project, humanInLoop: next });
                      try {
                        await updateProjectAsync(projectId, { humanInLoop: next });
                      } catch (err) {
                        // Revert on failure
                        setProject({ ...project, humanInLoop: !next });
                        toast.error("Failed to update", {
                          description: err instanceof Error ? err.message : String(err),
                        });
                      }
                    }}
                    className={cn(
                      "relative inline-flex h-6 w-11 items-center rounded-full transition-colors",
                      project.humanInLoop ? "bg-primary" : "bg-muted"
                    )}
                  >
                    <span className={cn(
                      "inline-block h-4 w-4 transform rounded-full bg-white transition-transform",
                      project.humanInLoop ? "translate-x-6" : "translate-x-1"
                    )} />
                  </button>
                  <div className="flex items-center gap-1.5 text-sm">
                    <UserCheck className={cn("w-4 h-4", project.humanInLoop ? "text-primary" : "text-muted-foreground")} />
                    <span className={cn(project.humanInLoop ? "text-primary font-medium" : "text-muted-foreground")}>
                      Human in Loop
                    </span>
                  </div>
                </div>

                <div className="h-6 w-px bg-border" />
              </>
            )}

            <Button variant="outline" size="sm" onClick={() => router.push(`/projects/${projectId}/pipeline`)}>
              <Settings className="w-4 h-4 mr-2" />
              Edit Pipeline
            </Button>

            {pipelineAgents.length > 0 && (
              <Button
                size="sm"
                variant={hasAnyExecution ? "outline" : "default"}
                onClick={() => {
                  const firstAgent = pipelineAgents[0];
                  if (hasAnyExecution) {
                    // Move current pipeline to history and start a fresh one
                    clearCurrentOutputs(projectId);
                    setAgentOutputs({});
                    startAgent(firstAgent.agentId, true);
                  } else {
                    // Just navigate to the first agent; pipeline run created lazily if needed
                    startAgent(firstAgent.agentId);
                  }
                }}
                className="gap-2"
              >
                {hasAnyExecution ? (
                  <>
                    <RefreshCw className="w-4 h-4" />
                    Finish &amp; Start New Pipeline
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" />
                    Run Pipeline
                  </>
                )}
              </Button>
            )}
          </div>
        </div>

        {/* Pipeline agents flow */}
        {pipelineAgents.length === 0 ? (
          <div className="p-8 text-center">
            <GitBranch className="w-10 h-10 mx-auto text-muted-foreground/50 mb-3" />
            <p className="text-muted-foreground mb-4">No capabilities in this pipeline yet</p>
            <Button variant="outline" onClick={() => router.push(`/projects/${projectId}/pipeline`)}>
              <Plus className="w-4 h-4 mr-2" />
              Add Capabilities
            </Button>
          </div>
        ) : (
          <div className="p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              {pipelineAgents.map((agent, index) => {
                const iconConfig = getAgentIcon(agent.agentId);
                const IconComponent = iconConfig.Icon;
                const agentOutput = agentOutputs[agent.agentId];
                const hasResults = !!agentOutput;
                const isValidated = agentOutput?.validated === true;

                const previousAgent = index > 0 ? pipelineAgents[index - 1] : null;
                const previousHasValidatedOutput = previousAgent
                  ? agentOutputs[previousAgent.agentId]?.validated === true
                  : true;
                const canContinue = previousHasValidatedOutput && !hasResults;

                return (
                  <div key={agent.id} className="flex items-center gap-3">
                    <div className={cn(
                      "group relative flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all min-w-[140px]",
                      isValidated
                        ? "border-green-500/50 bg-green-50/50 dark:bg-green-950/20"
                        : hasResults
                        ? "border-amber-500/50 bg-amber-50/50 dark:bg-amber-950/20"
                        : canContinue
                        ? "border-primary/50 bg-primary/5"
                        : "border-border bg-card"
                    )}>
                      <div className="relative">
                        <div className={cn("w-12 h-12 rounded-xl flex items-center justify-center bg-gradient-to-br", iconConfig.gradient)}>
                          <IconComponent className="w-6 h-6 text-white" />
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

                      <span className="font-medium text-sm text-center">{agent.name}</span>

                      <span className={cn(
                        "text-xs px-2 py-0.5 rounded-full",
                        isValidated
                          ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                          : hasResults
                          ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                          : canContinue
                          ? "bg-primary/10 text-primary"
                          : "bg-muted text-muted-foreground"
                      )}>
                        {isValidated ? "✓ Completed" : hasResults ? "Pending Review" : canContinue ? "Ready" : "Waiting"}
                      </span>

                      <div className="flex items-center gap-1 mt-1">
                        {hasResults && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs gap-1"
                            onClick={() => viewAgent(agent.agentId)}
                          >
                            <Eye className="w-3 h-3" />
                            View
                          </Button>
                        )}
                        {(canContinue || (hasResults && !isValidated)) && (
                          <Button
                            variant={canContinue && !hasResults ? "default" : "outline"}
                            size="sm"
                            className="h-7 text-xs gap-1"
                            onClick={() => startAgent(agent.agentId)}
                          >
                            <Play className="w-3 h-3" />
                            {hasResults ? "Re-run" : "Start"}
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

            {/* Pipeline progress summary */}
            {Object.keys(agentOutputs).length > 0 && (
              <div className="mt-4 p-3 rounded-lg bg-muted/50 flex items-center justify-between">
                <div className="flex items-center gap-4 text-sm">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-green-500" />
                    <span>{Object.values(agentOutputs).filter(o => o.validated).length} completed</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-500" />
                    <span>{Object.values(agentOutputs).filter(o => !o.validated).length} pending review</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-muted-foreground" />
                    <span>{pipelineAgents.length - Object.keys(agentOutputs).length} remaining</span>
                  </div>
                </div>
                {(() => {
                  const nextIndex = pipelineAgents.findIndex(a => !agentOutputs[a.agentId] || !agentOutputs[a.agentId].validated);
                  const nextAgent = nextIndex >= 0 ? pipelineAgents[nextIndex] : null;
                  if (!nextAgent) return null;
                  return (
                    <Button size="sm" className="gap-2" onClick={() => startAgent(nextAgent.agentId)}>
                      <Send className="w-4 h-4" />
                      Continue to {nextAgent.name}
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
        <div className="flex items-center gap-3 p-4 border-b border-border">
          <History className="w-5 h-5 text-primary" />
          <div>
            <h3 className="font-semibold">Pipeline Execution History</h3>
            <p className="text-sm text-muted-foreground">All pipeline runs and their capability executions</p>
          </div>
        </div>

        {pipelineRuns.length === 0 ? (
          <div className="p-8 text-center">
            <History className="w-10 h-10 mx-auto text-muted-foreground/50 mb-3" />
            <p className="text-muted-foreground">No pipeline runs yet</p>
            <p className="text-sm text-muted-foreground mt-1">Click &quot;Run Pipeline&quot; or &quot;Start&quot; on any capability to begin</p>
          </div>
        ) : (() => {
          const HISTORY_PAGE_SIZE = 5;
          const totalHistoryPages = Math.ceil(pipelineRuns.length / HISTORY_PAGE_SIZE);
          const safeHistoryPage = Math.min(pipelineHistoryPage, totalHistoryPages);
          const paginatedRuns = pipelineRuns.slice((safeHistoryPage - 1) * HISTORY_PAGE_SIZE, safeHistoryPage * HISTORY_PAGE_SIZE);
          return (
          <>
          <div className="divide-y divide-border">
            {paginatedRuns.map((pipRun) => {
              const isExpanded = expandedPipelineRuns.has(pipRun.pipelineRunId);
              const totalAgentRuns = Object.values(pipRun.agentRuns).reduce((sum, ids) => sum + ids.length, 0);
              const agentCount = Object.keys(pipRun.agentRuns).length;
              const isCurrentRun = pipRun.pipelineRunId === currentPipelineRunId;

              // Compute status from the latest run per agent — a new unvalidated re-run
              // must reset the badge to "Partial", not keep it green from a prior validated run.
              let actualStatus: "in_progress" | "completed" | "partial" = "in_progress";
              if (pipRun.agentSnapshot && pipRun.agentSnapshot.length > 0) {
                const snapshotAgentIds = pipRun.agentSnapshot.map((a: { agentId: string }) => a.agentId);
                const allAgentsRan = snapshotAgentIds.every((agentId: string) =>
                  pipRun.agentRuns[agentId] && pipRun.agentRuns[agentId].length > 0
                );
                const allLatestValidated = snapshotAgentIds.every((agentId: string) => {
                  const runIds = pipRun.agentRuns[agentId] ?? [];
                  if (runIds.length === 0) return false;
                  const latestRun = getAgentRunById(projectId, agentId, runIds[runIds.length - 1]);
                  return latestRun?.validated === true;
                });
                if (allLatestValidated) {
                  actualStatus = "completed";
                } else if (allAgentsRan || agentCount > 0) {
                  actualStatus = "partial";
                }
              } else {
                // Fallback: use stored status only when no snapshot available
                if (pipRun.status === "completed") actualStatus = "completed";
              }

              const handleDeletePipelineRun = (e: React.MouseEvent) => {
                e.stopPropagation();
                if (confirm(`Delete pipeline run ${displayRunId(pipRun.pipelineRunId)} and all its associated capability runs?`)) {
                  const deleted = deletePipelineRun(projectId, pipRun.pipelineRunId);
                  if (deleted) {
                    setPipelineRuns(getPipelineRuns(projectId));
                    setCurrentPipelineRunId(getCurrentPipelineRunId(projectId));
                    const pipelineData = getPipelineData(projectId);
                    if (pipelineData) {
                      setAgentOutputs(pipelineData.outputs);
                    }
                    toast.success("Pipeline run deleted", { description: `Run ${displayRunId(pipRun.pipelineRunId)} removed.` });
                  }
                }
              };

              return (
                <div key={pipRun.pipelineRunId} className="group">
                  {/* Pipeline run row */}
                  <div className="flex items-center">
                    <button
                      onClick={() => togglePipelineRunExpand(pipRun.pipelineRunId)}
                      className="flex-1 flex items-center justify-between p-4 hover:bg-muted/30 transition-colors text-left"
                    >
                      <div className="flex items-center gap-3">
                        <PipelineRunBadge pipelineRunId={displayRunId(pipRun.pipelineRunId)} />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className={cn(
                              "text-xs px-2 py-0.5 rounded-full font-medium",
                              actualStatus === "completed"
                                ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                                : actualStatus === "partial"
                                  ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                                  : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
                            )}>
                              {actualStatus === "completed" ? "Completed" : actualStatus === "partial" ? "Partial" : "In Progress"}
                            </span>
                            {isCurrentRun && (
                              <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
                                Current
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1">
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatRelativeTime(pipRun.startedAt)}
                            </span>
                            <span>·</span>
                            <span>{agentCount} {agentCount === 1 ? "capability" : "capabilities"} · {totalAgentRuns} {totalAgentRuns === 1 ? "run" : "runs"}</span>
                          </div>
                        </div>
                      </div>
                      <ChevronDown className={cn("w-4 h-4 text-muted-foreground transition-transform", isExpanded && "rotate-180")} />
                    </button>
                    <button
                      onClick={handleDeletePipelineRun}
                      className="p-2 mr-2 rounded-md opacity-0 group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive transition-all"
                      title={`Delete ${displayRunId(pipRun.pipelineRunId)}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Expanded: per-agent runs */}
                  {isExpanded && (
                    <div className="border-t border-border bg-muted/20">
                      {Object.keys(pipRun.agentRuns).length === 0 ? (
                        <p className="px-8 py-4 text-sm text-muted-foreground">No capability runs recorded for this pipeline.</p>
                      ) : (
                        <div className="divide-y divide-border/60">
                          {pipelineAgents
                            .filter(a => pipRun.agentRuns[a.agentId]?.length > 0)
                            .map(agent => {
                              const runIds = pipRun.agentRuns[agent.agentId] || [];
                              const iconConfig = getAgentIcon(agent.agentId);
                              const IconComponent = iconConfig.Icon;

                              return (
                                <div key={agent.agentId} className="px-8 py-3">
                                  <div className="flex items-center gap-3 mb-2">
                                    <div className={cn("w-7 h-7 rounded-lg flex items-center justify-center bg-gradient-to-br shrink-0", iconConfig.gradient)}>
                                      <IconComponent className="w-3.5 h-3.5 text-white" />
                                    </div>
                                    <span className="text-sm font-medium">{agent.name}</span>
                                    <span className="text-xs text-muted-foreground">
                                      {runIds.length} {runIds.length === 1 ? "run" : "runs"}
                                    </span>
                                  </div>

                                  <div className="space-y-1.5 ml-10">
                                    {runIds.map((runId, ri) => {
                                      const run = getAgentRunById(projectId, agent.agentId, runId);
                                      if (!run) return null;
                                      const isValidated = run.validated === true;
                                      const outputData = run.data as Record<string, unknown>;
                                      let summary = "";
                                      if (agent.agentId === "deepspeci") {
                                        const stories = outputData?.user_stories as unknown[];
                                        summary = stories ? `${stories.length} user stories` : "";
                                      } else if (agent.agentId === "casegeni") {
                                        const tc = outputData?.test_cases as unknown[];
                                        summary = tc ? `${tc.length} test cases` : "";
                                      } else if (agent.agentId === "auto-playpilot") {
                                        const files = outputData?.filesCreated as unknown[];
                                        summary = files ? `${files.length} files` : "Scripts generated";
                                      }

                                      return (
                                        <div key={runId} className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-card border border-border/50">
                                          <div className="flex items-center gap-2 text-xs">
                                            <span className="text-muted-foreground font-mono">Run {ri + 1}</span>
                                            <span className="text-muted-foreground">·</span>
                                            <span className="text-muted-foreground">{formatDate(run.timestamp)}</span>
                                            {summary && <><span className="text-muted-foreground">·</span><span>{summary}</span></>}
                                            {isValidated
                                              ? <span className="px-1.5 py-0.5 rounded bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">Validated</span>
                                              : <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">Pending</span>
                                            }
                                          </div>
                                          <Button
                                            variant="ghost"
                                            size="sm"
                                            className="h-6 text-xs gap-1"
                                            onClick={() => viewAgent(agent.agentId, runId, pipRun.pipelineRunId)}
                                          >
                                            <Eye className="w-3 h-3" />
                                            View
                                          </Button>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })}
                          {/* Agents not in this pipeline but with runs */}
                          {Object.keys(pipRun.agentRuns)
                            .filter(agentId => !pipelineAgents.find(a => a.agentId === agentId))
                            .map(agentId => {
                              const runIds = pipRun.agentRuns[agentId];
                              const iconConfig = getAgentIcon(agentId);
                              const IconComponent = iconConfig.Icon;
                              return (
                                <div key={agentId} className="px-8 py-3">
                                  <div className="flex items-center gap-3 mb-2">
                                    <div className={cn("w-7 h-7 rounded-lg flex items-center justify-center bg-gradient-to-br shrink-0", iconConfig.gradient)}>
                                      <IconComponent className="w-3.5 h-3.5 text-white" />
                                    </div>
                                    <span className="text-sm font-medium capitalize">{agentId}</span>
                                    <span className="text-xs text-muted-foreground">{runIds.length} runs</span>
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
          {totalHistoryPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-border">
              <span className="text-xs text-muted-foreground">Showing {(safeHistoryPage - 1) * HISTORY_PAGE_SIZE + 1}–{Math.min(safeHistoryPage * HISTORY_PAGE_SIZE, pipelineRuns.length)} of {pipelineRuns.length} runs</span>
              <div className="flex items-center gap-1">
                <button
                  disabled={safeHistoryPage <= 1}
                  onClick={() => setPipelineHistoryPage(p => Math.max(1, p - 1))}
                  className="px-2.5 py-1 text-xs rounded-md border border-border disabled:opacity-40 hover:bg-muted transition-colors"
                >
                  Previous
                </button>
                <span className="px-2 text-xs text-muted-foreground">Page {safeHistoryPage} of {totalHistoryPages}</span>
                <button
                  disabled={safeHistoryPage >= totalHistoryPages}
                  onClick={() => setPipelineHistoryPage(p => Math.min(totalHistoryPages, p + 1))}
                  className="px-2.5 py-1 text-xs rounded-md border border-border disabled:opacity-40 hover:bg-muted transition-colors"
                >
                  Next
                </button>
              </div>
            </div>
          )}
          </>
          );
        })()}
      </div>

      {/* ── Agent Execution History ── */}
      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between p-4 border-b border-border">
          <div className="flex items-center gap-3">
            <Activity className="w-5 h-5 text-primary" />
            <div>
              <h3 className="font-semibold">Capability Execution History</h3>
              <p className="text-sm text-muted-foreground">All capability runs across all pipelines, sorted by date</p>
            </div>
          </div>
        </div>

        {(() => {
          // Collect all runs from all agents with their pipeline run ID
          const allRuns: Array<{ agent: PipelineAgent; run: AgentOutput; pipRunId: string | null }> = [];

          // Build a reverse map: runId → pipelineRunId
          const runIdToPipelineRunId: Record<string, string> = {};
          pipelineRuns.forEach(pr => {
            Object.values(pr.agentRuns).forEach(runIds => {
              runIds.forEach(rid => { runIdToPipelineRunId[rid] = pr.pipelineRunId; });
            });
          });

          pipelineAgents.forEach((agent) => {
            const history = getAgentRunHistory(projectId, agent.agentId);
            history.forEach((run) => {
              allRuns.push({
                agent,
                run,
                pipRunId: run.runId ? (runIdToPipelineRunId[run.runId] ?? null) : null,
              });
            });
          });

          allRuns.sort((a, b) => new Date(b.run.timestamp).getTime() - new Date(a.run.timestamp).getTime());

          if (allRuns.length === 0) {
            return (
              <div className="p-8 text-center">
                <Activity className="w-10 h-10 mx-auto text-muted-foreground/50 mb-3" />
                <p className="text-muted-foreground">No executions yet</p>
                <p className="text-sm text-muted-foreground mt-1">Run capabilities in your pipeline to see execution history</p>
              </div>
            );
          }

          return (
            <div className="divide-y divide-border max-h-[500px] overflow-y-auto">
              {allRuns.map(({ agent, run, pipRunId }) => {
                const iconConfig = getAgentIcon(agent.agentId);
                const IconComponent = iconConfig.Icon;
                const isValidated = run.validated === true;
                const outputData = run.data as Record<string, unknown>;

                const formattedDateTime = new Date(run.timestamp).toLocaleString("en-US", {
                  month: "short", day: "numeric", year: "numeric",
                  hour: "numeric", minute: "2-digit", hour12: true,
                });

                let summaryInfo = "";
                if (agent.agentId === "deepspeci") {
                  const stories = outputData?.user_stories as unknown[];
                  summaryInfo = stories ? `${stories.length} user stories` : "";
                } else if (agent.agentId === "casegeni") {
                  const tc = outputData?.test_cases as unknown[];
                  summaryInfo = tc ? `${tc.length} test cases` : "";
                } else if (agent.agentId === "auto-playpilot") {
                  const files = outputData?.filesCreated as unknown[];
                  summaryInfo = files ? `${files.length} files generated` : "Scripts generated";
                }

                const isLatest = agentOutputs[agent.agentId]?.runId === run.runId;

                return (
                  <div key={run.runId} className="flex items-center justify-between p-4 hover:bg-muted/30 transition-colors">
                    <div className="flex items-center gap-4">
                      <div className={cn("w-10 h-10 rounded-lg flex items-center justify-center bg-gradient-to-br", iconConfig.gradient)}>
                        <IconComponent className="w-5 h-5 text-white" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-medium text-sm">{agent.name}</p>
                          {pipRunId && <PipelineRunBadge pipelineRunId={displayRunId(pipRunId)} />}
                          {isLatest && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">Latest</span>
                          )}
                          {isValidated
                            ? <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">Validated</span>
                            : <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">Pending</span>
                          }
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                          <Clock className="w-3 h-3" />
                          <span>{formattedDateTime}</span>
                          {summaryInfo && <><span className="text-muted-foreground/50">•</span><span>{summaryInfo}</span></>}
                        </div>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => viewAgent(agent.agentId, run.runId)}
                    >
                      <Eye className="w-4 h-4 mr-2" />
                      View
                    </Button>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>

      {/* Project Info */}
      <div className="rounded-xl border border-border bg-card p-4">
        <h3 className="font-semibold mb-4">Project Information</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
          <div>
            <p className="text-muted-foreground mb-1">Created</p>
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-muted-foreground" />
              <span>{formatDate(project.createdAt)}</span>
            </div>
          </div>
          <div>
            <p className="text-muted-foreground mb-1">Last Updated</p>
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-muted-foreground" />
              <span>{formatDate(project.updatedAt)}</span>
            </div>
          </div>
          <div>
            <p className="text-muted-foreground mb-1">Owner</p>
            <div className="flex items-center gap-2">
              <User className="w-4 h-4 text-muted-foreground" />
              <span>{project.owner || "You"}</span>
            </div>
          </div>
          <div>
            <p className="text-muted-foreground mb-1">Project ID</p>
            <code className="text-xs bg-muted px-2 py-1 rounded">{project.id}</code>
          </div>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
