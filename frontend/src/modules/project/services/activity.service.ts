/**
 * Project activity log — backend-backed.
 *
 * Activities are now created server-side automatically when projects /
 * pipelines / pipeline-runs / agent-outputs change (see backend's
 * `activityService.log` calls). The frontend reads them via
 * `GET /api/projects/:projectId/activities` and caches in localStorage so
 * existing sync-style consumers keep working.
 */

import { apiGetPaginated } from "@/lib/apiClient";
import type { ProjectActivity } from "../types";

const KEY = (projectId: string) => `zenseai_activities_${projectId}`;

interface BackendActivityDTO {
  id: string;
  projectId: string;
  type:
    | "PROJECT_CREATED"
    | "PROJECT_UPDATED"
    | "PIPELINE_CREATED"
    | "PIPELINE_UPDATED"
    | "PIPELINE_RUN_STARTED"
    | "PIPELINE_RUN_COMPLETED"
    | "AGENT_EXECUTED"
    | "AGENT_VALIDATED";
  pipelineId: string | null;
  pipelineName: string | null;
  agentCode: string | null;
  agentName: string | null;
  description: string;
  metadata: Record<string, unknown> | null;
  userId: string | null;
  createdAt: string;
}

function toFrontendActivity(dto: BackendActivityDTO): ProjectActivity {
  return {
    id: dto.id,
    type: dto.type.toLowerCase() as ProjectActivity["type"],
    ...(dto.pipelineId !== null && { pipelineId: dto.pipelineId }),
    ...(dto.pipelineName !== null && { pipelineName: dto.pipelineName }),
    ...(dto.agentCode !== null && { agentId: dto.agentCode }), // FE convention: kebab slug under "agentId"
    ...(dto.agentName !== null && { agentName: dto.agentName }),
    description: dto.description,
    timestamp: dto.createdAt,
  };
}

/**
 * Fetch activities from the backend and refresh the localStorage cache.
 * Returns the parsed list. Falls back to the cache on backend failure.
 */
export async function getProjectActivitiesAsync(
  projectId: string,
): Promise<ProjectActivity[]> {
  try {
    const result = await apiGetPaginated<BackendActivityDTO>(
      `/projects/${projectId}/activities`,
      { pageSize: 200 },
    );
    const activities = result.items.map(toFrontendActivity);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(KEY(projectId), JSON.stringify(activities));
      } catch {
        // ignore quota errors
      }
    }
    return activities;
  } catch {
    return getProjectActivities(projectId);
  }
}

/**
 * Synchronous read from the localStorage cache. Returns whatever was last
 * hydrated by `getProjectActivitiesAsync` — may be stale until a fresh fetch.
 */
export function getProjectActivities(projectId: string): ProjectActivity[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY(projectId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/**
 * No-op as of F3 — activities are created server-side. Kept for backward
 * compatibility with un-migrated callers; will be removed once all references
 * are gone. The backend auto-logs `PROJECT_CREATED`, `PIPELINE_CREATED`,
 * `PIPELINE_RUN_STARTED`/`COMPLETED`, `AGENT_EXECUTED`, `AGENT_VALIDATED`.
 *
 * @deprecated Backend handles activity creation automatically.
 */
export function logActivity(
  _projectId: string,
  _activity: Omit<ProjectActivity, "id" | "timestamp">,
): void {
  // Intentionally empty — backend logs activities for all relevant operations.
}

export function clearProjectActivities(projectId: string): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(KEY(projectId));
}
