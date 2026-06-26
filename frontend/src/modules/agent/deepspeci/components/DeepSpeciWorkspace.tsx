"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, RotateCcw, Settings2, Sparkles, ChevronDown, ArrowLeft, FolderOpen, History, Clock, CheckCircle2, ChevronRight, ChevronLeft, Brain, Trash2, Lock, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LLMConfigWarning } from "@/components/ui/llm-config-warning";
import { useDeepSpeci } from "../hooks/use-deepspeci";
import { InputPanel } from "./InputPanel";
import { ProgressDisplay } from "./ProgressDisplay";
import { ResultsDashboard } from "./ResultsDashboard";
import { KnowledgeBaseMultiSelect, KnowledgePopover, useTemplateKBLock, type SelectedConnectorInfo } from "@/components/knowledge";
import { getAgentIcon } from "../../agent-icons";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import { useSector } from "@/modules/sector";
import { fetchKBProjects, pushStoriesToJira } from "../services/deepspeci.service";
import { crawlUrls } from "@/app/(dashboard)/knowledge/api";
import type { GenerationConfig, DeepSpecResult, JiraPushRow, JiraSourceMeta } from "../types";
import { DEFAULT_GENERATION_CONFIG } from "../types";
import type { AgentOutput } from "@/modules/project/services/pipeline-data.service";
import { cn } from "@/lib/utils";
import { LLMProviderModelPicker, getDefaultLLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import { getProjectAsync } from "@/modules/project/services/project.service";
import { toast } from "sonner";

export function DeepSpeciWorkspace() {
  const router = useRouter();
  const { sectorConfig } = useSector();
  const { status, progress, result, error, analyze, cancel, reset, setResult } =
    useDeepSpeci();
  const { Icon, gradient, iconColor } = getAgentIcon("deepspeci");
  const { context: pipelineContext, hydrated, backUrl, getOwnOutput, getRunHistory, selectRun, deleteRun, saveOutput, updateOutput } = usePipelineContext();
  const [showSettings, setShowSettings] = useState(false);
  const [config, setConfig] = useState<GenerationConfig>(DEFAULT_GENERATION_CONFIG);
  const settingsRef = useRef<HTMLDivElement>(null);
  const knowledgeRef = useRef<HTMLDivElement>(null);
  const [showRunHistory, setShowRunHistory] = useState(false);
  const [runHistory, setRunHistory] = useState<AgentOutput[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const HISTORY_PAGE_SIZE = 5;
  const hasLoadedViewResults = useRef(false);
  const hasSavedResult = useRef(false);
  const isViewingPreviousResults = useRef(false);
  const runStartTime = useRef<number>(0);
  // Knowledge Base - show panel for multi-select
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);

  // Demo Pack seed text and Jira auto-save settings (read from pipeline agent config on hydration)
  const [demoPackSeedText, setDemoPackSeedText] = useState<string | null>(null);
  const [demoPackSourceUrl, setDemoPackSourceUrl] = useState<string | null>(null);
  const [demoPackKBId, setDemoPackKBId] = useState<string | null>(null);
  const [isRebuildingKB, setIsRebuildingKB] = useState(false);
  const [jiraTargetProjectKey, setJiraTargetProjectKey] = useState<string | null>(null);

  // Seed LLM config from first configured provider on mount
  useEffect(() => {
    const defaults = getDefaultLLMPickerValue();
    if (defaults && !config.providerId) {
      setConfig(prev => ({
        ...prev,
        providerId: defaults.providerId,
        llm_model: defaults.model,
        llm_temperature: defaults.temperature,
      }));
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Set knowledge config from pipeline agent config (template pre-selection)
  const { kbLockedByTemplate, kbLockedIds, kbPreSelectedIds } = useTemplateKBLock("deepspeci", pipelineContext);

  // Apply template KB pre-selection to config
  useEffect(() => {
    if (kbPreSelectedIds.length > 0 && (config.kb_project_ids?.length ?? 0) === 0) {
      setConfig(prev => ({
        ...prev,
        kb_project_ids: kbPreSelectedIds,
        kb_enabled: true,
      }));
    }
  }, [kbPreSelectedIds]); // eslint-disable-line react-hooks/exhaustive-deps

  // Read demo pack seed text and Jira settings from pipeline agent config after hydration.
  // Only runs when there's no existing output (i.e. first open of a freshly created demo pack).
  useEffect(() => {
    if (!hydrated || !pipelineContext?.projectId || pipelineContext.viewResults) return;
    const existingOutput = getOwnOutput("deepspeci");
    if (existingOutput) return; // already has output — don't overwrite

    const load = async () => {
      const project = await getProjectAsync(pipelineContext.projectId);
      if (!project) return;
      const pipeline = pipelineContext.pipelineId
        ? project.pipelines?.find(p => p.id === pipelineContext.pipelineId) ?? project.pipelines?.[0]
        : project.pipelines?.[0];
      const agentEntry = pipeline?.agents?.find(a => a.agentId === "deepspeci");
      const cfg = agentEntry?.config as Record<string, unknown> | undefined;
      if (!cfg) return;

      if (typeof cfg.demoPackSeedText === "string" && cfg.demoPackSeedText) {
        setDemoPackSeedText(cfg.demoPackSeedText);
      }
      if (typeof cfg.demoPackSourceUrl === "string" && cfg.demoPackSourceUrl) {
        setDemoPackSourceUrl(cfg.demoPackSourceUrl);
      }
      if (Array.isArray(cfg.kb_project_ids) && cfg.kb_project_ids.length > 0) {
        setDemoPackKBId(String(cfg.kb_project_ids[0]));
      }
      if (typeof cfg.jiraTargetProjectKey === "string" && cfg.jiraTargetProjectKey) {
        setJiraTargetProjectKey(cfg.jiraTargetProjectKey);
      }
    };

    load().catch(() => {/* non-fatal */});
  }, [hydrated, pipelineContext?.projectId, pipelineContext?.pipelineId, pipelineContext?.viewResults]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load previous results when viewResults is true — wait for hydration so the
  // in-memory cache has backend data available for getRunHistory / getOwnOutput.
  useEffect(() => {
    if (hydrated && pipelineContext?.viewResults && !hasLoadedViewResults.current) {
      hasLoadedViewResults.current = true;
      isViewingPreviousResults.current = true;
      const history = getRunHistory("deepspeci");
      setRunHistory(history);

      // If a specific run was requested, find and load it; otherwise load latest
      const targetRunId = pipelineContext.selectedRunId;
      const target = targetRunId
        ? history.find(r => r.runId === targetRunId) ?? null
        : getOwnOutput("deepspeci");

      if (target?.data) {
        setResult(target.data as DeepSpecResult);
        setSelectedRunId(target.runId || null);
        // Do NOT call selectRun here — viewing history should not update the
        // "current" output pointer in localStorage (would pollute the new pipeline).
      }
    }
  }, [hydrated, pipelineContext?.viewResults, pipelineContext?.selectedRunId, getOwnOutput, getRunHistory, selectRun, setResult]);

  // Auto-save result when analysis completes (if running from pipeline)
  // Only save if we're running a new analysis, not viewing previous results
  useEffect(() => {
    if (status === "complete" && result && pipelineContext && !hasSavedResult.current && !isViewingPreviousResults.current) {
      hasSavedResult.current = true;
      // Save the FULL result to pipeline data (not validated yet - user needs to validate)
      const _elapsedMs = runStartTime.current > 0 ? Date.now() - runStartTime.current : undefined;
      
      // Capture KB config NOW to avoid stale references
      const kbConfig = {
        kb_project_ids: config.kb_project_ids ? [...config.kb_project_ids] : [],
        kb_enabled: config.kb_enabled ?? false,
        kb_connector_ids: config.kb_connector_ids ? [...config.kb_connector_ids] : [],
      };
      console.log('[DeepSpeci saveOutput] Saving with KB config:', kbConfig);
      
      const runId = saveOutput("deepspeci", {
        _elapsedMs,
        user_stories: result.user_stories,
        original_stories: result.original_stories,
        domain: result.domain,
        document_type: result.document_type,
        overall_quality_score: result.overall_quality_score,
        overall_score: result.overall_score,
        threshold: result.threshold,
        status: result.status,
        llm_pre_score: result.llm_pre_score,
        llm_post_score: result.llm_post_score,
        improvement_percentage: result.improvement_percentage,
        total_time_seconds: result.total_time_seconds,
        pre_gate_results: result.pre_gate_results,
        post_gate_results: result.post_gate_results,
        gates: result.gates,
        gate_comparison: result.gate_comparison,
        invest_compliance: result.invest_compliance,
        improvement_notes: result.improvement_notes,
        refinement_metadata: result.refinement_metadata,
        traceability: result.traceability,
        golden_checklist_result: result.golden_checklist_result,
        rag_context: result.rag_context,
        // KB configuration — so downstream agents (CaseGeni, etc) can inherit the selected KBs
        ...kbConfig,
      }, false);
      if (runId) {
        setSelectedRunId(runId);
        // Update run history
        const history = getRunHistory("deepspeci");
        setRunHistory(history);
      }
    }
  }, [status, result, pipelineContext, saveOutput, getRunHistory]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset flags when starting a new analysis
  useEffect(() => {
    if (status === "running") {
      runStartTime.current = Date.now();
      hasSavedResult.current = false;
      isViewingPreviousResults.current = false;
    }
  }, [status]);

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

  const handleAnalyze = (text: string, jiraSourceKeys?: string[], jiraSourceTypes?: string[], jiraSourceMeta?: Record<string, JiraSourceMeta>) => {
    // Store jira source keys + types + meta in the config for inclusion in the result
    const enhancedConfig = {
      ...config,
      sector_hint: sectorConfig?.id,
      jira_source_issues: jiraSourceKeys,
      jira_source_types: jiraSourceTypes,
      jira_source_meta: jiraSourceMeta,
    };
    analyze(text, enhancedConfig);
  };

  const handleBackToProject = () => {
    if (pipelineContext) {
      router.push(backUrl);
    }
  };

  const handleSelectRun = (run: AgentOutput) => {
    if (run.runId) {
      selectRun("deepspeci", run.runId);
      setResult(run.data as DeepSpecResult);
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

  const handleDeleteRun = (e: React.MouseEvent, run: AgentOutput) => {
    e.stopPropagation(); // Prevent triggering the select action
    if (!run.runId) return;
    
    if (confirm(`Delete this run from ${formatTimestamp(run.timestamp)}?`)) {
      const deleted = deleteRun("deepspeci", run.runId);
      if (deleted) {
        // Refresh the history
        const history = getRunHistory("deepspeci");
        setRunHistory(history);
        
        // If the deleted run was selected, clear selection or select the first available
        if (selectedRunId === run.runId) {
          if (history.length > 0) {
            setSelectedRunId(history[0].runId || null);
            setResult(history[0].data as DeepSpecResult);
          } else {
            setSelectedRunId(null);
            reset();
          }
        }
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

  /** Re-crawl the demo pack source URL to refresh KB content. */
  const handleRebuildKB = async () => {
    if (!demoPackSourceUrl || !demoPackKBId || isRebuildingKB) return;
    setIsRebuildingKB(true);
    try {
      await crawlUrls(demoPackKBId, [demoPackSourceUrl], { maxDepth: 1, maxPages: 15 });
    } catch (err) {
      console.warn("[DeepSpeci] KB rebuild failed:", err);
    } finally {
      setIsRebuildingKB(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Pipeline Context Banner */}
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
          {demoPackSourceUrl && demoPackKBId && (
            <>
              <div className="h-4 w-px bg-border" />
              <Button
                variant="ghost"
                size="sm"
                onClick={handleRebuildKB}
                disabled={isRebuildingKB}
                className="gap-2 text-muted-foreground hover:text-foreground hover:bg-primary/10"
                title={`Re-crawl ${demoPackSourceUrl} to refresh Knowledge Base`}
              >
                <RefreshCw className={cn("w-3.5 h-3.5", isRebuildingKB && "animate-spin")} />
                {isRebuildingKB ? "Re-crawling KB…" : "Rebuild KB"}
              </Button>
            </>
          )}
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
            <h1 className="text-2xl font-semibold">DeepSpeci</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            AI-powered requirement analysis — transforms BRDs, technical specs,
            and raw user stories into INVEST-compliant, validated stories with
            full quality gate scoring.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Knowledge Context Popover - similar to AI Settings */}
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
              {kbLockedByTemplate && (
                <Lock className="w-3 h-3 text-amber-500" />
              )}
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
                  // Ensure locked IDs can never be removed
                  const merged = [...new Set([...kbLockedIds, ...ids])];
                  setConfig(prev => ({
                    ...prev,
                    kb_project_ids: merged,
                    kb_enabled: merged.length > 0,
                  }));
                }}
                onConnectorsChange={(connectors: SelectedConnectorInfo[]) => {
                  // Detect if any selected connector is Guidewire
                  const guidewireConn = connectors.find(c => c.name.toLowerCase().includes('guidewire'));
                  console.log('[DeepSpeci] KB connectors selected:', connectors.map(c => c.name));
                  setConfig(prev => ({
                    ...prev,
                    required_kb_connector: guidewireConn ? 'Guidewire' : null,
                    kb_connector_ids: connectors.map(c => c.id),
                    // Ensure KB is enabled when connectors are selected
                    kb_enabled: connectors.length > 0 || prev.kb_enabled,
                  }));
                }}
                disabled={status === "running"}
                lockedIds={kbLockedIds}
                fetchProjects={fetchKBProjects}
                filterDomains={sectorConfig?.kbDomains}
              />
              {kbLockedByTemplate && (
                <p className="text-[10px] text-amber-600 dark:text-amber-400 pt-1">
                  Guidewire connector locked by template. You can still add other knowledge bases.
                </p>
              )}
              <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                Select knowledge bases to augment AI analysis with domain-specific standards.
              </p>
            </KnowledgePopover>
          </div>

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
                <LLMStatusDot providerId={config.providerId} model={config.llm_model} />
                <span className="hidden sm:inline">{config.llm_model || "Select model"}</span>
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
                    value={{ providerId: config.providerId, model: config.llm_model, temperature: config.llm_temperature }}
                    onChange={(v) => setConfig(prev => ({ ...prev, providerId: v.providerId, llm_model: v.model, llm_temperature: v.temperature }))}
                  />

                  <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                    These settings apply to all AI-powered analysis in this session.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-muted/50 text-sm text-muted-foreground">
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{config.llm_model || "No model"}</span>
            </div>
          )}

          {(status === "complete" || status === "error" || status === "cancelled") && (
            <Button variant="outline" size="sm" onClick={reset}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              New Analysis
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
                  <p className="text-xs text-muted-foreground">Choose which result to use for the pipeline</p>
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-border">
                  {paginatedHistory.map((run) => (
                    <div
                      key={run.runId}
                      className={cn(
                        "w-full p-3 text-left hover:bg-muted/50 flex items-center gap-3 transition-colors group",
                        selectedRunId === run.runId && "bg-primary/5"
                      )}
                    >
                      <button
                        onClick={() => handleSelectRun(run)}
                        className="flex items-center gap-3 flex-1 min-w-0"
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
                            {(run.data as any)?.user_stories?.length || 0} user stories generated
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                      </button>
                      <button
                        onClick={(e) => handleDeleteRun(e, run)}
                        className="p-1.5 rounded-md opacity-0 group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive transition-all shrink-0"
                        title="Delete this run"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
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

      {/* ── State machine rendering ── */}

      {status === "idle" && (
        <InputPanel 
          onAnalyze={handleAnalyze}
          config={config}
          onConfigChange={setConfig}
          initialText={demoPackSeedText ?? undefined}
        />
      )}

      {status === "running" && (
        <ProgressDisplay
          stage={progress.stage}
          percent={progress.percent}
          onCancel={cancel}
          kbEnabled={config.kb_enabled}
        />
      )}

      {status === "complete" && result && (() => {
        // Detect if LLM failed - don't show results if LLM wasn't hit properly
        const hasLLMFailure = !!(
          result.llm_errors?.length ||
          // 0% improvement with failed gate compliance suggests LLM refinement failed
          (result.improvement_percentage === 0 && 
           result.refinement_metadata && 
           !result.refinement_metadata.threshold_met &&
           (result.refinement_metadata.attempts_made ?? 0) > 0) ||
          // Pre and post scores identical often means LLM didn't process
          (result.llm_pre_score === result.llm_post_score && 
           result.llm_pre_score > 0 &&
           (result.refinement_metadata?.attempts_made ?? 0) > 0)
        );

        if (hasLLMFailure) {
          return (
            <div className="flex flex-col items-center justify-center py-16 space-y-6 max-w-lg mx-auto">
              <div className="w-16 h-16 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center">
                <AlertTriangle className="w-8 h-8 text-amber-600" />
              </div>
              <div className="text-center space-y-2">
                <p className="text-lg font-semibold">LLM Processing Failed</p>
                <p className="text-sm text-muted-foreground max-w-md">
                  The analysis completed but the AI refinement step failed. The results may be incomplete or inaccurate.
                </p>
                {result.llm_errors?.[0] && (
                  <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 mt-4">
                    <p className="text-xs font-mono text-amber-700 dark:text-amber-300">
                      {result.llm_errors[0].error_message || "LLM call failed"}
                    </p>
                  </div>
                )}
                <div className="text-sm text-muted-foreground space-y-2 mt-4">
                  <p className="font-medium text-foreground">Possible causes:</p>
                  <ul className="list-disc list-inside text-left space-y-1">
                    <li>Azure Firewall blocking access (403 error)</li>
                    <li>Invalid or expired API key</li>
                    <li>Network connectivity issues</li>
                    <li>LLM returned malformed response</li>
                  </ul>
                </div>
              </div>
              <div className="flex gap-3">
                <Button variant="outline" onClick={reset}>
                  Try Again
                </Button>
                <Button variant="default" onClick={() => router.push("/integrations")}>
                  Configure LLM
                </Button>
              </div>
            </div>
          );
        }

        return (
          <ResultsDashboard 
            result={result}
            providerId={config.providerId}
            jiraTargetProjectKey={jiraTargetProjectKey}
            onResultChange={(updated) => {
              setResult(updated);
              // Persist edited stories to localStorage so CaseGeni sees the changes
              updateOutput("deepspeci", {
                user_stories: updated.user_stories,
                original_stories: updated.original_stories,
                domain: updated.domain,
                document_type: updated.document_type,
                overall_quality_score: updated.overall_quality_score,
                overall_score: updated.overall_score,
                threshold: updated.threshold,
                status: updated.status,
                llm_pre_score: updated.llm_pre_score,
                llm_post_score: updated.llm_post_score,
                improvement_percentage: updated.improvement_percentage,
                total_time_seconds: updated.total_time_seconds,
                pre_gate_results: updated.pre_gate_results,
                post_gate_results: updated.post_gate_results,
                gates: updated.gates,
                gate_comparison: updated.gate_comparison,
                invest_compliance: updated.invest_compliance,
                improvement_notes: updated.improvement_notes,
                refinement_metadata: updated.refinement_metadata,
                traceability: updated.traceability,
                golden_checklist_result: updated.golden_checklist_result,
              }, selectedRunId ?? undefined);
            }}
            onRegenerate={result.refinement_metadata?.can_regenerate ? reset : undefined}
            selectedRunId={selectedRunId}
          />
        );
      })()}

      {status === "error" && (
        <div className="flex flex-col items-center justify-center py-16 space-y-6 max-w-lg mx-auto">
          <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertTriangle className="w-8 h-8 text-destructive" />
          </div>
          <div className="text-center space-y-2">
            <p className="text-lg font-semibold">Analysis Failed</p>
            <div className="p-4 rounded-lg bg-destructive/5 border border-destructive/20">
              <p className="text-sm text-destructive font-medium">{error}</p>
            </div>
            {/* Show helpful suggestions based on error type */}
            {error?.toLowerCase().includes("403") || error?.toLowerCase().includes("firewall") ? (
              <div className="text-sm text-muted-foreground space-y-2 mt-4">
                <p className="font-medium text-foreground">Possible causes:</p>
                <ul className="list-disc list-inside text-left space-y-1">
                  <li>Azure Firewall is blocking your IP address</li>
                  <li>VPN connection required for Azure resources</li>
                  <li>API endpoint configuration issue</li>
                </ul>
                <p className="mt-3">
                  <Button variant="link" className="p-0 h-auto text-primary" onClick={() => router.push("/integrations")}>
                    Go to Settings → Integrations
                  </Button>
                  {" "}to reconfigure or try a different LLM provider.
                </p>
              </div>
            ) : error?.toLowerCase().includes("401") || error?.toLowerCase().includes("auth") || error?.toLowerCase().includes("key") ? (
              <div className="text-sm text-muted-foreground space-y-2 mt-4">
                <p>Your API key may be invalid or expired.</p>
                <Button variant="link" className="p-0 h-auto text-primary" onClick={() => router.push("/integrations")}>
                  Update your API key in Settings
                </Button>
              </div>
            ) : error?.toLowerCase().includes("timeout") || error?.toLowerCase().includes("connection") ? (
              <div className="text-sm text-muted-foreground space-y-2 mt-4">
                <p>Network connection issue. Check your internet connection and try again.</p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground mt-2">
                If this persists, check your LLM configuration in{" "}
                <Button variant="link" className="p-0 h-auto text-primary" onClick={() => router.push("/integrations")}>
                  Settings → Integrations
                </Button>
              </p>
            )}
          </div>
          <div className="flex gap-3">
            <Button variant="outline" onClick={reset}>
              Try Again
            </Button>
            <Button variant="default" onClick={() => router.push("/integrations")}>
              Configure LLM
            </Button>
          </div>
        </div>
      )}

      {status === "cancelled" && (
        <div className="flex flex-col items-center justify-center py-16 space-y-4">
          <div className="w-16 h-16 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center">
            <AlertTriangle className="w-8 h-8 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-center space-y-2">
            <h3 className="text-lg font-semibold">Analysis Cancelled</h3>
            <p className="text-muted-foreground max-w-md">
              The analysis was stopped before completion. Your input is preserved — 
              you can start a new analysis whenever you&apos;re ready.
            </p>
          </div>
          <Button variant="default" onClick={reset} className="mt-2">
            <RotateCcw className="w-4 h-4 mr-2" />
            Start New Analysis
          </Button>
        </div>
      )}
    </div>
  );
}
