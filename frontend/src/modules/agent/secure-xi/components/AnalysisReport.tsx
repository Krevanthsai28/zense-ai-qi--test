"use client";

import { useState } from "react";
import { LayoutDashboard, Cpu, AlertTriangle, ListChecks, FileText } from "lucide-react";
import { RiskOverview } from "./RiskOverview";
import { AgentResultsPanel } from "./AgentResultsPanel";
import { FindingsTable } from "./FindingsTable";
import { RemediationBacklog } from "./RemediationBacklog";
import { StrategyTab } from "./StrategyTab";
import type { PipelineReport, CapabilityId } from "../types";

type Tab = "overview" | "agents" | "findings" | "remediation" | "strategy";

interface AnalysisReportProps {
  report: PipelineReport;
  selectedCapabilities: CapabilityId[];
}

export function AnalysisReport({ report, selectedCapabilities }: AnalysisReportProps) {
  const [tab, setTab] = useState<Tab>("overview");

  const hasStrategy = selectedCapabilities.includes("security-strategy");
  const strategyAgent = report.agent_results.find((a) => a.agent_id === "security_strategy");

  const TABS: Array<{ id: Tab; label: string; icon: React.ElementType; show: boolean }> = [
    { id: "overview", label: "Overview", icon: LayoutDashboard, show: true },
    { id: "agents", label: "Agents", icon: Cpu, show: true },
    { id: "findings", label: "Findings", icon: AlertTriangle, show: true },
    { id: "remediation", label: "Remediation", icon: ListChecks, show: true },
    { id: "strategy", label: "Strategy", icon: FileText, show: hasStrategy && !!strategyAgent },
  ];

  return (
    <div className="space-y-4">
      {/* Tab bar */}
      <div className="flex border-b border-border gap-1 overflow-x-auto">
        {TABS.filter((t) => t.show).map(({ id, label, icon: Icon }) => {
          const count =
            id === "agents"
              ? report.agent_results.length
              : id === "findings"
              ? report.total_findings
              : id === "remediation"
              ? report.remediation_backlog.length
              : undefined;

          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                tab === id
                  ? "border-red-500 text-red-600 dark:text-red-400"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/30"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
              {count !== undefined && (
                <span className="ml-0.5 text-xs bg-muted rounded-full px-1.5 py-0.5">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab panels */}
      {tab === "overview" && <RiskOverview report={report} />}
      {tab === "agents" && <AgentResultsPanel agentResults={report.agent_results} />}
      {tab === "findings" && <FindingsTable agentResults={report.agent_results} />}
      {tab === "remediation" && <RemediationBacklog items={report.remediation_backlog} />}
      {tab === "strategy" && strategyAgent && <StrategyTab outputs={strategyAgent.outputs} />}
    </div>
  );
}
