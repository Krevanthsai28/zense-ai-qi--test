"use client";

import { useState, useMemo } from "react";
import {
  LayoutDashboard, AlertTriangle, ListChecks, FileText,
  Radar, Target, ScanLine, Globe, Bug, Package, Search, Shield, Zap,
} from "lucide-react";
import { RiskOverview } from "./RiskOverview";
import { FindingsTable } from "./FindingsTable";
import { RemediationBacklog } from "./RemediationBacklog";
import { StrategyTab } from "./StrategyTab";
import { AgentOutputTab } from "./AgentOutputTab";
import type { PipelineReport, SecureXiAgentId } from "../types";
import type { LucideIcon } from "lucide-react";

const AGENT_TAB_ICONS: Record<string, LucideIcon> = {
  asset_discovery: Radar,
  threat_modeling: Target,
  sast_dast_orchestration: ScanLine,
  api_vulnerability_testing: Globe,
  fuzzing_pentest_automation: Bug,
  dependency_cve_analysis: Package,
  recon: Search,
  zap_scan: Zap,
  nuclei_scan: Shield,
  burp_scan: Shield,
  api_fuzz: Bug,
  findings_analysis: ListChecks,
};

const AGENT_TAB_LABELS: Record<string, string> = {
  asset_discovery: "Asset Discovery",
  threat_modeling: "Threat Modeling",
  sast_dast_orchestration: "SAST / DAST",
  api_vulnerability_testing: "API Testing",
  fuzzing_pentest_automation: "Fuzzing",
  dependency_cve_analysis: "CVE Analysis",
  recon: "Recon",
  zap_scan: "ZAP Scan",
  nuclei_scan: "Nuclei Scan",
  burp_scan: "Burp Scan",
  api_fuzz: "API Fuzz",
  findings_analysis: "Findings Analysis",
};

type TabId = "overview" | "findings" | "remediation" | "strategy" | SecureXiAgentId;

interface TabDef {
  id: TabId;
  label: string;
  icon: LucideIcon;
  count?: number;
}

interface AnalysisReportProps {
  report: PipelineReport;
  selectedAgents: SecureXiAgentId[];
}

export function AnalysisReport({ report, selectedAgents }: AnalysisReportProps) {
  const tabs = useMemo(() => {
    const result: TabDef[] = [];

    // Always: Overview
    result.push({ id: "overview", label: "Overview", icon: LayoutDashboard });

    // Always: Findings (aggregated)
    result.push({
      id: "findings",
      label: "Findings",
      icon: AlertTriangle,
      count: report.total_findings,
    });

    // Per-agent tabs — only for agents that were selected AND have results
    for (const agentId of selectedAgents) {
      // Skip strategy and remediation — they get their own dedicated tabs
      if (agentId === "security_strategy" || agentId === "remediation_dashboarding") continue;

      const agentResult = report.agent_results?.find((r) => r.agent_id === agentId);
      if (!agentResult) continue;

      result.push({
        id: agentId,
        label: AGENT_TAB_LABELS[agentId] ?? agentId,
        icon: AGENT_TAB_ICONS[agentId] ?? AlertTriangle,
        count: agentResult.findings.length || undefined,
      });
    }

    // Auto-added agents with results (findings_analysis)
    const findingsAnalysis = report.agent_results?.find((r) => r.agent_id === "findings_analysis");
    if (findingsAnalysis && !selectedAgents.includes("findings_analysis")) {
      result.push({
        id: "findings_analysis",
        label: "Findings Analysis",
        icon: ListChecks,
        count: findingsAnalysis.findings.length || undefined,
      });
    }

    // Remediation tab — if agent ran
    const hasRemediation = report.agent_results?.some((r) => r.agent_id === "remediation_dashboarding");
    if (hasRemediation && report.remediation_backlog.length > 0) {
      result.push({
        id: "remediation",
        label: "Remediation",
        icon: ListChecks,
        count: report.remediation_backlog.length,
      });
    }

    // Strategy tab — only if selected and has results
    const strategyResult = report.agent_results?.find((r) => r.agent_id === "security_strategy");
    if (selectedAgents.includes("security_strategy") && strategyResult) {
      result.push({ id: "strategy", label: "Strategy Studio", icon: FileText });
    }

    return result;
  }, [report, selectedAgents]);

  const [activeTab, setActiveTab] = useState<TabId>("overview");

  // Ensure active tab is valid
  const currentTab = tabs.some((t) => t.id === activeTab) ? activeTab : "overview";

  // Get agent result for agent tabs
  const getAgentResult = (id: string) => report.agent_results?.find((r) => r.agent_id === id);

  return (
    <div className="space-y-4">
      {/* Tab bar */}
      <div className="flex border-b border-border gap-1 overflow-x-auto">
        {tabs.map(({ id, label, icon: Icon, count }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
              currentTab === id
                ? "border-red-500 text-red-600 dark:text-red-400"
                : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/30"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
            {count !== undefined && count > 0 && (
              <span className="ml-0.5 text-xs bg-muted rounded-full px-1.5 py-0.5">
                {count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab panels */}
      {currentTab === "overview" && <RiskOverview report={report} />}
      {currentTab === "findings" && <FindingsTable agentResults={report.agent_results ?? []} />}
      {currentTab === "remediation" && <RemediationBacklog items={report.remediation_backlog} />}
      {currentTab === "strategy" && (() => {
        const strategyAgent = getAgentResult("security_strategy");
        return strategyAgent ? <StrategyTab outputs={strategyAgent.outputs} /> : null;
      })()}

      {/* Agent-specific tabs */}
      {currentTab !== "overview" &&
        currentTab !== "findings" &&
        currentTab !== "remediation" &&
        currentTab !== "strategy" && (() => {
          const agentResult = getAgentResult(currentTab);
          return agentResult ? <AgentOutputTab result={agentResult} /> : (
            <p className="text-sm text-muted-foreground text-center py-8">
              No results available for this agent.
            </p>
          );
        })()}
    </div>
  );
}
