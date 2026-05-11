"use client";

import { Sparkles, Settings2 } from "lucide-react";
import { useLLMStatus } from "@/hooks/use-llm-status";
import type { LLMHealthStatus } from "@/modules/integrations/services/integration.service";

/**
 * Returns a Tailwind text-color class based on LLM health status.
 */
function iconStatusClass(status: LLMHealthStatus): string {
  switch (status) {
    case "ok":
      return "text-emerald-500";
    case "error":
      return "text-red-500";
    case "checking":
      return "text-amber-400 animate-pulse";
    default:
      return "";
  }
}

function statusTitle(status: LLMHealthStatus, message: string): string {
  if (status === "ok") return `✓ ${message}`;
  if (status === "error") return `✗ ${message}`;
  if (status === "checking") return "Checking LLM connection…";
  return "LLM status unknown";
}

/**
 * Replaces the plain <Sparkles> icon on AI Settings buttons.
 * Renders a Sparkles (or Settings2) icon colored by LLM health status:
 *   🟢 green   = connected
 *   🔴 red     = error / unreachable
 *   🟡 amber   = checking (pulsing)
 *   default    = not yet checked
 */
export function LLMStatusDot({
  providerId,
  model,
  icon = "sparkles",
}: {
  providerId: string;
  model: string;
  /** Which icon to render. Default "sparkles". Use "settings" for Secure-Xi. */
  icon?: "sparkles" | "settings";
}) {
  const { status, message } = useLLMStatus(providerId, model);
  const colorClass = iconStatusClass(status);
  const title = statusTitle(status, message);

  const Icon = icon === "settings" ? Settings2 : Sparkles;

  return (
    <Icon
      className={`w-3.5 h-3.5 ${colorClass}`}
      title={title}
      aria-label={title}
      role="status"
    />
  );
}

export { useLLMStatus };

