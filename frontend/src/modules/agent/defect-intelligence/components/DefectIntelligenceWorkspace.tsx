"use client";

import { useState, useRef, useEffect } from "react";
import { AlertTriangle, RotateCcw, Settings2, Sparkles, ChevronDown, Brain } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LLMProviderModelPicker, getDefaultLLMPickerValue, LLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import { LLMConfigWarning } from "@/components/ui/llm-config-warning";
import { KnowledgeBaseMultiSelect } from "@/components/knowledge";
import type { KnowledgeBase } from "@/components/knowledge";
import { cn } from "@/lib/utils";
import { useDefectIntelligence } from "../hooks/use-defect-intelligence";
import { InputPanel } from "./InputPanel";
import { ProgressDisplay } from "./ProgressDisplay";
import { ResultsDashboard } from "./ResultsDashboard";
import { getAgentIcon } from "../../agent-icons";
import { fetchKBProjects } from "../services/defect-intelligence.service";
import type { AnalysisConfig, AnalysisResult } from "../types";
import { DEFAULT_CONFIG } from "../types";

const fetchKbForSelector = async (): Promise<KnowledgeBase[]> => {
  const projects = await fetchKBProjects();
  return projects.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    domain: p.domain,
    document_count: p.document_count ?? 0,
  }));
};

export function DefectIntelligenceWorkspace() {
  const { status, progress, result, error, run, cancel, reset } = useDefectIntelligence();
  const { Icon, gradient } = getAgentIcon("defect-intelligence");
  const [showSettings, setShowSettings] = useState(false);
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);
  const [config, setConfig] = useState<AnalysisConfig>(DEFAULT_CONFIG);
  const settingsRef = useRef<HTMLDivElement>(null);
  const knowledgeRef = useRef<HTMLDivElement>(null);

  // LLM config state using shared picker
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>(
    getDefaultLLMPickerValue() ?? { providerId: "", model: "", temperature: 0.3 }
  );

  // Close settings popover when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(event.target as Node)) {
        setShowSettings(false);
      }
      if (knowledgeRef.current && !knowledgeRef.current.contains(event.target as Node)) {
        setShowKnowledgePanel(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleAnalyse = (files: File[]) => {
    run(files, {
      ...config,
      llm_model: llmPicker.model,
      llm_temperature: llmPicker.temperature,
      providerId: llmPicker.providerId,
    });
  };

  const kbProjectIds = config.kb_project_ids ?? [];

  return (
    <div className="space-y-6">
      {/* LLM Configuration Warning */}
      <LLMConfigWarning />

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">Defect Intelligence</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            Upload test execution reports to uncover root causes, cluster failure
            patterns, and get actionable remediation strategies powered by AI.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Knowledge Context Popover — mirrors DeepSpeci pattern */}
          {status === "idle" && (
            <div className="relative" ref={knowledgeRef}>
              <Button
                variant={showKnowledgePanel ? "secondary" : "outline"}
                size="sm"
                onClick={() => {
                  setShowKnowledgePanel(!showKnowledgePanel);
                  if (showSettings) setShowSettings(false);
                }}
                className={cn(
                  "gap-1.5 group/kb",
                  kbProjectIds.length > 0 && "border-purple-500/50 hover:border-purple-400"
                )}
              >
                <Brain className={cn(
                  "w-3.5 h-3.5 transition-colors",
                  showKnowledgePanel
                    ? "text-purple-300"
                    : kbProjectIds.length > 0
                      ? "text-purple-500 group-hover/kb:text-purple-300"
                      : "text-muted-foreground group-hover/kb:text-foreground"
                )} />
                <span className="hidden sm:inline">Knowledge</span>
                {kbProjectIds.length > 0 && (
                  <span className="ml-1 px-1.5 py-0.5 text-xs bg-purple-500 group-hover/kb:bg-purple-400 text-white rounded-full transition-colors">
                    {kbProjectIds.length}
                  </span>
                )}
                <ChevronDown className={cn("w-3 h-3 transition-transform", showKnowledgePanel && "rotate-180")} />
              </Button>

              {showKnowledgePanel && (
                <div className="absolute left-0 top-full mt-2 w-[420px] rounded-xl border border-border bg-card shadow-lg z-50 p-4 space-y-3">
                  <div className="flex items-center gap-2 pb-2 border-b border-border">
                    <Brain className="w-4 h-4 text-purple-500" />
                    <span className="text-sm font-medium">Knowledge Settings</span>
                  </div>
                  <KnowledgeBaseMultiSelect
                    selectedIds={kbProjectIds}
                    onChange={(ids) =>
                      setConfig((prev) => ({
                        ...prev,
                        kb_project_ids: ids,
                        kb_enabled: ids.length > 0,
                      }))
                    }
                    disabled={false}
                    fetchProjects={fetchKbForSelector}
                  />
                  <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                    Selected knowledge bases bias clustering and root-cause analysis with known defect patterns.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* LLM Settings: editable dropdown on idle, read-only label otherwise */}
          {status === "idle" ? (
            <div className="relative" ref={settingsRef}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setShowSettings(!showSettings);
                  if (showKnowledgePanel) setShowKnowledgePanel(false);
                }}
                className="gap-1.5"
              >
                <LLMStatusDot providerId={llmPicker.providerId} model={llmPicker.model} />
                <span className="hidden sm:inline">{llmPicker.model || "Select model"}</span>
                <ChevronDown className="w-3 h-3" />
              </Button>

              {/* Settings Popover */}
              {showSettings && (
                <div className="absolute right-0 top-full mt-2 w-72 rounded-xl border border-border bg-card shadow-lg z-50 p-4 space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-border">
                    <Settings2 className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm font-medium">AI Settings</span>
                  </div>

                  {/* LLM Provider + Model + Temperature */}
                  <LLMProviderModelPicker
                    value={llmPicker}
                    onChange={setLlmPicker}
                  />

                  <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                    These settings apply to the defect analysis in this session.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-muted/50 text-sm text-muted-foreground">
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{llmPicker.model || "No model"}</span>
            </div>
          )}

          {(status === "complete" || status === "error") && (
            <Button variant="outline" size="sm" onClick={reset}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              New Analysis
            </Button>
          )}
        </div>
      </div>

      {/* ── State machine ── */}

      {status === "idle" && (
        <InputPanel onAnalyse={handleAnalyse} disabled={false} />
      )}

      {status === "running" && (
        <ProgressDisplay
          stage={progress.stage}
          percent={progress.percent}
          onCancel={cancel}
        />
      )}

      {status === "complete" && result && (
        <ResultsDashboard result={{
          success: true,
          htmlReport: result.reports?.html ?? "",
          markdownReport: result.reports?.markdown ?? "",
          analysis: {
            summary: {
              totalCases: result.summary?.total ?? 0,
              passed: result.summary?.passed ?? 0,
              failed: result.summary?.failed ?? 0,
              blocked: result.summary?.blocked ?? 0,
              passRate: result.summary?.pass_rate ?? 0,
              observation: result.summary?.observation ?? "",
            },
            issueCategories: (result.categories ?? []).map((c) => ({
              category: c.category,
              count: c.count,
              percentage: c.percentage,
              description: c.description,
            })),
            failureClusters: (result.clusters ?? []).map((c, i) => {
              // Test cases may be strings (old) or objects (new)
              const testCases = (c.affected_test_cases ?? []).map((tc: string | { name: string; status?: string; error?: string; scenario?: string }) =>
                typeof tc === "string"
                  ? { name: tc, status: "Failed", scenario: "", error: "" }
                  : { name: tc.name || "Unknown", status: tc.status || "Failed", scenario: tc.scenario || "", error: tc.error || "" }
              );
              return {
                id: `cluster-${i}`,
                label: c.name,
                count: c.affected_count,
                rootCause: c.root_cause,
                category: c.category,
                issueCategory: c.category,
                needsReview: c.needs_review ?? false,
                isUnclustered: c.is_unclustered ?? false,
                testCases,
                suggestedFix: c.recommended_fix,
                examples: [],
                impactLevel: c.severity,
                percentOfFailures: c.percent_of_failures ?? 0,
                percentOfTotal: c.percent_of_total ?? 0,
              };
            }),
            errorPatterns: (result.error_patterns ?? []).map((p) => ({
              pattern: p.pattern,
              count: p.occurrences,
              affectedTests: [],
            })),
            moduleHotspots: (result.module_hotspots ?? []).map((h) => {
              const totalFailed = result.summary?.failed || 1;
              return {
                module: h.module,
                failureCount: h.failure_count,
                percentage: Math.round((h.failure_count / totalFailed) * 100),
              };
            }),
            keyTakeaways: {
              primaryFailureModes: result.takeaways?.primary_failure_modes ?? [],
              systemicAnalysis: (result.takeaways?.systemic_analysis ?? []).join("; "),
              qualityRiskHotspots: (result.takeaways?.quality_risk_hotspots ?? []).join("; "),
            },
            recommendations: {
              quickWins: result.recommendations?.quick_wins ?? [],
              sprintFocus: result.recommendations?.sprint_focus ?? [],
              mediumTerm: result.recommendations?.medium_term ?? [],
            },
            priorityMatrix: result.priority_matrix ?? { critical: [], high: [], medium: [], ongoing: [] },
            aiMetadata: result.ai_metadata ?? undefined,
          },
          __rawResult: result,
        }} reportName="defect-intelligence" />
      )}

      {status === "error" && (
        <div className="flex flex-col items-center justify-center py-16 space-y-4">
          <div className="w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-destructive" />
          </div>
          <div className="text-center space-y-1">
            <p className="font-medium">Analysis failed</p>
            <p className="text-sm text-muted-foreground max-w-sm">{error}</p>
          </div>
          <Button variant="outline" onClick={reset}>
            Try Again
          </Button>
        </div>
      )}

      {status === "cancelled" && (
        <div className="flex flex-col items-center justify-center py-16 space-y-4">
          <p className="font-medium text-muted-foreground">Analysis cancelled</p>
          <Button variant="outline" onClick={reset}>
            Start Over
          </Button>
        </div>
      )}
    </div>
  );
}
