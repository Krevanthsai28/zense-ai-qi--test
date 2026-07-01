"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AlertCircle, ChevronLeft, Loader2, Brain, ChevronDown, ChartColumnBig, GitBranchPlus, ListChecks, Sparkles, Download, CheckCircle2, ArrowRight, Send, FileJson, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useImpactAnalyzer } from "../hooks/use-impact-analyzer";
import { InputPanel } from "./InputPanel";
import { ImpactedTestCasesPanel } from "./ImpactedTestCasesPanel";
import { SummaryPanel } from "./SummaryPanel";
import { GenerateTestCasesPanel } from "./GenerateTestCasesPanel";
import { TestCaseTreePanel } from "./TestCaseTreePanel";
import { KnowledgeBaseMultiSelect, KnowledgePopover } from "@/components/knowledge";
import { cn } from "@/lib/utils";
import type { AnalysisResult, CoverageGap, ImpactedTestCase, GeneratedTestCase } from "../types";
import type { SelectedConnectorInfo } from "@/components/knowledge";
import { fetchKBProjects, generateFromBDDScenarios } from "../services/impact-analyzer.service";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import type { AgentOutput } from "@/modules/project/services/pipeline-data.service";
import { getAgentDisplayName, getNextAgentInPipeline, resolveAgentRoute } from "@/modules/project/utils/agent-routes";
import { toast } from "sonner";

const TAB_CONFIG = {
  summary: {
    label: "Summary",
    icon: ChartColumnBig,
  },
  impacted: {
    label: "Impacted Tests",
    icon: ListChecks,
  },
  generate: {
    label: "Generated New Tests",
    icon: Sparkles,
  },
  tree: {
    label: "Tree View",
    icon: GitBranchPlus,
  },
  export: {
    label: "Export",
    icon: Download,
  },
} as const;

type ExportCaseItem = {
  key: string;
  testCaseId: string;
  title: string;
  type: "Impacted" | "New";
  priority: string;
  impactLevel?: string;
  details?: string;
  exportRow: CaseGeniExportRow;
};

type ExportFormat = "csv" | "json";

type CaseGeniExportRow = {
  test_case_id: string;
  story_id: string;
  ac_id: string;
  title: string;
  layer: string;
  test_type: string;
  scenario_type: string;
  non_functional_type: string;
  priority: string;
  priority_reason: string;
  automation_hint: string;
  execution_tags: string[];
  reviewer_grade: string;
  reviewer_score: string;
  preconditions: string[];
  test_data: string[];
  steps: string[];
  expected_result: string;
  gw_product: string;
  gw_functional_area: string;
  gw_level: string;
  gw_transaction_type: string;
  gw_state: string;
};

export function ImpactAnalyzerWorkspace() {
  const router = useRouter();
  const { status, progress, result, error, analyze, cancel, reset, setResult } = useImpactAnalyzer();
  const { context: pipelineContext, hydrated, backUrl, getOwnOutput, getRunHistory, saveOutput, updateOutput, validateOutput, completePipeline } = usePipelineContext();
  const [activeTab, setActiveTab] = useState("summary");
  const [previousResultsVisible, setPreviousResultsVisible] = useState(false);
  const [savedResults, setSavedResults] = useState<AnalysisResult | null>(null);
  const [runHistory, setRunHistory] = useState<AgentOutput[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [isGeneratingBDD, setIsGeneratingBDD] = useState(false);
  const [forcePipelineRunMode, setForcePipelineRunMode] = useState(false);
  const [selectedTreeCases, setSelectedTreeCases] = useState<{ existing: any[]; generated: any[] }>({ existing: [], generated: [] });
  const [isSelectionExportDialogOpen, setIsSelectionExportDialogOpen] = useState(false);
  const [selectedExportCaseKeys, setSelectedExportCaseKeys] = useState<Set<string>>(new Set());
  
  // Refs to track pipeline state
  const hasLoadedViewResults = useRef(false);
  const hasLoadedInitialOutput = useRef(false);
  const hasSavedResult = useRef(false);
  const isViewingPreviousResults = useRef(false);
  const runStartTime = useRef<number>(0);
  
  // Knowledge Base configuration
  const [config, setConfig] = useState<any>({
    kb_project_ids: ["global"],
    kb_enabled: true,
  });
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);
  const knowledgeRef = useRef<HTMLDivElement>(null);
  const isViewResultsMode = Boolean(pipelineContext?.viewResults) && !forcePipelineRunMode;

  // Load previous results from pipeline when viewResults is true — wait for hydration
  useEffect(() => {
    if (hydrated && isViewResultsMode && !hasLoadedViewResults.current) {
      hasLoadedViewResults.current = true;
      isViewingPreviousResults.current = true;
      const history = getRunHistory("impact-analyzer");
      setRunHistory(history);

      // If a specific run was requested, find and load it; otherwise load latest
      const targetRunId = pipelineContext?.selectedRunId;
      const target = targetRunId
        ? history.find(r => r.runId === targetRunId) ?? null
        : getOwnOutput("impact-analyzer");

      if (target?.data) {
        setSavedResults(target.data as AnalysisResult);
        setSelectedRunId(target.runId || null);
      }
    }
  }, [hydrated, isViewResultsMode, pipelineContext?.selectedRunId]);

  // Load latest saved pipeline output on regular open (non-view mode) so users
  // can continue without re-running the analysis.
  useEffect(() => {
    if (!hydrated || !pipelineContext || isViewResultsMode || hasLoadedInitialOutput.current) {
      return;
    }
    hasLoadedInitialOutput.current = true;

    const latest = getOwnOutput("impact-analyzer");
    if (!latest?.data) return;

    setSavedResults(latest.data as AnalysisResult);
    setSelectedRunId(latest.runId || null);
  }, [hydrated, pipelineContext, isViewResultsMode, getOwnOutput]);

  // Auto-save result when analysis completes (if running from pipeline)
  // Only save if we're running a new analysis, not viewing previous results
  useEffect(() => {
    if (status === "complete" && result && pipelineContext && !hasSavedResult.current && !isViewingPreviousResults.current) {
      hasSavedResult.current = true;
      // Save the FULL result to pipeline data (not validated yet - user can validate if needed)
      const _elapsedMs = runStartTime.current > 0 ? Date.now() - runStartTime.current : undefined;
      const runId = saveOutput("impact-analyzer", {
        _elapsedMs,
        ...result,
      }, false);
      if (runId) {
        setSelectedRunId(runId);
        // Update run history
        const history = getRunHistory("impact-analyzer");
        setRunHistory(history);
      }
    }
  }, [status, result, pipelineContext]);

  // Reset flags when starting a new analysis
  useEffect(() => {
    if (status === "running") {
      runStartTime.current = Date.now();
      hasSavedResult.current = false;
      isViewingPreviousResults.current = false;
    }
  }, [status]);

  // Load results from sessionStorage on mount
  useEffect(() => {
    const stored = sessionStorage.getItem("impact_analyzer_result");
    if (stored) {
      try {
        setSavedResults(JSON.parse(stored));
      } catch (e) {
        console.error("Failed to parse stored results:", e);
      }
    }
  }, []);

  // Save results to sessionStorage when they change
  useEffect(() => {
    if (result) {
      sessionStorage.setItem("impact_analyzer_result", JSON.stringify(result));
      setSavedResults(result);
    }
  }, [result]);

  const displayResult = result || savedResults;
  const isAnalyzing = status === "running";
  const isComplete = status === "complete";
  const hasError = status === "error";
  const exportableCases = useMemo<ExportCaseItem[]>(() => {
    if (!displayResult) return [];

    const toCaseGeniRowFromImpacted = (tc: ImpactedTestCase): CaseGeniExportRow => {
      const steps = Array.isArray(tc.test_steps) ? tc.test_steps : [];

      return {
        test_case_id: tc.test_case_id,
        story_id: (tc.linked_user_story_ids ?? []).join(" | "),
        ac_id: (tc.linked_acceptance_criteria_ids ?? []).join(" | "),
        title: tc.test_case_title || "",
        layer: "",
        test_type: "",
        scenario_type: "",
        non_functional_type: "",
        priority: tc.priority || "",
        priority_reason: "",
        automation_hint: "",
        execution_tags: [],
        reviewer_grade: "",
        reviewer_score: "",
        preconditions: tc.preconditions ?? [],
        test_data: tc.test_data ?? [],
        steps,
        expected_result: tc.expected_result || "",
        gw_product: "",
        gw_functional_area: "",
        gw_level: "",
        gw_transaction_type: "",
        gw_state: "",
      };
    };

    const toCaseGeniRowFromGenerated = (tc: GeneratedTestCase): CaseGeniExportRow => ({
      test_case_id: tc.test_case_id,
      story_id: "",
      ac_id: "",
      title: tc.test_case_title || "",
      layer: tc.layer || "",
      test_type: "",
      scenario_type: tc.scenario_type || "",
      non_functional_type: "",
      priority: tc.priority || "",
      priority_reason: "",
      automation_hint: "",
      execution_tags: [],
      reviewer_grade: "",
      reviewer_score: "",
      preconditions: tc.preconditions ?? [],
      test_data: tc.test_data ?? [],
      steps: tc.acceptance_criteria ?? [],
      expected_result: tc.expected_result || "",
      gw_product: "",
      gw_functional_area: "",
      gw_level: "",
      gw_transaction_type: "",
      gw_state: "",
    });

    const impacted = (displayResult.impacted_test_cases ?? []).map((tc) => ({
      key: `impacted:${tc.test_case_id}`,
      testCaseId: tc.test_case_id,
      title: tc.test_case_title,
      type: "Impacted" as const,
      priority: tc.priority,
      impactLevel: tc.impact_level,
      details: tc.test_case_summary || tc.test_case_scenario || tc.test_case_description || tc.impact_reason,
      exportRow: toCaseGeniRowFromImpacted(tc),
    }));

    const generated = (displayResult.generated_test_cases ?? []).map((tc) => ({
      key: `generated:${tc.test_case_id}`,
      testCaseId: tc.test_case_id,
      title: tc.test_case_title,
      type: "New" as const,
      priority: tc.priority,
      details: tc.description || tc.expected_result,
      exportRow: toCaseGeniRowFromGenerated(tc),
    }));

    return [...impacted, ...generated];
  }, [displayResult]);
  const totalExportableCases = exportableCases.length;
  const selectedExportCount = selectedExportCaseKeys.size;
  const allExportCasesSelected = totalExportableCases > 0 && selectedExportCount === totalExportableCases;
  const partiallySelectedExportCases = selectedExportCount > 0 && selectedExportCount < totalExportableCases;
  const impactedExportCases = exportableCases.filter((item) => item.type === "Impacted");
  const newExportCases = exportableCases.filter((item) => item.type === "New");
  const nextAgentId = pipelineContext
    ? getNextAgentInPipeline(pipelineContext.pipelineAgentIds, "impact-analyzer")
    : null;
  const nextAgentName = nextAgentId ? getAgentDisplayName(nextAgentId) : null;

  const downloadCSVRows = (rows: Record<string, unknown>[], filePrefix: string) => {
    if (rows.length === 0) {
      toast.info("No test cases available to export.");
      return;
    }

    const keys = Array.from(new Set(rows.flatMap(Object.keys)));
    const escape = (value: unknown) => {
      const text = Array.isArray(value)
        ? value.map((item) => String(item ?? "").trim()).filter(Boolean).join(" | ")
        : String(value ?? "");
      return `"${text.replace(/"/g, '""')}"`;
    };

    const csv = [
      keys.join(","),
      ...rows.map((row) => keys.map((key) => escape(row[key])).join(",")),
    ].join("\n");

    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${filePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const downloadJSONRows = (rows: unknown[], filePrefix: string) => {
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${filePrefix}-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const handleExportAllTestCases = (format: ExportFormat) => {
    const rows = exportableCases.map((item) => item.exportRow);
    if (rows.length === 0) {
      toast.info("No test cases available to export.");
      return;
    }

    if (format === "csv") {
      downloadCSVRows(rows, "impact-analysis-casegeni-columns-all-tests");
    } else {
      downloadJSONRows(rows, "impact-analysis-casegeni-columns-all-tests");
    }
    toast.success(`Exported impacted and new test cases as ${format.toUpperCase()}.`);
  };

  const handleOpenSelectionExportDialog = () => {
    const allKeys = exportableCases.map((item) => item.key);
    setSelectedExportCaseKeys(new Set(allKeys));
    setIsSelectionExportDialogOpen(true);
  };

  const handleToggleAllSelectionForExport = (checked: boolean) => {
    if (!checked) {
      setSelectedExportCaseKeys(new Set());
      return;
    }
    setSelectedExportCaseKeys(new Set(exportableCases.map((item) => item.key)));
  };

  const handleToggleSingleSelectionForExport = (key: string, checked: boolean) => {
    setSelectedExportCaseKeys((previous) => {
      const next = new Set(previous);
      if (checked) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
  };

  const handleExportSelectedTestCases = (format: ExportFormat) => {
    const selectedCases = exportableCases.filter((item) => selectedExportCaseKeys.has(item.key));
    if (selectedCases.length === 0) {
      toast.error("Select at least one test case to export.");
      return;
    }

    const rows = selectedCases.map((item) => item.exportRow);

    if (format === "csv") {
      downloadCSVRows(rows, "impact-analysis-casegeni-columns-selected-tests");
    } else {
      downloadJSONRows(rows, "impact-analysis-casegeni-columns-selected-tests");
    }
    setIsSelectionExportDialogOpen(false);
    toast.success(`Exported ${selectedCases.length} selected test case${selectedCases.length === 1 ? "" : "s"} as ${format.toUpperCase()}.`);
  };

  console.log('[ImpactAnalyzerWorkspace] Render state:', {
    status,
    isAnalyzing,
    isComplete,
    hasError,
    hasResult: !!displayResult,
  });

  const handleAnalyze = (changeRequest: string) => {
    setForcePipelineRunMode(true);
    setPreviousResultsVisible(false);
    setActiveTab("summary");
    analyze(changeRequest, config);
  };

  const handleReset = () => {
    setForcePipelineRunMode(true);
    reset();
    setPreviousResultsVisible(false);
    setSavedResults(null);
    sessionStorage.removeItem("impact_analyzer_result");
    if (pipelineContext) {
      sessionStorage.setItem("pipelineContext", JSON.stringify({
        ...pipelineContext,
        viewResults: false,
        selectedRunId: undefined,
        previousRunId: undefined,
      }));
    }
  };

  const persistCurrentResult = (payload: AnalysisResult & { test_cases?: unknown[] }) => {
    setSavedResults(payload);
    sessionStorage.setItem("impact_analyzer_result", JSON.stringify(payload));
    if (selectedRunId) {
      updateOutput("impact-analyzer", payload, selectedRunId);
    }
  };

  const buildForwardTestCases = (analysis: AnalysisResult): Array<Record<string, unknown>> => {
    const toFromGenerated = (tc: any, idx: number) => ({
      tc_id: tc.test_case_id || `IA-GEN-${idx + 1}`,
      test_case_name: tc.test_case_title || `Generated test ${idx + 1}`,
      description: tc.description || tc.expected_result || "Generated from Impact Analyzer",
      test_type: tc.scenario_type || "Functional",
      layer: tc.layer || "UI",
      preconditions: Array.isArray(tc.preconditions) ? tc.preconditions : [],
      test_steps: (Array.isArray(tc.acceptance_criteria) ? tc.acceptance_criteria : [])
        .map((step: string, stepIndex: number) => ({
          step_number: stepIndex + 1,
          action: step,
          expected_result: tc.expected_result || step,
        })),
    });

    const toFromImpacted = (tc: any, idx: number) => {
      const steps = Array.isArray(tc.test_steps) && tc.test_steps.length > 0
        ? tc.test_steps
        : [tc.expected_result || tc.impact_reason || "Validate impacted behavior"]; 
      return {
        tc_id: tc.test_case_id || `IA-IMP-${idx + 1}`,
        test_case_name: tc.test_case_title || `Impacted test ${idx + 1}`,
        description: tc.test_case_summary || tc.test_case_scenario || tc.test_case_description || tc.impact_reason || "Impacted test case from Impact Analyzer",
        test_type: tc.coverage_type || "Functional",
        layer: "UI",
        preconditions: Array.isArray(tc.preconditions) ? tc.preconditions : [],
        test_steps: steps.map((step: string, stepIndex: number) => ({
          step_number: stepIndex + 1,
          action: step,
          expected_result: tc.expected_result || step,
        })),
      };
    };

    const selectedGenerated = selectedTreeCases.generated.map(toFromGenerated);
    const selectedImpacted = selectedTreeCases.existing.map(toFromImpacted);
    if (selectedGenerated.length + selectedImpacted.length > 0) {
      return [...selectedGenerated, ...selectedImpacted];
    }

    const generatedFallback = (analysis.generated_test_cases || []).map(toFromGenerated);
    if (generatedFallback.length > 0) return generatedFallback;

    return (analysis.impacted_test_cases || []).map(toFromImpacted);
  };

  const handleGenerateFromBDD = async (selectedOrEditedGaps?: CoverageGap[]) => {
    if (!displayResult?.summary_stats) return;
    const bddGaps = (selectedOrEditedGaps && selectedOrEditedGaps.length > 0)
      ? selectedOrEditedGaps
      : [
          ...(displayResult.summary_stats.cr_specific_scenarios ?? []),
          ...displayResult.summary_stats.coverage_gaps.filter((g) => g.is_cr_specific),
        ].filter((g, idx, arr) => arr.findIndex((x) => x.gap_id === g.gap_id) === idx);

    if (bddGaps.length === 0) return;
    setIsGeneratingBDD(true);
    try {
      const newCases = await generateFromBDDScenarios(
        displayResult.change_request,
        bddGaps,
        {
          kbProjectIds: config.kb_project_ids,
          llmApiKey: config.llm_api_key,
          llmProvider: config.llm_provider,
        },
      );
      if (newCases.length > 0) {
        const mergedResult: AnalysisResult = {
          ...displayResult,
          generated_test_cases: newCases,
        };
        setResult(mergedResult);
        persistCurrentResult(mergedResult);
        setActiveTab("generate");
      }
    } catch (err) {
      console.error("[ImpactAnalyzer] handleGenerateFromBDD error:", err);
    } finally {
      setIsGeneratingBDD(false);
    }
  };

  // Show input panel + analysis or previous results
  if (!isComplete && !displayResult) {
    return (
      <div className="space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="max-w-3xl">
            <h1 className="text-3xl font-bold mb-2">Change Impact Analyzer</h1>
            <p className="text-muted-foreground">
              Analyze how a change request impacts existing test cases, identify coverage gaps, and
              generate new test cases automatically.
            </p>
          </div>

          {/* Knowledge Settings Button */}
          <div className="relative" ref={knowledgeRef}>
            <Button
              variant={showKnowledgePanel ? "secondary" : "outline"}
              size="sm"
              onClick={() => setShowKnowledgePanel(!showKnowledgePanel)}
              className={cn(
                "gap-1.5 group/kb",
                config.kb_project_ids && config.kb_project_ids.length > 0 && "border-purple-500/50 hover:border-purple-400"
              )}
            >
              <Brain className={cn(
                "w-3.5 h-3.5 transition-colors",
                showKnowledgePanel
                  ? "text-purple-300"
                  : config.kb_project_ids && config.kb_project_ids.length > 0
                    ? "text-purple-500 group-hover/kb:text-purple-300"
                    : "text-muted-foreground group-hover/kb:text-foreground"
              )} />
              <span className="hidden sm:inline">Knowledge</span>
              {config.kb_project_ids && config.kb_project_ids.length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-xs bg-purple-500 group-hover/kb:bg-purple-400 text-white rounded-full transition-colors">
                  {config.kb_project_ids.length}
                </span>
              )}
              <ChevronDown className={cn("w-3 h-3 transition-transform", showKnowledgePanel && "rotate-180")} />
            </Button>

            {/* Knowledge Settings Popover */}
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
                selectedIds={config.kb_project_ids || []}
                onChange={(ids) => {
                  setConfig((prev: any) => ({
                    ...prev,
                    kb_project_ids: ids,
                    kb_enabled: ids.length > 0,
                  }));
                }}
                onConnectorsChange={(connectors: SelectedConnectorInfo[]) => {
                  console.log('[ImpactAnalyzer] KB connectors selected:', connectors.map(c => c.name));
                }}
                disabled={status === "running"}
                fetchProjects={fetchKBProjects}
              />
              <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                Select knowledge bases to augment impact analysis and test generation with domain context.
              </p>
            </KnowledgePopover>
          </div>
        </div>

        <InputPanel
          onAnalyze={handleAnalyze}
          disabled={isAnalyzing}
          isLoading={isAnalyzing}
          error={error}
        />

        {isAnalyzing && (
          <Card className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-2 flex-1">
                <h3 className="font-semibold text-foreground">Analyzing Impact...</h3>
                <p className="text-sm text-muted-foreground capitalize">{progress.stage}</p>
              </div>
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>

            {/* Progress Bar */}
            <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
              <div
                className="bg-primary h-full transition-all duration-300 ease-out"
                style={{ width: `${progress.percent}%` }}
              />
            </div>

            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{progress.percent}% complete</span>
              <Button size="sm" variant="destructive" onClick={cancel}>
                Cancel
              </Button>
            </div>
          </Card>
        )}
      </div>
    );
  }

  // Show results with tabs
  if (displayResult && status !== "running" && status !== "error") {
    return (
      <div className="space-y-6">
        {pipelineContext && (
          <div className="flex items-center gap-3 p-3 rounded-lg bg-primary/5 border border-primary/20">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push(backUrl)}
              className="gap-2 text-primary hover:text-primary/80 hover:bg-primary/10"
            >
              <ChevronLeft className="w-4 h-4" />
              Back to Project
            </Button>
            <div className="h-4 w-px bg-border" />
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span>{pipelineContext.projectName}</span>
            </div>
          </div>
        )}

        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={handleReset}
                className="gap-2"
              >
                <ChevronLeft className="w-4 h-4" />
                New Analysis
              </Button>
            </div>
            <h1 className="text-3xl font-bold">Impact Analysis Results</h1>
          </div>
          {displayResult.timestamp && (
            <div className="text-right text-xs text-muted-foreground">
              <p>
                {new Date(displayResult.timestamp).toLocaleString()}
              </p>
            </div>
          )}
        </div>

        {/* Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid h-auto w-full grid-cols-1 gap-2 rounded-2xl bg-muted/60 p-2 lg:grid-cols-5">
            {(Object.entries(TAB_CONFIG) as Array<[keyof typeof TAB_CONFIG, (typeof TAB_CONFIG)[keyof typeof TAB_CONFIG]]>).map(([key, tab]) => {
              const Icon = tab.icon;
              const count = key === "impacted"
                ? displayResult.impacted_test_cases?.length
                : key === "generate"
                  ? displayResult.generated_test_cases?.length
                  : undefined;

              return (
                <TabsTrigger
                  key={key}
                  value={key}
                  className="h-auto min-h-14 rounded-xl border border-transparent px-4 py-3 text-left data-[state=active]:border-primary/20"
                >
                  <div className="flex w-full items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Icon className="h-4 w-4" />
                      <span className="text-[15px] font-semibold leading-none">{tab.label}</span>
                    </div>
                    {typeof count === "number" && (
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                        {count}
                      </span>
                    )}
                  </div>
                </TabsTrigger>
              );
            })}
          </TabsList>

          {/* Tab 1: Impacted Test Cases */}
          <TabsContent value="impacted" className="space-y-4 mt-6">
            <div className="space-y-4">
              <div className="flex flex-col gap-3 rounded-2xl border bg-gradient-to-r from-primary/5 via-background to-violet-500/5 p-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-col gap-2">
                  <h2 className="text-xl font-semibold">Test Cases Impacted by Change</h2>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="font-mono text-xs">
                      {displayResult.impacted_test_cases?.length ?? 0} total
                    </Badge>
                    <Badge variant="outline" className="font-mono text-xs">
                      {(displayResult.impacted_test_cases?.filter((tc) => tc.excluded_from_primary_regression)?.length ?? 0)} exclusions
                    </Badge>
                  </div>
                </div>
              </div>
              {displayResult.impacted_test_cases ? (
                <ImpactedTestCasesPanel testCases={displayResult.impacted_test_cases} />
              ) : (
                <Card className="p-6 text-center text-muted-foreground">
                  No impacted test cases found.
                </Card>
              )}
            </div>
          </TabsContent>

          {/* Tab 2: Summary & Statistics */}
          <TabsContent value="summary" className="space-y-4 mt-6">
            <div className="space-y-4">
              <div className="rounded-2xl border bg-gradient-to-r from-primary/5 via-background to-violet-500/5 p-5">
                <h2 className="text-xl font-semibold">Analysis Summary & Statistics</h2>
                <p className="text-sm text-muted-foreground">Use this view to understand urgency and LLM-generated key findings for the change request.</p>
              </div>
              {displayResult.summary_stats ? (
                <SummaryPanel
                  stats={displayResult.summary_stats}
                  testCases={displayResult.impacted_test_cases || []}
                  onGenerateFromBDD={handleGenerateFromBDD}
                  isGeneratingBDD={isGeneratingBDD}
                />
              ) : (
                <Card className="p-6 text-center text-muted-foreground">
                  No summary data available.
                </Card>
              )}
            </div>
          </TabsContent>

          {/* Tab 3: Generate New Test Cases */}
          <TabsContent value="generate" className="space-y-4 mt-6">
            <div className="space-y-4">
              <div className="rounded-2xl border bg-gradient-to-r from-primary/5 via-background to-violet-500/5 p-5">
                <h2 className="text-xl font-semibold">Generated New Test Cases</h2>
                <p className="text-sm text-muted-foreground">
                  Test cases generated by CaseGeni from BDD scenarios (via Summary tab) or coverage gaps identified in the impact analysis.
                  Click any row to expand details, or use the edit button to refine each test case.
                </p>
              </div>
              {displayResult.generated_test_cases !== undefined ? (
                <GenerateTestCasesPanel
                  generatedTestCases={displayResult.generated_test_cases ?? []}
                  onChange={(updated) => {
                    const mergedResult: AnalysisResult = {
                      ...displayResult,
                      generated_test_cases: updated,
                    };
                    setResult(mergedResult);
                    persistCurrentResult(mergedResult);
                  }}
                />
              ) : (
                <Card className="p-6 text-center text-muted-foreground">
                  No new test cases were generated.
                </Card>
              )}
              {isGeneratingBDD && (
                <Card className="p-4 border-primary/30 bg-primary/5">
                  <div className="flex items-center gap-2 text-sm text-foreground">
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    Generating test cases from selected BDD scenarios… results will appear here automatically.
                  </div>
                </Card>
              )}
            </div>
          </TabsContent>

          {/* Tab 4: Test Case Tree View */}
          <TabsContent value="tree" className="space-y-4 mt-6">
            <div className="space-y-4">
              <div className="rounded-2xl border bg-gradient-to-r from-primary/5 via-background to-violet-500/5 p-5">
                <h2 className="text-xl font-semibold">Test Case Coverage Map</h2>
                <p className="text-sm text-muted-foreground">A visual split between existing impacted tests and newly proposed gap-coverage tests.</p>
              </div>
              {displayResult.impacted_test_cases || displayResult.generated_test_cases ? (
                <TestCaseTreePanel
                  existingTestCases={displayResult.impacted_test_cases || []}
                  generatedTestCases={displayResult.generated_test_cases || []}
                  onSelectionChange={(selection) => setSelectedTreeCases({ existing: selection.existing, generated: selection.generated })}
                />
              ) : (
                <Card className="p-6 text-center text-muted-foreground">
                  No test cases available for tree view.
                </Card>
              )}
            </div>
          </TabsContent>

          <TabsContent value="export" className="space-y-4 mt-6">
            <div className="space-y-4">
              <div className="rounded-2xl border bg-gradient-to-r from-primary/5 via-background to-violet-500/5 p-5">
                <h2 className="text-xl font-semibold">Export Test Cases</h2>
                <p className="text-sm text-muted-foreground">
                  Export impacted and newly generated test cases as a single package, or choose only the test cases you want.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="flex items-center gap-4 rounded-xl border p-4 text-left transition-colors group border-border bg-card hover:bg-muted/40">
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center transition-colors bg-muted text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">Export All Test Cases</p>
                    <p className="text-xs text-muted-foreground">{totalExportableCases} impacted + new tests (CaseGeni columns)</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => handleExportAllTestCases("csv")} disabled={totalExportableCases === 0}>
                      CSV
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => handleExportAllTestCases("json")} disabled={totalExportableCases === 0}>
                      JSON
                    </Button>
                  </div>
                </div>

                <div className="flex items-center gap-4 rounded-xl border p-4 text-left transition-colors group border-border bg-card hover:bg-muted/40">
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center transition-colors bg-muted text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary">
                    <FileJson className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">Export by Selection</p>
                    <p className="text-xs text-muted-foreground">Choose impacted + new tests and export as CSV or JSON</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleOpenSelectionExportDialog}
                    disabled={totalExportableCases === 0}
                  >
                    Choose Tests
                  </Button>
                </div>

                <div className="flex items-center gap-4 rounded-xl border p-4 text-left transition-colors border-border bg-card opacity-70">
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center bg-muted text-muted-foreground">
                    <Download className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">Export to JIRA</p>
                    <p className="text-xs text-muted-foreground">Planned — JIRA sync will be available in a future update.</p>
                  </div>
                  <Badge variant="outline" className="font-mono text-xs">
                    Planned
                  </Badge>
                  <Button size="sm" variant="secondary" disabled>
                    JIRA Export
                  </Button>
                </div>
              </div>
            </div>
          </TabsContent>
        </Tabs>

        <Dialog open={isSelectionExportDialogOpen} onOpenChange={setIsSelectionExportDialogOpen}>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>Select Test Cases to Export</DialogTitle>
              <DialogDescription>
                Choose from impacted and new tests, then export only your selection.
              </DialogDescription>
            </DialogHeader>

            <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2">
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={
                    partiallySelectedExportCases
                      ? "indeterminate"
                      : allExportCasesSelected
                  }
                  onCheckedChange={(checked) => handleToggleAllSelectionForExport(checked === true)}
                  aria-label="Select all test cases"
                />
                <p className="text-sm font-medium">Select all</p>
              </div>
              <Badge variant="outline" className="font-mono text-xs">
                {selectedExportCount}/{totalExportableCases}
              </Badge>
            </div>

            <ScrollArea className="max-h-[420px] rounded-md border">
              <div className="space-y-4 p-3">
                {[
                  { title: "Impacted Tests", items: impactedExportCases, tone: "border-green-200/70 bg-green-50/50 dark:border-green-900/50 dark:bg-green-950/10" },
                  { title: "New Tests", items: newExportCases, tone: "border-blue-200/70 bg-blue-50/50 dark:border-blue-900/50 dark:bg-blue-950/10" },
                ].map((section) => (
                  <div key={section.title} className={cn("rounded-lg border", section.tone)}>
                    <div className="flex items-center justify-between border-b px-3 py-2">
                      <p className="text-sm font-semibold">{section.title}</p>
                      <Badge variant="outline" className="font-mono text-xs">
                        {section.items.length}
                      </Badge>
                    </div>

                    {section.items.length === 0 ? (
                      <div className="px-3 py-4 text-xs text-muted-foreground">
                        No test cases available in this section.
                      </div>
                    ) : (
                      <div className="divide-y">
                        {section.items.map((item) => (
                          <div key={item.key} className="flex items-start gap-3 px-3 py-2">
                            <Checkbox
                              checked={selectedExportCaseKeys.has(item.key)}
                              onCheckedChange={(checked) => handleToggleSingleSelectionForExport(item.key, checked === true)}
                              aria-label={`Select ${item.testCaseId}`}
                              className="mt-1"
                            />
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-medium">{item.title || item.testCaseId}</p>
                                <Badge variant="outline" className="text-[10px]">{item.type}</Badge>
                                <Badge variant="secondary" className="text-[10px]">{item.priority}</Badge>
                                {item.impactLevel && (
                                  <Badge variant="secondary" className="text-[10px]">{item.impactLevel}</Badge>
                                )}
                              </div>
                              <p className="text-xs text-muted-foreground">{item.testCaseId}</p>
                              {item.details && (
                                <p className="text-xs text-muted-foreground line-clamp-2">{item.details}</p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </ScrollArea>

            <DialogFooter>
              <Button variant="outline" onClick={() => setIsSelectionExportDialogOpen(false)}>
                Cancel
              </Button>
              <Button variant="outline" onClick={() => handleExportSelectedTestCases("csv")} disabled={selectedExportCount === 0} className="gap-2">
                <FileSpreadsheet className="w-4 h-4" />
                Export CSV
              </Button>
              <Button onClick={() => handleExportSelectedTestCases("json")} disabled={selectedExportCount === 0} className="gap-2">
                <FileJson className="w-4 h-4" />
                Export JSON
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {pipelineContext && !isViewResultsMode && (
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-5">
            <div className="flex items-center justify-between gap-4">
              {nextAgentId && nextAgentName ? (
                <>
                  <div>
                    <h3 className="font-medium text-primary">Ready for {nextAgentName}?</h3>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      Validate these impact analysis results and continue to {nextAgentName}.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="outline"
                      onClick={() => {
                        persistCurrentResult(displayResult);
                        validateOutput("impact-analyzer", selectedRunId ?? undefined);
                        router.push(backUrl);
                      }}
                      className="gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Save & Return to Project
                    </Button>
                    <Button
                      onClick={() => {
                        const forwarded = {
                          ...displayResult,
                          test_cases: buildForwardTestCases(displayResult),
                        };
                        persistCurrentResult(forwarded);
                        validateOutput("impact-analyzer", selectedRunId ?? undefined);
                        sessionStorage.setItem("pipelineContext", JSON.stringify({
                          projectId: pipelineContext.projectId,
                          projectName: pipelineContext.projectName,
                          pipelineId: pipelineContext.pipelineId,
                          pipelineName: pipelineContext.pipelineName,
                          humanInLoop: pipelineContext.humanInLoop,
                          pipelineRunId: pipelineContext.pipelineRunId,
                          previousRunId: selectedRunId ?? undefined,
                          pipelineAgentIds: pipelineContext.pipelineAgentIds,
                        }));
                        router.push(resolveAgentRoute(nextAgentId));
                      }}
                      className="gap-2"
                    >
                      <Send className="w-4 h-4" />
                      Validate & Continue to {nextAgentName}
                      <ArrowRight className="w-4 h-4" />
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <h3 className="font-medium text-primary">Pipeline Complete!</h3>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      Mark this impact analysis as validated and return to your project.
                    </p>
                  </div>
                  <Button
                    onClick={() => {
                      persistCurrentResult(displayResult);
                      validateOutput("impact-analyzer", selectedRunId ?? undefined);
                      completePipeline();
                      router.push(backUrl);
                    }}
                    className="gap-2 shrink-0"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Mark as Done
                    <ArrowRight className="w-4 h-4" />
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // Show error state
  if (hasError) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">Analysis Error</h1>
        <Card className="p-6 border-red-200 bg-red-50 dark:bg-red-900/10">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-6 h-6 text-red-600 flex-shrink-0 mt-0.5" />
            <div className="space-y-3 flex-1">
              <p className="font-semibold text-red-900 dark:text-red-100">{error}</p>
              <Button onClick={handleReset} variant="outline">
                Try Again
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  // Fallback - should never reach here, but render the input panel as a safe default
  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="max-w-3xl">
          <h1 className="text-3xl font-bold mb-2">Change Impact Analyzer</h1>
          <p className="text-muted-foreground">
            Analyze how a change request impacts existing test cases, identify coverage gaps, and
            generate new test cases automatically.
          </p>
        </div>

        {/* Knowledge Settings Button */}
        <div className="relative" ref={knowledgeRef}>
          <Button
            variant={showKnowledgePanel ? "secondary" : "outline"}
            size="sm"
            onClick={() => setShowKnowledgePanel(!showKnowledgePanel)}
            className={cn(
              "gap-1.5 group/kb",
              config.kb_project_ids && config.kb_project_ids.length > 0 && "border-purple-500/50 hover:border-purple-400"
            )}
          >
            <Brain className={cn(
              "w-3.5 h-3.5 transition-colors",
              showKnowledgePanel
                ? "text-purple-300"
                : config.kb_project_ids && config.kb_project_ids.length > 0
                  ? "text-purple-500 group-hover/kb:text-purple-300"
                  : "text-muted-foreground group-hover/kb:text-foreground"
            )} />
            <span className="hidden sm:inline">Knowledge</span>
            {config.kb_project_ids && config.kb_project_ids.length > 0 && (
              <span className="ml-1 px-1.5 py-0.5 text-xs bg-purple-500 group-hover/kb:bg-purple-400 text-white rounded-full transition-colors">
                {config.kb_project_ids.length}
              </span>
            )}
            <ChevronDown className={cn("w-3 h-3 transition-transform", showKnowledgePanel && "rotate-180")} />
          </Button>

          {/* Knowledge Settings Popover */}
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
              selectedIds={config.kb_project_ids || []}
              onChange={(ids) => {
                setConfig((prev: any) => ({
                  ...prev,
                  kb_project_ids: ids,
                  kb_enabled: ids.length > 0,
                }));
              }}
              onConnectorsChange={(connectors: SelectedConnectorInfo[]) => {
                console.log('[ImpactAnalyzer] KB connectors selected:', connectors.map(c => c.name));
              }}
              disabled={status === "running"}
              fetchProjects={fetchKBProjects}
            />
            <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
              Select knowledge bases to augment impact analysis and test generation with domain context.
            </p>
          </KnowledgePopover>
        </div>
      </div>

      <InputPanel
        onAnalyze={handleAnalyze}
        disabled={isAnalyzing}
        isLoading={isAnalyzing}
        error={error}
      />

      {isAnalyzing && (
        <Card className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-2 flex-1">
              <h3 className="font-semibold text-foreground">Analyzing Impact...</h3>
              <p className="text-sm text-muted-foreground capitalize">{progress.stage}</p>
            </div>
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>

          {/* Progress Bar */}
          <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
            <div
              className="bg-primary h-full transition-all duration-300 ease-out"
              style={{ width: `${progress.percent}%` }}
            />
          </div>

          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{progress.percent}% complete</span>
            <Button size="sm" variant="destructive" onClick={cancel}>
              Cancel
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
