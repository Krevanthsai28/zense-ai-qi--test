"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, FolderPlus, Save, Loader2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { saveProject } from "../services/project.service";
import { logActivity } from "../services/activity.service";
import { useSector } from "@/modules/sector";

export function ProjectCreate() {
  const router = useRouter();
  const { sector } = useSector();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const handleCreate = async () => {
    if (!name.trim()) return;
    setIsSaving(true);
    try {
      await new Promise((r) => setTimeout(r, 600));
      const projectId = `proj-${Date.now()}`;
      saveProject({
        id: projectId,
        name: name.trim(),
        description: description.trim(),
        status: "draft",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        pipelineCount: 0,
        pipelines: [],
        humanInLoop: true,
        sectorId: sector ?? undefined,
      });
      logActivity(projectId, { type: "project_created", description: `Project "${name.trim()}" created` });
      setSaveSuccess(true);
      await new Promise((r) => setTimeout(r, 400));
      router.push(`/projects/${projectId}`);
    } catch {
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
                <p className="font-semibold text-lg">Project Created!</p>
                <p className="text-sm text-muted-foreground">Redirecting…</p>
              </>
            ) : (
              <>
                <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
                  <Loader2 className="w-8 h-8 text-primary animate-spin" />
                </div>
                <p className="font-semibold text-lg">Creating Project</p>
                <p className="text-sm text-muted-foreground">Setting up your project…</p>
              </>
            )}
          </div>
        </div>
      )}

      <div className="space-y-6 max-w-2xl mx-auto">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => router.push("/projects")}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div className="flex-1">
            <h2 className="text-2xl font-bold flex items-center gap-2">
              <FolderPlus className="w-6 h-6 text-primary" />
              Create New Project
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              Enter project details — you can add pipelines after creation
            </p>
          </div>
          <Button onClick={handleCreate} disabled={!name.trim() || isSaving}>
            {isSaving ? (
              <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Creating…</>
            ) : (
              <><Save className="w-4 h-4 mr-2" />Create Project</>
            )}
          </Button>
        </div>

        <div className="rounded-xl border border-border bg-card p-6 space-y-5">
          <h3 className="font-semibold">Project Details</h3>
          <div className="space-y-2">
            <label htmlFor="projectName" className="text-sm font-medium">
              Project Name <span className="text-destructive">*</span>
            </label>
            <input
              id="projectName"
              type="text"
              placeholder="e.g. Ecommerce, Banking, Healthcare, etc."
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreate()}
              className="w-full px-4 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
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
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-4 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none"
            />
          </div>
        </div>

        <p className="text-xs text-center text-muted-foreground">
          After creating the project you&apos;ll be taken to the project page where you can add pipelines and configure capabilities.
        </p>
      </div>
    </div>
  );
}
