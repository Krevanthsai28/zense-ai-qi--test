import type { Project, Pipeline, PipelineAgent } from "../types";
import { clearPipelineData, getPipelineData } from "./pipeline-data.service";
import { clearProjectActivities } from "./activity.service";

const PROJECTS_STORAGE_KEY = "zenseai_projects";

// ─── Backend cleanup helpers ─────────────────────────────────────────────────

const AUTO_PLAYPILOT_URL = process.env.NEXT_PUBLIC_AUTOPLAYPILOT_URL ?? "http://localhost:8002";
const CASEGENI_URL = process.env.NEXT_PUBLIC_CASEGENI_URL ?? "http://localhost:5001";
const DEEPSPECI_URL = process.env.NEXT_PUBLIC_DEEPSPECI_URL ?? "http://localhost:8001";

async function cleanupAutoPlayPilotData(projectId: string): Promise<void> {
  try {
    // Get agent output to find generated project names
    const pipelineData = getPipelineData(projectId);
    if (!pipelineData) return;
    
    const autoPlayPilotOutput = pipelineData.outputs["auto-playpilot"];
    if (!autoPlayPilotOutput?.data) return;
    
    // Extract project name from the output
    const data = autoPlayPilotOutput.data as { projectName?: string; projectPath?: string };
    if (data.projectName) {
      await fetch(`${AUTO_PLAYPILOT_URL}/api/project/${encodeURIComponent(data.projectName)}`, {
        method: "DELETE",
      }).catch(() => {});
    }
  } catch {
    // Ignore errors - backend might not be running
  }
}

async function cleanupCaseGeniData(projectId: string): Promise<void> {
  try {
    // CaseGeni outputs are stored by session ID
    const pipelineData = getPipelineData(projectId);
    if (!pipelineData) return;
    
    const caseGeniOutput = pipelineData.outputs["casegeni"];
    if (!caseGeniOutput?.data) return;
    
    // Extract session ID from the output
    const data = caseGeniOutput.data as { session_id?: string };
    if (data.session_id) {
      await fetch(`${CASEGENI_URL}/api/session/${encodeURIComponent(data.session_id)}`, {
        method: "DELETE",
      }).catch(() => {});
    }
  } catch {
    // Ignore errors - backend might not be running
  }
}

async function cleanupBackendData(projectId: string): Promise<void> {
  // Clean up all backend agent data in parallel
  await Promise.allSettled([
    cleanupAutoPlayPilotData(projectId),
    cleanupCaseGeniData(projectId),
  ]);
}

export function getProjects(): Project[] {
  if (typeof window === "undefined") return [];
  try {
    const stored = localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (stored) return JSON.parse(stored);
  } catch {
    // ignore
  }
  return [];
}

export function getProject(projectId: string): Project | null {
  return getProjects().find((p) => p.id === projectId) ?? null;
}

export function saveProject(project: Project): void {
  if (typeof window === "undefined") return;
  try {
    const projects = getProjects();
    const idx = projects.findIndex((p) => p.id === project.id);
    const updated = {
      ...project,
      pipelineCount: project.pipelines?.length ?? project.pipelineCount ?? 0,
    };
    if (idx >= 0) {
      projects[idx] = updated;
    } else {
      projects.unshift(updated);
    }
    localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects));
  } catch {
    // ignore
  }
}

export function deleteProject(projectId: string): void {
  if (typeof window === "undefined") return;
  try {
    const projects = getProjects();
    const project = projects.find((p) => p.id === projectId);
    
    // Clean up backend data (generated projects, reports, etc.) - fire and forget
    cleanupBackendData(projectId).catch(() => {});
    
    // Clear pipeline execution data for every pipeline
    project?.pipelines?.forEach((pip) => clearPipelineData(pip.id));
    // Clear activity log
    clearProjectActivities(projectId);
    const filtered = projects.filter((p) => p.id !== projectId);
    localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(filtered));
  } catch {
    // ignore
  }
}

// ── Pipeline CRUD ────────────────────────────────────────────────────────────

export function createPipeline(
  projectId: string,
  data: { name: string; description?: string; agents?: PipelineAgent[] },
): Pipeline | null {
  const project = getProject(projectId);
  if (!project) return null;

  const pipeline: Pipeline = {
    id: `pipe_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: data.name,
    description: data.description,
    agents: data.agents ?? [],
    status: "draft",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    humanInLoop: true,
  };

  const pipelines = [...(project.pipelines ?? []), pipeline];
  saveProject({ ...project, pipelines, updatedAt: new Date().toISOString() });
  return pipeline;
}

export function updatePipeline(
  projectId: string,
  pipelineId: string,
  updates: Partial<Pick<Pipeline, "name" | "description" | "agents" | "status" | "humanInLoop">>,
): void {
  const project = getProject(projectId);
  if (!project) return;
  const pipelines = (project.pipelines ?? []).map((p) =>
    p.id === pipelineId
      ? { ...p, ...updates, updatedAt: new Date().toISOString() }
      : p,
  );
  saveProject({ ...project, pipelines, updatedAt: new Date().toISOString() });
}

export function deletePipeline(projectId: string, pipelineId: string): void {
  const project = getProject(projectId);
  if (!project) return;
  clearPipelineData(pipelineId);
  const pipelines = (project.pipelines ?? []).filter((p) => p.id !== pipelineId);
  saveProject({ ...project, pipelines, updatedAt: new Date().toISOString() });
}

export function clearAllProjects(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(PROJECTS_STORAGE_KEY);
}
