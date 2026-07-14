export const PRIORITY_DISPLAY_LABELS: Record<string, string> = {
  Mandatory: "Must Have",
  High: "Should Have",
  Medium: "Could Have",
  Low: "Nice to Have",
  Exclusions: "Exclusions",
};

export function formatPriorityLabel(priority?: string | null): string {
  if (!priority) return "";
  return PRIORITY_DISPLAY_LABELS[priority] ?? priority;
}
