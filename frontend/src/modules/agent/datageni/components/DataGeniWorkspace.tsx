"use client";

/**
 * DataGeni Workspace
 *
 * Schema-aware synthetic test data generator. Three usage modes:
 *   1. Pipeline stage — pulls CaseGeni test_cases via getInputFromPreviousAgent
 *      and saves output back into pipeline storage.
 *   2. Standalone — user picks a source (test cases JSON, prose, or schema).
 *   3. Re-run / view-results from history.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Database,
  FolderOpen,
  PlayCircle,
  RotateCcw,
  Send,
  Settings2,
  ShieldCheck,
  XCircle,
  AlertTriangle,
  Brain,
  FileSearch,
  Sparkles,
  Lightbulb,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useSector } from "@/modules/sector";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import { getProject } from "@/modules/project/services/project.service";
import {
  getNextAgentInPipeline,
  getAgentDisplayName,
  resolveAgentRoute,
} from "@/modules/project/utils/agent-routes";
import { getAgentIcon } from "../../agent-icons";
import { hasLLMConfigured } from "@/modules/integrations/services/integration.service";
import {
  LLMProviderModelPicker,
  getDefaultLLMPickerValue,
  type LLMPickerValue,
} from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import { KnowledgeBaseMultiSelect } from "@/components/knowledge";
import type { CaseGeniResult, TestCase } from "@/modules/agent/casegeni/types";
import type {
  CompliancePackInfo,
  DataGeniResult,
  DataGeniSourceMode,
} from "../types";
import {
  fetchDataGeniConfig,
  fetchKBProjects,
  streamGenerate,
  cancelGenerate,
  type DataGeniBackendConfig,
} from "../services/datageni.service";
import { InputPanel } from "./InputPanel";
import { ProgressPanel } from "./ProgressPanel";
import { ResultsDashboard } from "./ResultsDashboard";

interface DataGeniWorkspaceProps {
  /** When provided (standalone mode), renders a back button above the header
   *  so the user can return to the source selector. Never passed in pipeline
   *  mode so the button never appears inside a pipeline run. */
  onBack?: () => void;
}

export function DataGeniWorkspace({ onBack }: DataGeniWorkspaceProps = {}) {
  const router = useRouter();
  const { sector, sectorConfig } = useSector();
  const { Icon, gradient } = getAgentIcon("datageni");
  const llmConfig = useMemo(() => hasLLMConfigured(), []);
  const {
    context: pipelineContext,
    backUrl,
    getInputFromPreviousAgent,
    getOwnOutput,
    getRunHistory,
    saveOutput,
    validateOutput,
  } = usePipelineContext();

  // ── State ──
  const [sourceMode, setSourceMode] = useState<DataGeniSourceMode>("test_cases");
  const [testCases, setTestCases] = useState<TestCase[]>([]);
  /** null = use every loaded test case. Array = explicit user selection. */
  const [selectedTestCaseIds, setSelectedTestCaseIds] = useState<string[] | null>(null);
  const [proseInput, setProseInput] = useState("");
  const [rowsPerEntity, setRowsPerEntity] = useState(50);
  const [outputFormats, setOutputFormats] = useState<("json" | "csv" | "excel")[]>([
    "json",
    "csv",
  ]);
  const [selectedPacks, setSelectedPacks] = useState<string[]>([]);
  const [useLLM, setUseLLM] = useState(true);
  /** Row generator engine. "faker" = deterministic Python. "llm" = every row via LLM. */
  const [engine, setEngine] = useState<"faker" | "llm">("llm");
  const [backendConfig, setBackendConfig] = useState<DataGeniBackendConfig | null>(null);
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState("");
  const [percent, setPercent] = useState(0);
  const [stageDetail, setStageDetail] = useState<string | undefined>();
  const [taskId, setTaskId] = useState<string | null>(null);
  const [result, setResult] = useState<DataGeniResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

  // LLM picker + Knowledge Base — mirrors CaseGeni/AutoPlayPilot header pattern
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>(() => {
    const defaults = getDefaultLLMPickerValue();
    return defaults ?? { providerId: "", model: "gemini-2.5-flash", temperature: 0.4 };
  });
  const [kbProjectIds, setKbProjectIds] = useState<string[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const hasLoadedViewResults = useRef(false);
  const hasLoadedPipelineInput = useRef(false);
  const hasSavedResult = useRef(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const knowledgePanelRef = useRef<HTMLDivElement>(null);

  // ── Effects ──

  // Fetch backend config (compliance packs etc)
  useEffect(() => {
    fetchDataGeniConfig().then((cfg) => {
      if (cfg) {
        setBackendConfig(cfg);
        // Auto-select PII (always on) + sector-driven packs
        const auto = cfg.compliance_packs
          .filter((p) => p.id === "pii" || (sector && p.auto_for_sectors.includes(sector)))
          .map((p) => p.id);
        setSelectedPacks(auto);
      }
    });
  }, [sector]);

  // Pull upstream test cases when in pipeline mode
  useEffect(() => {
    if (
      pipelineContext?.projectId &&
      !pipelineContext.viewResults &&
      !hasLoadedPipelineInput.current
    ) {
      hasLoadedPipelineInput.current = true;
      const input = getInputFromPreviousAgent("datageni");
      if (input?.data) {
        const cg = input.data as CaseGeniResult;
        if (Array.isArray(cg.test_cases)) {
          setTestCases(cg.test_cases);
          setSelectedTestCaseIds(null);
          setSourceMode("test_cases");
        }
      }
    }
  }, [pipelineContext?.projectId, pipelineContext?.viewResults, getInputFromPreviousAgent]);

  // View-results mode — load saved run
  useEffect(() => {
    if (pipelineContext?.viewResults && !hasLoadedViewResults.current) {
      hasLoadedViewResults.current = true;
      hasSavedResult.current = true;
      const history = getRunHistory("datageni");
      const targetId = pipelineContext.selectedRunId;
      const target = targetId
        ? history.find((r) => r.runId === targetId) ?? null
        : getOwnOutput("datageni");
      if (target?.data) {
        setResult(target.data as DataGeniResult);
        setSelectedRunId(target.runId || null);
      }
    }
  }, [
    pipelineContext?.viewResults,
    pipelineContext?.selectedRunId,
    getOwnOutput,
    getRunHistory,
  ]);

  // Auto-save result on completion
  useEffect(() => {
    if (result && pipelineContext && !hasSavedResult.current) {
      hasSavedResult.current = true;
      const runId = saveOutput("datageni", result, false);
      if (runId) setSelectedRunId(runId);
    }
  }, [result, pipelineContext, saveOutput]);

  // Close LLM settings + KB popovers on outside click (Radix-portal aware)
  useEffect(() => {
    if (!showSettings && !showKnowledgePanel) return;
    const handler = (event: MouseEvent) => {
      const target = event.target as Element;
      if (target?.closest?.("[data-radix-popper-content-wrapper]")) return;
      if (
        showSettings &&
        settingsRef.current &&
        !settingsRef.current.contains(target)
      ) {
        setShowSettings(false);
      }
      if (
        showKnowledgePanel &&
        knowledgePanelRef.current &&
        !knowledgePanelRef.current.contains(target)
      ) {
        setShowKnowledgePanel(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showSettings, showKnowledgePanel]);

  // ── Handlers ──

  const togglePack = (id: string) => {
    setSelectedPacks((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id],
    );
  };

  const toggleFormat = (fmt: "json" | "csv" | "excel") => {
    setOutputFormats((prev) =>
      prev.includes(fmt) ? prev.filter((p) => p !== fmt) : [...prev, fmt],
    );
  };

  /** Replace the loaded test case list and reset the selection scope. */
  const handleTestCasesChange = useCallback((tcs: TestCase[]) => {
    setTestCases(tcs);
    setSelectedTestCaseIds(null);
  }, []);

  /** Effective subset DataGeni should read on Run. */
  const effectiveTestCases = useMemo(() => {
    if (sourceMode !== "test_cases") return [];
    if (selectedTestCaseIds === null) return testCases;
    const allow = new Set(selectedTestCaseIds);
    return testCases.filter((tc) => allow.has(tc.test_case_id));
  }, [sourceMode, testCases, selectedTestCaseIds]);

  /**
   * Recommend a row count based on the test cases. Heuristic:
   *   - Each functional/smoke/sanity test → 1 row (one happy-path execution)
   *   - Each negative/boundary/edge test → 3 rows (variants)
   *   - Each performance/load/stress test → 100 rows (data-driven scale)
   *   - Each security test → 5 rows (attack vectors)
   *   - Each regression test → 2 rows (cover positive + variant)
   * Sum, then clamp to the backend's max. Min 10 rows.
   */
  const suggestedRows = useMemo(() => {
    if (effectiveTestCases.length === 0) return null;
    let total = 0;
    for (const tc of effectiveTestCases) {
      const type = (tc.test_type || "").toLowerCase();
      const name = (tc.title || "").toLowerCase();
      if (type.includes("performance") || type.includes("load") || type.includes("stress")) {
        total += 100;
      } else if (type.includes("security")) {
        total += 5;
      } else if (
        type.includes("negative") ||
        type.includes("boundary") ||
        type.includes("edge") ||
        name.includes("invalid") ||
        name.includes("boundary") ||
        name.includes("edge")
      ) {
        total += 3;
      } else if (type.includes("regression")) {
        total += 2;
      } else {
        total += 1;
      }
    }
    const max = backendConfig?.max_rows_per_entity ?? 10_000;
    return Math.min(Math.max(total, 10), max);
  }, [effectiveTestCases, backendConfig?.max_rows_per_entity]);

  const canRun = useMemo(() => {
    if (running) return false;
    if (outputFormats.length === 0) return false;
    if (sourceMode === "test_cases") return effectiveTestCases.length > 0;
    if (sourceMode === "prose") return proseInput.trim().length > 10;
    return false;
  }, [running, sourceMode, effectiveTestCases.length, proseInput, outputFormats.length]);

  /**
   * Parse an explicit record/row count from the prose description.
   * Looks for patterns like "Generate 200 records", "create 1000 rows",
   * "need 50 customer entries", "500 test data rows", etc.
   */
  const proseRowCount = useMemo(() => {
    if (sourceMode !== "prose" || !proseInput.trim()) return null;
    // Match "Generate/create/need/produce N records/rows/entries/customers/…"
    const m = proseInput.match(
      /(?:generate|create|produce|need|want|make|prepare|build)\s+([\d,]+)\s+(?:\w+\s+){0,3}(?:records?|rows?|entries|samples?|data\s*(?:points?|sets?)?|customers?|users?|accounts?|transactions?|applications?|items?)/i,
    );
    if (m) {
      const n = parseInt(m[1].replace(/,/g, ""), 10);
      if (n > 0 && n <= (backendConfig?.max_rows_per_entity ?? 10_000)) return n;
    }
    // Fallback: "N <entity>" at start of sentence (e.g. "200 retail banking customer records")
    const m2 = proseInput.match(
      /\b([\d,]+)\s+(?:\w+\s+){0,4}(?:records?|rows?|entries|samples?|data\s*(?:points?|sets?)?|customers?|users?|accounts?|transactions?|applications?|items?)\b/i,
    );
    if (m2) {
      const n = parseInt(m2[1].replace(/,/g, ""), 10);
      if (n > 0 && n <= (backendConfig?.max_rows_per_entity ?? 10_000)) return n;
    }
    return null;
  }, [sourceMode, proseInput, backendConfig?.max_rows_per_entity]);

  // Auto-apply parsed row count from prose when user hasn't manually changed the default
  const proseRowApplied = useRef(false);
  useEffect(() => {
    if (proseRowCount && !proseRowApplied.current) {
      setRowsPerEntity(proseRowCount);
      proseRowApplied.current = true;
    }
    if (!proseRowCount) proseRowApplied.current = false;
  }, [proseRowCount]);

  // Auto-apply suggested row count whenever the user's test-case selection
  // changes — so picking a different subset visibly updates the row count
  // and the dataset that gets generated. Skips if the user manually edited
  // rowsPerEntity since the last selection-driven update.
  const lastSelectionSuggestion = useRef<number | null>(null);
  useEffect(() => {
    if (sourceMode !== "test_cases" || suggestedRows == null) return;
    // Only auto-apply when current value matches the previous auto-applied
    // suggestion (i.e. user hasn't manually typed a different number).
    if (
      lastSelectionSuggestion.current === null ||
      rowsPerEntity === lastSelectionSuggestion.current
    ) {
      setRowsPerEntity(suggestedRows);
      lastSelectionSuggestion.current = suggestedRows;
    }
    // We intentionally depend only on suggestedRows + sourceMode — not on
    // rowsPerEntity — so the user's manual edits aren't reverted on rerender.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestedRows, sourceMode]);

  const handleRun = useCallback(() => {
    if (!canRun) return;
    setError(null);
    setResult(null);
    setRunning(true);
    setPercent(0);
    setStage("");
    setStageDetail(undefined);
    setTaskId(null);
    hasSavedResult.current = false;

    abortRef.current = streamGenerate(
      {
        testCases: sourceMode === "test_cases" ? effectiveTestCases : undefined,
        proseDescription: sourceMode === "prose" ? proseInput : undefined,
        rowsPerEntity,
        outputFormats,
        compliancePacks: selectedPacks,
        sectorHint: sector ?? undefined,
        useLLM,
        providerId: llmPicker.providerId || undefined,
        llmModel: llmPicker.model || undefined,
        llmTemperature: llmPicker.temperature,
        kbProjectIds,
        engine,
      },
      {
        onStarted: (id) => setTaskId(id),
        onProgress: (s, p, detail) => {
          setStage(s);
          setPercent(p);
          setStageDetail(detail);
        },
        onComplete: (res) => {
          setResult(res);
          setRunning(false);
          setPercent(100);
        },
        onError: (msg) => {
          setError(msg);
          setRunning(false);
        },
        onCancelled: () => {
          setRunning(false);
          setStage("");
        },
      },
    );
  }, [
    canRun,
    sourceMode,
    effectiveTestCases,
    proseInput,
    rowsPerEntity,
    outputFormats,
    selectedPacks,
    sector,
    useLLM,
    llmPicker,
    kbProjectIds,
    engine,
  ]);

  const handleCancel = useCallback(() => {
    if (taskId) cancelGenerate(taskId);
    abortRef.current?.abort();
    setRunning(false);
  }, [taskId]);

  const handleReset = () => {
    setResult(null);
    setSelectedRunId(null);
    setError(null);
    hasSavedResult.current = false;
    // Clear user-entered inputs so the form starts blank for the next run.
    setProseInput("");
    setSelectedTestCaseIds(null);
    if (!pipelineContext) {
      // Standalone: also drop loaded test cases. In pipeline mode we leave
      // them so the upstream data is still visible.
      setTestCases([]);
    } else {
      // Allow the pipeline-input loader effect to re-populate from upstream.
      hasLoadedPipelineInput.current = false;
    }
    // Reset progress state so the next run starts from zero.
    setStage("");
    setStageDetail("");
    setPercent(0);
  };

  const handleBackToProject = () => {
    if (pipelineContext) {
      router.push(backUrl);
    }
  };

  const nextAgentId = useMemo(() => {
    // Always re-resolve the agent list LIVE from the project store so an
    // agent added/removed in Edit Pipeline is reflected without requiring
    // a fresh navigation. Falls back to the cached context list if the
    // project lookup fails.
    let agentIds: string[] | undefined = pipelineContext?.pipelineAgentIds;
    if (pipelineContext?.projectId) {
      try {
        const project = getProject(pipelineContext.projectId);
        const pipeline = pipelineContext.pipelineId
          ? project?.pipelines?.find((p) => p.id === pipelineContext.pipelineId)
          : project?.pipelines?.[0];
        if (pipeline?.agents) {
          agentIds = pipeline.agents.map((a) => a.agentId);
        }
      } catch {
        // ignore
      }
    }
    return getNextAgentInPipeline(agentIds, "datageni");
  }, [
    pipelineContext?.pipelineAgentIds,
    pipelineContext?.projectId,
    pipelineContext?.pipelineId,
    // Re-evaluate after a result lands so the button appears in case the
    // pipeline was edited while DataGeni was open.
    result,
  ]);
  const nextAgentName = nextAgentId ? getAgentDisplayName(nextAgentId) : null;

  // ── Render ──

  return (
    <div className="space-y-6">
      {/* Back to source selector — standalone mode only, never in pipeline */}
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to data sources
        </button>
      )}

      {/* Pipeline banner */}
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
          <div className="ml-auto flex items-center gap-2">
            {pipelineContext.viewResults && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                Viewing saved run
              </span>
            )}
            {nextAgentId && nextAgentName && result && (
              <Button
                size="sm"
                onClick={() => {
                  if (pipelineContext) {
                    sessionStorage.setItem(
                      "pipelineContext",
                      JSON.stringify({
                        ...pipelineContext,
                        currentAgentId: nextAgentId,
                        viewResults: false,
                      }),
                    );
                  }
                  router.push(resolveAgentRoute(nextAgentId));
                }}
                className="gap-1.5"
              >
                Continue to {nextAgentName}
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div
              className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}
            >
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">DataGeni</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            Schema-aware synthetic test data generator with PII/PCI/HIPAA compliance.
            Reads CaseGeni test cases or your description, infers a data schema with the
            configured LLM, and produces ready-to-load JSON/CSV/Excel fixtures.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Knowledge Base selector */}
          <div className="relative" ref={knowledgePanelRef}>
            <Button
              variant={showKnowledgePanel ? "secondary" : "outline"}
              size="sm"
              onClick={() => {
                setShowKnowledgePanel((v) => !v);
                if (showSettings) setShowSettings(false);
              }}
              className="gap-1.5 group/kb"
            >
              <Brain className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Knowledge</span>
              {kbProjectIds.length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-xs bg-purple-500 group-hover/kb:bg-purple-400 text-white rounded-full transition-colors">
                  {kbProjectIds.length}
                </span>
              )}
              <ChevronDown className={cn("w-3 h-3 transition-transform", showKnowledgePanel && "rotate-180")} />
            </Button>
            {showKnowledgePanel && (
              <div className="absolute right-0 top-full mt-2 w-[420px] rounded-xl border border-border bg-card shadow-lg z-50 p-4 space-y-3">
                <div className="flex items-center gap-2 pb-2 border-b border-border">
                  <Brain className="w-4 h-4 text-purple-500" />
                  <span className="text-sm font-medium">Knowledge Settings</span>
                </div>
                <KnowledgeBaseMultiSelect
                  selectedIds={kbProjectIds}
                  onChange={setKbProjectIds}
                  fetchProjects={fetchKBProjects}
                  filterDomains={sectorConfig?.kbDomains}
                  disabled={running}
                />
                <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                  Selected knowledge bases will guide schema inference and data
                  generation patterns once backend support lands.
                </p>
              </div>
            )}
          </div>

          {/* LLM provider + model picker */}
          {!running ? (
            <div className="relative" ref={settingsRef}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setShowSettings((v) => !v);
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
                    These settings apply to schema inference and any LLM-assisted
                    field generation in this session.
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

          {result && !pipelineContext?.viewResults && (
            <Button variant="outline" size="sm" onClick={handleReset} className="gap-2">
              <RotateCcw className="w-4 h-4" />
              New Run
            </Button>
          )}
        </div>
      </div>

      {/* Error banner */}
      {error && (
        <div className="rounded-lg border-2 border-red-300 dark:border-red-800 bg-red-50/60 dark:bg-red-950/30 p-4 flex items-start gap-3">
          <XCircle className="w-5 h-5 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-red-900 dark:text-red-100">
              Generation failed
            </p>
            <p className="text-xs text-red-800/80 dark:text-red-200/80 mt-0.5 break-all">
              {error}
            </p>
          </div>
        </div>
      )}

      {/* Progress */}
      {running && (
        <ProgressPanel
          stage={stage}
          percent={percent}
          detail={stageDetail}
          useLLM={useLLM}
          onCancel={handleCancel}
        />
      )}

      {/* Configuration form (only when no result and not running) */}
      {!result && !running && (
        <div className="bg-card border border-border rounded-xl p-6 space-y-6">
          <InputPanel
            sourceMode={sourceMode}
            onSourceModeChange={setSourceMode}
            testCases={testCases}
            onTestCasesChange={handleTestCasesChange}
            selectedTestCaseIds={selectedTestCaseIds}
            onSelectedTestCaseIdsChange={setSelectedTestCaseIds}
            proseInput={proseInput}
            onProseInputChange={setProseInput}
            inPipeline={!!pipelineContext}
            sector={sector ?? null}
          />

          {/* Generation knobs */}
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="text-sm font-semibold text-foreground">
                  Rows per entity
                </label>
                <div className="flex items-center gap-1.5">
                  {proseRowCount !== null && proseRowCount !== rowsPerEntity && (
                    <button
                      type="button"
                      onClick={() => setRowsPerEntity(proseRowCount)}
                      className="text-[11px] font-medium px-2 py-0.5 rounded-md border border-violet-500/40 bg-violet-500/5 text-violet-700 dark:text-violet-300 hover:bg-violet-500/10 transition-colors"
                      title={`Detected "${proseRowCount.toLocaleString()}" from your description`}
                    >
                      From text: {proseRowCount.toLocaleString()}
                    </button>
                  )}
                  {suggestedRows !== null && suggestedRows !== rowsPerEntity && (
                    <button
                      type="button"
                      onClick={() => setRowsPerEntity(suggestedRows)}
                      className="text-[11px] font-medium px-2 py-0.5 rounded-md border border-cyan-500/40 bg-cyan-500/5 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/10 transition-colors"
                      title={`Calculated from ${effectiveTestCases.length} test case${effectiveTestCases.length === 1 ? "" : "s"}: functional → 1 row, regression → 2, negative/boundary → 3, security → 5, performance → 100`}
                    >
                      Suggest: {suggestedRows.toLocaleString()}
                    </button>
                  )}
                </div>
              </div>
              <input
                type="number"
                min={1}
                max={backendConfig?.max_rows_per_entity ?? 10_000}
                value={rowsPerEntity}
                onChange={(e) => setRowsPerEntity(Math.max(1, Number(e.target.value || 1)))}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <p className="text-xs text-muted-foreground mt-1">
                {proseRowCount !== null ? (
                  <>
                    Detected{" "}
                    <span className="font-semibold text-violet-700 dark:text-violet-300">
                      {proseRowCount.toLocaleString()}
                    </span>{" "}
                    from your description · Cap: {backendConfig?.max_rows_per_entity ?? 10_000}
                  </>
                ) : suggestedRows !== null ? (
                  <>
                    Suggested for {effectiveTestCases.length} test case
                    {effectiveTestCases.length === 1 ? "" : "s"}:{" "}
                    <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                      {suggestedRows.toLocaleString()}
                    </span>{" "}
                    · Cap: {backendConfig?.max_rows_per_entity ?? 10_000}
                  </>
                ) : (
                  <>Cap: {backendConfig?.max_rows_per_entity ?? 10_000}</>
                )}
              </p>
            </div>
            <div>
              <label className="text-sm font-semibold text-foreground">Output formats</label>
              <div className="mt-1 flex gap-2">
                {(["json", "csv", "excel"] as const).map((fmt) => {
                  const checked = outputFormats.includes(fmt);
                  return (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => toggleFormat(fmt)}
                      className={cn(
                        "flex-1 px-3 py-2 rounded-lg border-2 text-xs font-medium uppercase transition-all",
                        checked
                          ? "border-primary/60 bg-primary/5 text-foreground"
                          : "border-border bg-card text-muted-foreground hover:border-border/80",
                      )}
                    >
                      {fmt}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Compliance packs */}
          {backendConfig && (
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-cyan-500" />
                  Compliance packs
                </h3>
                <p className="text-xs text-muted-foreground">
                  PII pack is always on. Sector-relevant packs auto-selected
                  {sector ? ` for ${sector.toUpperCase()}.` : "."}
                </p>
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {backendConfig.compliance_packs
                  .filter((pack) => {
                    // Always show packs with no sector targeting (PII, GDPR).
                    // For sector-specific packs (PCI, HIPAA, SOX), only show
                    // when the current sector matches.
                    if (!pack.auto_for_sectors || pack.auto_for_sectors.length === 0) return true;
                    if (!sector) return true;
                    return pack.auto_for_sectors.includes(sector);
                  })
                  .map((pack) => (
                    <CompliancePackCard
                      key={pack.id}
                      pack={pack}
                      checked={selectedPacks.includes(pack.id)}
                      onToggle={() => togglePack(pack.id)}
                      locked={pack.id === "pii"}
                    />
                  ))}
              </div>
            </div>
          )}

          {/* AI controls — two compact cards: schema inference + row engine */}
          <div className="border-t border-border pt-4 space-y-2">
            <div className="grid gap-2 md:grid-cols-2">
              {/* Schema card */}
              <div className="rounded-lg border border-border bg-background/50 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Brain className="w-4 h-4 text-cyan-500 shrink-0" />
                    <span className="text-sm font-semibold text-foreground">Schema inference</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground">
                      {useLLM ? "LLM" : "Heuristic"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setUseLLM((v) => !v)}
                      disabled={!llmConfig}
                      className={cn(
                        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
                        useLLM ? "bg-primary" : "bg-muted",
                        !llmConfig && "opacity-50 cursor-not-allowed",
                      )}
                      aria-label="Toggle LLM schema inference"
                    >
                      <span
                        className={cn(
                          "inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform",
                          useLLM ? "translate-x-5" : "translate-x-1",
                        )}
                      />
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                  How entities & fields are derived from your input. <strong>LLM</strong> reads
                  the test cases / prose to infer a domain-aware schema; <strong>Heuristic</strong> uses
                  deterministic rules (offline, no model).
                </p>
              </div>

              {/* Row engine card */}
              <div className="rounded-lg border border-border bg-background/50 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Database className="w-4 h-4 text-cyan-500 shrink-0" />
                    <span className="text-sm font-semibold text-foreground">Row generator</span>
                  </div>
                  <div className="inline-flex rounded-md border border-border bg-background overflow-hidden">
                    {([
                      { id: "faker" as const, label: "Faker" },
                      { id: "llm" as const, label: "LLM" },
                    ]).map((opt) => {
                      const active = engine === opt.id;
                      const disabled = opt.id === "llm" && !llmConfig;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => !disabled && setEngine(opt.id)}
                          disabled={disabled}
                          className={cn(
                            "px-2.5 py-0.5 text-xs font-medium transition-colors border-r border-border last:border-r-0",
                            active
                              ? "bg-cyan-500/10 text-cyan-700 dark:text-cyan-300"
                              : "text-muted-foreground hover:bg-muted",
                            disabled && "opacity-40 cursor-not-allowed hover:bg-transparent",
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                  How each row value is produced. <strong>Faker</strong> is deterministic, fast &
                  offline; <strong>LLM</strong> generates every value via the model — more varied &
                  realistic, slower, may rate-limit (auto-falls back to Faker on failure).
                </p>
              </div>
            </div>

            {/* Footer: provider badge + warning */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {(useLLM || engine === "llm") && llmPicker.providerId && (
                <span className="text-[11px] text-muted-foreground">
                  Using:{" "}
                  <span className="font-mono text-foreground">{llmPicker.providerId}</span>
                  <span className="mx-1">·</span>
                  <span className="font-mono text-foreground">{llmPicker.model}</span>
                </span>
              )}
              {!llmConfig && (
                <span className="text-[11px] text-amber-600 dark:text-amber-400">
                  No LLM provider configured — LLM modes disabled. Add one in <strong>Integrations</strong>.
                </span>
              )}
            </div>
          </div>

          {/* Run */}
          <div className="pt-1">
            <Button
              onClick={handleRun}
              disabled={!canRun}
              size="lg"
              className="w-full gap-2"
            >
              <PlayCircle className="w-5 h-5" />
              Generate Test Data
            </Button>
          </div>
        </div>
      )}

      {/* Standalone tip when not in pipeline & no test cases & no prose & no result */}
      {!pipelineContext && !result && !running && (
        <StandaloneHints />
      )}

      {/* Results */}
      {result && !running && (
        <div className="space-y-4">
          <ResultsDashboard result={result} />

          {/* Pipeline continue / validate */}
          {pipelineContext && !pipelineContext.viewResults && (
            <div className="mt-2 p-4 rounded-xl border-2 border-primary/30 bg-primary/5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-medium text-primary">
                    {nextAgentName ? `Ready for ${nextAgentName}` : "Generation Complete"}
                  </h3>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {nextAgentName
                      ? `Validate this dataset and continue to ${nextAgentName}. The fixture will be available to downstream agents.`
                      : "Validate this dataset and return to the project."}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="outline"
                    onClick={() => {
                      validateOutput("datageni", selectedRunId ?? undefined);
                      router.push(backUrl);
                    }}
                    className="gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Save &amp; Return
                  </Button>
                  {nextAgentId && nextAgentName && (
                    <Button
                      onClick={() => {
                        validateOutput("datageni", selectedRunId ?? undefined);
                        sessionStorage.setItem(
                          "pipelineContext",
                          JSON.stringify({
                            projectId: pipelineContext.projectId,
                            projectName: pipelineContext.projectName,
                            pipelineId: pipelineContext.pipelineId,
                            pipelineName: pipelineContext.pipelineName,
                            humanInLoop: pipelineContext.humanInLoop,
                            pipelineRunId: pipelineContext.pipelineRunId,
                            previousRunId: selectedRunId ?? undefined,
                            pipelineAgentIds: pipelineContext.pipelineAgentIds,
                          }),
                        );
                        router.push(resolveAgentRoute(nextAgentId));
                      }}
                      className="gap-2"
                    >
                      <Send className="w-4 h-4" />
                      Continue to {nextAgentName}
                      <ArrowRight className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}

          {pipelineContext?.viewResults && (
            <div className="mt-2 p-4 rounded-xl border-2 border-primary/30 bg-primary/5 flex items-center justify-between gap-4">
              <div>
                <h3 className="font-medium text-muted-foreground">Saved Generation Run</h3>
                <p className="text-sm text-muted-foreground mt-0.5">
                  This is a previous run. Return to the pipeline to start a new one.
                </p>
              </div>
              <Button variant="outline" onClick={handleBackToProject} className="gap-2">
                <ArrowLeft className="w-4 h-4" />
                Back to Pipeline
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function CompliancePackCard({
  pack,
  checked,
  onToggle,
  locked,
}: {
  pack: CompliancePackInfo;
  checked: boolean;
  onToggle: () => void;
  locked?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={locked ? undefined : onToggle}
      disabled={locked}
      className={cn(
        "flex items-start gap-3 p-3 rounded-lg border-2 text-left transition-all",
        checked
          ? "border-cyan-500/60 bg-cyan-500/5"
          : "border-border bg-card hover:border-border/80",
        locked && "cursor-default opacity-90",
      )}
    >
      <div
        className={cn(
          "w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors",
          checked ? "bg-cyan-500 border-cyan-500" : "border-border",
        )}
      >
        {checked && <CheckCircle2 className="w-3.5 h-3.5 text-white" />}
      </div>
      <div className="flex-1">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-foreground">{pack.name}</p>
          {locked && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
              Always on
            </span>
          )}
          {pack.auto_for_sectors.length > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-cyan-100 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300">
              {pack.auto_for_sectors.map((s) => s.toUpperCase()).join(", ")}
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground mt-0.5">{pack.description}</p>
      </div>
    </button>
  );
}

function StandaloneHints() {
  return (
    <div className="rounded-xl border-2 border-dashed border-border bg-muted/20 p-6 space-y-3">
      <div className="flex items-center gap-2">
        <Lightbulb className="w-5 h-5 text-cyan-500" />
        <h3 className="text-sm font-semibold text-foreground">DataGeni standalone tips</h3>
      </div>
      <ul className="text-xs text-muted-foreground space-y-1.5 list-disc pl-5">
        <li>
          <strong>Pipeline mode</strong> — when DataGeni runs after CaseGeni, it picks up
          the test suite automatically and tags every generated row to a test case.
        </li>
        <li>
          <strong>Standalone mode</strong> — paste/upload CaseGeni-style test cases (JSON)
          or describe the data you need in prose. The LLM infers an entity schema.
        </li>
        <li>
          <strong>Compliance</strong> — PII masking is always on. Sector hints
          auto-select PCI (BFSI) and HIPAA (HLS) packs.
        </li>
      </ul>
    </div>
  );
}
