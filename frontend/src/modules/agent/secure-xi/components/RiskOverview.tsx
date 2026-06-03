"use client";

import { ShieldAlert, ShieldCheck, Clock, Cpu } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { PipelineReport, FindingSeverity } from "../types";

const SEVERITY_COLORS: Record<FindingSeverity, string> = {
  critical: "bg-red-500",
  high: "bg-orange-500",
  medium: "bg-yellow-500",
  low: "bg-blue-500",
  info: "bg-slate-400",
};

const SEVERITY_TEXT: Record<FindingSeverity, string> = {
  critical: "text-red-600 dark:text-red-400",
  high: "text-orange-600 dark:text-orange-400",
  medium: "text-yellow-600 dark:text-yellow-400",
  low: "text-blue-600 dark:text-blue-400",
  info: "text-slate-600 dark:text-slate-400",
};

const SEVERITY_BG: Record<FindingSeverity, string> = {
  critical: "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800",
  high: "bg-orange-50 dark:bg-orange-950/30 border-orange-200 dark:border-orange-800",
  medium: "bg-yellow-50 dark:bg-yellow-950/30 border-yellow-200 dark:border-yellow-800",
  low: "bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800",
  info: "bg-slate-50 dark:bg-slate-950/30 border-slate-200 dark:border-slate-800",
};

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}m ${s}s`;
}

interface RiskOverviewProps {
  report: PipelineReport;
}

export function RiskOverview({ report }: RiskOverviewProps) {
  const { correlated_risk, findings_by_severity, total_findings, agent_results, duration_seconds } = report;
  const sev = correlated_risk.severity;
  const score = Math.round(correlated_risk.score);

  // Build severity bar data
  const severities: FindingSeverity[] = ["critical", "high", "medium", "low", "info"];
  const maxCount = Math.max(...severities.map((s) => findings_by_severity[s] ?? 0), 1);

  const completedAgents = (agent_results ?? []).filter((a) => a.status === "completed").length;
  const failedAgents = (agent_results ?? []).filter((a) => a.status === "failed").length;

  return (
    <div className="space-y-6">
      {/* Top metric tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Risk Score */}
        <Card className={`border ${SEVERITY_BG[sev]}`}>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5" />
              Risk Score
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className={`text-3xl font-bold ${SEVERITY_TEXT[sev]}`}>{score}</p>
            <p className={`text-xs font-semibold capitalize mt-0.5 ${SEVERITY_TEXT[sev]}`}>
              {sev} severity
            </p>
          </CardContent>
        </Card>

        {/* Total Findings */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              Total Findings
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{total_findings}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {findings_by_severity.critical} critical · {findings_by_severity.high} high
            </p>
          </CardContent>
        </Card>

        {/* Agents */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5" />
              Agents Run
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{completedAgents}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {failedAgents > 0 ? `${failedAgents} failed` : "all completed"}
            </p>
          </CardContent>
        </Card>

        {/* Duration */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              Duration
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{formatDuration(duration_seconds)}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {report.llm_provider ?? "—"} · {report.llm_model ?? "—"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Findings by severity bar chart */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Findings by Severity</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {severities.map((s) => {
            const count = findings_by_severity[s] ?? 0;
            const pct = Math.round((count / maxCount) * 100);
            return (
              <div key={s} className="flex items-center gap-3">
                <span className={`text-xs font-semibold capitalize w-14 ${SEVERITY_TEXT[s]}`}>
                  {s}
                </span>
                <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className={`h-full rounded-full ${SEVERITY_COLORS[s]} transition-all`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="text-xs font-semibold w-6 text-right">{count}</span>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Risk rationale */}
      {correlated_risk.rationale.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Risk Rationale</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {correlated_risk.rationale.map((r, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-red-500 flex-shrink-0" />
                  {r}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Run status */}
      <div className="flex items-center gap-2">
        <Badge
          className={
            report.run_status === "success"
              ? "bg-green-500 text-white"
              : report.run_status === "partial_success"
              ? "bg-yellow-500 text-white"
              : "bg-red-500 text-white"
          }
        >
          {report.run_status === "success"
            ? "All agents succeeded"
            : report.run_status === "partial_success"
            ? "Partial success"
            : "Run failed"}
        </Badge>
        <span className="text-xs text-muted-foreground">Run ID: {report.run_id}</span>
      </div>
    </div>
  );
}
