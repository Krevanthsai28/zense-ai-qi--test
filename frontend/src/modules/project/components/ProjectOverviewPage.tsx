"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, FolderOpen, GitBranch, Plus, Edit, Trash2, Activity,
  Clock, CheckCircle2, Play, AlertCircle, Loader2, AlertTriangle,
  User, Calendar, MoreHorizontal, Settings, Network, LayoutGrid,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { Project, Pipeline, ProjectActivity } from "../types";
import { toast } from "sonner";
import {
  getProjectAsync,
  updateProjectAsync,
  deleteProjectAsync,
  deletePipelineAsync,
} from "../services/project.service";
import {
  getProjectActivities,
  getProjectActivitiesAsync,
} from "../services/activity.service";
import {
  getPipelineData,
  hydrateProjectFromBackendAsync,
} from "../services/pipeline-data.service";
import { getAgentIcon } from "@/modules/agent/agent-icons";
import { TraceabilityMatrix } from "./TraceabilityMatrix";
import { PipelineTemplatePicker } from "./PipelineTemplatePicker";
import { instantiatePipelineFromTemplate } from "../templates/instantiate";
import type { PipelineTemplate } from "../templates/catalog";
import type { SectorId } from "@/modules/sector/types";

const STATUS_COLORS = {
  active:   { bg: "bg-green-50/80 dark:bg-green-950/40",  ring: "ring-green-200/50 dark:ring-green-700/40",  text: "text-green-600 dark:text-green-400",  badge: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" },
  draft:    { bg: "bg-yellow-50/80 dark:bg-yellow-950/40", ring: "ring-yellow-200/50 dark:ring-yellow-700/40", text: "text-yellow-600 dark:text-yellow-400", badge: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400" },
  archived: { bg: "bg-gray-50/80 dark:bg-gray-800/40",    ring: "ring-gray-200/50 dark:ring-gray-700/40",    text: "text-gray-500 dark:text-gray-400",    badge: "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400" },
};

const PIPELINE_STATUS_BADGE = {
  active:   "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  draft:    "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  archived: "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400",
};

const ACTIVITY_ICONS: Record<ProjectActivity["type"], { icon: React.ElementType; color: string }> = {
  project_created:        { icon: FolderOpen,    color: "text-blue-500" },
  project_updated:        { icon: Edit,          color: "text-blue-400" },
  pipeline_created:       { icon: GitBranch,     color: "text-violet-500" },
  pipeline_updated:       { icon: Settings,      color: "text-violet-400" },
  pipeline_run_started:   { icon: Play,          color: "text-primary" },
  pipeline_run_completed: { icon: CheckCircle2,  color: "text-green-500" },
  agent_executed:         { icon: Activity,      color: "text-amber-500" },
  agent_validated:        { icon: CheckCircle2,  color: "text-green-400" },
};

function relative(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1)   return "Just now";
  if (m < 60)  return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24)  return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7)   return `${d}d ago`;
  return new Date(dateStr).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

interface PipelineCardProps {
  pipeline: Pipeline;
  projectId: string;
  onDelete: (id: string) => void;
}

function PipelineCard({ pipeline, projectId, onDelete }: PipelineCardProps) {
  const router = useRouter();
  const pipelineData = getPipelineData(pipeline.id);
  const runCount = pipelineData?.pipelineRuns?.length ?? 0;
  const lastRun = pipelineData?.pipelineRuns?.[0]?.startedAt;
  const completedAgents = Object.values(pipelineData?.outputs ?? {}).filter(o => o.validated).length;
  const totalAgents = pipeline.agents.length;
  const pip_status = pipeline.status ?? "draft";

  return (
    <div
      className="group relative rounded-xl border border-border bg-card p-5 hover:shadow-md hover:border-primary/30 dark:hover:border-primary/40 transition-all duration-200 cursor-pointer"
      onClick={() => router.push(`/projects/${projectId}/pipelines/${pipeline.id}`)}
    >
      {/* Header */}
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-primary/10">
            <GitBranch className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h3 className="font-semibold text-sm group-hover:text-primary transition-colors">
              {pipeline.name}
            </h3>
            {pipeline.description && (
              <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{pipeline.description}</p>
            )}
          </div>
        </div>
        <span className={cn("text-xs px-2 py-0.5 rounded-full font-medium capitalize", PIPELINE_STATUS_BADGE[pip_status])}>
          {pip_status === "active" ? "Active" : pip_status}
        </span>
      </div>

      {/* Agent icons row */}
      {totalAgents > 0 && (
        <div className="flex items-center gap-1 mb-3">
          {pipeline.agents.slice(0, 5).map((a) => {
            const ic = getAgentIcon(a.agentId);
            return (
              <div key={a.id} title={a.name} className={cn("w-6 h-6 rounded-md flex items-center justify-center bg-gradient-to-br shrink-0", ic.gradient)}>
                <ic.Icon className="w-3.5 h-3.5 text-white" />
              </div>
            );
          })}
          {totalAgents > 5 && (
            <span className="text-xs text-muted-foreground ml-1">+{totalAgents - 5}</span>
          )}
        </div>
      )}

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-2 text-center border-t border-border pt-3 mt-1">
        <div>
          <p className="text-sm font-semibold">{totalAgents}</p>
          <p className="text-[10px] text-muted-foreground">Capabilities</p>
        </div>
        <div>
          <p className="text-sm font-semibold">{runCount}</p>
          <p className="text-[10px] text-muted-foreground">Runs</p>
        </div>
        <div>
          <p className="text-sm font-semibold">{completedAgents}</p>
          <p className="text-[10px] text-muted-foreground">Done</p>
        </div>
      </div>

      {/* Footer with last run and actions */}
      <div className="flex items-center justify-between pt-3 mt-2 border-t border-border">
        <div className="text-xs text-muted-foreground">
          {lastRun ? (
            <div className="flex items-center gap-1">
              <Clock className="w-3 h-3" />
              <span>Last run {relative(lastRun)}</span>
            </div>
          ) : (
            <span>No runs yet</span>
          )}
        </div>
        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0 hover:bg-primary/10 hover:text-primary transition-colors"
            title="Edit"
            onClick={(e) => {
              e.stopPropagation();
              router.push(`/projects/${projectId}/pipelines/${pipeline.id}/edit`);
            }}
          >
            <Edit className="w-3.5 h-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0 hover:text-destructive hover:bg-destructive/10 transition-colors"
            title="Delete"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(pipeline.id);
            }}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ProjectOverviewPage({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [activities, setActivities] = useState<ProjectActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDeleteProjectDialog, setShowDeleteProjectDialog] = useState(false);
  const [pipelineToDelete, setPipelineToDelete] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [activeTab, setActiveTab] = useState<"pipelines" | "traceability">("pipelines");
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const [applyingTemplate, setApplyingTemplate] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const p = await getProjectAsync(projectId);
      setProject(p);
    } catch (err) {
      toast.error("Failed to load project", {
        description: err instanceof Error ? err.message : String(err),
      });
    }

    // Refresh pipeline runs/outputs cache + activities from backend.
    await hydrateProjectFromBackendAsync(projectId);
    const fresh = await getProjectActivitiesAsync(projectId);
    setActivities(fresh.length > 0 ? fresh : getProjectActivities(projectId));
    setLoading(false);
  }, [projectId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const onFocus = () => void loadData();
    const onVis = () => {
      if (document.visibilityState === "visible") void loadData();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [loadData]);

  const handleDeleteProject = async () => {
    setIsDeleting(true);
    try {
      await deleteProjectAsync(projectId);
      router.push("/projects");
    } catch (err) {
      toast.error("Failed to delete project", {
        description: err instanceof Error ? err.message : String(err),
      });
      setIsDeleting(false);
    }
  };

  const handleDeletePipeline = async (pipelineId: string) => {
    try {
      await deletePipelineAsync(pipelineId);
      await loadData();
      setPipelineToDelete(null);
    } catch (err) {
      toast.error("Failed to delete pipeline", {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleApplyTemplate = async (template: PipelineTemplate) => {
    if (applyingTemplate) return;
    setApplyingTemplate(true);
    try {
      const { pipelineId } = await instantiatePipelineFromTemplate(projectId, template, {
        seedSampleRequirements: true,
      });
      toast.success(`Pipeline created from "${template.name}"`);
      setShowTemplatePicker(false);
      router.push(`/projects/${projectId}/pipelines/${pipelineId}`);
    } catch (err) {
      toast.error("Failed to create pipeline from template", {
        description: err instanceof Error ? err.message : String(err),
      });
      setApplyingTemplate(false);
    }
  };

  const markProjectLive = async () => {
    if (!project || project.status === "active") return;
    try {
      const updated = await updateProjectAsync(project.id, { status: "active" });
      setProject((prev) => (prev ? { ...prev, ...updated } : updated));
    } catch (err) {
      toast.error("Failed to update project", {
        description: err instanceof Error ? err.message : String(err),
      });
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
      <div className="space-y-4">
        <Button variant="ghost" onClick={() => router.push("/projects")}>
          <ArrowLeft className="w-4 h-4 mr-2" />Back to Projects
        </Button>
        <div className="rounded-xl border border-border bg-card p-12 text-center">
          <FolderOpen className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-lg font-medium">Project not found</p>
        </div>
      </div>
    );
  }

  const colors = STATUS_COLORS[project.status];
  const pipelines = project.pipelines ?? [];

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex items-start gap-4">
        <Button variant="ghost" size="icon" onClick={() => router.push("/projects")}>
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div className="flex-1">
          <div className="flex items-center gap-3 mb-1.5">
            <div className={cn("p-2.5 rounded-xl ring-1 inline-flex", colors.bg, colors.ring)}>
              <FolderOpen className={cn("w-6 h-6", colors.text)} />
            </div>
            <div>
              <h2 className="text-2xl font-bold">{project.name}</h2>
              {project.description && (
                <p className="text-sm text-muted-foreground">{project.description}</p>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className={cn("inline-flex items-center px-3 py-1 rounded-full text-sm font-medium capitalize", colors.badge)}>
            {project.status === "active" ? "Active" : project.status}
          </span>
          <Button variant="outline" size="sm" onClick={() => router.push(`/projects/${projectId}/edit`)}>
            <Edit className="w-4 h-4 mr-2" />Edit
          </Button>
          <Button variant="outline" size="sm" className="text-destructive hover:text-destructive hover:bg-destructive/10 transition-colors" onClick={() => setShowDeleteProjectDialog(true)}>
            <Trash2 className="w-4 h-4 mr-2" />Delete
          </Button>
        </div>
      </div>

      {/* ── Project Info Strip ── */}
      <div className="flex items-center gap-6 text-sm text-muted-foreground px-1">
        <div className="flex items-center gap-1.5"><User className="w-3.5 h-3.5" />{project.owner || "You"}</div>
        <div className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" />Created {formatDate(project.createdAt)}</div>
        <div className="flex items-center gap-1.5"><GitBranch className="w-3.5 h-3.5" />{pipelines.length} pipeline{pipelines.length !== 1 ? "s" : ""}</div>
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
          onSwitchToPipeline={() => setActiveTab("pipelines")}
        />
      ) : (
      <>
      {/* ── Main content: Pipelines + Activities ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* ── Pipelines (left, 2/3 width) ── */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-lg">Pipelines</h3>
            {pipelines.length > 0 && (
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => setShowTemplatePicker(true)}>
                  <LayoutGrid className="w-4 h-4 mr-2" />Use Template
                </Button>
                <Button size="sm" onClick={() => router.push(`/projects/${projectId}/pipelines/new`)}>
                  <Plus className="w-4 h-4 mr-2" />New Pipeline
                </Button>
              </div>
            )}
          </div>

          {pipelines.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card/50 p-12 text-center">
              <GitBranch className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
              <p className="font-medium text-muted-foreground">No pipelines yet</p>
              <p className="text-sm text-muted-foreground mt-1 mb-4">Create your first pipeline to start running QI foundry capabilities</p>
              <div className="flex items-center justify-center gap-2">
                <Button variant="outline" onClick={() => setShowTemplatePicker(true)}>
                  <LayoutGrid className="w-4 h-4 mr-2" />Use Template
                </Button>
                <Button onClick={() => router.push(`/projects/${projectId}/pipelines/new`)}>
                  <Plus className="w-4 h-4 mr-2" />Create Pipeline
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {pipelines.map((pipeline) => (
                <PipelineCard
                  key={pipeline.id}
                  pipeline={pipeline}
                  projectId={projectId}
                  onDelete={(id) => setPipelineToDelete(id)}
                />
              ))}
            </div>
          )}
        </div>

        {/* ── Recent Activities (right, 1/3 width) ── */}
        <div className="space-y-4">
          <h3 className="font-semibold text-lg">Recent Activity</h3>
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            {activities.length === 0 ? (
              <div className="p-8 text-center">
                <Activity className="w-8 h-8 mx-auto text-muted-foreground/40 mb-2" />
                <p className="text-sm text-muted-foreground">No activity yet</p>
              </div>
            ) : (
              <div className="max-h-[600px] overflow-y-auto divide-y divide-border">
                {activities.slice(0, 6).map((act, idx, arr) => {
                  const { icon: Icon, color } = ACTIVITY_ICONS[act.type] ?? { icon: Activity, color: "text-muted-foreground" };
                  return (
                    <div key={act.id} className="relative flex gap-3 px-4 py-3">
                      {/* Vertical line */}
                      {idx < arr.length - 1 && (
                        <div className="absolute left-[26px] top-10 bottom-0 w-px bg-border" />
                      )}
                      <div className={cn("mt-0.5 w-6 h-6 rounded-full bg-muted/60 shrink-0 z-10 flex items-center justify-center", color)}>
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-foreground leading-snug">{act.description}</p>
                        {act.pipelineName && (
                          <p className="text-xs text-muted-foreground mt-0.5">{act.pipelineName}</p>
                        )}
                        <p className="text-[11px] text-muted-foreground/70 mt-0.5">{relative(act.timestamp)}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
      </>
      )}

      {/* ── Delete Project Dialog ── */}
      <Dialog open={showDeleteProjectDialog} onOpenChange={setShowDeleteProjectDialog}>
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
          <p className="text-sm text-muted-foreground py-2">
            Delete <span className="font-medium text-foreground">&quot;{project.name}&quot;</span> and all its pipelines, executions, and history?
          </p>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setShowDeleteProjectDialog(false)} disabled={isDeleting}>Cancel</Button>
            <Button variant="destructive" onClick={handleDeleteProject} disabled={isDeleting} className="gap-2">
              {isDeleting ? <><Loader2 className="w-4 h-4 animate-spin" />Deleting…</> : <><Trash2 className="w-4 h-4" />Delete Project</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Delete Pipeline Dialog ── */}
      <Dialog open={!!pipelineToDelete} onOpenChange={(open) => !open && setPipelineToDelete(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                <AlertCircle className="w-5 h-5 text-destructive" />
              </div>
              <div>
                <DialogTitle>Delete Pipeline</DialogTitle>
                <DialogDescription>All execution history will be permanently removed.</DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setPipelineToDelete(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => pipelineToDelete && handleDeletePipeline(pipelineToDelete)} className="gap-2">
              <Trash2 className="w-4 h-4" />Delete Pipeline
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Invisible: markProjectLive is exposed for PipelineDetailPage to call */}
      <button className="hidden" id={`mark-live-${projectId}`} onClick={markProjectLive} />

      {/* ── Template Picker (create new pipeline from template) ── */}
      {showTemplatePicker && (
        <PipelineTemplatePicker
          sector={(project?.sectorId as SectorId | undefined) ?? null}
          onApply={handleApplyTemplate}
          onClose={() => setShowTemplatePicker(false)}
          confirmLabel="Create Pipeline"
          applying={applyingTemplate}
        />
      )}
    </div>
  );
}
