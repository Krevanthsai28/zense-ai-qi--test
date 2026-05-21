"use client";

import { useState, useMemo, useCallback } from "react";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Finding, FindingSeverity, AgentExecutionResult } from "../types";
import { AGENT_DISPLAY } from "../types";

const SEVERITY_BADGE: Record<FindingSeverity, string> = {
  critical: "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400 border-red-200 dark:border-red-800",
  high: "bg-orange-100 text-orange-700 dark:bg-orange-950/40 dark:text-orange-400 border-orange-200 dark:border-orange-800",
  medium: "bg-yellow-100 text-yellow-700 dark:bg-yellow-950/40 dark:text-yellow-400 border-yellow-200 dark:border-yellow-800",
  low: "bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400 border-blue-200 dark:border-blue-800",
  info: "bg-slate-100 text-slate-600 dark:bg-slate-900/40 dark:text-slate-400 border-slate-200 dark:border-slate-700",
};

const SEVERITY_ORDER: Record<FindingSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

interface FindingsTableProps {
  agentResults: AgentExecutionResult[];
}

export function FindingsTable({ agentResults }: FindingsTableProps) {
  const [severityFilter, setSeverityFilter] = useState("all");
  const [agentFilter, setAgentFilter] = useState("all");

  const allFindings: Finding[] = useMemo(
    () => agentResults.flatMap((r) => r.findings),
    [agentResults],
  );

  const agentIds = useMemo(
    () => [...new Set(allFindings.map((f) => f.agent_id))],
    [allFindings],
  );

  const categories = useMemo(
    () => [...new Set(allFindings.map((f) => f.category).filter(Boolean))],
    [allFindings],
  );
  void categories; // available for future filter

  const filtered = useMemo(() => {
    return allFindings
      .filter((f) => severityFilter === "all" || f.severity === severityFilter)
      .filter((f) => agentFilter === "all" || f.agent_id === agentFilter)
      .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  }, [allFindings, severityFilter, agentFilter]);

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleExpand = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  if (allFindings.length === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center py-8">No findings to display.</p>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <Select value={severityFilter} onValueChange={setSeverityFilter}>
          <SelectTrigger className="w-40">
            <SelectValue placeholder="All Severities" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Severities</SelectItem>
            <SelectItem value="critical">Critical</SelectItem>
            <SelectItem value="high">High</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="low">Low</SelectItem>
            <SelectItem value="info">Info</SelectItem>
          </SelectContent>
        </Select>

        <Select value={agentFilter} onValueChange={setAgentFilter}>
          <SelectTrigger className="w-52">
            <SelectValue placeholder="All Agents" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Agents</SelectItem>
            {agentIds.map((id) => (
              <SelectItem key={id} value={id}>
                {AGENT_DISPLAY[id]?.label ?? id}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <span className="text-sm text-muted-foreground self-center">
          {filtered.length} of {allFindings.length} findings
        </span>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 border-b border-border">
              <tr>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide w-24">
                  Severity
                </th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  Finding
                </th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide w-40 hidden md:table-cell">
                  Agent
                </th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide w-28 hidden lg:table-cell">
                  Category
                </th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide w-36 hidden lg:table-cell">
                  CWE / CVE
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((f) => {
                const isExpanded = expanded.has(f.finding_id);
                return (
                  <tr key={f.finding_id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3 align-top">
                      <Badge className={`text-xs capitalize border ${SEVERITY_BADGE[f.severity]}`}>
                        {f.severity}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium leading-snug">{f.title}</p>
                      <p className={`text-xs text-muted-foreground mt-0.5 ${isExpanded ? "" : "line-clamp-1"}`}>
                        {f.description}
                      </p>
                      {f.remediation && (
                        <p className={`text-xs text-green-700 dark:text-green-400 mt-1 ${isExpanded ? "" : "line-clamp-1"}`}>
                          <span className="font-medium">Fix:</span> {f.remediation}
                        </p>
                      )}
                      {(f.description.length > 120 || (f.remediation?.length ?? 0) > 80) && (
                        <button
                          type="button"
                          onClick={() => toggleExpand(f.finding_id)}
                          className="text-[11px] text-red-600 dark:text-red-400 hover:underline mt-1 font-medium"
                        >
                          {isExpanded ? "Show less" : "Show more"}
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top hidden md:table-cell">
                      <span className="text-xs text-muted-foreground">
                        {AGENT_DISPLAY[f.agent_id]?.label ?? f.agent_id}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-top hidden lg:table-cell">
                      <span className="text-xs text-muted-foreground capitalize">
                        {f.category?.replace(/_/g, " ") ?? "—"}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-top hidden lg:table-cell">
                      <div className="flex flex-col gap-1">
                        {f.cwe_ids.slice(0, 2).map((id) => (
                          <span key={id} className="text-[10px] bg-muted rounded px-1.5 py-0.5 w-fit">
                            {id}
                          </span>
                        ))}
                        {f.cve_ids.slice(0, 1).map((id) => (
                          <span key={id} className="text-[10px] bg-orange-100 dark:bg-orange-950/40 text-orange-700 dark:text-orange-400 rounded px-1.5 py-0.5 w-fit">
                            {id}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
