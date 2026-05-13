/**
 * ZenseAI.QI — Notification Service
 *
 * Lightweight toast notifications for pipeline / agent / KB events.
 * Uses 'sonner' under the hood.
 */

import { toast } from "sonner";

// ── Pipeline notifications ────────────────────────────────────────

export function notifyPipelineCompleted(
  pipelineRunId: string,
  agentCount: number,
  durationMs?: number,
) {
  const duration = durationMs
    ? formatDuration(durationMs)
    : undefined;
  toast.success(`Pipeline ${pipelineRunId} completed`, {
    description: `${agentCount} agent${agentCount !== 1 ? "s" : ""} executed${duration ? ` in ${duration}` : ""}`,
    duration: 5000,
  });
}

export function notifyPipelineFailed(
  pipelineRunId: string,
  failedAgent?: string,
) {
  toast.error(`Pipeline ${pipelineRunId} failed`, {
    description: failedAgent
      ? `Failed at ${failedAgent}`
      : "An error occurred during execution",
    duration: 7000,
  });
}

// ── Agent notifications ───────────────────────────────────────────

export function notifyAgentCompleted(
  agentName: string,
  summary?: string,
) {
  toast.success(`${agentName} finished`, {
    description: summary || "Agent execution completed successfully",
    duration: 4000,
  });
}

export function notifyAgentFailed(
  agentName: string,
  error?: string,
) {
  toast.error(`${agentName} failed`, {
    description: error || "An error occurred",
    duration: 6000,
  });
}

// ── KB notifications ──────────────────────────────────────────────

export function notifyKBSaved(
  created: number,
  updated: number,
  unchanged: number,
) {
  const total = created + updated + unchanged;
  const parts: string[] = [];
  if (created > 0) parts.push(`${created} new`);
  if (updated > 0) parts.push(`${updated} updated`);
  if (unchanged > 0) parts.push(`${unchanged} unchanged`);

  toast.success(`${total} item${total !== 1 ? "s" : ""} saved to Knowledge Base`, {
    description: parts.join(", "),
    duration: 4000,
  });
}

export function notifyKBError(message: string) {
  toast.error("Knowledge Base save failed", {
    description: message,
    duration: 6000,
  });
}

// ── Generic ───────────────────────────────────────────────────────

export function notifyInfo(title: string, description?: string) {
  toast.info(title, { description, duration: 4000 });
}

export function notifyWarning(title: string, description?: string) {
  toast.warning(title, { description, duration: 5000 });
}

// ── Helpers ───────────────────────────────────────────────────────

function formatDuration(ms: number): string {
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const remaining = sec % 60;
  return remaining > 0 ? `${min}m ${remaining}s` : `${min}m`;
}
