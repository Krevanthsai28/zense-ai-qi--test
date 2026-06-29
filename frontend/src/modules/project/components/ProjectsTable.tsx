"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Search,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Edit,
  User,
  Clock,
  Trash2,
  AlertTriangle,
  Loader2,
  CheckCircle2,
  Package,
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
import type { Project } from "../types";
import {
  createProjectAsync,
  deleteProjectAsync,
  getProjectsAsync,
} from "../services/project.service";
import { useSector } from "@/modules/sector";
import { TemplateBrowserModal } from "./TemplateBrowserModal";
import { Sparkles } from "lucide-react";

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

function formatRelativeTime(dateStr: string) {
  const date = new Date(dateStr);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((startOfToday.getTime() - startOfDate.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays} days ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)} weeks ago`;
  return new Date(dateStr).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

export function ProjectsTable() {
  const router = useRouter();
  const { sector } = useSector();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<Project["status"] | "all">("all");
  const [projects, setProjects] = useState<Project[]>([]);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  
  // New Project Modal state
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectDescription, setNewProjectDescription] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [createSuccess, setCreateSuccess] = useState(false);

  // Load projects from backend on mount / when sector changes.
  useEffect(() => {
    if (!sector) {
      setProjects([]);
      return;
    }
    let cancelled = false;
    getProjectsAsync(sector)
      .then((items) => {
        if (!cancelled) setProjects(items);
      })
      .catch((err) => {
        if (!cancelled) {
          toast.error("Failed to load projects", {
            description: err instanceof Error ? err.message : String(err),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sector]);

  const refreshProjects = async () => {
    if (!sector) return;
    try {
      const items = await getProjectsAsync(sector);
      setProjects(items);
    } catch {
      /* toast already shown in main effect */
    }
  };

  const handleDeleteClick = (project: Project) => {
    setProjectToDelete(project);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!projectToDelete) return;
    setIsDeleting(true);
    try {
      await deleteProjectAsync(projectToDelete.id);
      await refreshProjects();
      toast.success("Project deleted", {
        description: `"${projectToDelete.name}" has been permanently removed.`,
      });
      setDeleteDialogOpen(false);
      setProjectToDelete(null);
    } catch (err) {
      toast.error("Delete failed", {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCreateProject = async () => {
    if (!newProjectName.trim()) {
      toast.error("Project name is required");
      return;
    }
    if (newProjectName.trim().length < 3) {
      toast.error("Project name must be at least 3 characters");
      return;
    }
    if (!sector) {
      toast.error("Please select a sector first");
      return;
    }
    if (
      projects.some(
        (p) => p.name.toLowerCase() === newProjectName.trim().toLowerCase(),
      )
    ) {
      toast.error("A project with this name already exists");
      return;
    }
    setIsCreating(true);
    try {
      const created = await createProjectAsync({
        name: newProjectName.trim(),
        description: newProjectDescription.trim() || undefined,
        status: "draft",
        humanInLoop: true,
        sectorId: sector,
      });
      toast.success("Project created", {
        description: `"${created.name}" is ready to use.`,
      });
      setCreateSuccess(true);
      await new Promise((r) => setTimeout(r, 400));
      setShowNewProjectModal(false);
      setNewProjectName("");
      setNewProjectDescription("");
      setIsCreating(false);
      setCreateSuccess(false);
      router.push(`/projects/${created.id}`);
    } catch (err) {
      toast.error("Failed to create project", {
        description: err instanceof Error ? err.message : String(err),
      });
      setIsCreating(false);
    }
  };

  const handleCloseNewProjectModal = () => {
    if (isCreating) return;
    setShowNewProjectModal(false);
    setNewProjectName("");
    setNewProjectDescription("");
  };

  // Filter projects belonging to the current sector
  const sectorProjects = sector
    ? projects.filter((p) => p.sectorId === sector)
    : projects;

  const filteredProjects = sectorProjects.filter((project) => {
    const matchesSearch =
      !search ||
      project.name.toLowerCase().includes(search.toLowerCase()) ||
      project.description?.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === "all" || project.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const statusCounts = {
    all: sectorProjects.length,
    active: sectorProjects.filter((p) => p.status === "active").length,
    draft: sectorProjects.filter((p) => p.status === "draft").length,
    archived: sectorProjects.filter((p) => p.status === "archived").length,
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">QI Projects</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Manage your test automation projects and pipelines
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => router.push("/projects/demo-builder")}
          >
            <Package className="w-4 h-4 mr-2" />
            Demo Pack
          </Button>
          <Button variant="outline" onClick={() => setShowTemplateModal(true)}>
            <Sparkles className="w-4 h-4 mr-2" />
            QI Workflow Templates
          </Button>
          <Button onClick={() => setShowNewProjectModal(true)}>
            <Plus className="w-4 h-4 mr-2" />
            New Project
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-4">
        {/* Search */}
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search projects..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
        </div>

        {/* Status filter tabs */}
        <div className="flex gap-1 p-1 bg-muted rounded-lg">
          {(["all", "active", "draft", "archived"] as const).map((status) => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              className={cn(
                "px-3 py-1.5 text-sm font-medium rounded-md transition-colors capitalize",
                statusFilter === status
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              )}
            >
              {status === "active" ? "Active" : status}
              <span className="ml-1.5 text-xs opacity-70">({statusCounts[status]})</span>
            </button>
          ))}
        </div>
      </div>

      {/* Projects Grid */}
      {filteredProjects.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-12 text-center">
          <FolderOpen className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-sm text-muted-foreground">No projects found</p>
          <p className="text-xs text-muted-foreground mt-1">
            {search ? "Try a different search term" : "Create your first project to get started"}
          </p>
        </div>
      ) : (
        <div className="grid gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {filteredProjects.map((project) => {
            const colors = STATUS_COLORS[project.status];
            return (
              <div
                key={project.id}
                onClick={() => router.push(`/projects/${project.id}`)}
                className="group rounded-xl border border-border bg-card p-5 hover:shadow-lg hover:border-primary/30 dark:hover:border-primary/40 transition-all duration-200 cursor-pointer"
              >
                {/* Header with icon and status */}
                <div className="flex items-start justify-between mb-4">
                  <div className={cn("p-2.5 rounded-xl ring-1 inline-flex", colors.bg, colors.ring)}>
                    <FolderOpen className={cn("w-6 h-6", colors.text)} />
                  </div>
                  <span className={cn("inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium capitalize", colors.badge)}>
                    {project.status === "active" ? "Active" : project.status}
                  </span>
                </div>

                {/* Title and description */}
                <h3 className="text-base font-semibold text-foreground mb-1.5 group-hover:text-primary transition-colors">
                  {project.name}
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed line-clamp-2 mb-4">
                  {project.description}
                </p>

                {/* Stats row */}
                <div className="flex items-center gap-4 text-xs text-muted-foreground mb-4">
                  <div className="flex items-center gap-1.5">
                    <GitBranch className="w-3.5 h-3.5" />
                    <span>{project.pipelineCount} pipelines</span>
                  </div>
                  {project.lastExecution && (
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{formatRelativeTime(project.lastExecution)}</span>
                    </div>
                  )}
                </div>

                {/* Footer with owner and actions */}
                <div className="flex items-center justify-between pt-3 border-t border-border">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <User className="w-3.5 h-3.5" />
                    <span>{project.owner || "You"}</span>
                  </div>
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <Button variant="ghost" size="sm" className="h-7 w-7 p-0 hover:bg-primary/10 hover:text-primary transition-colors" title="Edit">
                      <Edit className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 hover:text-destructive hover:bg-destructive/10 transition-colors"
                      title="Delete"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteClick(project);
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-destructive" />
              </div>
              <div>
                <DialogTitle>Delete Project</DialogTitle>
                <DialogDescription>
                  This action cannot be undone.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <div className="py-4">
            <p className="text-sm text-muted-foreground">
              Are you sure you want to delete <span className="font-medium text-foreground">&quot;{projectToDelete?.name}&quot;</span>? 
              This will permanently remove:
            </p>
            <ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-destructive" />
                All pipeline configurations
              </li>
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-destructive" />
                All capability execution history and outputs
              </li>
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-destructive" />
                Generated test cases and reports (CaseGeni)
              </li>
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-destructive" />
                Generated test scripts and projects (Auto-PlayPilot)
              </li>
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-destructive" />
                Refined user stories (DeepSpeci)
              </li>
            </ul>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setDeleteDialogOpen(false)}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={isDeleting}
              className="gap-2"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Deleting...
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  Delete Project
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New Project Modal */}
      <Dialog open={showNewProjectModal} onOpenChange={handleCloseNewProjectModal}>
        <DialogContent className="sm:max-w-md">
          {isCreating ? (
            <div className="flex flex-col items-center justify-center py-8">
              {createSuccess ? (
                <>
                  <div className="w-16 h-16 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center mb-4">
                    <CheckCircle2 className="w-8 h-8 text-green-600 dark:text-green-400" />
                  </div>
                  <p className="font-semibold text-lg">Project Created!</p>
                  <p className="text-sm text-muted-foreground mt-1">Redirecting…</p>
                </>
              ) : (
                <>
                  <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-4">
                    <Loader2 className="w-8 h-8 text-primary animate-spin" />
                  </div>
                  <p className="font-semibold text-lg">Creating Project</p>
                  <p className="text-sm text-muted-foreground mt-1">Setting up your project…</p>
                </>
              )}
            </div>
          ) : (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                    <FolderPlus className="w-5 h-5 text-primary" />
                  </div>
                  <div>
                    <DialogTitle>Create New Project</DialogTitle>
                    <DialogDescription>
                      Add a new project to organize your pipelines
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <label htmlFor="projectName" className="text-sm font-medium">
                    Project Name <span className="text-destructive">*</span>
                  </label>
                  <input
                    id="projectName"
                    type="text"
                    placeholder="e.g. Ecommerce, Banking, Healthcare"
                    value={newProjectName}
                    onChange={(e) => setNewProjectName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleCreateProject()}
                    className="w-full px-4 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                    autoFocus
                  />
                </div>
                <div className="space-y-2">
                  <label htmlFor="projectDesc" className="text-sm font-medium">
                    Description
                  </label>
                  <textarea
                    id="projectDesc"
                    rows={3}
                    placeholder="Brief description of the testing scope and goals"
                    value={newProjectDescription}
                    onChange={(e) => setNewProjectDescription(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none"
                  />
                </div>
              </div>
              <DialogFooter className="gap-2 sm:gap-0">
                <Button variant="outline" onClick={handleCloseNewProjectModal}>
                  Cancel
                </Button>
                <Button onClick={handleCreateProject} disabled={!newProjectName.trim()}>
                  <FolderPlus className="w-4 h-4 mr-2" />
                  Create Project
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Template browser modal */}
      <TemplateBrowserModal open={showTemplateModal} onOpenChange={setShowTemplateModal} />

      {/* Summary footer */}
      {sectorProjects.length > 0 && (
        <div className="text-sm text-muted-foreground">
          Showing {filteredProjects.length} of {sectorProjects.length} projects
        </div>
      )}
    </div>
  );
}
