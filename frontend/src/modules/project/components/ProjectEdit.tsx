"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, FolderOpen, Save, Loader2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { PipelineBuilder } from "@/modules/project/components/PipelineBuilder";
import type { Project, PipelineAgent } from "@/modules/project/types";
import {
  getProjectAsync,
  updateProjectAsync,
  updatePipelineAsync,
  createPipelineAsync,
} from "../services/project.service";

interface ProjectEditProps {
  projectId: string;
}

export function ProjectEdit({ projectId }: ProjectEditProps) {
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [projectName, setProjectName] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [projectStatus, setProjectStatus] = useState<Project["status"]>("draft");
  const [pipeline, setPipeline] = useState<PipelineAgent[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getProjectAsync(projectId)
      .then((found) => {
        if (cancelled) return;
        if (found) {
          setProject(found);
          setProjectName(found.name);
          setProjectDescription(found.description || "");
          setProjectStatus(found.status);
          setPipeline(found.pipelines?.[0]?.agents || []);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          toast.error("Failed to load project", {
            description: err instanceof Error ? err.message : String(err),
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const handleSavePipeline = (updatedPipeline: PipelineAgent[]) => {
    setPipeline(updatedPipeline);
  };

  const handleSaveProject = async () => {
    if (!projectName.trim() || !project) {
      toast.error("Project name is required");
      return;
    }
    if (projectName.trim().length < 3) {
      toast.error("Project name must be at least 3 characters");
      return;
    }

    setIsSaving(true);

    try {
      // 1. Patch the project's scalar fields.
      await updateProjectAsync(projectId, {
        name: projectName,
        description: projectDescription,
        status: projectStatus,
      });

      // 2. Sync the (single) pipeline. Create one if missing, otherwise update.
      const existingPipeline = project.pipelines?.[0];
      if (pipeline.length > 0) {
        if (existingPipeline) {
          await updatePipelineAsync(existingPipeline.id, { agents: pipeline });
        } else {
          await createPipelineAsync(projectId, {
            name: "Main Pipeline",
            status: "active",
            agents: pipeline,
            humanInLoop: true,
          });
        }
      }

      setSaveSuccess(true);
      await new Promise((resolve) => setTimeout(resolve, 500));

      router.push(`/projects/${projectId}`);
    } catch (error) {
      console.error("Error saving project:", error);
      toast.error("Failed to save project", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
      setIsSaving(false);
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

  const isFormValid = projectName.trim().length > 0;

  return (
    <div className="relative">
      {/* Loading Overlay */}
      {isSaving && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4 p-8 rounded-2xl bg-card border border-border shadow-2xl">
            {saveSuccess ? (
              <>
                <div className="w-16 h-16 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                  <CheckCircle2 className="w-8 h-8 text-green-600 dark:text-green-400" />
                </div>
                <div className="text-center">
                  <p className="font-semibold text-lg">Changes Saved!</p>
                  <p className="text-sm text-muted-foreground">Redirecting...</p>
                </div>
              </>
            ) : (
              <>
                <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
                  <Loader2 className="w-8 h-8 text-primary animate-spin" />
                </div>
                <div className="text-center">
                  <p className="font-semibold text-lg">Saving Changes</p>
                  <p className="text-sm text-muted-foreground">Updating your project...</p>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => router.push(`/projects/${projectId}`)}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
        <div className="flex-1">
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <FolderOpen className="w-6 h-6 text-primary" />
            Edit Project
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Update project details and pipeline configuration
          </p>
        </div>
        <Button onClick={handleSaveProject} disabled={!isFormValid || isSaving}>
          {isSaving ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Saving...
            </>
          ) : (
            <>
              <Save className="w-4 h-4 mr-2" />
              Save Changes
            </>
          )}
        </Button>
      </div>

      {/* Project Details Card */}
      <div className="rounded-xl border border-border bg-card p-6">
        <h3 className="font-semibold mb-4">Project Details</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="space-y-2">
            <label htmlFor="projectName" className="text-sm font-medium">
              Project Name <span className="text-destructive">*</span>
            </label>
            <input
              id="projectName"
              type="text"
              placeholder="Enter project name"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              className="w-full px-4 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="projectDescription" className="text-sm font-medium">
              Description
            </label>
            <input
              id="projectDescription"
              type="text"
              placeholder="Brief description of the project"
              value={projectDescription}
              onChange={(e) => setProjectDescription(e.target.value)}
              className="w-full px-4 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="projectStatus" className="text-sm font-medium">
              Status
            </label>
            <select
              id="projectStatus"
              value={projectStatus}
              onChange={(e) => setProjectStatus(e.target.value as Project["status"])}
              className="w-full h-[42px] px-4 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
            >
              <option value="draft">Draft</option>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </div>
        </div>
      </div>

      {/* Pipeline Builder */}
      <PipelineBuilder 
        projectId={projectId} 
        initialPipeline={pipeline}
        onSave={handleSavePipeline} 
      />

      {/* Pipeline Summary */}
      {pipeline.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-6">
          <h3 className="font-semibold mb-4">Pipeline Summary</h3>
          <div className="flex items-center gap-4 text-sm">
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Total Capabilities:</span>
              <span className="font-medium">{pipeline.length}</span>
            </div>
            <div className="h-4 w-px bg-border" />
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Configured:</span>
              <span className="font-medium text-green-600 dark:text-green-400">
                {pipeline.filter((a) => a.configured).length}
              </span>
            </div>
            <div className="h-4 w-px bg-border" />
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Pending:</span>
              <span className="font-medium text-amber-600 dark:text-amber-400">
                {pipeline.filter((a) => !a.configured).length}
              </span>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
