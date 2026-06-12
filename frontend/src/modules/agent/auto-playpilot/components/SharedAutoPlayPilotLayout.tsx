"use client";

import { useState, useRef, useEffect, useCallback, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  RotateCcw,
  Sparkles,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ArrowLeft,
  FolderOpen,
  History,
  Clock,
  CheckCircle2,
  Brain,
  Database,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LLMConfigWarning } from "@/components/ui/llm-config-warning";
import {
  LLMProviderModelPicker,
  getDefaultLLMPickerValue,
} from "@/components/ui/llm-provider-model-picker";
import type { LLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import { KnowledgeBaseMultiSelect } from "@/components/knowledge/KnowledgeBaseMultiSelect";
import { KnowledgePopover } from "@/components/knowledge/KnowledgePopover";
import { SharedSaveToKBPanel } from "@/components/knowledge/SharedSaveToKBPanel";
import { useAutoPlayPilot } from "../hooks/use-auto-playpilot";
import { GenerationResult } from "./GenerationResult";
import { GenerationProgress } from "./GenerationProgress";
import { EntityPreviewTable } from "./DataGeniFixturePreview";
import { derivePushPrefill } from "../utils/push-prefill";
import { getAgentIcon } from "../../agent-icons";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import type { GenerationResult as GenerationResultType } from "../types";
import type { AgentOutput } from "@/modules/project/services/pipeline-data.service";
import { cn } from "@/lib/utils";
import { useSector } from "@/modules/sector";
import {
  fetchKBProjects,
  createKBProject,
  bulkSaveKBItems,
} from "../services/auto-playpilot.service";
import type { Mode } from "../types";

/* ── Badge counter helpers ────────────────────────────────────────────────── */
const BADGE_STORAGE_KEY = "zenseai_autoplaypilot_mode_counts";

export function incrementModeCount(mode: Mode) {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(BADGE_STORAGE_KEY);
    const counts: Record<string, number> = raw ? JSON.parse(raw) : {};
    counts[mode] = (counts[mode] || 0) + 1;
    localStorage.setItem(BADGE_STORAGE_KEY, JSON.stringify(counts));
  } catch { /* ignore */ }
}

/* ── Breadcrumb labels ────────────────────────────────────────────────────── */
/** Maps the sub-page mode to the pipeline agent ID stored in localStorage */
const MODE_PIPELINE_ID: Record<Mode, string> = {
  // All script-generation modes share a single unified agent id now.
  framework: "auto-playpilot",
  "test-script": "auto-playpilot",
  "code-conversion": "auto-playpilot",
  "test-execution": "auto-playpilot:execution",
};

const MODE_LABELS: Record<Mode, string> = {
  framework: "Framework and Script Generation",
  "test-script": "Test Script Generation",
  "code-conversion": "Code Conversion",
  "test-execution": "Test Execution",
};

const MODE_DESCRIPTIONS: Record<Mode, string> = {
  framework: "Scaffold a complete, production-ready test automation framework from scratch — configured for your stack, language, and CI/CD pipeline.",
  "test-script": "Generate automation test scripts — create a new framework or use an existing one (upload your project or connect a Git repository).",
  "code-conversion": "Convert existing test scripts from one language or framework to another — preserving test logic and structure.",
  "test-execution": "Run generated Playwright tests against a live application, capture canonical HTML reports + execution logs, and feed results downstream to Defect Intelligence.",
};

/* ── CaseGeni types ───────────────────────────────────────────────────────── */
export interface CaseGeniTestCase {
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

export interface CaseGeniOutput {
  test_cases: CaseGeniTestCase[];
  manifest?: unknown;
  traceability?: unknown;
}

/* ── Props ────────────────────────────────────────────────────────────────── */
interface SharedLayoutProps {
  /** Which mode this sub-page represents */
  mode: Mode;
  /** The config form to render when idle */
  children: (ctx: SharedLayoutContext) => ReactNode;
}

export interface SharedLayoutContext {
  config: ReturnType<typeof useAutoPlayPilot>["config"];
  setConfig: ReturnType<typeof useAutoPlayPilot>["setConfig"];
  run: ReturnType<typeof useAutoPlayPilot>["run"];
  llmPicker: LLMPickerValue;
  pipelineInput: CaseGeniOutput | null;
  usePipelineInput: boolean;
  setUsePipelineInput: (v: boolean) => void;
  pipelineContext: ReturnType<typeof usePipelineContext>["context"];
}

/* ── Component ────────────────────────────────────────────────────────────── */
export function SharedAutoPlayPilotLayout({ mode, children }: SharedLayoutProps) {
  const { sectorConfig } = useSector();
  const router = useRouter();
  const {
    status,
    config,
    result,
    error,
    progress,
    setConfig,
    run,
    reset,
    cancel,
    setResult,
  } = useAutoPlayPilot();
  const { Icon, gradient } = getAgentIcon("auto-playpilot");
  const {
    context: pipelineContext,
    backUrl,
    getInputFromPreviousAgent,
    saveOutput,
    getOwnOutput,
    getRunHistory,
    selectRun,
    hydrated,
  } = usePipelineContext();

  // ── Shared state ────────────────────────────────────────────────────────
  const [showSettings, setShowSettings] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);
  const knowledgePanelRef = useRef<HTMLDivElement>(null);
  const [showSaveToKB, setShowSaveToKB] = useState(false);
  const [kbSaving, setKbSaving] = useState(false);
  const [kbItems, setKbItems] = useState<Array<{
    title: string;
    content: string;
    content_type: string;
    external_id?: string;
    metadata?: Record<string, string>;
  }>>([]);

  const BASE_URL = process.env.NEXT_PUBLIC_AUTOPLAYPILOT_URL ?? 'http://localhost:8002';

  // File extension lists for each mode
  const FRAMEWORK_DOC_EXTENSIONS = ['.md', '.json', '.yml', '.yaml', '.txt', '.html'];
  const TEST_SCRIPT_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.py', '.java', '.cs', '.rb', '.feature', '.spec.ts', '.spec.js', '.test.ts', '.test.js'];
  const SKIP_PATTERNS = ['node_modules', 'package-lock', 'yarn.lock', 'pnpm-lock', '.venv', '__pycache__', 'dist/', 'build/'];

  const isKBFile = (p: string, forFramework: boolean, projectPath = '') => {
    const relativePath = p.replace(projectPath, '').replace(/^[\\/]/, '');
    const lower = relativePath.toLowerCase();
    if (SKIP_PATTERNS.some(s => lower.includes(s))) return false;
    if (forFramework && !(lower === 'docs' || lower.startsWith('docs/'))) return false;
    const exts = forFramework ? FRAMEWORK_DOC_EXTENSIONS : TEST_SCRIPT_EXTENSIONS;
    return exts.some(ext => lower.endsWith(ext.toLowerCase()));
  };

  // Fetch files from backend then open KB panel
  const fetchAndShowKB = useCallback(async (genResult: GenerationResultType) => {
    setKbSaving(true);
    try {
      const isFramework = mode === 'framework';
      const configId = genResult.config?.configId;
      const projectPath = genResult.projectPath ?? '';
      const filesToSave = (genResult.filesCreated ?? []).filter(p => isKBFile(p, isFramework, projectPath));
      const fetched = await Promise.all(
        filesToSave.map(async (filePath) => {
          try {
            const relativePath = filePath.replace(projectPath, '').replace(/^[\\/]/, '');
            const res = await fetch(`${BASE_URL}/api/file-content/${configId}?path=${encodeURIComponent(relativePath)}`);
            const data = res.ok ? await res.json() : {};
            const content = (data.content as string) || '';
            if (!content) return null;
            return {
              title: relativePath || filePath,
              content,
              content_type: isFramework ? 'framework_doc' : 'test_case',
              external_id: relativePath || filePath,
              metadata: {
                framework: genResult.config?.framework ?? '',
                language: genResult.config?.language ?? '',
              },
            };
          } catch {
            return null;
          }
        })
      );
      setKbItems(fetched.filter(Boolean) as typeof kbItems);
      setShowSaveToKB(true);
    } finally {
      setKbSaving(false);
    }
  }, [mode, BASE_URL]); // eslint-disable-line react-hooks/exhaustive-deps
  const [showRunHistory, setShowRunHistory] = useState(false);
  const [runHistory, setRunHistory] = useState<AgentOutput[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const HISTORY_PAGE_SIZE = 5;
  const hasLoadedViewResults = useRef(false);
  const hasLoadedPipelineInput = useRef(false);
  const isViewingPreviousResults = useRef(false);

  // Pipeline input from CaseGeni
  const [pipelineInput, setPipelineInput] = useState<CaseGeniOutput | null>(null);
  const [usePipelineInput, setUsePipelineInput] = useState(true);

  // DataGeni fixture detected upstream in the same pipeline run
  const [dataGeniFixture, setDataGeniFixture] = useState<{
    entities: number;
    totalRows: number;
    runId?: string;
    records?: Record<string, Record<string, unknown>[]>;
    testCaseToDataMap?: Record<string, { entity: string; rowIndex: number }[]>;
  } | null>(null);
  const [showFixtureDetails, setShowFixtureDetails] = useState(false);

  const isRunning = status === "saving" || status === "generating";

  // ── LLM picker ──────────────────────────────────────────────────────────
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>(() => {
    const defaults = getDefaultLLMPickerValue();
    return defaults ?? { providerId: "", model: "gemini-2.5-flash", temperature: 1.0 };
  });

  // Force mode into config
  useEffect(() => {
    const defaults = getDefaultLLMPickerValue();
    if (defaults) {
      if (!llmPicker.providerId) setLlmPicker(defaults);
    }
    setConfig({
      ...config,
      mode,
      llmProviderId: config.llmProviderId ?? defaults?.providerId ?? "",
      llmModel: config.llmProviderId ? config.llmModel : (defaults?.model ?? ""),
      llmTemperature: config.llmProviderId ? config.llmTemperature : (defaults?.temperature ?? 1.0),
      kb_project_ids: config.kb_project_ids ?? [],
      kb_enabled: config.kb_enabled ?? false,
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Resolve the pipeline agent ID for this mode
  const pipelineAgentId = MODE_PIPELINE_ID[mode] ?? "auto-playpilot";

  // ── Pipeline input loading ──────────────────────────────────────────────
  useEffect(() => {
    if (pipelineContext?.projectId && !pipelineContext.viewResults && !hasLoadedPipelineInput.current) {
      hasLoadedPipelineInput.current = true;
      // Try exact variant first, then fallback to base "auto-playpilot"
      const input = getInputFromPreviousAgent(pipelineAgentId)
        ?? getInputFromPreviousAgent("auto-playpilot");
      if (input?.data) {
        setPipelineInput(input.data as CaseGeniOutput);
      }

      // Soft-detect upstream DataGeni output in the same pipeline.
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
  }, [pipelineContext?.projectId, pipelineContext?.viewResults, getInputFromPreviousAgent, getOwnOutput, pipelineAgentId]);

  // ── View previous results — wait for hydration ─────────────────────────
  useEffect(() => {
    if (hydrated && pipelineContext?.viewResults && !hasLoadedViewResults.current) {
      hasLoadedViewResults.current = true;
      isViewingPreviousResults.current = true;
      const history = getRunHistory(pipelineAgentId);
      setRunHistory(history);
      const targetRunId = pipelineContext.selectedRunId;
      const target = targetRunId
        ? history.find((r) => r.runId === targetRunId) ?? getOwnOutput(pipelineAgentId) ?? history[0] ?? null
        : getOwnOutput(pipelineAgentId) ?? history[0] ?? null;
      if (target?.data) {
        setResult(target.data as GenerationResultType);
        setSelectedRunId(target.runId || null);
      }
    }
  }, [hydrated, pipelineContext?.viewResults, pipelineContext?.selectedRunId, getOwnOutput, getRunHistory, selectRun, setResult, pipelineAgentId]);

  // ── Close popovers on outside click ─────────────────────────────────────
  useEffect(() => {
    if (!showSettings) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Element;
      if (showSettings && settingsRef.current && !settingsRef.current.contains(target) && !target?.closest?.("[data-radix-popper-content-wrapper]")) {
        setShowSettings(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showSettings]);

  // ── Increment badge count on completion ─────────────────────────────────
  useEffect(() => {
    if (status === "complete") incrementModeCount(mode);
  }, [status, mode]);

  // ── Persist result to pipeline output store on completion ───────────────
  // Must run after every fresh generation (not when replaying a previous run).
  const savedRunIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      status === "complete" &&
      result &&
      !isViewingPreviousResults.current &&
      pipelineContext?.projectId
    ) {
      // Only save once per result object — guard against double-effect fires.
      const resultKey = result.projectPath ?? JSON.stringify(result).slice(0, 80);
      if (savedRunIdRef.current === resultKey) return;
      savedRunIdRef.current = resultKey;
      const runId = saveOutput(pipelineAgentId, result);
      if (runId) setSelectedRunId(runId);
    }
  }, [status, result, pipelineAgentId, saveOutput, pipelineContext?.projectId]);

  // ── Handlers ────────────────────────────────────────────────────────────
  const handleBackToProject = () => {
    if (pipelineContext) {
      router.push(backUrl);
    }
  };

  const handleSelectRun = (run: AgentOutput) => {
    if (run.runId) {
      selectRun(pipelineAgentId, run.runId);
      setResult(run.data as GenerationResultType);
      setSelectedRunId(run.runId);
      setShowRunHistory(false);
    }
  };

  const formatTimestamp = (timestamp: string) => {
    const date = new Date(timestamp);
    return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };

  return (
    <div className="space-y-6">
      {/* Pipeline Context Banner */}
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

      <LLMConfigWarning />

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          {/* Breadcrumb — only shown outside pipeline context */}
          {!pipelineContext && (
            <div className="flex items-center gap-1.5 text-sm text-muted-foreground mb-2">
              <button
                onClick={() => router.push("/agents/auto-playpilot")}
                className="hover:text-foreground transition-colors"
              >
                Auto-PlayPilot
              </button>
              <ChevronRight className="w-3.5 h-3.5" />
              <span className="text-foreground font-medium">{MODE_LABELS[mode]}</span>
            </div>
          )}

          <div className="flex items-center gap-3 mb-1">
            <div className={cn("w-10 h-10 rounded-xl bg-gradient-to-br flex items-center justify-center", gradient)}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">{MODE_LABELS[mode]}</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl mt-1">{MODE_DESCRIPTIONS[mode]}</p>
        </div>

        <div className="flex items-center gap-2">
          {/* Back to modes */}
          {!pipelineContext && (
            <Button variant="ghost" size="sm" onClick={() => router.push("/agents/auto-playpilot")} className="gap-1.5 text-muted-foreground">
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">All Modes</span>
            </Button>
          )}

          {/* Knowledge Base */}
          <div className="relative" ref={knowledgePanelRef}>
            <Button
              variant={showKnowledgePanel ? "secondary" : "outline"}
              size="sm"
              onClick={() => { setShowKnowledgePanel(!showKnowledgePanel); if (showSettings) setShowSettings(false); }}
              className={cn("gap-1.5 group/kb", config.kb_project_ids && config.kb_project_ids.length > 0 && "border-purple-500/50 hover:border-purple-400")}
              disabled={isRunning}
            >
              <Brain className={cn("w-3.5 h-3.5 transition-colors", showKnowledgePanel ? "text-purple-300" : config.kb_project_ids && config.kb_project_ids.length > 0 ? "text-purple-500 group-hover/kb:text-purple-300" : "text-muted-foreground group-hover/kb:text-foreground")} />
              <span className="hidden sm:inline">Knowledge</span>
              {config.kb_project_ids && config.kb_project_ids.length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-xs bg-purple-500 group-hover/kb:bg-purple-400 text-white rounded-full transition-colors">
                  {config.kb_project_ids.length}
                </span>
              )}
              <ChevronDown className={cn("w-3 h-3 transition-transform", showKnowledgePanel && "rotate-180")} />
            </Button>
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
                onChange={(ids) => setConfig({ ...config, kb_project_ids: ids, kb_enabled: ids.length > 0 })}
                fetchProjects={fetchKBProjects}
                filterDomains={sectorConfig?.kbDomains}
                disabled={isRunning}
              />
              <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                Select knowledge bases to augment AI test generation with domain-specific patterns and standards.
              </p>
            </KnowledgePopover>
          </div>

          {/* LLM Settings */}
          {status === "idle" ? (
            <div className="relative" ref={settingsRef}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => { setShowSettings(!showSettings); if (showKnowledgePanel) setShowKnowledgePanel(false); }}
                className={cn("gap-1.5", showSettings && "border-primary text-primary")}
              >
                <LLMStatusDot providerId={llmPicker.providerId} model={llmPicker.model} />
                <span className="hidden sm:inline">{llmPicker.model || "LLM Settings"}</span>
                <ChevronDown className="w-3 h-3" />
              </Button>
              {showSettings && (
                <div className="absolute right-0 top-full mt-2 z-50 w-80 rounded-xl border bg-card shadow-lg p-4">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">LLM Configuration</p>
                  <LLMProviderModelPicker
                    value={llmPicker}
                    onChange={(v) => { setLlmPicker(v); setConfig({ ...config, llmProviderId: v.providerId, llmModel: v.model, llmTemperature: v.temperature }); }}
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

          {/* Save to KB */}
          {status === "complete" && result && (
            <Button
              variant={showSaveToKB ? "secondary" : "outline"}
              size="sm"
              onClick={() => showSaveToKB ? setShowSaveToKB(false) : fetchAndShowKB(result)}
              disabled={kbSaving}
              className="gap-1.5"
            >
              {kbSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
              {showSaveToKB ? "Hide KB Panel" : mode === "framework" ? "Save Framework to KB" : "Save to KB"}
            </Button>
          )}

          {/* Reset */}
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
          <Button variant="outline" size="sm" onClick={() => setShowRunHistory(!showRunHistory)} className="gap-2">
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
                    <button key={run.runId} onClick={() => handleSelectRun(run)} className={cn("w-full p-3 text-left hover:bg-muted/50 flex items-center gap-3 transition-colors", selectedRunId === run.runId && "bg-primary/5")}>
                      <div className={cn("w-8 h-8 rounded-lg flex items-center justify-center shrink-0", run.validated ? "bg-green-100 dark:bg-green-900/30" : "bg-muted")}>
                        {run.validated ? <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400" /> : <Clock className="w-4 h-4 text-muted-foreground" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium truncate">{formatTimestamp(run.timestamp)}</span>
                          {run.validated && <span className="text-[10px] bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 px-1.5 py-0.5 rounded">Validated</span>}
                          {selectedRunId === run.runId && <span className="text-[10px] bg-primary/10 text-primary px-1.5 py-0.5 rounded">Selected</span>}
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
                {totalPages > 1 && (
                  <div className="p-2 border-t border-border flex items-center justify-between">
                    <button onClick={() => setHistoryPage((p) => Math.max(1, p - 1))} disabled={historyPage === 1} className="p-1.5 rounded-md hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed">
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs text-muted-foreground">Page {historyPage} of {totalPages}</span>
                    <button onClick={() => setHistoryPage((p) => Math.min(totalPages, p + 1))} disabled={historyPage === totalPages} className="p-1.5 rounded-md hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed">
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* ── State machine ── */}

      {/* DataGeni fixture banner — visible when an upstream DataGeni stage produced data */}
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
              {dataGeniFixture.records && Object.entries(dataGeniFixture.records).map(([entityName, rows]) => (
                <EntityPreviewTable key={entityName} entityName={entityName} rows={rows} />
              ))}

              {dataGeniFixture.testCaseToDataMap && Object.keys(dataGeniFixture.testCaseToDataMap).length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-cyan-900 dark:text-cyan-100">
                    Test case → data mapping
                  </div>
                  <div className="overflow-x-auto rounded border border-cyan-200 dark:border-cyan-900 bg-white dark:bg-background max-h-48 overflow-y-auto">
                    <table className="text-[11px] w-full">
                      <thead className="bg-cyan-50 dark:bg-cyan-950/40 sticky top-0">
                        <tr>
                          <th className="text-left px-2 py-1 font-semibold text-cyan-900 dark:text-cyan-200">Test case ID</th>
                          <th className="text-left px-2 py-1 font-semibold text-cyan-900 dark:text-cyan-200">Bound rows</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(dataGeniFixture.testCaseToDataMap).slice(0, 50).map(([tcId, mappings]) => (
                          <tr key={tcId} className="border-t border-cyan-100 dark:border-cyan-900/50">
                            <td className="px-2 py-1 font-mono text-foreground whitespace-nowrap">{tcId}</td>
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

      {status === "idle" && children({
        config,
        setConfig,
        run: (tcFiles: File[], tdFiles: File[], apiFiles: File[]) =>
          run(tcFiles, tdFiles, apiFiles, pipelineAgentId),
        llmPicker,
        pipelineInput,
        usePipelineInput,
        setUsePipelineInput,
        pipelineContext,
      })}

      {isRunning && (
        <GenerationProgress stage={progress.stage} percent={progress.percent} onCancel={cancel} config={config} />
      )}

      {status === "complete" && result && (
        <>
          {showSaveToKB && (
            <SharedSaveToKBPanel
              items={kbItems}
              agentSource="auto-playpilot"
              providerId={llmPicker.providerId}
              itemLabel={mode === "framework" ? "framework docs" : "test scripts"}
              fetchProjects={fetchKBProjects}
              createProject={createKBProject}
              bulkSave={bulkSaveKBItems}
              onClose={() => setShowSaveToKB(false)}
              filterDomains={sectorConfig?.kbDomains}
            />
          )}
          <GenerationResult result={result} onReset={reset} isViewingResults={isViewingPreviousResults.current} selectedRunId={selectedRunId} pipelineAgentId={pipelineAgentId} pushPrefill={derivePushPrefill(config)} />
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
          <Button variant="outline" onClick={reset}>Try Again</Button>
        </div>
      )}
    </div>
  );
}
