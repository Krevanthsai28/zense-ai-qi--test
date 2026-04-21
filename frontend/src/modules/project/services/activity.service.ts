import type { ProjectActivity } from "../types";

const KEY = (projectId: string) => `zenseai_activities_${projectId}`;

export function getProjectActivities(projectId: string): ProjectActivity[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY(projectId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function logActivity(
  projectId: string,
  activity: Omit<ProjectActivity, "id" | "timestamp">,
): void {
  if (typeof window === "undefined") return;
  try {
    const activities = getProjectActivities(projectId);
    const entry: ProjectActivity = {
      ...activity,
      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
    };
    // Keep newest first, cap at 200
    activities.unshift(entry);
    if (activities.length > 200) activities.length = 200;
    localStorage.setItem(KEY(projectId), JSON.stringify(activities));
  } catch {
    // ignore
  }
}

export function clearProjectActivities(projectId: string): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(KEY(projectId));
}
