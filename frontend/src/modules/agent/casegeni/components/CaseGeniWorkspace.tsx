"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, RotateCcw, Settings2, Sparkles, ChevronDown, ArrowLeft, FolderOpen, FileText, CheckCircle2, History, Clock, ChevronRight, ChevronLeft, Brain, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LLMConfigWarning } from "@/components/ui/llm-config-warning";
import { useCaseGeni } from "../hooks/use-casegeni";
import { InputPanel } from "./InputPanel";
import { PipelineInputPanel } from "./PipelineInputPanel";
import { ProgressDisplay } from "./ProgressDisplay";
import { ResultsDashboard } from "./ResultsDashboard";
import { getAgentIcon } from "../../agent-icons";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import type { CaseGeniResult, GenerateConfig } from "../types";
import type { AgentOutput } from "@/modules/project/services/pipeline-data.service";
import { cn } from "@/lib/utils";
import { LLMProviderModelPicker, getDefaultLLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import { KnowledgeBaseMultiSelect, KnowledgePopover, useTemplateKBLock, type SelectedConnectorInfo } from "@/components/knowledge";
import { SharedSaveToKBPanel } from "@/components/knowledge/SharedSaveToKBPanel";
import { useSector } from "@/modules/sector";
import type { KBSaveItem } from "@/components/knowledge/SharedSaveToKBPanel";
import { fetchKBProjects, createKBProject, bulkSaveKBItems } from "../services/casegeni.service";

interface DeepSpeciUserStory {
  title?: string;
  story_id?: string;
  description?: string;
  as_a?: string;
  i_want_to?: string;
  so_that?: string;
  // Can be either string[] (from DeepSpeci) or Array<{id, description}> - we normalize to the latter
  acceptance_criteria?: string[] | Array<{
    id?: string;
    description?: string;
  }>;
}

interface NormalizedUserStory {
  title?: string;
  as_a?: string;
  i_want_to?: string;
  so_that?: string;
  acceptance_criteria?: Array<{
    id?: string;
    description?: string;
  }>;
}

interface DeepSpeciOutput {
  user_stories: DeepSpeciUserStory[];
  filtered_user_stories?: DeepSpeciUserStory[]; // approved-only ACs set by user review in DeepSpeci
  domain?: string;
  document_type?: string;
  overall_quality_score?: number;
}

/**
 * Normalize DeepSpeci user stories to the format expected by PipelineInputPanel
 * Handles both string[] and Array<{id, description}> formats for acceptance_criteria
 */
function normalizeUserStories(stories: DeepSpeciUserStory[]): NormalizedUserStory[] {
  return stories.map((story, storyIndex) => {
    // Normalize acceptance_criteria
    let normalizedAC: Array<{ id?: string; description?: string }> = [];
    
    if (story.acceptance_criteria && Array.isArray(story.acceptance_criteria)) {
      normalizedAC = story.acceptance_criteria.map((ac, acIndex) => {
        if (typeof ac === "string") {
          // If it's a string, create an object with id and description
          return {
            id: `AC${acIndex + 1}`,
            description: ac,
          };
        } else if (typeof ac === "object" && ac !== null) {
          // Already in object format
          return {
            id: ac.id || `AC${acIndex + 1}`,
            description: ac.description || "",
          };
        }
        return { id: `AC${acIndex + 1}`, description: "" };
      });
    }

    // Extract as_a, i_want_to, so_that from description if not present
    let as_a = story.as_a;
    let i_want_to = story.i_want_to;
    let so_that = story.so_that;
    
    if (!as_a && !i_want_to && story.description) {
      // Try to parse "As a... I want to... So that..." format
      const asMatch = story.description.match(/As an?\s+(.+?)(?:,?\s+I want|$)/i);
      const wantMatch = story.description.match(/I want(?:\s+to)?\s+(.+?)(?:,?\s+So that|$)/i);
      const soMatch = story.description.match(/So that\s+(.+?)$/i);
      
      if (asMatch) as_a = asMatch[1].trim();
      if (wantMatch) i_want_to = wantMatch[1].trim();
      if (soMatch) so_that = soMatch[1].trim();
    }

    return {
      title: story.title || story.story_id || `User Story ${storyIndex + 1}`,
      as_a,
      i_want_to,
      so_that,
      acceptance_criteria: normalizedAC,
    };
  });
}

export function CaseGeniWorkspace() {
  const { sectorConfig } = useSector();
  const router = useRouter();
  const {
    status,
    progress,
    result,
    error,
    config,
    setConfig,
    generate,
    cancel,
    reset,
    setResult,
  } = useCaseGeni();
  const { Icon, gradient } = getAgentIcon("casegeni");
  const { context: pipelineContext, hydrated, backUrl, getInputFromPreviousAgent, getOwnOutput, getRunHistory, selectRun, saveOutput, updateOutput } = usePipelineContext();
  const [showSettings, setShowSettings] = useState(false);
  const [pipelineInput, setPipelineInput] = useState<DeepSpeciOutput | null>(null);
  const [usePipelineInput, setUsePipelineInput] = useState(true);
  const settingsRef = useRef<HTMLDivElement>(null);
  const knowledgeRef = useRef<HTMLDivElement>(null);
  const [showRunHistory, setShowRunHistory] = useState(false);
  const [runHistory, setRunHistory] = useState<AgentOutput[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const HISTORY_PAGE_SIZE = 5;
  const hasLoadedViewResults = useRef(false);
  const hasLoadedPipelineInput = useRef(false);
  const hasSavedResult = useRef(false);
  const runStartTime = useRef<number>(0);
  // Knowledge Base context
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);
  const [showSaveToKB, setShowSaveToKB] = useState(false);
  const { kbLockedByTemplate, kbLockedIds, kbPreSelectedIds, requiredKBConnectorName, resolvedConnectorIds } = useTemplateKBLock("casegeni", pipelineContext);

  // Apply template KB pre-selection
  useEffect(() => {
    if (kbPreSelectedIds.length > 0 && config.kb_project_ids?.length === 0) {
      setConfig((prev: GenerateConfig) => ({
        ...prev,
        kb_project_ids: kbPreSelectedIds,
        kb_connector_ids: resolvedConnectorIds,
        required_kb_connector: requiredKBConnectorName,
        kb_enabled: true,
      } as GenerateConfig));
    } else if (requiredKBConnectorName && !config.required_kb_connector) {
      // Template requires a connector but the user already had KB selected;
      // still mirror the name + resolved IDs so the backend prompt hint fires.
      setConfig((prev: GenerateConfig) => ({
        ...prev,
        kb_connector_ids: Array.from(new Set([...(prev.kb_connector_ids ?? []), ...resolvedConnectorIds])),
        required_kb_connector: requiredKBConnectorName,
      } as GenerateConfig));
    }
  }, [kbPreSelectedIds, requiredKBConnectorName, resolvedConnectorIds]); // eslint-disable-line react-hooks/exhaustive-deps

  // Seed LLM config from first configured provider on mount
  useEffect(() => {
    const defaults = getDefaultLLMPickerValue();
    if (defaults && !config.providerId) {
      setConfig((prev: GenerateConfig) => ({
        ...prev,
        providerId: defaults.providerId,
        llm_model: defaults.model,
        llm_temperature: defaults.temperature,
        sector_hint: sectorConfig?.id,
      } as GenerateConfig));
    } else if (sectorConfig?.id && config.sector_hint !== sectorConfig.id) {
      setConfig((prev: GenerateConfig) => ({ ...prev, sector_hint: sectorConfig.id } as GenerateConfig));
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Load previous results when viewResults is true — wait for hydration
  useEffect(() => {
    if (hydrated && pipelineContext?.viewResults && !hasLoadedViewResults.current) {
      hasLoadedViewResults.current = true;
      hasSavedResult.current = true; // Prevent auto-save treating this as a new run
      const history = getRunHistory("casegeni");
      setRunHistory(history);

      // If a specific run was requested, find and load it; otherwise load latest
      const targetRunId = pipelineContext.selectedRunId;
      const target = targetRunId
        ? history.find(r => r.runId === targetRunId) ?? null
        : getOwnOutput("casegeni");

      if (target?.data) {
        setResult(target.data as CaseGeniResult);
        setSelectedRunId(target.runId || null);
        // Do NOT call selectRun here — viewing history should not update the
        // "current" output pointer in localStorage (would pollute the new pipeline).
      }
    }
  }, [hydrated, pipelineContext?.viewResults, pipelineContext?.selectedRunId, getOwnOutput, getRunHistory, selectRun, setResult]);

  // Check for pipeline input from DeepSpeci
  useEffect(() => {
    console.log('[CaseGeni Pipeline Load] pipelineContext exists?', !!pipelineContext, 'viewResults?', pipelineContext?.viewResults, 'hasLoaded?', hasLoadedPipelineInput.current);
    if (pipelineContext && !pipelineContext.viewResults && !hasLoadedPipelineInput.current) {
      console.log('[CaseGeni Pipeline Load] Loading pipeline input from DeepSpeci...');
      hasLoadedPipelineInput.current = true;
      const input = getInputFromPreviousAgent("casegeni");
      console.log('[CaseGeni Pipeline Load] Previous agent output:', input);
      if (input?.data) {
        const deepSpeciOutput = input.data as DeepSpeciOutput & {
          kb_project_ids?: string[];
          kb_enabled?: boolean;
          kb_connector_ids?: string[];
        };
        console.log('[CaseGeni Pipeline Load] DeepSpeci output KB config:', {
          kb_project_ids: deepSpeciOutput.kb_project_ids,
          kb_enabled: deepSpeciOutput.kb_enabled,
          kb_connector_ids: deepSpeciOutput.kb_connector_ids,
        });
        setPipelineInput(deepSpeciOutput);
        // Inherit KB configuration from DeepSpeci if available and not already set
        if (deepSpeciOutput.kb_project_ids && deepSpeciOutput.kb_project_ids.length > 0 && (!config.kb_project_ids || config.kb_project_ids.length === 0)) {
          console.log('[CaseGeni Pipeline Load] Setting KB config from DeepSpeci:', deepSpeciOutput.kb_project_ids);
          setConfig((prev: GenerateConfig) => ({
            ...prev,
            kb_project_ids: deepSpeciOutput.kb_project_ids,
            kb_enabled: deepSpeciOutput.kb_enabled ?? true,
            kb_connector_ids: deepSpeciOutput.kb_connector_ids,
          } as GenerateConfig));
        } else {
          console.log('[CaseGeni Pipeline Load] KB config not inherited - conditions not met');
        }
      } else {
        console.log('[CaseGeni Pipeline Load] No previous agent output found');
      }
    }
  }, [pipelineContext]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-save result when generation completes (if running from pipeline)
  useEffect(() => {
    if (status === "complete" && result && pipelineContext && !hasSavedResult.current) {
      hasSavedResult.current = true;
      // Save the result to pipeline data (not validated yet - user needs to validate)
      const _elapsedMs = runStartTime.current > 0 ? Date.now() - runStartTime.current : undefined;
      const runId = saveOutput("casegeni", { ...result, _elapsedMs }, false);
      if (runId) {
        setSelectedRunId(runId);
        // Update run history
        const history = getRunHistory("casegeni");
        setRunHistory(history);
      }
    }
  }, [status, result, pipelineContext, saveOutput, getRunHistory]);

  // Reset hasSavedResult when starting a new generation
  useEffect(() => {
    if (status === "running") {
      hasSavedResult.current = false;
      runStartTime.current = Date.now();
    }
  }, [status]);

  // Close popovers when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      // Close Settings popover
      if (settingsRef.current && !settingsRef.current.contains(event.target as Node)) {
        setShowSettings(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleBackToProject = () => {
    if (pipelineContext) {
      router.push(backUrl);
    }
  };

  const handleSelectRun = (run: AgentOutput) => {
    if (run.runId) {
      selectRun("casegeni", run.runId);
      setResult(run.data as CaseGeniResult);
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
            <h1 className="text-2xl font-semibold">CaseGeni</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            Transforms requirements and user stories into structured,
            execution-ready test cases with full traceability, quality review,
            and suite optimisation.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Knowledge Base Settings */}
          <div className="relative" ref={knowledgeRef}>
            <Button
              variant={showKnowledgePanel ? "secondary" : "outline"}
              size="sm"
              onClick={() => {
                setShowKnowledgePanel(!showKnowledgePanel);
                if (showSettings) setShowSettings(false);
              }}
              className="gap-1.5 group/kb"
            >
              <Brain className="w-3.5 h-3.5" />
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
              {(() => {
                console.log('[CaseGeni KB Component Render]', {
                  selectedIds: config.kb_project_ids,
                  disabled: status === "running",
                  status,
                  lockedIds: kbLockedIds,
                });
                return null;
              })()}
              <KnowledgeBaseMultiSelect
                selectedIds={config.kb_project_ids || []}
                onChange={(ids) => {
                  console.log('[CaseGeni KB onChange callback triggered]', { receivedIds: ids, currentConfig: config.kb_project_ids });
                  const merged = [...new Set([...kbLockedIds, ...ids])];
                  console.log('[CaseGeni KB onChange merged]', merged);
                  setConfig((prevConfig: GenerateConfig) => ({
                    ...prevConfig,
                    kb_project_ids: merged,
                    kb_enabled: merged.length > 0,
                  } as GenerateConfig));
                }}
                onConnectorsChange={(connectors: SelectedConnectorInfo[]) => {
                  // Detect if any selected connector is Guidewire
                  const guidewireConn = connectors.find(c => c.name.toLowerCase().includes('guidewire'));
                  console.log('[CaseGeni] KB connectors selected:', connectors.map(c => c.name));
                  setConfig((prevConfig: GenerateConfig) => ({
                    ...prevConfig,
                    required_kb_connector: guidewireConn ? 'Guidewire' : null,
                    kb_connector_ids: connectors.map(c => c.id),
                    // Ensure KB is enabled when connectors are selected
                    kb_enabled: connectors.length > 0 || prevConfig.kb_enabled,
                  } as GenerateConfig));
                }}
                fetchProjects={fetchKBProjects}
                disabled={status === "running"}
                lockedIds={kbLockedIds}
              />
              {kbLockedByTemplate && (
                <p className="text-[10px] text-amber-600 dark:text-amber-400 pt-1">
                  Guidewire connector locked by template.
                </p>
              )}
              <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                Select knowledge bases to augment AI test generation with domain-specific patterns and standards.
              </p>
            </KnowledgePopover>
          </div>

          {/* LLM Settings: editable dropdown on idle, read-only label otherwise */}
          {status === "idle" ? (
            <div className="relative" ref={settingsRef}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowSettings(!showSettings)}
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
                    onChange={(v) => setConfig((prev: GenerateConfig) => ({ ...prev, providerId: v.providerId, llm_model: v.model, llm_temperature: v.temperature } as GenerateConfig))}
                  />

                  <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                    These settings apply to all AI-powered test case generation in this session.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-muted/50 text-sm text-muted-foreground">
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{config.llm_model || "Select model"}</span>
            </div>
          )}

          {(status === "complete" || status === "error" || status === "cancelled") && (
            <Button variant="outline" size="sm" onClick={reset}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              New Generation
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
                  <p className="text-xs text-muted-foreground">Choose which test cases to use for the pipeline</p>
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
                          {(run.data as any)?.test_cases?.length || 0} test cases generated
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

      {/* ── State machine rendering ── */}

      {status === "idle" && (
        <>
          {/* Show pipeline input from DeepSpeci if available.
              Use filtered_user_stories (approved ACs only) when the user reviewed in DeepSpeci,
              otherwise fall back to the full user_stories set. */}
          {pipelineInput && pipelineInput.user_stories?.length > 0 && usePipelineInput ? (
            <PipelineInputPanel
              userStories={normalizeUserStories(pipelineInput.filtered_user_stories ?? pipelineInput.user_stories)}
              domain={pipelineInput.domain}
              qualityScore={pipelineInput.overall_quality_score}
              config={config}
              onConfigChange={setConfig}
              onGenerate={generate}
              onUseManualInput={() => setUsePipelineInput(false)}
            />
          ) : (
            <InputPanel
              config={config}
              onConfigChange={setConfig}
              onGenerate={generate}
              pipelineAvailable={!!pipelineInput && pipelineInput.user_stories?.length > 0}
              onUsePipelineInput={() => setUsePipelineInput(true)}
              llmConfig={{
                llm_model: config.llm_model,
              }}
            />
          )}
        </>
      )}

      {status === "running" && (
        <ProgressDisplay
          stage={progress.stage}
          percent={progress.percent}
          detail={progress.detail}
          onCancel={cancel}
          kbEnabled={config.kb_enabled}
        />
      )}

      {status === "complete" && result && (() => {
        // Detect if LLM failed - don't show results if no test cases generated or LLM errors present
        const hasLLMFailure = !!(
          result.llm_errors?.length ||
          // No test cases generated usually means LLM failed
          (!result.test_cases || result.test_cases.length === 0)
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
                  {result.test_cases?.length === 0 
                    ? "No test cases were generated. The AI model may have failed to process your input."
                    : "The test case generation failed due to an LLM error."}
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
                    <li>LLM returned malformed JSON response</li>
                    <li>Invalid or expired API key</li>
                    <li>Network connectivity issues</li>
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
            selectedRunId={selectedRunId}
            onResultChange={(next) => {
              setResult(next);
              // Persist edits to pipeline data so the next agent reads the
              // updated test cases (and approval state is durable across reloads).
              if (pipelineContext) {
                updateOutput("casegeni", next, selectedRunId ?? undefined);
              }
            }}
            providerId={config.providerId}
            fetchProjects={fetchKBProjects}
            createProject={(data) => createKBProject(data as Parameters<typeof createKBProject>[0])}
            bulkSave={(data) => bulkSaveKBItems(data as Parameters<typeof bulkSaveKBItems>[0])}
          />
        );
      })()}

      {status === "error" && (
        <div className="flex flex-col items-center justify-center py-16 space-y-6 max-w-lg mx-auto">
          <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertTriangle className="w-8 h-8 text-destructive" />
          </div>
          <div className="text-center space-y-2">
            <p className="text-lg font-semibold">Generation Failed</p>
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
            ) : error?.toLowerCase().includes("non-json") || error?.toLowerCase().includes("parse") ? (
              <div className="text-sm text-muted-foreground space-y-2 mt-4">
                <p className="font-medium text-foreground">LLM returned invalid response</p>
                <p>The AI model returned malformed JSON. This can happen with some models.</p>
                <p className="mt-2">Try using a different model like <strong>GPT-4o</strong> or <strong>Gemini</strong>.</p>
              </div>
            ) : error?.toLowerCase().includes("401") || error?.toLowerCase().includes("auth") || error?.toLowerCase().includes("key") ? (
              <div className="text-sm text-muted-foreground space-y-2 mt-4">
                <p>Your API key may be invalid or expired.</p>
                <Button variant="link" className="p-0 h-auto text-primary" onClick={() => router.push("/integrations")}>
                  Update your API key in Settings
                </Button>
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
          <p className="text-muted-foreground">Generation cancelled.</p>
          <Button variant="outline" onClick={reset}>
            Start New Generation
          </Button>
        </div>
      )}
    </div>
  );
}
