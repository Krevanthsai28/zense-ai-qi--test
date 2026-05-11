/**
 * Project + pipeline service backed by the Node/Express backend.
 *
 * Replaces the localStorage CRUD that lived here previously. All operations
 * are async; callers must await. Type shapes remain stable so consuming
 * components only update their call style (sync → async), not their data
 * handling.
 *
 * Backend ↔ frontend translations handled here:
 *   - status enum:    BE `ACTIVE` ↔ FE `active`
 *   - pipeline-agent: BE `agentCode` ↔ FE `agentId` (kebab slug)
 *   - pipeline-agent: BE `position` ↔ FE `order`
 *   - sectorId:       BE accepts kebab code or UUID; we send the kebab code
 *                     from the active sector context
 */

import { apiDelete, apiGet, apiGetPaginated, apiPatch, apiPost } from "@/lib/apiClient";
import { clearPipelineData } from "./pipeline-data.service";
import { clearProjectActivities } from "./activity.service";
import { resolveAgentDisplayName } from "../data/available-agents";
import type { Pipeline, PipelineAgent, Project } from "../types";

// ─── Backend wire types ────────────────────────────────────────────────────

type BackendProjectStatus = "ACTIVE" | "ARCHIVED" | "DRAFT";
type BackendPipelineStatus = "ACTIVE" | "ARCHIVED" | "DRAFT";

interface BackendPipelineAgentDTO {
  id: string;
  agentId: string;
  agentCode: string;
  agentName: string;
  position: number;
  configured: boolean;
  config: Record<string, unknown> | null;
}

interface BackendPipelineDTO {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  status: BackendPipelineStatus;
  humanInLoop: boolean;
  agents: BackendPipelineAgentDTO[];
  createdAt: string;
  updatedAt: string;
}

interface BackendProjectSummaryDTO {
  id: string;
  name: string;
  description: string | null;
  status: BackendProjectStatus;
  humanInLoop: boolean;
  sectorId: string;
  sectorCode: string;
  sectorName: string;
  ownerId: string | null;
  pipelineCount: number;
  createdAt: string;
  updatedAt: string;
}

interface BackendProjectDetailDTO extends BackendProjectSummaryDTO {
  pipelines: BackendPipelineDTO[];
}

// ─── Mappers ───────────────────────────────────────────────────────────────

function toFrontendProjectStatus(s: BackendProjectStatus): Project["status"] {
  return s.toLowerCase() as Project["status"];
}

function toBackendProjectStatus(s: Project["status"]): BackendProjectStatus {
  return s.toUpperCase() as BackendProjectStatus;
}

function toFrontendPipelineStatus(s: BackendPipelineStatus): Pipeline["status"] {
  return s.toLowerCase() as Pipeline["status"];
}

function toBackendPipelineStatus(s: Pipeline["status"]): BackendPipelineStatus {
  return s.toUpperCase() as BackendPipelineStatus;
}

function toFrontendPipelineAgent(dto: BackendPipelineAgentDTO): PipelineAgent {
  return {
    id: dto.id,
    agentId: dto.agentCode, // FE convention: kebab slug stored under "agentId"
    name: resolveAgentDisplayName(dto.agentCode, dto.agentName),
    description: "",
    order: dto.position,
    configured: dto.configured,
    ...(dto.config !== null && { config: dto.config }),
  };
}

function toFrontendPipeline(dto: BackendPipelineDTO): Pipeline {
  return {
    id: dto.id,
    name: dto.name,
    ...(dto.description !== null && { description: dto.description }),
    agents: dto.agents.map(toFrontendPipelineAgent),
    status: toFrontendPipelineStatus(dto.status),
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
    humanInLoop: dto.humanInLoop,
  };
}

function toFrontendProject(dto: BackendProjectSummaryDTO): Project {
  return {
    id: dto.id,
    name: dto.name,
    ...(dto.description !== null && { description: dto.description }),
    status: toFrontendProjectStatus(dto.status),
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
    pipelineCount: dto.pipelineCount,
    humanInLoop: dto.humanInLoop,
    sectorId: dto.sectorCode, // expose kebab code as sectorId for FE routing
    ...(dto.ownerId !== null && { owner: dto.ownerId }),
  };
}

function toFrontendProjectDetail(dto: BackendProjectDetailDTO): Project {
  return {
    ...toFrontendProject(dto),
    pipelines: dto.pipelines.map(toFrontendPipeline),
  };
}

// ─── Public async API ──────────────────────────────────────────────────────

export async function getProjectsAsync(sectorId: string): Promise<Project[]> {
  const result = await apiGetPaginated<BackendProjectSummaryDTO>("/projects", {
    sectorId,
    pageSize: 200,
  });
  return result.items.map(toFrontendProject);
}

export async function getProjectAsync(projectId: string): Promise<Project | null> {
  try {
    const dto = await apiGet<BackendProjectDetailDTO>(`/projects/${projectId}`);
    return toFrontendProjectDetail(dto);
  } catch (err) {
    if (err instanceof Error && /not found/i.test(err.message)) return null;
    throw err;
  }
}

export interface CreateProjectInput {
  name: string;
  description?: string;
  status?: Project["status"];
  humanInLoop?: boolean;
  sectorId: string; // kebab code (e.g. "bfsi") or UUID — backend accepts both
}

export async function createProjectAsync(input: CreateProjectInput): Promise<Project> {
  const body: Record<string, unknown> = {
    sectorId: input.sectorId,
    name: input.name,
  };
  if (input.description !== undefined) body.description = input.description;
  if (input.status !== undefined) body.status = toBackendProjectStatus(input.status);
  if (input.humanInLoop !== undefined) body.humanInLoop = input.humanInLoop;

  const dto = await apiPost<BackendProjectSummaryDTO>("/projects", body);
  return toFrontendProject(dto);
}

export interface UpdateProjectInput {
  name?: string;
  description?: string | null;
  status?: Project["status"];
  humanInLoop?: boolean;
}

export async function updateProjectAsync(
  projectId: string,
  patch: UpdateProjectInput,
): Promise<Project> {
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) body.name = patch.name;
  if (patch.description !== undefined) body.description = patch.description;
  if (patch.status !== undefined) body.status = toBackendProjectStatus(patch.status);
  if (patch.humanInLoop !== undefined) body.humanInLoop = patch.humanInLoop;

  const dto = await apiPatch<BackendProjectSummaryDTO>(`/projects/${projectId}`, body);
  return toFrontendProject(dto);
}

export async function deleteProjectAsync(projectId: string): Promise<void> {
  await apiDelete(`/projects/${projectId}`);
  // Best-effort local cleanup. The backend cascades server-side resources;
  // these helpers clean up legacy localStorage that some FE features still use.
  try {
    clearProjectActivities(projectId);
  } catch {
    /* ignore */
  }
}

// ─── Pipeline operations ───────────────────────────────────────────────────

export interface CreatePipelineInput {
  name: string;
  description?: string;
  agents?: Array<Pick<PipelineAgent, "agentId" | "order" | "configured" | "config">>;
  status?: Pipeline["status"];
  humanInLoop?: boolean;
}

function toBackendAgentRow(a: NonNullable<CreatePipelineInput["agents"]>[number]) {
  const row: Record<string, unknown> = {
    agentCode: a.agentId, // FE `agentId` carries the kebab slug
    position: a.order,
  };
  if (a.configured !== undefined) row.configured = a.configured;
  if (a.config !== undefined) row.config = a.config;
  return row;
}

export async function createPipelineAsync(
  projectId: string,
  input: CreatePipelineInput,
): Promise<Pipeline> {
  const body: Record<string, unknown> = { name: input.name };
  if (input.description !== undefined) body.description = input.description;
  if (input.status !== undefined) body.status = toBackendPipelineStatus(input.status);
  if (input.humanInLoop !== undefined) body.humanInLoop = input.humanInLoop;
  if (input.agents !== undefined) body.agents = input.agents.map(toBackendAgentRow);

  const dto = await apiPost<BackendPipelineDTO>(
    `/projects/${projectId}/pipelines`,
    body,
  );
  return toFrontendPipeline(dto);
}

export interface UpdatePipelineInput {
  name?: string;
  description?: string | null;
  agents?: Array<Pick<PipelineAgent, "agentId" | "order" | "configured" | "config">>;
  status?: Pipeline["status"];
  humanInLoop?: boolean;
}

export async function updatePipelineAsync(
  pipelineId: string,
  updates: UpdatePipelineInput,
): Promise<Pipeline> {
  const body: Record<string, unknown> = {};
  if (updates.name !== undefined) body.name = updates.name;
  if (updates.description !== undefined) body.description = updates.description;
  if (updates.status !== undefined) body.status = toBackendPipelineStatus(updates.status);
  if (updates.humanInLoop !== undefined) body.humanInLoop = updates.humanInLoop;
  if (updates.agents !== undefined) body.agents = updates.agents.map(toBackendAgentRow);

  const dto = await apiPatch<BackendPipelineDTO>(`/pipelines/${pipelineId}`, body);
  return toFrontendPipeline(dto);
}

export async function deletePipelineAsync(pipelineId: string): Promise<void> {
  await apiDelete(`/pipelines/${pipelineId}`);
  // Local-only cleanup for legacy pipeline-data localStorage.
  try {
    clearPipelineData(pipelineId);
  } catch {
    /* ignore */
  }
}

// ─── Pipeline runs (backend) ───────────────────────────────────────────────

export interface BackendPipelineRunSnapshotInput {
  agentCode: string;
  agentName: string;
  position: number;
}

export interface BackendPipelineRunDTO {
  id: string;
  projectId: string;
  pipelineId: string | null;
  runNumber: number;
  runCode: string; // "PIP001" — display only
  status: "IN_PROGRESS" | "COMPLETED" | "FAILED" | "CANCELLED" | "SUPERSEDED";
  startedAt: string;
  completedAt: string | null;
  triggeredBy: string | null;
}

/**
 * Create a backend-tracked pipeline run. Returns the backend's UUID `id` —
 * use this when calling agent execute/stream endpoints.
 */
export async function createPipelineRunAsync(
  projectId: string,
  input: { pipelineId?: string; agentSnapshot?: BackendPipelineRunSnapshotInput[] },
): Promise<BackendPipelineRunDTO> {
  const body: Record<string, unknown> = {};
  if (input.pipelineId !== undefined) body.pipelineId = input.pipelineId;
  if (input.agentSnapshot !== undefined) body.agentSnapshot = input.agentSnapshot;
  return apiPost<BackendPipelineRunDTO>(
    `/projects/${projectId}/pipeline-runs`,
    body,
  );
}

export async function getCurrentPipelineRunAsync(
  projectId: string,
): Promise<BackendPipelineRunDTO | null> {
  return apiGet<BackendPipelineRunDTO | null>(
    `/projects/${projectId}/pipeline-runs/current`,
  );
}

// ─── Backwards-compat shims (deprecated, used by not-yet-migrated callers) ─

/**
 * @deprecated Use `getProjectsAsync(sectorId)`. Returns a stale localStorage
 * snapshot to keep legacy components rendering during the migration window.
 * Will return `[]` once backend cutover is finalized.
 */
export function getProjects(): Project[] {
  if (typeof window === "undefined") return [];
  try {
    const stored = localStorage.getItem("zenseai_projects");
    if (stored) return JSON.parse(stored);
  } catch {
    /* ignore */
  }
  return [];
}

/**
 * @deprecated Use `getProjectAsync(id)`.
 */
export function getProject(projectId: string): Project | null {
  return getProjects().find((p) => p.id === projectId) ?? null;
}

export function clearAllProjects(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem("zenseai_projects");
}
