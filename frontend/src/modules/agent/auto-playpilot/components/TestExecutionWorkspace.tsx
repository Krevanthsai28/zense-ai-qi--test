"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Play,
  RotateCcw,
  CheckCircle2,
  XCircle,
  MinusCircle,
  Loader2,
  ChevronDown,
  ChevronRight,
  History,
  FileText,
  Download,
  AlertTriangle,
  StopCircle,
  Eye,
  EyeOff,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  FolderOpen,
  GitBranch,
  Brain,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Highlight, themes, type Language } from "prism-react-renderer";
import { listConfigs, getExecutionArtifactUrl, cloneRepository, listRepoBranches, fetchKBProjects, uploadFrameworkFolder } from "../services/auto-playpilot.service";
import { useTestExecution } from "../hooks/use-test-execution";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import { resolveAgentRoute, getNextAgentInPipeline, getAgentDisplayName } from "@/modules/project/utils/agent-routes";
import type { DiscoveredTest, ExecutionSummary } from "../types";
import { getAgentIcon } from "../../agent-icons";
import { LLMConfigWarning } from "@/components/ui/llm-config-warning";
import {
  LLMProviderModelPicker,
  getDefaultLLMPickerValue,
} from "@/components/ui/llm-provider-model-picker";
import type { LLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import { KnowledgeBaseMultiSelect } from "@/components/knowledge/KnowledgeBaseMultiSelect";
import { KnowledgePopover } from "@/components/knowledge/KnowledgePopover";
import { useTemplateKBLock } from "@/components/knowledge/use-template-kb-lock";
import { agentProxy } from "@/lib/agentClient";

/** IDE-style icon glyph + color for a filename (by extension). */
function getFileIconMeta(filename: string): { glyph: string; cls: string } {
  const f = filename.toLowerCase();
  if (f.endsWith(".feature")) return { glyph: "\u25B6", cls: "text-emerald-600 dark:text-emerald-400" }; // Cucumber
  if (f.endsWith(".spec.ts") || f.endsWith(".test.ts")) return { glyph: "TS", cls: "text-sky-600 dark:text-sky-400" };
  if (f.endsWith(".spec.js") || f.endsWith(".test.js")) return { glyph: "JS", cls: "text-amber-600 dark:text-amber-400" };
  if (f.endsWith(".tsx")) return { glyph: "TSX", cls: "text-sky-500 dark:text-sky-300" };
  if (f.endsWith(".jsx")) return { glyph: "JSX", cls: "text-amber-500 dark:text-amber-300" };
  if (f.endsWith(".ts")) return { glyph: "TS", cls: "text-sky-600 dark:text-sky-400" };
  if (f.endsWith(".js")) return { glyph: "JS", cls: "text-amber-600 dark:text-amber-400" };
  if (f.endsWith(".py")) return { glyph: "PY", cls: "text-blue-600 dark:text-blue-400" };
  if (f.endsWith(".java")) return { glyph: "JV", cls: "text-orange-600 dark:text-orange-400" };
  if (f.endsWith(".json")) return { glyph: "{ }", cls: "text-yellow-600 dark:text-yellow-400" };
  if (f.endsWith(".md")) return { glyph: "MD", cls: "text-slate-600 dark:text-slate-300" };
  if (f.endsWith(".yml") || f.endsWith(".yaml")) return { glyph: "YML", cls: "text-rose-600 dark:text-rose-400" };
  return { glyph: "\u2756", cls: "text-muted-foreground" };
}

function FileExtIcon({ filename }: { filename: string }) {
  const { glyph, cls } = getFileIconMeta(filename);
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center w-6 h-6 rounded text-[10px] font-bold font-mono shrink-0 bg-muted/60 border border-border",
        cls,
      )}
      aria-hidden
    >
      {glyph}
    </span>
  );
}

/** Map a filename to a Prism language. Gherkin (.feature) renders nicely with yaml. */
function getPrismLanguage(filename: string): Language {
  const f = filename.toLowerCase();
  if (f.endsWith(".feature")) return "yaml" as Language;
  if (f.endsWith(".tsx")) return "tsx";
  if (f.endsWith(".jsx")) return "jsx";
  if (f.endsWith(".ts")) return "typescript";
  if (f.endsWith(".js")) return "javascript";
  if (f.endsWith(".json")) return "json";
  if (f.endsWith(".py")) return "python";
  if (f.endsWith(".java")) return "java";
  if (f.endsWith(".cs")) return "csharp";
  if (f.endsWith(".rb")) return "ruby";
  if (f.endsWith(".go")) return "go";
  if (f.endsWith(".rs")) return "rust";
  if (f.endsWith(".php")) return "php";
  if (f.endsWith(".css")) return "css";
  if (f.endsWith(".scss")) return "scss";
  if (f.endsWith(".html") || f.endsWith(".htm") || f.endsWith(".xml")) return "markup";
  if (f.endsWith(".md") || f.endsWith(".mdx")) return "markdown";
  if (f.endsWith(".yml") || f.endsWith(".yaml")) return "yaml";
  if (f.endsWith(".sh") || f.endsWith(".bash") || f.endsWith(".zsh")) return "bash";
  if (f.endsWith(".sql")) return "sql";
  return "typescript";
}

type TabKey = "select" | "result";

export function TestExecutionWorkspace() {
  const exec = useTestExecution();
  const router = useRouter();
  const { Icon, gradient } = getAgentIcon("auto-playpilot");
  const { context: pipelineContext, getInputFromPreviousAgent, getOwnOutput, saveOutput, updateOutput, validateOutput, completePipeline, backUrl } = usePipelineContext();
  const [showSettings, setShowSettings] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>(() => getDefaultLLMPickerValue() || { providerId: '', model: '', temperature: 0.7 });
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);
  const knowledgePanelRef = useRef<HTMLDivElement>(null);
  const [kbProjectIds, setKbProjectIds] = useState<string[]>([]);
  const { kbLockedByTemplate, kbLockedIds, kbPreSelectedIds } = useTemplateKBLock("auto-playpilot", pipelineContext);
  const [tab, setTab] = useState<TabKey>("select");
  const [configs, setConfigs] = useState<Array<{ id: string; appName?: string; projectName?: string; framework?: string }>>([]);
  const [configId, setConfigId] = useState<string>("");
  const [source, setSource] = useState<"generated" | "repository" | "upload" | null>(
    pipelineContext ? "generated" : "upload",
  );
  const [repoProvider, setRepoProvider] = useState<"github" | "gitlab" | "azuredevops" | "bitbucket">("github");
  const [repoUrl, setRepoUrl] = useState("");
  const [repoBranch, setRepoBranch] = useState("");
  const [repoToken, setRepoToken] = useState("");
  const [repoBranches, setRepoBranches] = useState<string[]>([]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [branchError, setBranchError] = useState<string | null>(null);
  const lastBranchKeyRef = useRef<string>("");
  const [cloning, setCloning] = useState(false);
  const [cloneError, setCloneError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [fileFilter, setFileFilter] = useState("");
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [browser, setBrowser] = useState<"chromium" | "firefox" | "webkit">("chromium");
  const [headed, setHeaded] = useState(false);
  const [workers, setWorkers] = useState(1);
  const [selfHealEnabled, setSelfHealEnabled] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<{ file: string; content: string; loading: boolean; error: string | null } | null>(null);
  // When user explicitly clicks "Change", suppress the auto-pickup from pipeline upstream.
  const [userOverrodeSource, setUserOverrodeSource] = useState(false);

  // ── Pipeline upstream: auto-pick configId from auto-playpilot:framework-scripts output
  const upstreamOutput = useMemo(() => {
    if (!pipelineContext) return null;
    return getInputFromPreviousAgent("auto-playpilot:execution");
  }, [pipelineContext, getInputFromPreviousAgent]);

  const upstreamConfigId = useMemo(() => {
    const data = upstreamOutput?.data as
      | { configId?: string; config?: { configId?: string } }
      | undefined;
    return data?.configId ?? data?.config?.configId ?? null;
  }, [upstreamOutput]);

  useEffect(() => {
    listConfigs()
      .then((res) => setConfigs(res.configs || []))
      .catch(() => setConfigs([]));
  }, []);

  // Apply template KB pre-selection
  useEffect(() => {
    if (kbPreSelectedIds.length > 0 && kbProjectIds.length === 0) {
      setKbProjectIds(kbPreSelectedIds);
    }
  }, [kbPreSelectedIds]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-select upstream configId when present (unless the user explicitly clicked "Change").
  const isViewResults = Boolean(pipelineContext?.viewResults);
  useEffect(() => {
    if (upstreamConfigId && !configId && !userOverrodeSource) {
      setConfigId(upstreamConfigId);
      setSource("generated");
      // Auto-selecting the upstream framework should still land the user on
      // Select & Run (not Latest Result). The viewResults restore effect
      // below handles the "View Results" entry point separately.
      if (!isViewResults) {
        setTab("select");
      }
    }
  }, [upstreamConfigId, configId, userOverrodeSource, isViewResults]);

  // ── Visible configs ───────────────────────────────────────────────────
  // Inside a pipeline we only want to expose the framework produced by the
  // previous Auto-PlayPilot step in THIS pipeline run — not every saved
  // project the user has ever generated. Outside a pipeline (standalone
  // Test Execution mode) we show the full list.
  const visibleConfigs = useMemo(() => {
    if (!pipelineContext) return configs;
    if (!upstreamConfigId) return [];
    return configs.filter((c) => c.id === upstreamConfigId);
  }, [pipelineContext, upstreamConfigId, configs]);

  // When configId changes, discover tests.
  useEffect(() => {
    if (!configId) return;
    exec.discover(configId);
    setSelectedFiles(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configId]);

  // ── View-results mode: when the user clicks "View" on the project's
  // pipeline page, we are entered with pipelineContext.viewResults=true
  // and a saved auto-playpilot:execution output in localStorage. Restore
  // the saved execution (configId + executionId) and jump straight to
  // the result tab so the previous run is visible without re-running.
  const restoredOnceRef = useRef(false);
  // Track which executionIds we've already persisted to pipeline storage so
  // we don't double-save when the status/summary effect re-runs.
  const savedExecutionIdRef = useRef<string | null>(null);
  // Set to true only when the user clicks "Run" in this session. Used to
  // distinguish a fresh execution (auto-jump to the Latest Result tab) from
  // simply loading prior history when a configId is selected (stay on
  // Select & Run so the user can choose tests and re-run).
  const justRanRef = useRef(false);
  useEffect(() => {
    if (restoredOnceRef.current) return;
    if (!pipelineContext?.viewResults) return;
    const ownOutput = getOwnOutput("auto-playpilot:execution");
    const data = ownOutput?.data as
      | { configId?: string; executionId?: string; totals?: { total: number; passed: number; failed: number; skipped: number }; status?: string; framework?: string; browser?: string; startedAt?: string; finishedAt?: string; durationMs?: number; tests?: Array<{ file?: string | null; title?: string; name?: string; status: string; durationMs?: number; duration?: number; error?: string | null; stack?: string | null }> }
      | undefined;
    if (!data?.configId || !data?.executionId) return;
    restoredOnceRef.current = true;
    // Pre-mark this executionId as already saved so the auto-save effect
    // (which fires when restoreFromSaved sets status→complete) does not
    // create a duplicate run entry in runHistory.
    savedExecutionIdRef.current = data.executionId;
    setConfigId(data.configId);
    setSource("generated");
    setTab("result");
    // Immediately restore from saved pipeline data so results are always visible.
    // Then attempt to load fresh data from the agent backend (which may override).
    if (data.totals) {
      exec.restoreFromSaved({
        executionId: data.executionId!,
        status: (data.status as "complete" | "error") || "complete",
        totals: data.totals,
        framework: data.framework,
        browser: data.browser,
        startedAt: data.startedAt,
        finishedAt: data.finishedAt,
        durationMs: data.durationMs,
        tests: data.tests,
      });
    }
    // Attempt fresh load from backend (may have richer data like report artifacts)
    exec.loadDetail(data.configId, data.executionId).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pipelineContext?.viewResults, getOwnOutput]);

  // When status flips to complete, hop to result tab AND save to pipeline storage.
  // NOTE: `exec.summary` and `exec.executionId` are included in deps because
  // SSE may deliver `status: complete` BEFORE the summary payload lands in
  // state; without depending on them, this effect would fire once with a null
  // summary and never persist the result (card stays "Ready/Start").
  useEffect(() => {
    if (exec.status === "complete" || exec.status === "cancelled" || exec.status === "error") {
      // Only auto-switch to the Latest Result tab when this terminal state
      // came from a run the user just kicked off in this session — NOT when
      // loadHistory replayed a prior execution after the user picked a
      // saved project from the dropdown.
      if (justRanRef.current) {
        setTab("result");
        justRanRef.current = false;
      }

      // Save output for downstream Defect Intelligence consumption.
      if (pipelineContext && exec.summary && exec.executionId && configId
        && savedExecutionIdRef.current !== exec.executionId) {
        const reportUrl = getExecutionArtifactUrl(configId, exec.executionId, "report");
        const logUrl = getExecutionArtifactUrl(configId, exec.executionId, "log");
        const summaryUrl = getExecutionArtifactUrl(configId, exec.executionId, "summary");
        try {
          saveOutput(
            "auto-playpilot:execution",
            {
              configId,
              executionId: exec.executionId,
              framework: exec.summary.framework,
              browser: exec.summary.browser,
              status: exec.summary.status,
              totals: exec.summary.totals,
              startedAt: exec.summary.startedAt,
              finishedAt: exec.summary.finishedAt,
              durationMs: exec.summary.durationMs,
              reportUrl,
              logUrl,
              summaryUrl,
              tests: exec.summary.tests,
            },
            // mark validated only when complete and there are some test results
            exec.summary.status === "complete",
          );
          savedExecutionIdRef.current = exec.executionId;
        } catch {
          // saveOutput already logs; ignore here
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exec.status, exec.summary, exec.executionId]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    exec.tests.forEach((t) => t.tags.forEach((tag) => set.add(tag)));
    return Array.from(set).sort();
  }, [exec.tests]);

  const filteredTests = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    return exec.tests.filter((t) => {
      if (q && !t.file.toLowerCase().includes(q) && !t.titles.some((tt) => tt.toLowerCase().includes(q))) return false;
      if (tagFilter !== "all" && !t.tags.includes(tagFilter)) return false;
      return true;
    });
  }, [exec.tests, fileFilter, tagFilter]);

  const groupedBySuite = useMemo(() => {
    const map = new Map<string, DiscoveredTest[]>();
    for (const t of filteredTests) {
      const list = map.get(t.suite) || [];
      list.push(t);
      map.set(t.suite, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredTests]);

  const toggleFile = (file: string) => {
    setSelectedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(file)) next.delete(file);
      else next.add(file);
      return next;
    });
  };

  const toggleAllVisible = () => {
    setSelectedFiles((prev) => {
      const visibleFiles = filteredTests.map((t) => t.file);
      const allSelected = visibleFiles.every((f) => prev.has(f));
      const next = new Set(prev);
      if (allSelected) visibleFiles.forEach((f) => next.delete(f));
      else visibleFiles.forEach((f) => next.add(f));
      return next;
    });
  };

  const toggleExpand = (file: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(file)) next.delete(file);
      else next.add(file);
      return next;
    });
  };

  const handleRun = async () => {
    if (!configId) {
      console.warn("[TestExecutionWorkspace] Run clicked but configId is empty");
      return;
    }
    const files = Array.from(selectedFiles);
    console.log("[TestExecutionWorkspace] Run clicked", { configId, files, browser, headed, workers, selfHealEnabled });
    justRanRef.current = true;
    try {
      await exec.run(configId, files, { browser, headed, workers, selfHeal: selfHealEnabled });
    } catch (e) {
      console.error("[TestExecutionWorkspace] Run failed", e);
    }
  };

  const handleCloneRepo = async () => {
    if (!repoUrl.trim()) {
      setCloneError("Repository URL is required");
      return;
    }
    if (!repoBranch.trim()) {
      setCloneError("Please select a branch");
      return;
    }
    setCloning(true);
    setCloneError(null);
    try {
      const result = await cloneRepository({
        url: repoUrl.trim(),
        branch: repoBranch.trim(),
        token: repoToken.trim() || undefined,
        provider: repoProvider,
      });
      // Refresh configs and auto-select the new one.
      const list = await listConfigs();
      setConfigs(list.configs || []);
      setConfigId(result.configId);
    } catch (err) {
      setCloneError(err instanceof Error ? err.message : "Failed to clone repository");
    } finally {
      setCloning(false);
    }
  };

  const handleUploadFolder = async (files: FileList) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadError(null);
    try {
      const result = await uploadFrameworkFolder({ files });
      const list = await listConfigs();
      setConfigs(list.configs || []);
      setConfigId(result.configId);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Failed to upload folder");
    } finally {
      setUploading(false);
    }
  };

  const loadBranches = async () => {
    if (!repoUrl.trim()) return;
    setLoadingBranches(true);
    setBranchError(null);
    try {
      const data = await listRepoBranches({
        url: repoUrl.trim(),
        token: repoToken.trim() || undefined,
        provider: repoProvider,
      });
      const branches: string[] = Array.isArray(data.branches) ? data.branches : [];
      setRepoBranches(branches);
      if (branches.length > 0 && !branches.includes(repoBranch)) {
        setRepoBranch(data.defaultBranch || branches[0]);
      }
      if (branches.length === 0) {
        setBranchError("No branches found. Check the URL and credentials.");
      }
    } catch (err) {
      setBranchError(err instanceof Error ? err.message : "Failed to load branches");
      setRepoBranches([]);
    } finally {
      setLoadingBranches(false);
    }
  };

  // Auto-load branches when URL + token are both present (debounced).
  useEffect(() => {
    if (source !== "repository") return;
    const url = repoUrl.trim();
    const token = repoToken.trim();
    if (!url || !/^https?:\/\/[^\s]+\/.+/.test(url)) return;
    if (!token) return; // token required for auto-fetch
    const key = `${repoProvider}|${url}|${token}`;
    if (key === lastBranchKeyRef.current) return;
    const timer = setTimeout(() => {
      lastBranchKeyRef.current = key;
      loadBranches();
    }, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, repoProvider, repoUrl, repoToken]);

  const handleBackToProject = () => {
    if (pipelineContext) {
      router.push(backUrl);
    } else {
      router.push("/agents/auto-playpilot");
    }
  };

  const openPreview = async (file: string) => {
    if (!configId) return;
    setPreview({ file, content: "", loading: true, error: null });
    try {
      const data = await agentProxy<{ success: boolean; content?: string; error?: string }>(
        "auto-playpilot",
        `api/file-content/${encodeURIComponent(configId)}`,
        { query: { path: file } },
      );
      if (!data.success) {
        throw new Error(data.error || "Failed to load file");
      }
      setPreview({ file, content: data.content ?? "", loading: false, error: null });
    } catch (err) {
      setPreview({ file, content: "", loading: false, error: err instanceof Error ? err.message : "Failed to load file" });
    }
  };

  return (
    <div className="space-y-6">
      {/* Pipeline back banner */}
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
              <span className="text-foreground font-medium">Test Execution</span>
            </div>
          )}

          <div className="flex items-center gap-3 mb-1">
            <div className={cn("w-10 h-10 rounded-xl bg-gradient-to-br flex items-center justify-center", gradient)}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">Test Execution</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Run generated Playwright tests against a live application and capture canonical HTML reports, execution logs, and a normalized failure summary.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* All Modes */}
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
              className={cn("gap-1.5 group/kb", kbProjectIds.length > 0 && "border-purple-500/50 hover:border-purple-400")}
            >
              <Brain className={cn("w-3.5 h-3.5 transition-colors", showKnowledgePanel ? "text-purple-300" : kbProjectIds.length > 0 ? "text-purple-500 group-hover/kb:text-purple-300" : "text-muted-foreground group-hover/kb:text-foreground")} />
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
              anchorRef={knowledgePanelRef}
            >
              <div className="flex items-center gap-2 pb-2 border-b border-border">
                <Brain className="w-4 h-4 text-purple-500" />
                <span className="text-sm font-medium">Knowledge Settings</span>
              </div>
              <KnowledgeBaseMultiSelect
                selectedIds={kbProjectIds}
                onChange={(ids) => {
                  const merged = [...new Set([...kbLockedIds, ...ids])];
                  setKbProjectIds(merged);
                }}
                fetchProjects={fetchKBProjects}
                lockedIds={kbLockedIds}
              />
              {kbLockedByTemplate && (
                <p className="text-[10px] text-amber-600 dark:text-amber-400 pt-1">
                  Guidewire connector locked by template.
                </p>
              )}
              <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                Select knowledge bases to augment test execution with domain-specific patterns.
              </p>
            </KnowledgePopover>
          </div>

          {/* LLM Configuration */}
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
                  onChange={(v) => setLlmPicker(v)}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Pipeline upstream banner */}
      {pipelineContext && upstreamConfigId && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 dark:bg-blue-950/30 dark:border-blue-900/50 p-3 flex items-start gap-2 text-sm">
          <Sparkles className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
          <div className="flex-1">
            <div className="font-medium text-blue-800 dark:text-blue-200">
              Inputs from Auto-PlayPilot — Framework &amp; Scripts
            </div>
            <div className="text-xs text-blue-700 dark:text-blue-300 mt-0.5">
              Project <code className="px-1 rounded bg-blue-100 dark:bg-blue-900/40">{upstreamConfigId}</code> auto-selected.
              Reuses the same app URL &amp; credentials configured upstream.
            </div>
          </div>
        </div>
      )}

      {/* Source selector — compact */}
      {!configId && (
        <div className="space-y-2">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Choose framework source</div>
          <div className="grid sm:grid-cols-2 gap-3">
            {/* In pipeline: show "Generated Frameworks" (auto-picked upstream).
                In standalone: show "Upload Folder" instead. */}
            {pipelineContext ? (
              <button
                type="button"
                onClick={() => setSource("generated")}
                className={cn(
                  "text-left p-3 rounded-lg border transition-colors flex items-start gap-3",
                  source === "generated" ? "border-primary bg-primary/5" : "border-border hover:border-primary/40",
                )}
              >
                <Sparkles className="w-5 h-5 text-primary mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Generated Frameworks</div>
                  <p className="text-xs text-muted-foreground leading-snug mt-0.5">
                    Use a project produced by Auto-PlayPilot — Framework &amp; Scripts.
                  </p>
                </div>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSource("upload")}
                className={cn(
                  "text-left p-3 rounded-lg border transition-colors flex items-start gap-3",
                  source === "upload" ? "border-primary bg-primary/5" : "border-border hover:border-primary/40",
                )}
              >
                <Upload className="w-5 h-5 text-primary mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Upload Folder</div>
                  <p className="text-xs text-muted-foreground leading-snug mt-0.5">
                    Upload an existing Playwright / Cucumber framework folder from your local system.
                  </p>
                </div>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSource("repository")}
              className={cn(
                "text-left p-3 rounded-lg border transition-colors flex items-start gap-3",
                source === "repository" ? "border-primary bg-primary/5" : "border-border hover:border-primary/40",
              )}
            >
              <GitBranch className="w-5 h-5 text-primary mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-semibold">Git Repository</div>
                <p className="text-xs text-muted-foreground leading-snug mt-0.5">
                  Clone an external Playwright / Cucumber project from GitHub, GitLab, Azure or Bitbucket.
                </p>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* Generated framework picker (pipeline only) */}
      {!configId && source === "generated" && pipelineContext && (
        <div className="space-y-2">
          <label className="text-sm font-medium">
            Saved Project
            <span className="ml-1 text-xs font-normal text-muted-foreground">
              (from previous Auto-PlayPilot step in this pipeline)
            </span>
          </label>
          <select
            value={configId}
            onChange={(e) => {
              const next = e.target.value;
              setConfigId(next);
              // After picking a project from the dropdown, always land on
              // Select & Run so the user can choose tests and kick off a run.
              // Reset any stale execution state from a prior run so we don't
              // get auto-bounced to the Latest Result tab by the terminal-
              // status effect when history is replayed.
              if (next) {
                exec.reset();
                setTab("select");
              }
            }}
            className="w-full px-3 py-2 rounded border bg-background text-sm"
          >
            <option value="">— Select a generated project —</option>
            {visibleConfigs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.projectName || c.appName || c.id} {c.framework ? `(${c.framework})` : ""}
              </option>
            ))}
          </select>
          {visibleConfigs.length === 0 && (
            <p className="text-xs text-muted-foreground">
              {upstreamConfigId
                ? "Upstream framework is still loading. If this persists, re-run the previous Auto-PlayPilot step."
                : "No upstream framework found from this pipeline. Run the previous Auto-PlayPilot step, or pick \u201cGit Repository\u201d / \u201cUpload Folder\u201d to bring your own."}
            </p>
          )}
        </div>
      )}

      {/* Upload folder form (standalone only) */}
      {!configId && source === "upload" && !pipelineContext && (
        <div className="rounded-lg border border-border bg-card p-4 space-y-3 text-sm">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-primary" />
            <span className="text-xs uppercase tracking-wide text-muted-foreground">Upload from local system</span>
          </div>
          <div className="rounded-lg border border-dashed border-border p-4 flex flex-col items-start gap-2">
            <div className="flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-sky-500" />
              <span className="font-medium">Folder</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Pick a folder; we&rsquo;ll preserve its directory layout. Supported in Chromium-based browsers.
            </p>
            <input
              ref={folderInputRef}
              type="file"
              multiple
              // @ts-expect-error — non-standard but widely supported attributes
              webkitdirectory="true"
              directory="true"
              className="hidden"
              onChange={(e) => {
                const files = e.target.files;
                if (files && files.length > 0) handleUploadFolder(files);
                if (folderInputRef.current) folderInputRef.current.value = "";
              }}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => folderInputRef.current?.click()}
              disabled={uploading}
              className="gap-1.5"
            >
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderOpen className="w-3.5 h-3.5" />}
              {uploading ? "Uploading…" : "Choose folder"}
            </Button>
          </div>
          {uploadError && (
            <div className="rounded-md border border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-900/50 p-2 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}
          <p className="text-[11px] text-muted-foreground">
            Tip: include your <code className="px-1 rounded bg-muted">package.json</code>, Playwright config,
            and test files. Node modules will be installed on first run.
          </p>
        </div>
      )}

      {/* Repository clone form — compact single-card layout */}
      {!configId && source === "repository" && (
        <div className="rounded-lg border border-border bg-card p-4 space-y-3 text-sm">
          {/* Provider chips + Load Sample inline */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs uppercase tracking-wide text-muted-foreground mr-1">Provider</span>
              {([
                ["github", "GitHub"],
                ["gitlab", "GitLab"],
                ["azuredevops", "Azure"],
                ["bitbucket", "Bitbucket"],
              ] as Array<[typeof repoProvider, string]>).map(([val, label]) => {
                const active = repoProvider === val;
                return (
                  <button
                    key={val}
                    type="button"
                    disabled={cloning}
                    onClick={() => {
                      setRepoProvider(val);
                      setRepoBranches([]);
                      setRepoBranch("");
                      lastBranchKeyRef.current = "";
                    }}
                    className={cn(
                      "h-8 px-3 rounded-md text-xs font-medium border transition-colors",
                      active
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background border-border hover:border-primary/40",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {repoProvider === "github" && (
              <button
                type="button"
                disabled={cloning}
                onClick={() => {
                  setRepoUrl("https://github.com/QE-CoE/QE4AIframework.git");
                  setRepoToken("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");
                  setRepoBranches([]);
                  setRepoBranch("");
                  setBranchError(null);
                  lastBranchKeyRef.current = "";
                }}
                className="h-8 text-xs font-medium px-2.5 rounded-md border border-dashed border-primary/40 text-primary hover:bg-primary/5 transition-colors disabled:opacity-50"
              >
                Load Sample
              </button>
            )}
          </div>

          {/* URL + Token + Branch on a single line */}
          <div className="grid md:grid-cols-[1fr_220px_200px_auto] gap-2.5">
            <div className="space-y-1 min-w-0">
              <label className="text-xs font-medium text-muted-foreground">Repository URL</label>
              <input
                type="text"
                value={repoUrl}
                onChange={(e) => {
                  setRepoUrl(e.target.value);
                  setRepoBranches([]);
                  setRepoBranch("");
                  lastBranchKeyRef.current = "";
                }}
                placeholder={
                  repoProvider === "github"
                    ? "https://github.com/org/repo.git"
                    : repoProvider === "azuredevops"
                      ? "https://dev.azure.com/org/project/_git/repo"
                      : repoProvider === "gitlab"
                        ? "https://gitlab.com/org/repo.git"
                        : "https://bitbucket.org/org/repo.git"
                }
                className="h-10 px-3 rounded-md border bg-background text-sm w-full"
                disabled={cloning}
              />
            </div>
            <div className="space-y-1 min-w-0">
              <label className="text-xs font-medium text-muted-foreground">
                {repoProvider === "github" ? "Personal Access Token" : "Access Token"}
              </label>
              <input
                type="password"
                value={repoToken}
                onChange={(e) => setRepoToken(e.target.value)}
                placeholder={"\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022"}
                className="h-10 px-3 rounded-md border bg-background text-sm w-full"
                disabled={cloning}
              />
            </div>
            <div className="space-y-1 min-w-0">
              <label className="text-xs font-medium text-muted-foreground">Branch</label>
              {repoBranches.length > 0 ? (
                <select
                  value={repoBranch}
                  onChange={(e) => setRepoBranch(e.target.value)}
                  disabled={cloning}
                  className="h-10 px-2.5 rounded-md border bg-background text-sm w-full"
                >
                  <option value="">— Select —</option>
                  {repoBranches.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={repoBranch}
                  onChange={(e) => setRepoBranch(e.target.value)}
                  placeholder={loadingBranches ? "Loading…" : "main"}
                  disabled={cloning || loadingBranches}
                  className="h-10 px-3 rounded-md border bg-background text-sm w-full"
                />
              )}
            </div>
            <div className="space-y-1 flex flex-col">
              <label className="text-xs font-medium text-muted-foreground invisible">.</label>
              <Button
                variant="outline"
                size="sm"
                onClick={loadBranches}
                disabled={cloning || loadingBranches || !repoUrl.trim()}
                className="h-10 gap-1.5"
              >
                {loadingBranches ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                {loadingBranches ? "Loading…" : "Branches"}
              </Button>
            </div>
          </div>

          {/* Full-width Clone & Analyse button */}
          <Button
            onClick={handleCloneRepo}
            disabled={cloning || loadingBranches || !repoUrl.trim() || !repoBranch.trim()}
            size="lg"
            className="w-full h-11 gap-2 bg-amber-500 hover:bg-amber-600 text-white shadow-md"
          >
            {cloning ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitBranch className="w-4 h-4" />}
            {cloning ? "Cloning…" : "Clone & Analyse Repository"}
          </Button>

          {(branchError || cloneError) && (
            <div className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-md px-3 py-2">
              {cloneError || branchError}
            </div>
          )}
        </div>
      )}

      {/* Active selection summary (when configId set) */}
      {configId && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 text-sm">
          <div className="flex items-center gap-2 min-w-0">
            <FolderOpen className="w-4 h-4 text-muted-foreground shrink-0" />
            <span className="truncate">
              <span className="text-muted-foreground">Project: </span>
              <span className="font-medium">{configs.find((c) => c.id === configId)?.projectName || configId}</span>
            </span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setUserOverrodeSource(true);
              setConfigId("");
              setSource(null);
              setSelectedFiles(new Set());
              setRepoUrl("");
              setRepoBranch("");
              setRepoBranches([]);
              setBranchError(null);
              setCloneError(null);
              exec.reset();
            }}
          >
            Change
          </Button>
        </div>
      )}

      {/* Tabs */}
      {configId && (
        <div className="flex gap-2 border-b">
          {([
            ["select", "Select & Run"],
            ["result", "Latest Result"],
          ] as Array<[TabKey, string]>).map(([key, label]) => (            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cn(
                "px-3 py-2 text-sm border-b-2 -mb-px transition-colors",
                tab === key
                  ? "border-amber-500 text-foreground font-medium"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Tab: Select & Run */}
      {configId && tab === "select" && exec.status !== "running" && (
        <div className="space-y-4">
          {/* Toolbar: stats + filters + bulk action (all controls h-9 for uniform sizing) */}
          <div className="rounded-xl border border-border bg-card p-3 flex flex-wrap items-center gap-2">
            <div className="h-9 flex items-center gap-3 text-xs px-3 rounded-lg border border-border bg-background">
              <div>
                <span className="text-muted-foreground">Files</span>{" "}
                <span className="font-semibold">{filteredTests.length}</span>
                <span className="text-muted-foreground">/{exec.tests.length}</span>
              </div>
              <div className="h-4 w-px bg-border" />
              <div>
                <span className="text-muted-foreground">Selected</span>{" "}
                <span className="font-semibold text-primary">{selectedFiles.size}</span>
              </div>
            </div>

            <div className="flex-1 min-w-[200px] relative">
              <FileText className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <input
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                placeholder="Filter by file or title…"
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-border bg-background text-sm"
              />
            </div>

            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-border bg-background text-sm"
            >
              <option value="all">All tags</option>
              {allTags.map((t) => (
                <option key={t} value={t}>@{t}</option>
              ))}
            </select>

            <button
              type="button"
              onClick={toggleAllVisible}
              className="h-9 px-3 rounded-lg border border-border bg-background hover:bg-muted text-sm font-medium inline-flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              {filteredTests.length > 0 && filteredTests.every((t) => selectedFiles.has(t.file)) ? "Deselect Visible" : "Select All Visible"}
            </button>
          </div>

          {/* Test list grouped by suite */}
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            {groupedBySuite.length === 0 && (
              <div className="px-4 py-10 text-sm text-muted-foreground text-center">
                {exec.tests.length === 0
                  ? "No runnable tests found in the project."
                  : "No tests match your filter."}
              </div>
            )}
            {groupedBySuite.map(([suite, suiteTests]) => {
              const suiteSelected = suiteTests.filter((t) => selectedFiles.has(t.file)).length;
              const suiteAll = suiteSelected === suiteTests.length && suiteTests.length > 0;
              return (
                <div key={suite} className="border-b border-border last:border-b-0">
                  <div className="flex items-center gap-2 px-3 py-2 bg-muted/40">
                    <input
                      type="checkbox"
                      checked={suiteAll}
                      ref={(el) => {
                        if (el) el.indeterminate = suiteSelected > 0 && !suiteAll;
                      }}
                      onChange={() => {
                        setSelectedFiles((prev) => {
                          const next = new Set(prev);
                          if (suiteAll) suiteTests.forEach((t) => next.delete(t.file));
                          else suiteTests.forEach((t) => next.add(t.file));
                          return next;
                        });
                      }}
                      className="rounded"
                    />
                    <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{suite}</span>
                    <span className="text-[10px] text-muted-foreground/70">
                      {suiteSelected}/{suiteTests.length} selected
                    </span>
                  </div>
                  <div className="divide-y divide-border">
                    {suiteTests.map((t) => {
                      const isExpanded = expanded.has(t.file);
                      const isSelected = selectedFiles.has(t.file);
                      return (
                        <div key={t.file} className={cn("transition-colors", isSelected ? "bg-primary/5" : "hover:bg-muted/30")}>
                          <div className="flex items-center gap-2 px-3 py-2">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleFile(t.file)}
                              className="rounded shrink-0"
                            />
                            <button
                              type="button"
                              onClick={() => toggleExpand(t.file)}
                              className="text-muted-foreground hover:text-foreground shrink-0"
                              title={isExpanded ? "Collapse titles" : "Show titles"}
                            >
                              {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                            </button>
                            <FileExtIcon filename={t.file} />
                            <code className="text-sm flex-1 truncate font-mono" title={t.file}>{t.file}</code>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground uppercase font-medium">
                              {t.type}
                            </span>
                            <span className="text-[11px] text-muted-foreground tabular-nums">
                              {t.titles.length} test{t.titles.length === 1 ? "" : "s"}
                            </span>
                            {t.tags.length > 0 && (
                              <div className="flex gap-1">
                                {t.tags.slice(0, 2).map((tg) => (
                                  <span key={tg} className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300 border border-amber-200/50 dark:border-amber-800/50">
                                    @{tg}
                                  </span>
                                ))}
                                {t.tags.length > 2 && (
                                  <span className="text-[10px] text-muted-foreground">+{t.tags.length - 2}</span>
                                )}
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => openPreview(t.file)}
                              title="Preview file contents"
                              className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shrink-0"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {isExpanded && (
                            <ul className="pb-2 pl-12 pr-3 space-y-0.5 text-xs text-muted-foreground">
                              {t.titles.map((title, i) => (
                                <li key={i} className="flex items-start gap-1.5">
                                  <span className="text-muted-foreground/40 mt-0.5">◦</span>
                                  <span className="flex-1">{title}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Run options */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Play className="w-4 h-4 text-amber-500" />
              <h3 className="text-sm font-semibold">Run Options</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Browser */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Browser</label>
                <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-background p-1">
                  {(["chromium", "firefox", "webkit"] as const).map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setBrowser(b)}
                      className={cn(
                        "px-2 py-1.5 rounded-md text-xs font-medium capitalize transition-colors",
                        browser === b
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:bg-muted",
                      )}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              </div>

              {/* Workers */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Workers</label>
                <div className="flex items-center rounded-lg border border-border bg-background h-[34px] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setWorkers((w) => Math.max(1, w - 1))}
                    disabled={workers <= 1}
                    className="h-full w-9 text-sm font-medium text-muted-foreground hover:bg-muted disabled:opacity-40"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={workers}
                    onChange={(e) => setWorkers(Math.min(8, Math.max(1, parseInt(e.target.value || "1", 10))))}
                    className="flex-1 h-full text-center text-sm bg-transparent border-0 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  <button
                    type="button"
                    onClick={() => setWorkers((w) => Math.min(8, w + 1))}
                    disabled={workers >= 8}
                    className="h-full w-9 text-sm font-medium text-muted-foreground hover:bg-muted disabled:opacity-40"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Headed */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Browser Mode</label>
                <button
                  type="button"
                  onClick={() => setHeaded((h) => !h)}
                  className={cn(
                    "w-full h-[34px] flex items-center justify-between gap-2 px-3 rounded-lg border text-xs font-medium transition-colors",
                    headed
                      ? "border-primary/40 bg-primary/5 text-primary"
                      : "border-border bg-background text-muted-foreground hover:bg-muted",
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    {headed ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    {headed ? "Headed" : "Headless"}
                  </span>
                  <span
                    className={cn(
                      "relative inline-flex h-4 w-7 items-center rounded-full transition-colors",
                      headed ? "bg-primary" : "bg-muted-foreground/30",
                    )}
                  >
                    <span
                      className={cn(
                        "inline-block h-3 w-3 transform rounded-full bg-white transition-transform",
                        headed ? "translate-x-3.5" : "translate-x-0.5",
                      )}
                    />
                  </span>
                </button>
              </div>
            </div>

            {/* AI Self-Heal toggle */}
            <button
              type="button"
              onClick={() => setSelfHealEnabled((s) => !s)}
              className={cn(
                "w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border text-left transition-colors",
                selfHealEnabled
                  ? "border-primary/40 bg-primary/5"
                  : "border-border bg-background hover:bg-muted",
              )}
            >
              <span className="flex items-start gap-2.5">
                <Sparkles className={cn("w-4 h-4 mt-0.5", selfHealEnabled ? "text-primary" : "text-muted-foreground")} />
                <span className="space-y-0.5">
                  <span className={cn("block text-sm font-medium", selfHealEnabled ? "text-primary" : "text-foreground")}>
                    AI Self-Heal on Failure
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    On locator-class failures, re-extract live DOM locators, patch the failing spec via LLM, and retry only the healed files.
                  </span>
                </span>
              </span>
              <span
                className={cn(
                  "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors",
                  selfHealEnabled ? "bg-primary" : "bg-muted-foreground/30",
                )}
              >
                <span
                  className={cn(
                    "inline-block h-3 w-3 transform rounded-full bg-white transition-transform",
                    selfHealEnabled ? "translate-x-3.5" : "translate-x-0.5",
                  )}
                />
              </span>
            </button>
          </div>

          {/* Action — large prominent Run button spanning the full row */}
          <div className="space-y-2">
            <Button
              onClick={handleRun}
              disabled={!configId || (exec.status as string) === "running"}
              size="lg"
              className="w-full h-12 text-base gap-2 bg-amber-500 hover:bg-amber-600 text-white shadow-md"
            >
              <Play className="w-5 h-5" />
              Run {selectedFiles.size > 0
                ? `${selectedFiles.size} Selected File${selectedFiles.size === 1 ? "" : "s"}`
                : `All ${filteredTests.length} Test File${filteredTests.length === 1 ? "" : "s"}`}
            </Button>
            {selectedFiles.size === 0 && filteredTests.length > 0 && (
              <p className="text-xs text-muted-foreground text-center">
                No selection — Playwright will run every test in the project.
              </p>
            )}
          </div>

          {exec.error && (
            <div className="rounded border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 mt-0.5" />
              <span>{exec.error}</span>
            </div>
          )}
        </div>
      )}

      {/* Running state */}
      {exec.status === "running" && (
        <div className="rounded-lg border bg-card p-6 space-y-4">
          <div className="flex items-center gap-3">
            <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
            <h3 className="text-base font-semibold">Running tests…</h3>
            <span className="ml-auto text-sm text-muted-foreground">
              {exec.progress.done}/{exec.progress.total || "?"}
            </span>
          </div>
          {exec.progress.currentTest && (
            <p className="text-xs text-muted-foreground truncate">▶ {exec.progress.currentTest}</p>
          )}
          <div className="flex items-center gap-3 text-sm">
            <span className="text-emerald-600 flex items-center gap-1">
              <CheckCircle2 className="w-4 h-4" /> {exec.progress.passed}
            </span>
            <span className="text-rose-600 flex items-center gap-1">
              <XCircle className="w-4 h-4" /> {exec.progress.failed}
            </span>
            <span className="text-muted-foreground flex items-center gap-1">
              <MinusCircle className="w-4 h-4" /> {exec.progress.skipped}
            </span>
            <Button variant="outline" size="sm" className="ml-auto gap-2" onClick={exec.cancel}>
              <StopCircle className="w-4 h-4" /> Cancel
            </Button>
          </div>
        </div>
      )}

      {/* Tab: Result */}
      {configId && tab === "result" && exec.summary && exec.executionId && (
        <ResultView
          configId={configId}
          executionId={exec.executionId}
          summary={exec.summary}
          onReset={() => {
            exec.reset();
            setSelectedFiles(new Set());
            setTab("select");
          }}
        />
      )}
      {configId && tab === "result" && !exec.summary && exec.status !== "running" && (
        <div className="text-sm text-muted-foreground">No completed run yet. Run tests from the Select & Run tab.</div>
      )}

      {/* Pipeline Complete CTA - only when result available and in pipeline */}
      {pipelineContext && tab === "result" && exec.summary && exec.executionId && (() => {
        const nextId = getNextAgentInPipeline(
          pipelineContext.pipelineAgentIds,
          "auto-playpilot:execution",
        );
        if (nextId) {
          const nextName = getAgentDisplayName(nextId).replace(/\n/g, " ");
          return (
            <div className="rounded-xl border border-primary/20 bg-primary/5 p-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-medium text-primary">Ready for {nextName}?</h3>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    Validate this execution and continue to {nextName}.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (exec.summary && exec.executionId && configId) {
                        const reportUrl = getExecutionArtifactUrl(configId, exec.executionId, "report");
                        const logUrl = getExecutionArtifactUrl(configId, exec.executionId, "log");
                        const summaryUrl = getExecutionArtifactUrl(configId, exec.executionId, "summary");
                        const outputData = {
                          configId,
                          executionId: exec.executionId,
                          framework: exec.summary.framework,
                          browser: exec.summary.browser,
                          status: exec.summary.status,
                          totals: exec.summary.totals,
                          startedAt: exec.summary.startedAt,
                          finishedAt: exec.summary.finishedAt,
                          durationMs: exec.summary.durationMs,
                          reportUrl,
                          logUrl,
                          summaryUrl,
                          tests: exec.summary.tests,
                        };
                        try {
                          const existing = getOwnOutput("auto-playpilot:execution");
                          if (existing) {
                            updateOutput("auto-playpilot:execution", outputData);
                          } else {
                            saveOutput("auto-playpilot:execution", outputData, true);
                          }
                        } catch { /* ignore */ }
                      }
                      validateOutput("auto-playpilot:execution");
                      router.push(backUrl);
                    }}
                    className="gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Save &amp; Return
                  </Button>
                  <Button
                    onClick={() => {
                      // Ensure the execution output is persisted and validated.
                      // Use updateOutput if already saved (by the auto-save effect)
                      // to avoid creating duplicate run entries.
                      if (exec.summary && exec.executionId && configId) {
                        const reportUrl = getExecutionArtifactUrl(configId, exec.executionId, "report");
                        const logUrl = getExecutionArtifactUrl(configId, exec.executionId, "log");
                        const summaryUrl = getExecutionArtifactUrl(configId, exec.executionId, "summary");
                        const outputData = {
                          configId,
                          executionId: exec.executionId,
                          framework: exec.summary.framework,
                          browser: exec.summary.browser,
                          status: exec.summary.status,
                          totals: exec.summary.totals,
                          startedAt: exec.summary.startedAt,
                          finishedAt: exec.summary.finishedAt,
                          durationMs: exec.summary.durationMs,
                          reportUrl,
                          logUrl,
                          summaryUrl,
                          tests: exec.summary.tests,
                        };
                        try {
                          const existing = getOwnOutput("auto-playpilot:execution");
                          if (existing) {
                            // Already saved by auto-save effect — just update in place
                            updateOutput("auto-playpilot:execution", outputData);
                          } else {
                            // No prior save — create fresh
                            saveOutput("auto-playpilot:execution", outputData, true);
                          }
                        } catch { /* ignore */ }
                      }
                      validateOutput("auto-playpilot:execution");
                      sessionStorage.setItem("pipelineContext", JSON.stringify({
                        projectId: pipelineContext.projectId,
                        projectName: pipelineContext.projectName,
                        pipelineId: pipelineContext.pipelineId,
                        pipelineName: pipelineContext.pipelineName,
                        humanInLoop: pipelineContext.humanInLoop,
                        pipelineRunId: pipelineContext.pipelineRunId,
                        pipelineAgentIds: pipelineContext.pipelineAgentIds,
                      }));
                      router.push(resolveAgentRoute(nextId));
                    }}
                    className="gap-2"
                  >
                    <ArrowRight className="w-4 h-4" />
                    Validate &amp; Continue to {nextName}
                  </Button>
                </div>
              </div>
            </div>
          );
        }
        return (
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-medium text-primary">Pipeline Complete!</h3>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Mark this execution as validated and return to your project.
                </p>
              </div>
              <Button
                onClick={() => {
                  // Ensure output exists before validating — use updateOutput
                  // if auto-save already created the record to avoid duplicates.
                  if (exec.summary && exec.executionId && configId) {
                    const reportUrl = getExecutionArtifactUrl(configId, exec.executionId, "report");
                    const logUrl = getExecutionArtifactUrl(configId, exec.executionId, "log");
                    const summaryUrl = getExecutionArtifactUrl(configId, exec.executionId, "summary");
                    const outputData = {
                      configId,
                      executionId: exec.executionId,
                      framework: exec.summary.framework,
                      browser: exec.summary.browser,
                      status: exec.summary.status,
                      totals: exec.summary.totals,
                      startedAt: exec.summary.startedAt,
                      finishedAt: exec.summary.finishedAt,
                      durationMs: exec.summary.durationMs,
                      reportUrl,
                      logUrl,
                      summaryUrl,
                      tests: exec.summary.tests,
                    };
                    try {
                      const existing = getOwnOutput("auto-playpilot:execution");
                      if (existing) {
                        updateOutput("auto-playpilot:execution", outputData);
                      } else {
                        saveOutput("auto-playpilot:execution", outputData, true);
                      }
                    } catch { /* ignore */ }
                  }
                  validateOutput("auto-playpilot:execution");
                  completePipeline();
                  try {
                    sessionStorage.removeItem("pipelineContext");
                  } catch { /* ignore */ }
                  router.push(backUrl);
                }}
                className="gap-2 shrink-0"
              >
                <CheckCircle2 className="w-4 h-4" />
                Mark Complete
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        );
      })()}

      {/* File preview modal — IDE-style syntax-highlighted viewer */}
      {preview && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreview(null)}
        >
          <div
            className="bg-[#1e1e1e] border border-border rounded-xl shadow-2xl max-w-5xl w-full max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Editor tab bar */}
            <div className="flex items-center justify-between gap-3 px-2 py-1.5 border-b border-white/10 bg-[#252526]">
              <div className="flex items-center min-w-0">
                <div className="flex items-center gap-2 px-3 py-1.5 bg-[#1e1e1e] rounded-t-md border-t border-x border-white/10 -mb-px min-w-0">
                  <FileExtIcon filename={preview.file} />
                  <code className="text-xs font-mono text-white/90 truncate" title={preview.file}>
                    {preview.file.split("/").pop()}
                  </code>
                </div>
                <span className="text-[10px] text-white/40 ml-3 truncate font-mono">{preview.file}</span>
              </div>
              <div className="flex items-center gap-1">
                {!preview.loading && !preview.error && preview.content && (
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(preview.content)}
                    className="p-1.5 rounded hover:bg-white/10 text-white/70 hover:text-white transition-colors"
                    title="Copy contents"
                  >
                    <FileText className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="p-1.5 rounded hover:bg-white/10 text-white/70 hover:text-white transition-colors"
                  title="Close"
                >
                  <XCircle className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Editor body */}
            <div className="flex-1 overflow-auto bg-[#1e1e1e]">
              {preview.loading ? (
                <div className="flex items-center justify-center h-full py-16 text-sm text-white/60">
                  <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  Loading file…
                </div>
              ) : preview.error ? (
                <div className="p-6 text-sm text-red-400">{preview.error}</div>
              ) : (
                <Highlight
                  theme={themes.vsDark}
                  code={preview.content}
                  language={getPrismLanguage(preview.file)}
                >
                  {({ className, style, tokens, getLineProps, getTokenProps }) => (
                    <pre
                      className={cn(className, "text-xs font-mono leading-5 m-0 p-0")}
                      style={{ ...style, background: "transparent" }}
                    >
                      {tokens.map((line, i) => {
                        const lineProps = getLineProps({ line });
                        return (
                          <div
                            key={i}
                            {...lineProps}
                            className={cn(lineProps.className, "flex hover:bg-white/[0.03]")}
                          >
                            <span className="select-none text-right pr-4 pl-3 text-white/30 tabular-nums w-12 shrink-0 border-r border-white/5">
                              {i + 1}
                            </span>
                            <span className="pl-4 pr-3 flex-1 whitespace-pre">
                              {line.map((token, key) => (
                                <span key={key} {...getTokenProps({ token })} />
                              ))}
                            </span>
                          </div>
                        );
                      })}
                    </pre>
                  )}
                </Highlight>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Result view (hero + per-test grid + artifact links) ─────────────────────

function ResultView({
  configId,
  executionId,
  summary,
  onReset,
}: {
  configId: string;
  executionId: string;
  summary: ExecutionSummary;
  onReset: () => void;
}) {
  const reportUrl = getExecutionArtifactUrl(configId, executionId, "report");
  const logUrl = getExecutionArtifactUrl(configId, executionId, "log");
  const summaryUrl = getExecutionArtifactUrl(configId, executionId, "summary");

  return (
    <div className="space-y-6">
      {/* Hero */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Total" value={summary.totals.total} tone="muted" />
        <StatCard label="Passed" value={summary.totals.passed} tone="emerald" Icon={CheckCircle2} />
        <StatCard label="Failed" value={summary.totals.failed} tone="rose" Icon={XCircle} />
        <StatCard label="Skipped" value={summary.totals.skipped} tone="amber" Icon={MinusCircle} />
      </div>

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>{summary.framework} · {summary.browser}{summary.headed ? " · headed" : ""}</span>
        <span>·</span>
        <span>{Math.round(summary.durationMs / 100) / 10}s</span>
        <span>·</span>
        <span className="uppercase">{summary.status}</span>
        <div className="ml-auto flex gap-2">
          <a href={reportUrl} target="_blank" rel="noreferrer">
            <Button size="sm" variant="outline" className="gap-2"><FileText className="w-4 h-4" /> Report</Button>
          </a>
          <a href={logUrl} target="_blank" rel="noreferrer">
            <Button size="sm" variant="outline" className="gap-2"><FileText className="w-4 h-4" /> Log</Button>
          </a>
          <a href={summaryUrl} target="_blank" rel="noreferrer" download>
            <Button size="sm" variant="outline" className="gap-2"><Download className="w-4 h-4" /> summary.json</Button>
          </a>
          <Button size="sm" variant="ghost" className="gap-2" onClick={onReset}><RotateCcw className="w-4 h-4" /> New Run</Button>
        </div>
      </div>

      {/* Custom rich report view (parsed from summary.tests) */}
      <RichReportView tests={summary.tests} reportUrl={reportUrl} totalDurationMs={summary.durationMs} />
    </div>
  );
}

// ─── Rich report viewer (replaces the embedded HTML report iframe) ───────────
// Renders summary.tests as a searchable, file-grouped, duration-sorted list.
// Each row shows status, title, a relative duration bar, and (for failures)
// an expandable error + stack panel. A small link still opens the raw HTML
// report for users who want the native Playwright/Cucumber UI.

function RichReportView({
  tests,
  reportUrl,
  totalDurationMs,
}: {
  tests: ExecutionSummary["tests"];
  reportUrl: string;
  totalDurationMs: number;
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "passed" | "failed" | "skipped">("all");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [openFiles, setOpenFiles] = useState<Set<string>>(new Set());

  // Filter + group by file. Within each file, slowest first to surface
  // performance hotspots at a glance.
  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, ExecutionSummary["tests"]>();
    for (const t of tests) {
      if (statusFilter !== "all" && t.status !== statusFilter) continue;
      if (q && !t.title.toLowerCase().includes(q) && !(t.file || "").toLowerCase().includes(q)) continue;
      const key = t.file || "(unknown file)";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(t);
    }
    for (const arr of map.values()) arr.sort((a, b) => b.durationMs - a.durationMs);
    // Files sorted by total duration desc
    return Array.from(map.entries()).sort((a, b) => {
      const da = a[1].reduce((s, t) => s + t.durationMs, 0);
      const db = b[1].reduce((s, t) => s + t.durationMs, 0);
      return db - da;
    });
  }, [tests, query, statusFilter]);

  // Auto-open files containing failures on first render.
  useEffect(() => {
    const next = new Set<string>();
    for (const [file, arr] of grouped) {
      if (arr.some((t) => t.status === "failed")) next.add(file);
    }
    // Only seed once — don't fight the user.
    setOpenFiles((prev) => (prev.size === 0 ? next : prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const maxDuration = useMemo(
    () => Math.max(1, ...tests.map((t) => t.durationMs)),
    [tests],
  );

  const toggleExpanded = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const toggleFile = (file: string) => {
    setOpenFiles((prev) => {
      const next = new Set(prev);
      if (next.has(file)) next.delete(file);
      else next.add(file);
      return next;
    });
  };

  const fmtDuration = (ms: number) => {
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60_000) return `${(ms / 1000).toFixed(2)}s`;
    return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
  };

  return (
    <div className="rounded-lg border bg-card overflow-hidden">
      <div className="px-3 py-2 border-b bg-muted/40 flex items-center gap-2 flex-wrap">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Test Results</span>
        <span className="text-xs text-muted-foreground">· {fmtDuration(totalDurationMs)}</span>
        <input
          type="text"
          placeholder="Search title or file…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="ml-auto h-7 px-2 text-xs rounded border bg-background w-48"
        />
        <div className="flex items-center gap-1 text-xs">
          {(["all", "passed", "failed", "skipped"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={cn(
                "px-2 py-1 rounded border",
                statusFilter === s
                  ? "bg-foreground text-background border-foreground"
                  : "bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              {s}
            </button>
          ))}
        </div>
        <a href={reportUrl} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:text-foreground underline ml-1">
          Open raw HTML report ↗
        </a>
      </div>

      {grouped.length === 0 ? (
        <div className="px-4 py-8 text-center text-sm text-muted-foreground">No tests match the current filter.</div>
      ) : (
        <ul className="divide-y">
          {grouped.map(([file, arr]) => {
            const open = openFiles.has(file);
            const groupTotal = arr.reduce((s, t) => s + t.durationMs, 0);
            const pCount = arr.filter((t) => t.status === "passed").length;
            const fCount = arr.filter((t) => t.status === "failed").length;
            const sCount = arr.filter((t) => t.status === "skipped").length;
            return (
              <li key={file}>
                <button
                  type="button"
                  onClick={() => toggleFile(file)}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-muted/40"
                >
                  {open ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                  <FileExtIcon filename={file} />
                  <span className="text-sm font-mono truncate flex-1">{file}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{fmtDuration(groupTotal)}</span>
                  {fCount > 0 && <span className="text-xs px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">{fCount} failed</span>}
                  {pCount > 0 && <span className="text-xs px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">{pCount} passed</span>}
                  {sCount > 0 && <span className="text-xs px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">{sCount} skipped</span>}
                </button>
                {open && (
                  <ul className="pl-9 pr-3 pb-2">
                    {arr.map((t, i) => {
                      const key = `${file}::${i}::${t.title}`;
                      const isOpen = expanded.has(key);
                      const hasDetail = !!(t.error || t.stack);
                      const widthPct = Math.max(2, Math.round((t.durationMs / maxDuration) * 100));
                      const barTone =
                        t.status === "failed"
                          ? "bg-rose-500"
                          : t.status === "skipped"
                            ? "bg-amber-400"
                            : "bg-emerald-500";
                      return (
                        <li key={key} className="py-1">
                          <button
                            type="button"
                            onClick={() => hasDetail && toggleExpanded(key)}
                            className={cn(
                              "w-full flex items-center gap-2 text-left rounded px-2 py-1.5",
                              hasDetail ? "hover:bg-muted/50 cursor-pointer" : "cursor-default",
                            )}
                          >
                            {t.status === "passed" && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                            {t.status === "failed" && <XCircle className="w-4 h-4 text-rose-600 shrink-0" />}
                            {t.status === "skipped" && <MinusCircle className="w-4 h-4 text-amber-600 shrink-0" />}
                            <span className={cn("text-sm flex-1 truncate", t.status === "failed" && "text-rose-700 dark:text-rose-300 font-medium")}>
                              {t.title}
                            </span>
                            <div className="hidden sm:flex items-center gap-2 shrink-0">
                              <div className="w-24 h-1.5 rounded bg-muted overflow-hidden">
                                <div className={cn("h-full", barTone)} style={{ width: `${widthPct}%` }} />
                              </div>
                              <span className="text-xs text-muted-foreground tabular-nums w-14 text-right">{fmtDuration(t.durationMs)}</span>
                            </div>
                            {hasDetail && (isOpen ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />)}
                          </button>
                          {isOpen && hasDetail && (
                            <div className="mt-1 ml-6 mr-2 space-y-1.5 text-xs">
                              {t.error && (
                                <pre className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded p-2 whitespace-pre-wrap break-words text-rose-800 dark:text-rose-200">
                                  {t.error}
                                </pre>
                              )}
                              {t.stack && (
                                <details>
                                  <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Stack trace</summary>
                                  <pre className="mt-1 bg-muted/40 rounded p-2 whitespace-pre-wrap break-words text-muted-foreground">{t.stack}</pre>
                                </details>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// ─── helpers ─────────────────────────────────────────────────────────────────

function StatCard({
  label,
  value,
  tone,
  Icon,
}: {
  label: string;
  value: number;
  tone: "muted" | "emerald" | "rose" | "amber";
  Icon?: typeof CheckCircle2;
}) {
  const toneClasses: Record<string, string> = {
    muted: "bg-muted/40 text-foreground",
    emerald: "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400",
    rose: "bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400",
    amber: "bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400",
  };
  return (
    <div className={cn("rounded-lg p-3 flex flex-col gap-1", toneClasses[tone])}>
      <div className="flex items-center gap-1 text-xs uppercase tracking-wide opacity-80">
        {Icon && <Icon className="w-3.5 h-3.5" />}
        {label}
      </div>
      <div className="text-2xl font-semibold">{value}</div>
    </div>
  );
}

// History icon imported but used only in re-exports if needed.
export { History };
