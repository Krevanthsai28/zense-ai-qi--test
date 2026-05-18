"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, CheckCircle2, XCircle, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { AgentExecutionResult, FindingSeverity } from "../types";

const SEVERITY_BADGE: Record<FindingSeverity, string> = {
  critical: "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400",
  high: "bg-orange-100 text-orange-700 dark:bg-orange-950/40 dark:text-orange-400",
  medium: "bg-yellow-100 text-yellow-700 dark:bg-yellow-950/40 dark:text-yellow-400",
  low: "bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400",
  info: "bg-slate-100 text-slate-700 dark:bg-slate-900/40 dark:text-slate-400",
};

function OutputSection({
  title,
  value,
  defaultOpen = false,
}: {
  title: string;
  value: unknown;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  const renderValue = (v: unknown): React.ReactNode => {
    if (v === null || v === undefined) return <span className="text-muted-foreground">—</span>;
    if (typeof v === "string") return <p className="text-muted-foreground whitespace-pre-wrap">{v}</p>;
    if (typeof v === "number" || typeof v === "boolean") return <span>{String(v)}</span>;
    if (Array.isArray(v)) {
      if (v.length === 0) return <span className="text-muted-foreground">None</span>;
      if (typeof v[0] === "string") {
        return (
          <ul className="list-disc list-inside space-y-0.5 text-muted-foreground text-xs">
            {v.map((item, i) => <li key={i}>{String(item)}</li>)}
          </ul>
        );
      }
      return (
        <div className="space-y-2">
          {v.map((item, i) => (
            <div key={i} className="rounded-lg border border-border bg-muted/20 p-3 text-xs space-y-1">
              {typeof item === "object" && item !== null
                ? Object.entries(item as Record<string, unknown>).map(([k, val]) => (
                    <div key={k} className="flex gap-2">
                      <span className="font-medium text-muted-foreground min-w-[120px] capitalize">
                        {k.replace(/_/g, " ")}:
                      </span>
                      <span className="text-foreground">{typeof val === "object" ? JSON.stringify(val) : String(val ?? "—")}</span>
                    </div>
                  ))
                : <span>{String(item)}</span>}
            </div>
          ))}
        </div>
      );
    }
    if (typeof v === "object") {
      return (
        <div className="space-y-1 text-xs">
          {Object.entries(v as Record<string, unknown>).map(([k, val]) => (
            <div key={k} className="flex gap-2">
              <span className="font-medium text-muted-foreground min-w-[140px] capitalize">
                {k.replace(/_/g, " ")}:
              </span>
              <span className="text-foreground">{typeof val === "object" ? JSON.stringify(val) : String(val ?? "—")}</span>
            </div>
          ))}
        </div>
      );
    }
    return <span>{String(v)}</span>;
  };

  return (
    <div className="border-b border-border last:border-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2 py-3 px-1 text-sm font-medium text-left hover:text-red-600 transition-colors"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        {title}
      </button>
      {open && <div className="pb-4 px-1 text-sm">{renderValue(value)}</div>}
    </div>
  );
}

interface AgentOutputTabProps {
  result: AgentExecutionResult;
}

export function AgentOutputTab({ result }: AgentOutputTabProps) {
  // Metrics row
  const duration = result.started_at && result.finished_at
    ? ((new Date(result.finished_at).getTime() - new Date(result.started_at).getTime()) / 1000).toFixed(1)
    : "—";

  const severityCounts = result.findings.reduce(
    (acc, f) => {
      acc[f.severity] = (acc[f.severity] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  // Output sections (skip internal keys)
  const outputSections = Object.entries(result.outputs).filter(
    ([k]) => !["_internal", "metadata", "prompt_used"].includes(k),
  );

  return (
    <div className="space-y-4">
      {/* Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-lg border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Status</p>
          <div className="flex items-center gap-1.5 mt-1">
            {result.status === "completed" ? (
              <CheckCircle2 className="w-4 h-4 text-green-500" />
            ) : (
              <XCircle className="w-4 h-4 text-destructive" />
            )}
            <span className="text-sm font-semibold capitalize">{result.status}</span>
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Findings</p>
          <p className="text-lg font-bold mt-1">{result.findings.length}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Duration</p>
          <div className="flex items-center gap-1.5 mt-1">
            <Clock className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="text-sm font-semibold">{duration}s</span>
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground">Severity</p>
          <div className="flex gap-1 mt-1 flex-wrap">
            {(["critical", "high", "medium", "low", "info"] as FindingSeverity[]).map((s) =>
              severityCounts[s] ? (
                <Badge key={s} className={`text-[10px] ${SEVERITY_BADGE[s]}`}>
                  {severityCounts[s]} {s}
                </Badge>
              ) : null,
            )}
            {result.findings.length === 0 && <span className="text-xs text-muted-foreground">None</span>}
          </div>
        </div>
      </div>

      {/* Error */}
      {result.status === "failed" && result.error && (
        <div className="text-xs text-destructive bg-destructive/10 rounded-lg px-3 py-2">
          {result.error}
        </div>
      )}

      {/* Findings */}
      {result.findings.length > 0 && (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 bg-muted/30 border-b border-border">
            <h4 className="text-sm font-semibold">Findings</h4>
          </div>
          <div className="divide-y divide-border">
            {result.findings.map((f) => (
              <div key={f.finding_id} className="px-4 py-3 space-y-1">
                <div className="flex items-start gap-2">
                  <Badge className={`text-xs flex-shrink-0 ${SEVERITY_BADGE[f.severity]}`}>
                    {f.severity}
                  </Badge>
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{f.title}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{f.description}</p>
                  </div>
                </div>
                {f.remediation && (
                  <p className="text-xs text-muted-foreground pl-12">
                    <span className="font-medium">Fix:</span> {f.remediation}
                  </p>
                )}
                {(f.cwe_ids.length > 0 || f.cve_ids.length > 0) && (
                  <div className="flex gap-1.5 flex-wrap pl-12">
                    {f.cwe_ids.map((id) => (
                      <span key={id} className="text-[10px] bg-muted rounded px-1.5 py-0.5">{id}</span>
                    ))}
                    {f.cve_ids.map((id) => (
                      <span key={id} className="text-[10px] bg-orange-100 dark:bg-orange-950/40 text-orange-700 dark:text-orange-400 rounded px-1.5 py-0.5">{id}</span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Output Sections */}
      {outputSections.length > 0 && (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 bg-muted/30 border-b border-border">
            <h4 className="text-sm font-semibold">Agent Outputs</h4>
          </div>
          <div className="px-4">
            {outputSections.map(([key, value]) => (
              <OutputSection
                key={key}
                title={key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                value={value}
              />
            ))}
          </div>
        </div>
      )}

      {result.findings.length === 0 && outputSections.length === 0 && (
        <p className="text-sm text-muted-foreground text-center py-8">
          No findings or outputs from this agent.
        </p>
      )}
    </div>
  );
}
