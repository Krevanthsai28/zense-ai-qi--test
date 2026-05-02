"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, GitBranch, Save, Loader2, CheckCircle2, Lightbulb } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { PipelineBuilder } from "./PipelineBuilder";
import type { PipelineAgent } from "../types";
import { getProject, createPipeline } from "../services/project.service";
import { logActivity } from "../services/activity.service";

interface NewPipelineFormProps {
  projectId: string;
}

export function NewPipelineForm({ projectId }: NewPipelineFormProps) {
  const router = useRouter();
  const [projectName, setProjectName] = useState("");
  const [pipelineName, setPipelineName] = useState("");
  const [description, setDescription] = useState("");
  const [agents, setAgents] = useState<PipelineAgent[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    const p = getProject(projectId);
    if (p) setProjectName(p.name);
  }, [projectId]);

  const handleSave = async () => {
    if (!pipelineName.trim()) {
      toast.error("Pipeline name is required");
      return;
    }
    if (pipelineName.trim().length < 3) {
      toast.error("Pipeline name must be at least 3 characters");
      return;
    }
    if (agents.length === 0) {
      toast.error("Add at least one capability to the pipeline");
      return;
    }
    setIsSaving(true);
    try {
      await new Promise((r) => setTimeout(r, 600));
      const pipeline = createPipeline(projectId, {
        name: pipelineName.trim(),
        description: description.trim() || undefined,
        agents,
      });
      if (pipeline) {
        logActivity(projectId, {
          type: "pipeline_created",
          pipelineId: pipeline.id,
          pipelineName: pipeline.name,
          description: `Pipeline "${pipeline.name}" created with ${agents.length} capabilit${agents.length !== 1 ? "ies" : "y"}`,
        });
        toast.success("Pipeline created", { description: `"${pipeline.name}" with ${agents.length} capabilities` });
        setSaveSuccess(true);
        await new Promise((r) => setTimeout(r, 400));
        router.push(`/projects/${projectId}/pipelines/${pipeline.id}`);
      }
    } catch {
      toast.error("Failed to create pipeline");
      setIsSaving(false);
    }
  };

  return (
    <div className="relative">
      {isSaving && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-4 p-8 rounded-2xl bg-card border border-border shadow-2xl">
            {saveSuccess ? (
              <>
                <div className="w-16 h-16 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                  <CheckCircle2 className="w-8 h-8 text-green-600 dark:text-green-400" />
                </div>
                <p className="font-semibold text-lg">Pipeline Created!</p>
                <p className="text-sm text-muted-foreground">Opening pipeline…</p>
              </>
            ) : (
              <>
                <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
                  <Loader2 className="w-8 h-8 text-primary animate-spin" />
                </div>
                <p className="font-semibold text-lg">Creating Pipeline</p>
                <p className="text-sm text-muted-foreground">Configuring capabilities…</p>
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
              <GitBranch className="w-6 h-6 text-primary" />
              Create Pipeline
            </h2>
            <p className="text-sm text-muted-foreground mt-1">{projectName}</p>
          </div>
          <Button onClick={handleSave} disabled={!pipelineName.trim() || isSaving}>
            {isSaving ? (
              <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Creating…</>
            ) : (
              <><Save className="w-4 h-4 mr-2" />Create Pipeline</>
            )}
          </Button>
        </div>

        {/* Pipeline details */}
        <div className="rounded-xl border border-border bg-card p-6 space-y-5">
          <h3 className="font-semibold">Pipeline Details</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-sm font-medium">
                Pipeline Name <span className="text-destructive">*</span>
              </label>
              <input
                type="text"
                placeholder="e.g. Test Case Generation, Automation Script Generation, etc."
                value={pipelineName}
                onChange={(e) => setPipelineName(e.target.value)}
                className="w-full px-4 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Description</label>
              <input
                type="text"
                placeholder="Optional description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-4 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              />
            </div>
          </div>
        </div>

        {/* Agent builder */}
        <PipelineBuilder projectId={projectId} initialPipeline={agents} onSave={setAgents} />

        {/* Pipeline summary */}
        {agents.length > 0 && (
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-6 text-sm">
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">Total Capabilities:</span>
                <span className="font-medium">{agents.length}</span>
              </div>
              <div className="h-4 w-px bg-border" />
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">Configured:</span>
                <span className="font-medium text-green-600 dark:text-green-400">
                  {agents.filter((a) => a.configured).length}
                </span>
              </div>
              <div className="h-4 w-px bg-border" />
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">Pending:</span>
                <span className="font-medium text-amber-600 dark:text-amber-400">
                  {agents.filter((a) => !a.configured).length}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Tips */}
        <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30 p-4">
          <div className="flex items-start gap-3">
            <div className="p-1.5 rounded-lg bg-blue-100 dark:bg-blue-900/50">
              <Lightbulb className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h4 className="font-medium text-blue-900 dark:text-blue-100">Pipeline Tips</h4>
              <ul className="mt-1.5 text-sm text-blue-700 dark:text-blue-300 space-y-1">
                <li>• A typical pipeline: <strong>DeepSpeci → CaseGeni → Auto-PlayPilot</strong></li>
                <li>• Drag and drop capabilities to reorder them</li>
                <li>• You can add or remove capabilities later from the pipeline editor</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
