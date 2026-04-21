"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, CheckCircle2, XCircle, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { AgentExecutionResult, FindingSeverity } from "../types";
import { AGENT_DISPLAY } from "../types";

const SEVERITY_BADGE: Record<FindingSeverity, string> = {
  critical: "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400",
  high: "bg-orange-100 text-orange-700 dark:bg-orange-950/40 dark:text-orange-400",
  medium: "bg-yellow-100 text-yellow-700 dark:bg-yellow-950/40 dark:text-yellow-400",
  low: "bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400",
  info: "bg-slate-100 text-slate-700 dark:bg-slate-900/40 dark:text-slate-400",
};

function AgentRow({ result }: { result: AgentExecutionResult }) {
  const [open, setOpen] = useState(false);
  const display = AGENT_DISPLAY[result.agent_id] ?? {
    label: result.agent_id,
    description: "",
  };

  const criticalCount = result.findings.filter((f) => f.severity === "critical").length;
  const highCount = result.findings.filter((f) => f.severity === "high").length;

  return (
    <div className="border border-border rounded-xl overflow-hidden">
      <button
        type="button"
        className="w-full flex items-center gap-4 px-4 py-3.5 text-left hover:bg-muted/40 transition-colors"
        onClick={() => setOpen((o) => !o)}
      >
        {/* Status icon */}
        <div className="flex-shrink-0">
          {result.status === "completed" ? (
            <CheckCircle2 className="w-4 h-4 text-green-500" />
          ) : result.status === "failed" ? (
            <XCircle className="w-4 h-4 text-destructive" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-yellow-500" />
          )}
        </div>

        {/* Label & description */}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold">{display.label}</p>
          <p className="text-xs text-muted-foreground truncate">{display.description}</p>
        </div>

        {/* Finding counts */}
        <div className="flex items-center gap-2 flex-shrink-0">
          {criticalCount > 0 && (
            <Badge className={`text-xs ${SEVERITY_BADGE.critical}`}>{criticalCount} critical</Badge>
          )}
          {highCount > 0 && (
            <Badge className={`text-xs ${SEVERITY_BADGE.high}`}>{highCount} high</Badge>
          )}
          <span className="text-xs text-muted-foreground">
            {result.findings.length} finding{result.findings.length !== 1 ? "s" : ""}
          </span>
          {open ? (
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          ) : (
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          )}
        </div>
      </button>

      {open && (
        <div className="border-t border-border bg-muted/20 px-4 py-3 space-y-3">
          {/* Error message if failed */}
          {result.status === "failed" && result.error && (
            <p className="text-xs text-destructive bg-destructive/10 rounded-lg px-3 py-2">
              {result.error}
            </p>
          )}

          {/* Findings list */}
          {result.findings.length === 0 ? (
            <p className="text-xs text-muted-foreground">No findings from this agent.</p>
          ) : (
            <div className="space-y-2">
              {result.findings.map((f) => (
                <div
                  key={f.finding_id}
                  className="rounded-lg border border-border bg-card px-3 py-2.5 space-y-1"
                >
                  <div className="flex items-start gap-2">
                    <Badge className={`text-xs flex-shrink-0 ${SEVERITY_BADGE[f.severity]}`}>
                      {f.severity}
                    </Badge>
                    <p className="text-sm font-medium leading-snug">{f.title}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">{f.description}</p>
                  {(f.cwe_ids.length > 0 || f.cve_ids.length > 0) && (
                    <div className="flex gap-1.5 flex-wrap">
                      {f.cwe_ids.map((id) => (
                        <span key={id} className="text-[10px] bg-muted rounded px-1.5 py-0.5">
                          {id}
                        </span>
                      ))}
                      {f.cve_ids.map((id) => (
                        <span key={id} className="text-[10px] bg-orange-100 dark:bg-orange-950/40 text-orange-700 dark:text-orange-400 rounded px-1.5 py-0.5">
                          {id}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface AgentResultsPanelProps {
  agentResults: AgentExecutionResult[];
}

export function AgentResultsPanel({ agentResults }: AgentResultsPanelProps) {
  if (agentResults.length === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center py-8">No agent results available.</p>
    );
  }

  return (
    <div className="space-y-2">
      {agentResults.map((r) => (
        <AgentRow key={r.agent_id} result={r} />
      ))}
    </div>
  );
}
