"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, RotateCcw, Settings2, Sparkles, Brain, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LLMProviderModelPicker, getDefaultLLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import type { LLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { KnowledgeBaseMultiSelect, KnowledgePopover, useTemplateKBLock } from "@/components/knowledge";
import { useSector } from "@/modules/sector";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import { getAgentIcon } from "../../agent-icons";
import { usePerfXi } from "../hooks/use-perf-xi";
import { fetchKBProjects, createKBProject, bulkSaveKBItems, runGreenfield } from "../services/perf-xi.service";import type { GreenfieldResult } from "../types";
import type { GreenfieldRunItem } from "./greenfield/GreenfieldInputPanel";
import { ALL_TEST_TYPES } from "./greenfield/GreenfieldInputPanel";
import { SharedSaveToKBPanel } from "@/components/knowledge/SharedSaveToKBPanel";
import { cn } from "@/lib/utils";
import type { PerfXiMode, ScriptLogicJSON, ScriptTool, WorkloadFlow } from "../types";
import { ModePicker } from "./ModePicker";
import { WorkloadFlowPicker } from "./WorkloadFlowPicker";
import { StepperBar, type PerfXiStep } from "./StepperBar";
import { ProgressDisplay } from "./ProgressDisplay";
import { GreenfieldInputPanel } from "./greenfield/GreenfieldInputPanel";
import { GreenfieldResults } from "./greenfield/GreenfieldResults";
import { BrownfieldInputPanel } from "./brownfield/BrownfieldInputPanel";
import { BrownfieldResults } from "./brownfield/BrownfieldResults";
import { ScriptInputPanel } from "./script-automation/ScriptInputPanel";
import { ScriptLogicReview } from "./script-automation/ScriptLogicReview";
import { ScriptResults } from "./script-automation/ScriptResults";

export function PerfXiWorkspace() {
  const { sectorConfig } = useSector();
  const { Icon, gradient } = getAgentIcon("perf-xi");
  const { context: pipelineContext } = usePipelineContext();
  const {
    status,
    progress,
    error,
    greenfieldResult,
    brownfieldResult,
    scriptLogic,
    scriptResult,
    scriptFixResult,
    fixStatus,
    fixError,
    crawlResult,
    crawlStatus,
    crawlError,
    runGreenfieldFlow,
    runBrownfieldFlow,
    runScriptLogic,
    runCrawl,
    runScriptBundle,
    runScriptFix,
    cancelScriptFix,
    reset,
  } = usePerfXi();

  const [step, setStep]                   = useState<PerfXiStep>("mode");
  const [mode, setMode]                   = useState<PerfXiMode | null>(null);
  const [workloadFlow, setWorkloadFlow]   = useState<WorkloadFlow | null>(null);
  const [selectedTool, setSelectedTool]   = useState<ScriptTool>("jmeter");
  const [activeJourneyId, setActiveJourneyId] = useState<string>("");

  // ── Multi-greenfield state (multiple doc types selected) ───────────────────
  const [multiGfResults, setMultiGfResults] = useState<Array<{ label: string; result: GreenfieldResult }> | null>(null);
  const [multiGfStatus, setMultiGfStatus]   = useState<"idle" | "running" | "complete" | "error">("idle");
  const [multiGfProgress, setMultiGfProgress] = useState<{ current: number; total: number; label: string }>({ current: 0, total: 0, label: "" });
  const [multiGfActiveTab, setMultiGfActiveTab] = useState(0);

  // ── Last greenfield run config (for re-run from Assumptions Override) ──────
  const [lastGfItems, setLastGfItems] = useState<GreenfieldRunItem[] | null>(null);
  const [lastGfContext, setLastGfContext] = useState<string>("");
  const [lastGfRegion, setLastGfRegion] = useState<string>("");
  const [lastGfProjectName, setLastGfProjectName] = useState<string>("");
  const [lastGfSpecifyApp, setLastGfSpecifyApp] = useState<string>("");
  const [selectedGfTestTypes, setSelectedGfTestTypes] = useState<string[]>([...ALL_TEST_TYPES]);

  // ── LLM settings (shared across all input stages) ─────────────────────────
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>(() => {
    const defaults = getDefaultLLMPickerValue();
    return defaults ?? { providerId: "", model: "gemini-2.5-flash", temperature: 1.0 };
  });
  const [showSettings, setShowSettings] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);  
  // ── Knowledge Base state ────────────────────────────────────────────────
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);
  const [selectedKBIds, setSelectedKBIds] = useState<string[]>([]);
  const [showSaveToKB, setShowSaveToKB] = useState(false);
  const knowledgeRef = useRef<HTMLDivElement>(null);
  const { kbLockedByTemplate, kbLockedIds, kbPreSelectedIds } = useTemplateKBLock("perf-xi", pipelineContext);

  // Apply template KB pre-selection
  useEffect(() => {
    if (kbPreSelectedIds.length > 0 && selectedKBIds.length === 0) {
      setSelectedKBIds(kbPreSelectedIds);
    }
  }, [kbPreSelectedIds]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!llmPicker.providerId) {
      const defaults = getDefaultLLMPickerValue();
      if (defaults) setLlmPicker(defaults);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!showSettings && !showKnowledgePanel) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Element;
      if (
        showSettings &&
        settingsRef.current &&
        !settingsRef.current.contains(target) &&
        !target?.closest?.("[data-radix-popper-content-wrapper]")
      ) {
        setShowSettings(false);
      }
      if (
        showKnowledgePanel &&
        knowledgeRef.current &&
        !knowledgeRef.current.contains(target) &&
        !target?.closest?.("[data-radix-popper-content-wrapper]")
      ) {
        setShowKnowledgePanel(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showSettings, showKnowledgePanel]);

  const showSubflow = mode === "workload";
  const showReview  = mode === "script-automation";

  const resetAll = useCallback(() => {
    reset();
    setStep("mode");
    setMode(null);
    setWorkloadFlow(null);
    setSelectedTool("jmeter");
    setActiveJourneyId("");
    setMultiGfResults(null);
    setMultiGfStatus("idle");
    setMultiGfProgress({ current: 0, total: 0, label: "" });
    setMultiGfActiveTab(0);
  }, [reset]);

  // ── Mode picker ────────────────────────────────────────────────────────────
  const handleModeSelect = (m: PerfXiMode) => {
    setMode(m);
    if (m === "workload") {
      setStep("subflow");
    } else {
      setStep("configure");
    }
  };

  const handleWorkloadFlowSelect = (f: WorkloadFlow) => {
    setWorkloadFlow(f);
    setStep("configure");
  };

  const handleStepperNavigate = (target: PerfXiStep) => {
    if (status === "running") return;
    if (target === "mode") {
      reset();
      setMode(null);
      setWorkloadFlow(null);
      setStep("mode");
    } else if (target === "subflow") {
      reset();
      setWorkloadFlow(null);
      setStep("subflow");
    } else {
      setStep(target);
    }
  };

  // ── Run handlers ───────────────────────────────────────────────────────────
  const handleRunGreenfield = useCallback(
    async (items: GreenfieldRunItem[], additionalContext: string, region: string = "", selectedTestTypes: string[] = [...ALL_TEST_TYPES], projectName: string = "", specifyApplication: string = "") => {
      setLastGfItems(items);
      setSelectedGfTestTypes(selectedTestTypes);
      setLastGfContext(additionalContext);
      setLastGfRegion(region);
      setLastGfProjectName(projectName);
      setLastGfSpecifyApp(specifyApplication);
      setStep("results");
      setMultiGfResults(null);
      setMultiGfActiveTab(0);

      if (items.length === 1) {
        // Single doc → use hook (shows existing ProgressDisplay)
        runGreenfieldFlow({
          brdFile: items[0].file,
          brdFilePath: items[0].filePath,
          additionalContext: additionalContext || undefined,
          geography: region || undefined,
          projectName: projectName || undefined,
          specifyApplication: specifyApplication || undefined,
          resetVectorStore: false,
          llmProviderId: llmPicker.providerId,
          llmModel: llmPicker.model,
          llmTemperature: llmPicker.temperature,
          kbProjectIds: selectedKBIds,
        });
      } else {
        // Multiple docs → run sequentially, collect separate results
        setMultiGfStatus("running");
        const collected: Array<{ label: string; result: GreenfieldResult }> = [];
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          setMultiGfProgress({ current: i + 1, total: items.length, label: item.label });
          try {
            const result = await runGreenfield({
              brdFile: item.file,
              brdFilePath: item.filePath,
              additionalContext: additionalContext || undefined,
              geography: region || undefined,
              projectName: projectName || undefined,
              specifyApplication: specifyApplication || undefined,
              resetVectorStore: false,
              llmProviderId: llmPicker.providerId,
              llmModel: llmPicker.model,
              llmTemperature: llmPicker.temperature,
              kbProjectIds: selectedKBIds,
            });
            collected.push({ label: item.label, result });
          } catch (err) {
            setMultiGfStatus("error");
            setMultiGfResults(collected.length > 0 ? collected : null);
            return;
          }
        }
        setMultiGfResults(collected);
        setMultiGfStatus("complete");
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [llmPicker, selectedKBIds, runGreenfieldFlow],
  );

  const handleReRunGreenfield = useCallback(
    async (overrideContext: string) => {
      if (!lastGfItems) return;
      // Merge original context with overrides
      const merged = [lastGfContext, overrideContext].filter(Boolean).join("\n\n");
      await handleRunGreenfield(lastGfItems, merged, lastGfRegion, selectedGfTestTypes, lastGfProjectName, lastGfSpecifyApp);
    },
    [lastGfItems, lastGfContext, lastGfRegion, selectedGfTestTypes, lastGfProjectName, lastGfSpecifyApp, handleRunGreenfield],
  );

  const handleRunBrownfield = (cfg: Parameters<typeof runBrownfieldFlow>[0]) => {
    setStep("results");
    runBrownfieldFlow({
      ...cfg,
      llmProviderId: llmPicker.providerId,
      llmModel: llmPicker.model,
      llmTemperature: llmPicker.temperature,
      kbProjectIds: selectedKBIds,
    });
  };

  const handleRunScript = (cfg: Parameters<typeof runScriptLogic>[0]) => {
    setSelectedTool(cfg.tool);
    setActiveJourneyId(cfg.journeyId);
    setStep("review");
    runScriptLogic({
      ...cfg,
      llmProviderId: llmPicker.providerId,
      llmModel: llmPicker.model,
      llmTemperature: llmPicker.temperature,
    });
  };

  const handleApproveScript = (editedLogic: ScriptLogicJSON, crawlEnrichment?: Record<string, unknown>) => {
    setStep("results");
    runScriptBundle(
      activeJourneyId,
      selectedTool,
      editedLogic as Record<string, unknown>,
      { model: llmPicker.model, temperature: llmPicker.temperature },
      crawlEnrichment,
    );
  };

  const handleRejectScript = () => {
    reset();
    setStep("configure");
  };

  // ── Stepper effective step ─────────────────────────────────────────────────
  // Script automation has two running phases:
  //   - Agent 2 running (step="review"):   stepper shows "review"
  //   - Agent 3 running (step="results"):  stepper shows "results"
  // Workload flows: always show "results" while running.
  const stepperStep: PerfXiStep = (() => {
    if (status === "running") {
      if (mode === "script-automation") {
        // If step is already "results", we are in the Agent 3 phase
        return step === "results" ? "results" : "review";
      }
      return "results";
    }
    if (status === "awaiting-approval") return "review";
    if (status === "complete" || status === "error") return "results";
    return step;
  })();

  // ── Render flow body ───────────────────────────────────────────────────────
  const renderFlowBody = () => {
    // Mode selection
    if (step === "mode") {
      return <ModePicker onSelect={handleModeSelect} />;
    }

    // Workload sub-flow selection
    if (step === "subflow") {
      return (
        <WorkloadFlowPicker
          onSelect={handleWorkloadFlowSelect}
          onBack={() => {
            setMode(null);
            setStep("mode");
          }}
        />
      );
    }

    // Input panels (idle state)
    if (step === "configure" && status === "idle") {
      if (mode === "workload" && workloadFlow === "greenfield") {
        return (
          <GreenfieldInputPanel
            onBack={() => {
              setMultiGfResults(null);
              setMultiGfStatus("idle");
              setStep("subflow");
            }}
            onRun={handleRunGreenfield}
          />
        );
      }
      if (mode === "workload" && workloadFlow === "brownfield") {
        return (
          <BrownfieldInputPanel
            onBack={() => setStep("subflow")}
            onRun={handleRunBrownfield}
          />
        );
      }
      if (mode === "script-automation") {
        return (
          <ScriptInputPanel
            onBack={() => {
              setMode(null);
              setStep("mode");
            }}
            onRun={handleRunScript}
          />
        );
      }
    }

    // Review step — Agent 2 running OR awaiting-approval (script automation only)
    if (stepperStep === "review" && mode === "script-automation") {
      if (status === "running") {
        return <ProgressDisplay progress={progress} mode={mode} />;
      }
      if (status === "awaiting-approval" && scriptLogic) {
        return (
          <ScriptLogicReview
            preview={scriptLogic}
            tool={selectedTool}
            onApprove={handleApproveScript}
            onReject={handleRejectScript}
            onCrawl={(appUrl, username, password) =>
              runCrawl({
                journeyId: activeJourneyId,
                appUrl,
                username: username || undefined,
                password: password || undefined,
                llmModel: llmPicker.model,
                llmTemperature: llmPicker.temperature,
              })
            }
            crawlStatus={crawlStatus}
            crawlResult={crawlResult}
            crawlError={crawlError}
          />
        );
      }
    }

    // Results / Output step (includes Agent 3 running phase)
    if (stepperStep === "results") {
      if (status === "running") {
        return <ProgressDisplay progress={progress} mode={mode ?? undefined} />;
      }

      if (status === "error") {
        return (
          <div className="flex flex-col items-center justify-center py-16 space-y-4">
            <div className="w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center">
              <AlertTriangle className="w-6 h-6 text-destructive" />
            </div>
            <div className="text-center space-y-1">
              <p className="font-medium">Perf-Xi run failed</p>
              <p className="text-sm text-muted-foreground max-w-md">{error}</p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  reset();
                  setStep("configure");
                }}
              >
                Back to Configure
              </Button>
              <Button variant="outline" onClick={resetAll}>
                Start Over
              </Button>
            </div>
          </div>
        );
      }

      if (mode === "workload" && workloadFlow === "greenfield") {
        // Multi-run: show progress while running
        if (multiGfStatus === "running") {
          return (
            <div className="rounded-xl border bg-card p-8 space-y-4 text-center">
              <div className="flex flex-col items-center gap-3">
                <div className="w-10 h-10 rounded-full border-2 border-pink-500 border-t-transparent animate-spin" />
                <p className="text-sm font-medium">
                  Running report {multiGfProgress.current} of {multiGfProgress.total}
                </p>
                <p className="text-xs text-muted-foreground max-w-xs">{multiGfProgress.label}</p>
              </div>
            </div>
          );
        }
        // Multi-run: show tabbed results
        if (multiGfResults && multiGfResults.length > 1) {
          const activeResult = multiGfResults[multiGfActiveTab];
          return (
            <div className="space-y-4">
              {/* Tab bar */}
              <div className="flex flex-wrap gap-1 border-b">
                {multiGfResults.map((r, idx) => (
                  <button
                    key={r.label}
                    type="button"
                    onClick={() => setMultiGfActiveTab(idx)}
                    className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
                      multiGfActiveTab === idx
                        ? "border-pink-500 text-pink-600 dark:text-pink-400"
                        : "border-transparent text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {r.label.split(" - ")[0]}
                  </button>
                ))}
              </div>
              {activeResult && <GreenfieldResults result={activeResult.result} onReRun={handleReRunGreenfield} selectedTestTypes={selectedGfTestTypes} />}
            </div>
          );
        }
        // Single-run result (from hook) or single completed multi-run item
        if (greenfieldResult) {
          return <GreenfieldResults result={greenfieldResult} onReRun={handleReRunGreenfield} selectedTestTypes={selectedGfTestTypes} />;
        }
        if (multiGfResults && multiGfResults.length === 1) {
          return <GreenfieldResults result={multiGfResults[0].result} onReRun={handleReRunGreenfield} selectedTestTypes={selectedGfTestTypes} />;
        }
      }

      if (mode === "workload" && workloadFlow === "brownfield" && brownfieldResult) {
        return <BrownfieldResults result={brownfieldResult} />;
      }

      if (mode === "script-automation" && scriptResult) {
        const handleAnalyseAndFix = (errorLogs: string, envConfig: string, jmxContent?: string) => {
          runScriptFix({
            journeyId: scriptResult.journey_id,
            tool: scriptResult.tool,
            errorLogs,
            envConfig,
            jmxContent,
            approvedLogic: scriptLogic?.logic as Record<string, unknown> | undefined,
            llmModel: llmPicker.model,
            llmTemperature: llmPicker.temperature,
          });
        };
        return (
          <ScriptResults
            result={scriptResult}
            scriptLogic={scriptLogic}
            onAnalyseAndFix={handleAnalyseAndFix}
            onCancelFix={cancelScriptFix}
            fixStatus={fixStatus}
            fixError={fixError}
            fixResult={scriptFixResult}
          />
        );
      }
    }

    return null;
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div
              className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}
            >
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">Perf-Xi</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            Performance modeling and script automation — predictive workload from BRDs,
            real-traffic analysis, and tool-specific script bundles.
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
              className={cn(
                "gap-1.5 group/kb",
                selectedKBIds.length > 0 && "border-purple-500/50 hover:border-purple-400"
              )}
              disabled={status === "running"}
            >
              <Brain className={cn(
                "w-3.5 h-3.5 transition-colors",
                showKnowledgePanel
                  ? "text-purple-300"
                  : selectedKBIds.length > 0
                    ? "text-purple-500 group-hover/kb:text-purple-300"
                    : "text-muted-foreground group-hover/kb:text-foreground"
              )} />
              <span className="hidden sm:inline">Knowledge</span>
              {selectedKBIds.length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-xs bg-purple-500 group-hover/kb:bg-purple-400 text-white rounded-full transition-colors">
                  {selectedKBIds.length}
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
                selectedIds={selectedKBIds}
                onChange={(ids) => {
                  const merged = [...new Set([...kbLockedIds, ...ids])];
                  setSelectedKBIds(merged);
                }}
                fetchProjects={fetchKBProjects}
                filterDomains={sectorConfig?.kbDomains}
                disabled={status === "running"}
                lockedIds={kbLockedIds}
              />
              {kbLockedByTemplate && (
                <p className="text-[10px] text-amber-600 dark:text-amber-400 pt-1">
                  Guidewire connector locked by template.
                </p>
              )}
              <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                Select knowledge bases to augment performance analysis with domain-specific benchmarks.
              </p>
            </KnowledgePopover>
          </div>

          {/* LLM Settings: editable on idle, read-only while running */}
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

              {showSettings && (
                <div className="absolute right-0 top-full mt-2 w-72 rounded-xl border border-border bg-card shadow-lg z-50 p-4 space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-border">
                    <Settings2 className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm font-medium">AI Settings</span>
                  </div>
                  <LLMProviderModelPicker value={llmPicker} onChange={setLlmPicker} />
                  <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                    These settings apply to all Perf-Xi pipelines in this session.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-muted/50 text-sm text-muted-foreground">
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{llmPicker.model || "Select model"}</span>
            </div>
          )}

          {status === "complete" && (greenfieldResult || brownfieldResult || scriptResult) && (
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
          {(status === "complete" || status === "error" || status === "awaiting-approval") && (
            <Button variant="outline" size="sm" onClick={resetAll}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              New Run
            </Button>
          )}
        </div>
      </div>

      {step !== "mode" && (
        <StepperBar
          current={stepperStep}
          showSubflow={showSubflow}
          showReview={showReview}
          onNavigate={handleStepperNavigate}
        />
      )}

      {/* Save to KB Panel — above the results body */}
      {showSaveToKB && status === "complete" && (() => {
        const items = greenfieldResult
          ? [{ title: "Greenfield Workload Profile", content: JSON.stringify(greenfieldResult, null, 2), content_type: "performance_baseline" as const }]
          : brownfieldResult
          ? [{ title: "Brownfield Workload Profile", content: JSON.stringify(brownfieldResult, null, 2), content_type: "load_profile" as const }]
          : scriptResult
          ? [{ title: "Script Automation Result", content: JSON.stringify(scriptResult, null, 2), content_type: "performance_baseline" as const }]
          : [];
        return items.length > 0 ? (
          <SharedSaveToKBPanel
            items={items}
            agentSource="perf-xi"
            providerId={llmPicker.providerId}
            itemLabel="performance results"
            fetchProjects={fetchKBProjects}
            createProject={createKBProject}
            bulkSave={bulkSaveKBItems}
            onClose={() => setShowSaveToKB(false)}
            filterDomains={sectorConfig?.kbDomains}
          />
        ) : null;
      })()}

      {renderFlowBody()}
    </div>
  );
}
