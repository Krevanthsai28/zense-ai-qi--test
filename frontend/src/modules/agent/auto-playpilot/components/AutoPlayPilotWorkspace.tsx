"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, RotateCcw, Settings2, Sparkles, ChevronDown, ArrowLeft, FolderOpen, FileText, History, Clock, CheckCircle2, ChevronRight, ChevronLeft, Brain, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LLMConfigWarning } from "@/components/ui/llm-config-warning";
import { LLMProviderModelPicker, getDefaultLLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import type { LLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { useAutoPlayPilot } from "../hooks/use-auto-playpilot";
import { ConfigForm } from "./ConfigForm";
import { PipelineConfigForm } from "./PipelineConfigForm";
import { GenerationResult } from "./GenerationResult";
import { GenerationProgress } from "./GenerationProgress";
import { EntityPreviewTable } from "./DataGeniFixturePreview";
import { getAgentIcon } from "../../agent-icons";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import type { GenerationResult as GenerationResultType } from "../types";
import type { AgentOutput } from "@/modules/project/services/pipeline-data.service";
import { cn } from "@/lib/utils";
import { KnowledgeBaseMultiSelect } from "@/components/knowledge/KnowledgeBaseMultiSelect";
import { KnowledgePopover } from "@/components/knowledge/KnowledgePopover";
import { SharedSaveToKBPanel } from "@/components/knowledge/SharedSaveToKBPanel";
import { useSector } from "@/modules/sector";
import { fetchKBProjects, createKBProject, bulkSaveKBItems } from "../services/auto-playpilot.service";

interface CaseGeniTestCase {
  tc_id?: string;
  test_case_name?: string;
  description?: string;
  test_type?: string;
  layer?: string;
  preconditions?: string[];
  test_steps?: Array<{
    step_number?: number;
    action?: string;
    expected_result?: string;
    test_data?: string;
  }>;
}

interface CaseGeniOutput {
  test_cases: CaseGeniTestCase[];
  manifest?: unknown;
  traceability?: unknown;
}

export function AutoPlayPilotWorkspace() {
  const { sectorConfig } = useSector();
  const router = useRouter();
  const { status, config, result, error, progress, setConfig, run, reset, cancel, setResult } =
    useAutoPlayPilot();
  const { Icon, gradient } = getAgentIcon("auto-playpilot");
  const { context: pipelineContext, hydrated, backUrl, clearContext, getInputFromPreviousAgent, getOwnOutput, getRunHistory, selectRun } = usePipelineContext();
  const [showSettings, setShowSettings] = useState(false);
  const [pipelineInput, setPipelineInput] = useState<CaseGeniOutput | null>(null);
  const [usePipelineInput, setUsePipelineInput] = useState(true);
  const [dataGeniFixture, setDataGeniFixture] = useState<{
    entities: number;
    totalRows: number;
    runId?: string;
    records?: Record<string, Record<string, unknown>[]>;
    testCaseToDataMap?: Record<string, { entity: string; rowIndex: number }[]>;
  } | null>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const [showRunHistory, setShowRunHistory] = useState(false);
  const [runHistory, setRunHistory] = useState<AgentOutput[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const HISTORY_PAGE_SIZE = 5;
  const hasLoadedViewResults = useRef(false);
  const hasLoadedPipelineInput = useRef(false);
  const isViewingPreviousResults = useRef(false);
  
  // Knowledge Base state
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);
  const knowledgePanelRef = useRef<HTMLDivElement>(null);

  const isRunning = status === "saving" || status === "generating";
  const [showFixtureDetails, setShowFixtureDetails] = useState(false);

  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>(() => {
    const defaults = getDefaultLLMPickerValue();
    return defaults ?? { providerId: "", model: "gemini-2.5-flash", temperature: 1.0 };
  });
  const [showSaveToKB, setShowSaveToKB] = useState(false);

  // Sync picker → config on mount so config.llmProviderId is always populated
  useEffect(() => {
    const defaults = getDefaultLLMPickerValue();
    if (defaults) {
      if (!llmPicker.providerId) setLlmPicker(defaults);
      setConfig({
        ...config,
        llmProviderId: config.llmProviderId ?? defaults.providerId,
        llmModel: config.llmProviderId ? config.llmModel : defaults.model,
        llmTemperature: config.llmProviderId ? config.llmTemperature : defaults.temperature,
        // Initialize KB settings if not set
        kb_project_ids: config.kb_project_ids ?? [],
        kb_enabled: config.kb_enabled ?? false,
      });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Set knowledge project from pipeline context (no default selection)
  useEffect(() => {
    if (pipelineContext?.projectId) {
      setConfig({
        ...config,
        kb_project_ids: [],
        kb_enabled: false,
      });
    }
  }, [pipelineContext?.projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load previous results when viewResults is true — wait for hydration
  useEffect(() => {
    if (hydrated && pipelineContext?.viewResults && !hasLoadedViewResults.current) {
      hasLoadedViewResults.current = true;
      isViewingPreviousResults.current = true;
      const history = getRunHistory("auto-playpilot");
      setRunHistory(history);

      // If a specific run was requested, find and load it; otherwise load latest
      const targetRunId = pipelineContext.selectedRunId;
      const target = targetRunId
        ? history.find(r => r.runId === targetRunId) ?? null
        : getOwnOutput("auto-playpilot");

      if (target?.data) {
        setResult(target.data as GenerationResultType);
        setSelectedRunId(target.runId || null);
        // Do NOT call selectRun here — viewing history should not update the
        // "current" output pointer in localStorage (would pollute the new pipeline).
      }
    }
  }, [hydrated, pipelineContext?.viewResults, pipelineContext?.selectedRunId, getOwnOutput, getRunHistory, selectRun, setResult]);

  // Check for pipeline input from CaseGeni - use projectId to avoid re-running on every render
  useEffect(() => {
    if (pipelineContext?.projectId && !pipelineContext.viewResults && !hasLoadedPipelineInput.current) {
      hasLoadedPipelineInput.current = true;
      const input = getInputFromPreviousAgent("auto-playpilot");
      console.log("[AutoPlayPilot] Pipeline input from CaseGeni:", {
        hasInput: !!input,
        validated: input?.validated,
        hasData: !!input?.data,
        testCasesCount: (input?.data as CaseGeniOutput)?.test_cases?.length ?? 0,
        dataKeys: input?.data ? Object.keys(input.data as Record<string, unknown>) : [],
      });
      if (input?.data) {
        setPipelineInput(input.data as CaseGeniOutput);
      }

      // Soft-detect DataGeni output in the same pipeline run. Auto-PlayPilot
      // doesn't depend on it, but if a DataGeni stage produced fixtures, we
      // surface them so the user knows the dataset is available.
      const dgOutput = getOwnOutput("datageni");
      if (dgOutput?.data) {
        const dg = dgOutput.data as {
          records?: Record<string, Record<string, unknown>[]>;
          test_case_to_data_map?: Record<string, { entity: string; rowIndex: number }[]>;
          stats?: { total_rows?: number; entities?: number };
        };
        const totalRows = dg?.stats?.total_rows ?? Object.values(dg?.records ?? {}).reduce((acc, r) => acc + (r?.length ?? 0), 0);
        const entities = dg?.stats?.entities ?? Object.keys(dg?.records ?? {}).length;
        if (totalRows > 0) {
          setDataGeniFixture({
            entities,
            totalRows,
            runId: dgOutput.runId,
            records: dg.records,
            testCaseToDataMap: dg.test_case_to_data_map,
          });
        }
      }
    }
  }, [pipelineContext?.projectId, pipelineContext?.viewResults, getInputFromPreviousAgent, getOwnOutput]);

  // Close settings popover when clicking outside
  // Guard against Radix UI portals (Select dropdowns render outside settingsRef)
  useEffect(() => {
    if (!showSettings) return;
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Element;
      if (
        settingsRef.current &&
        !settingsRef.current.contains(target) &&
        !target?.closest?.("[data-radix-popper-content-wrapper]")
      ) {
        setShowSettings(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showSettings]);

  const handleBackToProject = () => {
    if (pipelineContext) {
      clearContext();
      router.push(backUrl);
    }
  };

  const handleSelectRun = (run: AgentOutput) => {
    if (run.runId) {
      selectRun("auto-playpilot", run.runId);
      setResult(run.data as GenerationResultType);
      setSelectedRunId(run.runId);
      setShowRunHistory(false);
      
      // Update context to indicate if this is the latest run
      // The latest run is the first one in the history array (sorted by timestamp desc)
      const isLatest = runHistory.length > 0 && runHistory[0].runId === run.runId;
      if (pipelineContext) {
        sessionStorage.setItem("pipelineContext", JSON.stringify({
          ...pipelineContext,
          selectedRunId: run.runId,
          isLatestRun: isLatest,
        }));
      }
    }
  };

  const formatTimestamp = (timestamp: string) => {
    const date = new Date(timestamp);
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div className="space-y-6">
      {/* Pipeline Context Banner - only shows when coming from a project */}
      {pipelineContext && (
        <div className="flex items-center gap-3 p-3 rounded-lg bg-primary/5 border border-primary/20">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleBackToProject}
            className="gap-2 text-primary hover:text-primary/80 hover:bg-primary/10"
          >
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

      {/* LLM Configuration Warning */}
      <LLMConfigWarning />

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">Auto-PlayPilot</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            Scaffolds complete, production-ready test automation projects across
            Playwright, Cypress, Selenium, and WebdriverIO — configured for your
            framework, language, and reporting needs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Knowledge Base Settings - matching DeepSpeci style */}
          <div className="relative" ref={knowledgePanelRef}>
            <Button
              variant={showKnowledgePanel ? "secondary" : "outline"}
              size="sm"
              onClick={() => {
                setShowKnowledgePanel(!showKnowledgePanel);
                if (showSettings) setShowSettings(false);
              }}
              className={cn(
                "gap-1.5 group/kb",
                config.kb_project_ids && config.kb_project_ids.length > 0 && "border-purple-500/50 hover:border-purple-400"
              )}
              disabled={isRunning}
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
              anchorRef={knowledgePanelRef}
            >
              <div className="flex items-center gap-2 pb-2 border-b border-border">
                <Brain className="w-4 h-4 text-purple-500" />
                <span className="text-sm font-medium">Knowledge Settings</span>
              </div>
              <KnowledgeBaseMultiSelect
                selectedIds={config.kb_project_ids || []}
                onChange={(ids) => {
                  setConfig({
                    ...config,
                    kb_project_ids: ids,
                    kb_enabled: ids.length > 0,
                  });
                }}
                fetchProjects={fetchKBProjects}
                filterDomains={sectorConfig?.kbDomains}
                disabled={isRunning}
              />
              <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                Select knowledge bases to augment AI test generation with domain-specific patterns and standards.
              </p>
            </KnowledgePopover>
          </div>

          {/* LLM Settings: editable on idle, read-only label otherwise */}
          {status === "idle" ? (
            <div className="relative" ref={settingsRef}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setShowSettings(!showSettings);
                  if (showKnowledgePanel) setShowKnowledgePanel(false);
                }}
                className={`gap-1.5 ${showSettings ? "border-primary text-primary" : ""}`}
              >
                <LLMStatusDot providerId={llmPicker.providerId} model={llmPicker.model} />
                <span className="hidden sm:inline">{llmPicker.model || "LLM Settings"}</span>
                <ChevronDown className="w-3 h-3" />
              </Button>

              {showSettings && (
                <div className="absolute right-0 top-full mt-2 z-50 w-80 rounded-xl border bg-card shadow-lg p-4">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                    LLM Configuration
                  </p>
                  <LLMProviderModelPicker
                    value={llmPicker}
                    onChange={(v) => {
                      setLlmPicker(v);
                      setConfig({ ...config, llmProviderId: v.providerId, llmModel: v.model, llmTemperature: v.temperature });
                    }}
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-muted/50 text-sm text-muted-foreground">
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{llmPicker.model || "gemini-2.5-flash"}</span>
            </div>
          )}

          {status === "complete" && result && (
            <Button
              variant={showSaveToKB ? "secondary" : "outline"}
              size="sm"
              onClick={() => setShowSaveToKB(!showSaveToKB)}
              className="gap-1.5"
            >
              <Database className="w-3.5 h-3.5" />
              {showSaveToKB ? "Hide KB Panel" : "Save to KB"}
            </Button>
          )}
          {(status === "complete" || status === "error") && (
            <Button variant="outline" size="sm" onClick={reset}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              New Project
            </Button>
          )}
        </div>
      </div>

      {/* Run History Selector */}
      {pipelineContext && runHistory.length > 1 && (
        <div className="relative">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowRunHistory(!showRunHistory)}
            className="gap-2"
          >
            <History className="w-4 h-4" />
            Previous Runs ({runHistory.length})
            <ChevronDown className={cn("w-4 h-4 transition-transform", showRunHistory && "rotate-180")} />
          </Button>

          {showRunHistory && (() => {
            const totalPages = Math.ceil(runHistory.length / HISTORY_PAGE_SIZE);
            const startIndex = (historyPage - 1) * HISTORY_PAGE_SIZE;
            const paginatedHistory = runHistory.slice(startIndex, startIndex + HISTORY_PAGE_SIZE);
            
            return (
              <div className="absolute left-0 top-full mt-2 w-80 rounded-xl border border-border bg-card shadow-lg z-50 overflow-hidden">
                <div className="p-3 border-b border-border">
                  <p className="text-sm font-medium">Select a previous run</p>
                  <p className="text-xs text-muted-foreground">Choose which generated project to view</p>
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-border">
                  {paginatedHistory.map((run) => (
                    <button
                      key={run.runId}
                      onClick={() => handleSelectRun(run)}
                      className={cn(
                        "w-full p-3 text-left hover:bg-muted/50 flex items-center gap-3 transition-colors",
                        selectedRunId === run.runId && "bg-primary/5"
                      )}
                    >
                      <div className={cn(
                        "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
                        run.validated 
                          ? "bg-green-100 dark:bg-green-900/30" 
                          : "bg-muted"
                      )}>
                        {run.validated ? (
                          <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400" />
                        ) : (
                          <Clock className="w-4 h-4 text-muted-foreground" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium truncate">
                            {formatTimestamp(run.timestamp)}
                          </span>
                          {run.validated && (
                            <span className="text-[10px] bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 px-1.5 py-0.5 rounded">
                              Validated
                            </span>
                          )}
                          {selectedRunId === run.runId && (
                            <span className="text-[10px] bg-primary/10 text-primary px-1.5 py-0.5 rounded">
                              Selected
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
                          {(run.data as any)?.filesCreated?.length || 0} files generated
                        </p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                    </button>
                  ))}
                </div>
                {/* Pagination Controls */}
                {totalPages > 1 && (
                  <div className="p-2 border-t border-border flex items-center justify-between">
                    <button
                      onClick={() => setHistoryPage(p => Math.max(1, p - 1))}
                      disabled={historyPage === 1}
                      className="p-1.5 rounded-md hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs text-muted-foreground">
                      Page {historyPage} of {totalPages}
                    </span>
                    <button
                      onClick={() => setHistoryPage(p => Math.min(totalPages, p + 1))}
                      disabled={historyPage === totalPages}
                      className="p-1.5 rounded-md hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* DataGeni fixture banner — shown when an upstream DataGeni stage in the
          same pipeline produced test data. Auto-PlayPilot scripts can attach
          these fixtures as data-driven test inputs. */}
      {dataGeniFixture && status === "idle" && (
        <div className="rounded-lg border-2 border-cyan-300 dark:border-cyan-800 bg-cyan-50/50 dark:bg-cyan-950/20 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowFixtureDetails((v) => !v)}
            className="w-full flex items-start gap-3 p-3 text-left hover:bg-cyan-100/40 dark:hover:bg-cyan-900/20 transition-colors"
          >
            <Database className="w-5 h-5 mt-0.5 shrink-0 text-cyan-600 dark:text-cyan-400" />
            <div className="flex-1">
              <p className="text-sm font-semibold text-cyan-900 dark:text-cyan-100">
                DataGeni fixtures attached
              </p>
              <p className="text-xs text-cyan-800/80 dark:text-cyan-200/80 mt-0.5">
                {dataGeniFixture.totalRows.toLocaleString()} rows across{" "}
                {dataGeniFixture.entities} entit
                {dataGeniFixture.entities === 1 ? "y" : "ies"}
                {dataGeniFixture.testCaseToDataMap && Object.keys(dataGeniFixture.testCaseToDataMap).length > 0 && (
                  <> · {Object.keys(dataGeniFixture.testCaseToDataMap).length} test case mappings</>
                )}
                . Generated scripts can reference these fixtures for data-driven runs.
              </p>
            </div>
            <ChevronDown
              className={cn(
                "w-4 h-4 mt-1 shrink-0 text-cyan-600 dark:text-cyan-400 transition-transform",
                showFixtureDetails && "rotate-180",
              )}
            />
          </button>

          {showFixtureDetails && (
            <div className="border-t border-cyan-200 dark:border-cyan-900 p-3 space-y-3 bg-white/40 dark:bg-cyan-950/10">
              {/* Per-entity preview tables (paginated, 5 rows per page) */}
              {dataGeniFixture.records && Object.entries(dataGeniFixture.records).map(([entityName, rows]) => (
                <EntityPreviewTable key={entityName} entityName={entityName} rows={rows} />
              ))}

              {/* Test-case → data row mapping */}
              {dataGeniFixture.testCaseToDataMap && Object.keys(dataGeniFixture.testCaseToDataMap).length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-cyan-900 dark:text-cyan-100">
                    Test case → data mapping
                  </div>
                  <div className="overflow-x-auto rounded border border-cyan-200 dark:border-cyan-900 bg-white dark:bg-background max-h-48 overflow-y-auto">
                    <table className="text-[11px] w-full">
                      <thead className="bg-cyan-50 dark:bg-cyan-950/40 sticky top-0">
                        <tr>
                          <th className="text-left px-2 py-1 font-semibold text-cyan-900 dark:text-cyan-200">
                            Test case ID
                          </th>
                          <th className="text-left px-2 py-1 font-semibold text-cyan-900 dark:text-cyan-200">
                            Bound rows
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(dataGeniFixture.testCaseToDataMap).slice(0, 50).map(([tcId, mappings]) => (
                          <tr
                            key={tcId}
                            className="border-t border-cyan-100 dark:border-cyan-900/50"
                          >
                            <td className="px-2 py-1 font-mono text-foreground whitespace-nowrap">
                              {tcId}
                            </td>
                            <td className="px-2 py-1 text-muted-foreground">
                              {mappings.map((m, i) => (
                                <span key={i} className="inline-block mr-1.5">
                                  <span className="font-mono text-foreground">{m.entity}</span>
                                  <span className="text-cyan-600 dark:text-cyan-400">[{m.rowIndex}]</span>
                                </span>
                              ))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {Object.keys(dataGeniFixture.testCaseToDataMap).length > 50 && (
                    <p className="text-[10px] text-cyan-700 dark:text-cyan-300">
                      Showing first 50 of {Object.keys(dataGeniFixture.testCaseToDataMap).length} mappings.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── State machine rendering ── */}

      {status === "idle" && (
        <>
          {/* Show pipeline input from CaseGeni if available */}
          {pipelineInput && pipelineInput.test_cases?.length > 0 && usePipelineInput ? (
            <PipelineConfigForm
              testCases={pipelineInput.test_cases}
              config={config}
              onConfigChange={setConfig}
              onSubmit={run}
              onUseManualInput={() => setUsePipelineInput(false)}
              humanInLoop={pipelineContext?.humanInLoop}
            />
          ) : (
            <ConfigForm
              config={config}
              onConfigChange={setConfig}
              onSubmit={run}
              disabled={false}
              pipelineAvailable={!!pipelineInput && pipelineInput.test_cases?.length > 0}
              onUsePipelineInput={() => setUsePipelineInput(true)}
            />
          )}
        </>
      )}

      {isRunning && (
        <GenerationProgress
          stage={progress.stage}
          percent={progress.percent}
          onCancel={cancel}
          config={config}
        />
      )}

      {status === "complete" && result && (
        <>
          <GenerationResult 
            result={result} 
            onReset={reset} 
            isViewingResults={isViewingPreviousResults.current}
            selectedRunId={selectedRunId}
            pushPrefill={(() => {
              const fs = config.frameworkSource;
              // Prefer explicit frameworkSource, but fall back to whichever
              // repo URL is populated. In pipeline test-script mode the user
              // may have connected via the Existing Framework form before the
              // frameworkSource patch propagated, so relying solely on `fs`
              // misses valid prefills.
              if (config.githubRepoUrl && (fs === "github" || !fs || fs === "generate")) {
                return {
                  provider: "github" as const,
                  url: config.githubRepoUrl,
                  branch: config.githubBranch,
                  token: config.githubToken,
                };
              }
              if (config.azureRepoUrl && (fs === "azure-devops" || !fs)) {
                return {
                  provider: "azuredevops" as const,
                  url: config.azureRepoUrl,
                  branch: config.azureBranch,
                  token: config.azureToken,
                };
              }
              return undefined;
            })()}
          />
          {showSaveToKB && (
            <SharedSaveToKBPanel
              items={(result.files ?? []).map((f: Record<string, unknown>) => ({
                title: (f.path as string) || "Generated Script",
                content: (f.content as string) || JSON.stringify(f, null, 2),
                content_type: "test_case",
                external_id: f.path as string,
              }))}
              agentSource="auto-playpilot"
              providerId={llmPicker.providerId}
              itemLabel="test scripts"
              fetchProjects={fetchKBProjects}
              createProject={createKBProject}
              bulkSave={bulkSaveKBItems}
              onClose={() => setShowSaveToKB(false)}
              filterDomains={sectorConfig?.kbDomains}
            />
          )}
        </>
      )}

      {status === "error" && (
        <div className="flex flex-col items-center justify-center py-16 space-y-4">
          <div className="w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-destructive" />
          </div>
          <div className="text-center space-y-1">
            <p className="font-medium">Generation failed</p>
            <p className="text-sm text-muted-foreground max-w-sm">{error}</p>
          </div>
          <Button variant="outline" onClick={reset}>
            Try Again
          </Button>
        </div>
      )}
    </div>
  );
}
