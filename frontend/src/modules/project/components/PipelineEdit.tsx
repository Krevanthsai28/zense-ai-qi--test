"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, GitBranch, Save, Loader2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PipelineBuilder } from "@/modules/project/components/PipelineBuilder";
import type { PipelineAgent } from "@/modules/project/types";
import { toast } from "sonner";
import { getProjectAsync, updatePipelineAsync } from "../services/project.service";

interface PipelineEditProps {
  projectId: string;
  pipelineId: string;
}

export function PipelineEdit({ projectId, pipelineId }: PipelineEditProps) {
  const router = useRouter();
  const [projectName, setProjectName] = useState("");
  const [pipelineName, setPipelineName] = useState("");
  const [agents, setAgents] = useState<PipelineAgent[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getProjectAsync(projectId)
      .then((project) => {
        if (cancelled) return;
        if (project) {
          setProjectName(project.name);
          const pip = project.pipelines?.find((p) => p.id === pipelineId);
          if (pip) {
            setPipelineName(pip.name);
            setAgents(pip.agents ?? []);
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, pipelineId]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await updatePipelineAsync(pipelineId, { agents });
      setSaveSuccess(true);
      await new Promise((r) => setTimeout(r, 400));
      router.push(`/projects/${projectId}/pipelines/${pipelineId}`);
    } catch (err) {
      toast.error("Failed to save pipeline", {
        description: err instanceof Error ? err.message : String(err),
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
                <p className="font-semibold text-lg">Pipeline Saved!</p>
                <p className="text-sm text-muted-foreground">Redirecting…</p>
              </>
            ) : (
              <>
                <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
                  <Loader2 className="w-8 h-8 text-primary animate-spin" />
                </div>
                <p className="font-semibold text-lg">Saving Pipeline</p>
                <p className="text-sm text-muted-foreground">Updating capabilities…</p>
              </>
            )}
          </div>
        </div>
      )}

      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => router.push(`/projects/${projectId}/pipelines/${pipelineId}`)}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div className="flex-1">
            <h2 className="text-2xl font-bold flex items-center gap-2">
              <GitBranch className="w-6 h-6 text-primary" />
              Edit Pipeline
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              {projectName} / {pipelineName}
            </p>
          </div>
          <Button onClick={handleSave} disabled={isSaving}>
            {isSaving ? (
              <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Saving…</>
            ) : (
              <><Save className="w-4 h-4 mr-2" />Save Pipeline</>
            )}
          </Button>
        </div>

        <PipelineBuilder projectId={projectId} initialPipeline={agents} onSave={setAgents} />

        {agents.length > 0 && (
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center gap-6 text-sm">
              <div className="flex items-center gap-2"><span className="text-muted-foreground">Total Capabilities:</span><span className="font-medium">{agents.length}</span></div>
              <div className="h-4 w-px bg-border" />
              <div className="flex items-center gap-2"><span className="text-muted-foreground">Configured:</span><span className="font-medium text-green-600 dark:text-green-400">{agents.filter(a => a.configured).length}</span></div>
              <div className="h-4 w-px bg-border" />
              <div className="flex items-center gap-2"><span className="text-muted-foreground">Pending:</span><span className="font-medium text-amber-600 dark:text-amber-400">{agents.filter(a => !a.configured).length}</span></div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
