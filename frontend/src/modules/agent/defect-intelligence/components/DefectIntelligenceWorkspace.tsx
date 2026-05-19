"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, RotateCcw, Settings2, Sparkles, ChevronDown, Brain, ArrowLeft, FolderOpen, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LLMProviderModelPicker, getDefaultLLMPickerValue, LLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import { LLMConfigWarning } from "@/components/ui/llm-config-warning";
import { KnowledgeBaseMultiSelect, KnowledgePopover } from "@/components/knowledge";
import type { KnowledgeBase } from "@/components/knowledge";
import { cn } from "@/lib/utils";
import { useDefectIntelligence } from "../hooks/use-defect-intelligence";
import { InputPanel } from "./InputPanel";
import { PipelineInputPanel } from "./PipelineInputPanel";
import { ProgressDisplay } from "./ProgressDisplay";
import { ResultsDashboard } from "./ResultsDashboard";
import { getAgentIcon } from "../../agent-icons";
import { fetchKBProjects } from "../services/defect-intelligence.service";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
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
  const { status, progress, result, error, run, cancel, reset, setResult } = useDefectIntelligence();
  const { Icon, gradient } = getAgentIcon("defect-intelligence");
  const [showSettings, setShowSettings] = useState(false);
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);
  const [config, setConfig] = useState<AnalysisConfig>(DEFAULT_CONFIG);
  const settingsRef = useRef<HTMLDivElement>(null);
  const knowledgeRef = useRef<HTMLDivElement>(null);

  const router = useRouter();
  // Pipeline upstream from auto-playpilot:execution
  const { context: pipelineContext, getInputFromPreviousAgent, getOwnOutput, saveOutput, validateOutput, completePipeline, backUrl, clearContext, hydrated } = usePipelineContext();

  const handleBackToProject = () => {
    if (pipelineContext) {
      clearContext();
      router.push(backUrl);
    } else {
      router.push("/agents/defect-intelligence");
    }
  };
  const upstreamOutput = useMemo(() => {
    if (!pipelineContext) return null;
    return getInputFromPreviousAgent("defect-intelligence");
  }, [pipelineContext, getInputFromPreviousAgent]);
  const upstreamData = upstreamOutput?.data as
    | {
        configId?: string;
        executionId?: string;
        framework?: string;
        browser?: string;
        status?: string;
        totals?: { total?: number; passed?: number; failed?: number; skipped?: number; flaky?: number };
        durationMs?: number;
        reportUrl?: string;
        logUrl?: string;
        summaryUrl?: string;
      }
    | undefined;
  const [useManualInput, setUseManualInput] = useState(false);
  const hasLoadedViewResults = useRef(false);

  // Load saved results when opened in viewResults mode (e.g. "View" button from pipeline page)
  useEffect(() => {
    if (hydrated && pipelineContext?.viewResults && !hasLoadedViewResults.current) {
      hasLoadedViewResults.current = true;
      const saved = getOwnOutput("defect-intelligence");
      if (saved?.data) {
        const d = saved.data as {
          summary?: AnalysisResult["summary"];
          categories?: AnalysisResult["categories"];
          clusters?: AnalysisResult["clusters"];
          error_patterns?: AnalysisResult["error_patterns"];
          module_hotspots?: AnalysisResult["module_hotspots"];
          takeaways?: AnalysisResult["takeaways"];
          recommendations?: AnalysisResult["recommendations"];
          priorityMatrix?: AnalysisResult["priority_matrix"];
          ai_metadata?: AnalysisResult["ai_metadata"];
          reports?: { html?: string; markdown?: string };
        };
        setResult({
          summary: d.summary ?? { total: 0, passed: 0, failed: 0, blocked: 0, skipped: 0, pass_rate: 0, observation: "" },
          categories: d.categories ?? [],
          clusters: d.clusters ?? [],
          error_patterns: d.error_patterns ?? [],
          module_hotspots: d.module_hotspots ?? [],
          takeaways: d.takeaways ?? { primary_failure_modes: [], systemic_analysis: [], quality_risk_hotspots: [] },
          recommendations: d.recommendations ?? { quick_wins: [], sprint_focus: [], medium_term: [] },
          priority_matrix: d.priorityMatrix ?? { critical: [], high: [], medium: [], ongoing: [] },
          ai_metadata: d.ai_metadata,
          reports: { html: d.reports?.html ?? "", markdown: d.reports?.markdown ?? "" },
          pattern_analysis: { common_patterns: [], unique_failures: [] },
          raw_analysis: "",
        } as unknown as AnalysisResult);
      }
    }
  }, [hydrated, pipelineContext?.viewResults, getOwnOutput, setResult]);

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

  // Defect Intelligence is the LAST agent in the standard pipeline. When
  // analysis succeeds and we're in a pipeline run, persist the result so
  // the project page can show a "View" entry on the DI card, and surface
  // a "Mark as Done" CTA that completes the pipeline.
  const savedOnceRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pipelineContext) return;
    if (pipelineContext.viewResults) return; // Don't re-save when viewing
    if (status !== "complete" || !result) return;
    // De-dupe by the result identity so a re-render doesn't re-save.
    const key = JSON.stringify(result.summary ?? {}) + (result.reports?.html?.length ?? 0);
    if (savedOnceRef.current === key) return;
    savedOnceRef.current = key;
    try {
      saveOutput(
        "defect-intelligence",
        {
          summary: result.summary,
          categories: result.categories,
          clusters: result.clusters,
          error_patterns: result.error_patterns,
          module_hotspots: result.module_hotspots,
          takeaways: result.takeaways,
          recommendations: result.recommendations,
          priorityMatrix: result.priority_matrix,
          ai_metadata: result.ai_metadata,
          reports: {
            html: result.reports?.html ?? "",
            markdown: result.reports?.markdown ?? "",
          },
        },
        false, // user must click Mark as Done to validate
      );
    } catch {
      // saveOutput already logs internally
    }
  }, [pipelineContext, status, result, saveOutput]);


  return (
    <div className="space-y-6">
      {/* LLM Configuration Warning */}
      <LLMConfigWarning />

      {/* Pipeline back banner — mirrors auto-playpilot/casegeni convention */}
      {pipelineContext && (
        <div className="flex items-center gap-3 p-3 rounded-lg bg-primary/5 border border-primary/20">
          <Button variant="ghost" size="sm" onClick={handleBackToProject} className="gap-2 text-primary hover:text-primary/80 hover:bg-primary/10">
            <ArrowLeft className="w-4 h-4" />
            Back to Project
          </Button>
          <div className="h-4 w-px bg-border" />
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <FolderOpen className="w-4 h-4" />
            <span>{pipelineContext.projectName}</span>
          </div>
        </div>
      )}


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

              <KnowledgePopover
                open={showKnowledgePanel}
                onClose={() => setShowKnowledgePanel(false)}
                anchorRef={knowledgeRef}
              >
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
              </KnowledgePopover>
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
        upstreamData && upstreamData.reportUrl && !useManualInput ? (
          <PipelineInputPanel
            upstream={upstreamData}
            onAnalyse={handleAnalyse}
            onUseManualInput={() => setUseManualInput(true)}
            disabled={false}
          />
        ) : (
          <>
            {upstreamData && upstreamData.reportUrl && useManualInput && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <p className="text-sm text-amber-800 dark:text-amber-300 flex-1">
                  You are using manual upload. Pipeline input from Test Execution is still available.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setUseManualInput(false)}
                  className="shrink-0 gap-1.5 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/30"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Use Pipeline Input
                </Button>
              </div>
            )}
            <InputPanel onAnalyse={handleAnalyse} disabled={false} />
          </>
        )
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

      {/* Pipeline completion — DI is the LAST agent. Show a Mark as Done
          CTA so the user explicitly validates DI's output and finishes
          the run, matching the convention used by other final-step
          agents. Hidden when not in a pipeline run or when viewing previous results. */}
      {status === "complete" && result && pipelineContext && !pipelineContext.viewResults && (
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="font-medium text-primary">Pipeline Complete!</h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                Mark this defect analysis as validated and return to your project.
              </p>
            </div>
            <Button
              onClick={() => {
                try {
                  validateOutput("defect-intelligence");
                  completePipeline();
                } finally {
                  router.push(backUrl);
                }
              }}
              className="gap-2 shrink-0"
            >
              <CheckCircle2 className="w-4 h-4" />
              Mark as Done
            </Button>
          </div>
        </div>
      )}

      {/* View mode — show a simple "Back to Project" CTA when viewing saved results */}
      {status === "complete" && result && pipelineContext?.viewResults && (
        <div className="rounded-xl border border-green-200 dark:border-green-800 bg-green-50/50 dark:bg-green-950/20 p-5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
              <div>
                <h3 className="font-medium text-green-800 dark:text-green-300">Analysis Validated</h3>
                <p className="text-sm text-muted-foreground mt-0.5">
                  This defect analysis has been completed and validated.
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              onClick={handleBackToProject}
              className="gap-2 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Project
            </Button>
          </div>
        </div>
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
