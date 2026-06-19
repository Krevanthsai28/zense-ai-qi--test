"use client";

import { useState, useCallback, useRef, useId, useEffect } from "react";
import {
  ScanText,
  Upload,
  FileText,
  GitCompare,
  Shield,
  Table2,
  Regex,
  MapPin,
  ChevronRight,
  Sparkles,
  Eye,
  ListChecks,
  FlaskConical,
  Receipt,
  BarChart3,
  Stethoscope,
  CheckCircle2,
  Loader2,
  X,
  AlertCircle,
  Play,
  ChevronDown,
  Plus,
  Brain,
  Settings2,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LLMProviderModelPicker, getDefaultLLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import type { LLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { KnowledgeBaseMultiSelect, KnowledgePopover, useTemplateKBLock } from "@/components/knowledge";
import { useSector } from "@/modules/sector";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import { fetchKBProjects } from "../../secure-xi/services/secure-xi.service";
import { cn } from "@/lib/utils";
import { fetchWithRefresh } from "@/lib/agentClient";
import { getAgentIcon } from "../../agent-icons";
import { CompareProgressDisplay } from "./CompareProgressDisplay";
import { FinalReport } from "./FinalReport";
import { PDFCanvasViewer } from "./PDFCanvasViewer";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001/api";

// ─── Sample catalogue ─────────────────────────────────────────────────────────

interface SamplePair {
  id: string;
  label: string;
  description: string;
  tags: string[];
  icon: React.ElementType;
  gradient: string;
  bg: string;
  iconColor: string;
  baseline: string;   // path under /samples/pdf-validator/
  candidate: string;
}

const SAMPLES: SamplePair[] = [
  {
    id: "invoice",
    label: "Monthly Invoice",
    description:
      "Supplier invoice with line items, prices and totals. Candidate adds a new service line and updated pricing.",
    tags: ["Prices", "Dates", "Invoice #", "New line item"],
    icon: Receipt,
    gradient: "from-fuchsia-500 to-rose-600",
    bg: "bg-fuchsia-50 dark:bg-fuchsia-950/40 ring-fuchsia-200/50 dark:ring-fuchsia-700/40",
    iconColor: "text-fuchsia-600 dark:text-fuchsia-400",
    baseline:  "invoice_baseline.pdf",
    candidate: "invoice_candidate.pdf",
  },
  {
    id: "test_report",
    label: "Test Execution Report",
    description:
      "Automated test run summary with suite breakdown and defect table. Candidate adds a new test suite and has regressions.",
    tags: ["Run ID", "Dates", "Pass counts", "New suite", "New defects"],
    icon: BarChart3,
    gradient: "from-violet-500 to-indigo-600",
    bg: "bg-violet-50 dark:bg-violet-950/40 ring-violet-200/50 dark:ring-violet-700/40",
    iconColor: "text-violet-600 dark:text-violet-400",
    baseline:  "test_report_baseline.pdf",
    candidate: "test_report_candidate.pdf",
  },
  {
    id: "financial",
    label: "Financial Statement",
    description:
      "Quarterly P&L with revenue and expense tables. Candidate reflects a new quarter with changed figures and an extra cost line.",
    tags: ["Period dates", "All amounts", "New revenue line", "New expense line"],
    icon: FlaskConical,
    gradient: "from-emerald-500 to-teal-600",
    bg: "bg-emerald-50 dark:bg-emerald-950/40 ring-emerald-200/50 dark:ring-emerald-700/40",
    iconColor: "text-emerald-600 dark:text-emerald-400",
    baseline:  "financial_baseline.pdf",
    candidate: "financial_candidate.pdf",
  },
  {
    id: "clinical",
    label: "Clinical Summary",
    description:
      "Healthcare visit report with vitals, medications and lab results. Candidate adds a new medication, new lab test and updated measurements.",
    tags: ["Visit date", "All measurements", "New medication", "New lab test"],
    icon: Stethoscope,
    gradient: "from-rose-500 to-pink-600",
    bg: "bg-rose-50 dark:bg-rose-950/40 ring-rose-200/50 dark:ring-rose-700/40",
    iconColor: "text-rose-600 dark:text-rose-400",
    baseline:  "clinical_baseline.pdf",
    candidate: "clinical_candidate.pdf",
  },
];

// ─── Feature tiles ────────────────────────────────────────────────────────────

const FEATURES = [
  {
    icon: GitCompare,
    color: "text-fuchsia-600 dark:text-fuchsia-400",
    bg: "bg-fuchsia-50 dark:bg-fuchsia-950/40 ring-fuchsia-200/50 dark:ring-fuchsia-700/40",
    title: "Side-by-Side Diff",
    description:
      "Render both PDFs page-by-page and overlay visual highlights on changed regions.",
  },
  {
    icon: Regex,
    color: "text-rose-600 dark:text-rose-400",
    bg: "bg-rose-50 dark:bg-rose-950/40 ring-rose-200/50 dark:ring-rose-700/40",
    title: "Smart Exclusion Rules",
    description:
      "Exclude dates, prices, IDs and custom patterns. Draw regions or click any text field to auto-generate a rule.",
  },
  {
    icon: Table2,
    color: "text-violet-600 dark:text-violet-400",
    bg: "bg-violet-50 dark:bg-violet-950/40 ring-violet-200/50 dark:ring-violet-700/40",
    title: "Table Structure Validation",
    description:
      "Verify column headers, column count and data types remain consistent — without comparing exact cell values.",
  },
  {
    icon: ScanText,
    color: "text-blue-600 dark:text-blue-400",
    bg: "bg-blue-50 dark:bg-blue-950/40 ring-blue-200/50 dark:ring-blue-700/40",
    title: "LLM-Powered OCR",
    description:
      "Scanned pages without a text layer are sent to your configured vision LLM for accurate extraction.",
  },
  {
    icon: MapPin,
    color: "text-amber-600 dark:text-amber-400",
    bg: "bg-amber-50 dark:bg-amber-950/40 ring-amber-200/50 dark:ring-amber-700/40",
    title: "Region & Field Exclusions",
    description:
      "Mark coordinates or named fields to mask them. Saved per document type so future runs apply the same rules automatically.",
  },
  {
    icon: Sparkles,
    color: "text-emerald-600 dark:text-emerald-400",
    bg: "bg-emerald-50 dark:bg-emerald-950/40 ring-emerald-200/50 dark:ring-emerald-700/40",
    title: "AI Semantic Summary",
    description:
      "LLM narrates meaningful differences in plain language — structure, content and intent changes explained clearly.",
  },
];

const MATCH_LEVELS = [
  { id: "strict",  label: "Strict",  color: "from-rose-500 to-red-600",      desc: "Exact text match after exclusions — for contracts, legal docs" },
  { id: "layout",  label: "Layout",  color: "from-amber-500 to-orange-600",   desc: "Section structure and headings must match — values can differ" },
  { id: "content", label: "Content", color: "from-violet-500 to-purple-600",  desc: "Semantic meaning validated via LLM — ideal for narrative reports" },
  { id: "dynamic", label: "Dynamic", color: "from-fuchsia-500 to-rose-600",   desc: "Full AI analysis with all exclusion tiers applied — data-driven docs" },
];

// ─── Types ─────────────────────────────────────────────────────────────────────

interface LoadedFile {
  name: string;
  file: File;
}

interface TextDiff {
  added: number;
  removed: number;
  unchanged: number;
  diff_lines: string[];
}

interface TableIssue {
  page: number;
  issue: string;
}

interface CompareResult {
  status: "IDENTICAL" | "DIFF_FOUND";
  page_count: number;
  text_diff: TextDiff;
  table_issues: TableIssue[];
  ai_summary: string;
  exclusions_applied: string[];
}

// ─── Preset config ─────────────────────────────────────────────────────────────

const PRESETS = [
  { id: "dates",        label: "Dates" },
  { id: "prices",       label: "Prices / Currency" },
  { id: "ids",          label: "Reference / IDs" },
  { id: "emails",       label: "Email addresses" },
  { id: "phones",       label: "Phone numbers" },
  { id: "percentages",  label: "Percentages" },
  { id: "page_numbers", label: "Page numbers" },
];

// ─── Sub-component: upload zone ───────────────────────────────────────────────

function UploadZone({
  label,
  index,
  loaded,
  loading,
  onClear,
  onFile,
}: {
  label: string;
  index: number;
  loaded: LoadedFile | null;
  loading: boolean;
  onClear: () => void;
  onFile: (f: File) => void;
}) {
  const inputId = useId();
  const iBase = index === 0;
  const iconBg  = iBase ? "bg-fuchsia-100 dark:bg-fuchsia-900/30" : "bg-rose-100 dark:bg-rose-900/30";
  const iconCol = iBase ? "text-fuchsia-600 dark:text-fuchsia-400" : "text-rose-600 dark:text-rose-400";
  const borderActive = iBase
    ? "border-fuchsia-400 dark:border-fuchsia-600 bg-fuchsia-50/40 dark:bg-fuchsia-950/20"
    : "border-rose-400 dark:border-rose-600 bg-rose-50/40 dark:bg-rose-950/20";

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const f = e.dataTransfer.files[0];
      if (f && f.type === "application/pdf") onFile(f);
    },
    [onFile],
  );

  return (
    <div
      onDrop={handleDrop}
      onDragOver={(e) => e.preventDefault()}
      className={cn(
        "rounded-xl border-2 border-dashed bg-muted/30 flex flex-col items-center justify-center gap-3 p-8 transition-all min-h-[160px]",
        loaded ? borderActive : "border-border hover:border-primary/40",
      )}
    >
      {loading ? (
        <Loader2 className={cn("w-7 h-7 animate-spin", iconCol)} />
      ) : loaded ? (
        <>
          <div className={cn("w-12 h-12 rounded-xl flex items-center justify-center", iconBg)}>
            <CheckCircle2 className={cn("w-6 h-6", iconCol)} />
          </div>
          <div className="text-center">
            <p className="text-sm font-semibold text-foreground">{label}</p>
            <p className="text-xs text-muted-foreground mt-0.5 max-w-[200px] truncate">
              {loaded.name}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onClear}
            className="gap-1.5 text-xs text-muted-foreground hover:text-destructive"
          >
            <X className="w-3.5 h-3.5" /> Remove
          </Button>
        </>
      ) : (
        <>
          <div className={cn("w-12 h-12 rounded-xl flex items-center justify-center", iconBg)}>
            <FileText className={cn("w-6 h-6", iconCol)} />
          </div>
          <div className="text-center">
            <p className="text-sm font-semibold text-foreground">{label}</p>
            <p className="text-xs text-muted-foreground mt-0.5">Drop a PDF here or click to browse</p>
          </div>
          <label htmlFor={inputId} className="cursor-pointer">
            <input
              id={inputId}
              type="file"
              accept="application/pdf"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFile(f);
                e.target.value = "";
              }}
            />
            <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-border bg-background text-xs font-medium hover:bg-muted transition-colors">
              <Upload className="w-3.5 h-3.5" /> Choose PDF
            </span>
          </label>
        </>
      )}
    </div>
  );
}

// ─── Main workspace ───────────────────────────────────────────────────────────

export function PDFValidatorWorkspace() {
  const { Icon, gradient } = getAgentIcon("pdf-validator");
  const { sectorConfig } = useSector();
  const { context: pipelineContext } = usePipelineContext();

  // LLM picker
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>({ providerId: "", model: "", temperature: 1.0 });
  const [showSettings, setShowSettings] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);

  // Knowledge Base
  const [showKnowledgePanel, setShowKnowledgePanel] = useState(false);
  const [selectedKBIds, setSelectedKBIds] = useState<string[]>([]);
  const knowledgeRef = useRef<HTMLDivElement>(null);
  const { kbLockedByTemplate, kbLockedIds, kbPreSelectedIds } = useTemplateKBLock("pdf-validator", pipelineContext);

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

  // Close popovers on outside click
  useEffect(() => {
    if (!showSettings && !showKnowledgePanel) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Element;
      if (showSettings && settingsRef.current && !settingsRef.current.contains(target) && !target?.closest?.("[data-radix-popper-content-wrapper]")) {
        setShowSettings(false);
      }
      if (showKnowledgePanel && knowledgeRef.current && !knowledgeRef.current.contains(target) && !target?.closest?.("[data-radix-popper-content-wrapper]")) {
        setShowKnowledgePanel(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showSettings, showKnowledgePanel]);

  // UI state
  const [pickerOpen,   setPickerOpen]   = useState(false);
  const [loadingId,    setLoadingId]    = useState<string | null>(null);
  const [baseline,     setBaseline]     = useState<LoadedFile | null>(null);
  const [candidate,    setCandidate]    = useState<LoadedFile | null>(null);
  const [loadedSample, setLoadedSample] = useState<string | null>(null);
  const [matchLevel,   setMatchLevel]   = useState("strict");
  const [activePresets, setActivePresets] = useState<Set<string>>(
    new Set(PRESETS.map((p) => p.id)),
  );

  // Comparison run state
  // Custom exclusion rules (user-defined regex patterns)
  const [customRules, setCustomRules] = useState<string[]>([]);
  const [ruleInput,   setRuleInput]   = useState("");

  const addCustomRule = useCallback(() => {
    const trimmed = ruleInput.trim();
    if (!trimmed || customRules.includes(trimmed)) return;
    setCustomRules((prev) => [...prev, trimmed]);
    setRuleInput("");
  }, [ruleInput, customRules]);

  const removeCustomRule = useCallback((rule: string) => {
    setCustomRules((prev) => prev.filter((r) => r !== rule));
  }, []);

  // Comparison run state
  const [running,    setRunning]    = useState(false);
  const [progress,   setProgress]   = useState<{ stage: string; percent: number } | null>(null);
  const [result,     setResult]     = useState<CompareResult | null>(null);
  const [runError,   setRunError]   = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // ── Sample loader ─────────────────────────────────────────────────────────

  const loadSample = useCallback(async (sample: SamplePair) => {
    setLoadingId(sample.id);
    try {
      const [bRes, cRes] = await Promise.all([
        fetch(`/samples/pdf-validator/${sample.baseline}`, { credentials: "include" }),
        fetch(`/samples/pdf-validator/${sample.candidate}`, { credentials: "include" }),
      ]);
      if (!bRes.ok || !cRes.ok) throw new Error("Failed to fetch sample PDFs");
      const [bBlob, cBlob] = await Promise.all([bRes.blob(), cRes.blob()]);
      setBaseline({ name: sample.baseline, file: new File([bBlob], sample.baseline, { type: "application/pdf" }) });
      setCandidate({ name: sample.candidate, file: new File([cBlob], sample.candidate, { type: "application/pdf" }) });
      setLoadedSample(sample.id);
      setPickerOpen(false);
      setResult(null);
      setRunError(null);
    } catch {
      // silently ignore — would show a toast in production
    } finally {
      setLoadingId(null);
    }
  }, []);

  const clearBaseline  = useCallback(() => { setBaseline(null);  setLoadedSample(null); setResult(null); }, []);
  const clearCandidate = useCallback(() => { setCandidate(null); setLoadedSample(null); setResult(null); }, []);

  const handleBaselineFile  = useCallback((f: File) => { setBaseline({ name: f.name, file: f }); setLoadedSample(null); setResult(null); }, []);
  const handleCandidateFile = useCallback((f: File) => { setCandidate({ name: f.name, file: f }); setLoadedSample(null); setResult(null); }, []);

  const togglePreset = (id: string) =>
    setActivePresets((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const toggleAllPresets = () =>
    setActivePresets((prev) =>
      prev.size === PRESETS.length ? new Set() : new Set(PRESETS.map((p) => p.id)),
    );

  // ── Run comparison ────────────────────────────────────────────────────────

  const runComparison = useCallback(async () => {
    if (!baseline || !candidate) return;
    setRunning(true);
    setProgress({ stage: "Preparing…", percent: 0 });
    setResult(null);
    setRunError(null);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const form = new FormData();
      form.append("baseline",  baseline.file);
      form.append("candidate", candidate.file);
      form.append("match_level", matchLevel);
      form.append("active_presets", JSON.stringify(Array.from(activePresets)));
      if (customRules.length) form.append("custom_rules", JSON.stringify(customRules));
      if (llmPicker.providerId) form.append("llm_provider", llmPicker.providerId);
      if (llmPicker.model)      form.append("llm_model",    llmPicker.model);
      if (selectedKBIds.length) form.append("kb_project_ids", JSON.stringify(selectedKBIds));

      const resp = await fetchWithRefresh(`${API_BASE}/agents/pdf-validator/compare`, {
        method: "POST",
        credentials: "include",
        headers: {
          Accept: "text/event-stream",
        },
        body: form,
        signal: ctrl.signal,
      });

      if (!resp.ok || !resp.body) {
        const msg = await resp.text();
        throw new Error(msg || `HTTP ${resp.status}`);
      }

      const reader  = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const raw = line.slice(5).trim();
          try {
            const ev = JSON.parse(raw);
            if (ev.stage !== undefined) {
              setProgress({ stage: ev.stage, percent: ev.percent ?? 0 });
            } else if (ev.status !== undefined) {
              setResult(ev as CompareResult);
            } else if (ev.done) {
              // stream finished
            } else if (ev.message) {
              setRunError(ev.message);
            }
          } catch {
            // non-JSON, ignore
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setRunError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setRunning(false);
      setProgress(null);
      abortRef.current = null;
    }
  }, [baseline, candidate, matchLevel, activePresets]);

  const cancelComparison = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const activeSample = SAMPLES.find((s) => s.id === loadedSample);
  const canCompare   = !!baseline && !!candidate && !running;

  // ── Full-page progress view (replaces workspace while running) ──
  if (running) {
    return (
      <CompareProgressDisplay
        stage={progress?.stage ?? "Preparing…"}
        percent={progress?.percent ?? 0}
        onCancel={cancelComparison}
      />
    );
  }

  // ── Full-page result view (replaces workspace after completion) ──
  if (result) {
    const resetAll = () => { setResult(null); setRunError(null); setBaseline(null); setCandidate(null); setLoadedSample(null); setCustomRules([]); };
    return (
      <div className="space-y-6">
        {/* Back / Reset header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold">DocuProof</h1>
              <p className="text-xs text-muted-foreground">Comparison complete</p>
            </div>
          </div>
          <Button variant="outline" size="sm" className="gap-1.5" onClick={resetAll}>
            <RotateCcw className="w-3.5 h-3.5" /> New Comparison
          </Button>
        </div>

        {/* Canvas viewer */}
        {baseline && candidate && (
          <PDFCanvasViewer
            baselineFile={baseline.file}
            candidateFile={candidate.file}
            diffLines={result.text_diff.diff_lines}
          />
        )}

        {/* Final report */}
        <FinalReport
          result={result}
          baselineName={baseline?.name ?? "baseline.pdf"}
          candidateName={candidate?.name ?? "candidate.pdf"}
        />
      </div>
    );
  }

  // ── Error view (lightweight, after failed run) ──
  if (runError) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">DocuProof</h1>
          </div>
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => { setRunError(null); }}>
            <RotateCcw className="w-3.5 h-3.5" /> Try Again
          </Button>
        </div>
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 px-5 py-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-destructive">Comparison failed</p>
            <p className="text-xs text-destructive/80 mt-0.5">{runError}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">DocuProof</h1>
            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-900/30 dark:text-fuchsia-400 border border-fuchsia-200 dark:border-fuchsia-800">
              Beta
            </span>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            AI-powered PDF validation and comparison — upload a baseline and candidate, configure
            smart exclusion rules, and get a text diff with AI-narrated summary of changes.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Knowledge Base */}
          <div className="relative" ref={knowledgeRef}>
            <Button
              variant={showKnowledgePanel ? "secondary" : "outline"}
              size="sm"
              onClick={() => { setShowKnowledgePanel((v) => !v); if (showSettings) setShowSettings(false); }}
              className={cn("gap-1.5 group/kb", selectedKBIds.length > 0 && "border-purple-500/50 hover:border-purple-400")}
              disabled={running}
            >
              <Brain className={cn(
                "w-3.5 h-3.5 transition-colors",
                showKnowledgePanel ? "text-purple-300" : selectedKBIds.length > 0 ? "text-purple-500 group-hover/kb:text-purple-300" : "text-muted-foreground group-hover/kb:text-foreground",
              )} />
              <span className="hidden sm:inline">Knowledge</span>
              {selectedKBIds.length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-xs bg-purple-500 group-hover/kb:bg-purple-400 text-white rounded-full transition-colors">
                  {selectedKBIds.length}
                </span>
              )}
              <ChevronDown className={cn("w-3 h-3 transition-transform", showKnowledgePanel && "rotate-180")} />
            </Button>
            <KnowledgePopover open={showKnowledgePanel} onClose={() => setShowKnowledgePanel(false)} anchorRef={knowledgeRef}>
              <div className="flex items-center gap-2 pb-2 border-b border-border">
                <Brain className="w-4 h-4 text-purple-500" />
                <span className="text-sm font-medium">Knowledge Settings</span>
              </div>
              <KnowledgeBaseMultiSelect
                selectedIds={selectedKBIds}
                onChange={(ids) => setSelectedKBIds([...new Set([...kbLockedIds, ...ids])])}
                fetchProjects={fetchKBProjects}
                filterDomains={sectorConfig?.kbDomains}
                disabled={running}
                lockedIds={kbLockedIds}
              />
              {kbLockedByTemplate && (
                <p className="text-[10px] text-amber-600 dark:text-amber-400 pt-1">
                  Knowledge base locked by template.
                </p>
              )}
              <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                Augment AI summary with domain-specific documentation.
              </p>
            </KnowledgePopover>
          </div>

          {/* LLM Model Picker */}
          {!running ? (
            <div className="relative" ref={settingsRef}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => { setShowSettings((v) => !v); if (showKnowledgePanel) setShowKnowledgePanel(false); }}
                className="gap-1.5"
              >
                <LLMStatusDot providerId={llmPicker.providerId} model={llmPicker.model} />
                <span className="hidden sm:inline">{llmPicker.model || "Select model"}</span>
                <ChevronDown className="w-3 h-3" />
              </Button>
              {showSettings && (
                <div className="absolute right-0 top-full mt-2 z-50 w-72 rounded-xl border border-border bg-card shadow-lg p-4 space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-border">
                    <Settings2 className="w-4 h-4 text-muted-foreground" />
                    <span className="text-sm font-medium">AI Settings</span>
                  </div>
                  <LLMProviderModelPicker value={llmPicker} onChange={setLlmPicker} />
                  <p className="text-[10px] text-muted-foreground pt-2 border-t border-border">
                    Model used for AI semantic summary and OCR fallback.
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
        </div>
      </div>

      {/* ── Upload + Sample loader ── */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Upload className="w-4 h-4 text-muted-foreground" />
            Documents to Compare
          </h2>
          <Button variant="outline" size="sm" className="gap-2" onClick={() => setPickerOpen(true)}>
            <FlaskConical className="w-4 h-4" />
            Load Sample
          </Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <UploadZone label="Baseline PDF" index={0} loaded={baseline}
            loading={loadingId !== null && baseline === null}
            onClear={clearBaseline} onFile={handleBaselineFile} />
          <UploadZone label="Candidate PDF" index={1} loaded={candidate}
            loading={loadingId !== null && candidate === null}
            onClear={clearCandidate} onFile={handleCandidateFile} />
        </div>
        {activeSample && (
          <div className="mt-3 flex items-center gap-2.5 rounded-lg border border-fuchsia-200 dark:border-fuchsia-800 bg-fuchsia-50/50 dark:bg-fuchsia-950/20 px-4 py-2.5">
            <CheckCircle2 className="w-4 h-4 text-fuchsia-600 dark:text-fuchsia-400 shrink-0" />
            <div className="flex-1 min-w-0">
              <span className="text-sm font-medium text-fuchsia-800 dark:text-fuchsia-300">
                {activeSample.label} sample loaded
              </span>
              <span className="text-xs text-fuchsia-600/70 dark:text-fuchsia-400/70 ml-2">
                Dynamic fields to exclude: {activeSample.tags.join(" \xb7 ")}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* ── Match Level ── */}
      <div>
        <h2 className="text-base font-semibold text-foreground mb-3 flex items-center gap-2">
          <Eye className="w-4 h-4 text-muted-foreground" />
          Comparison Mode
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {MATCH_LEVELS.map((level) => (
            <button key={level.id} type="button" onClick={() => setMatchLevel(level.id)}
              className={cn(
                "rounded-xl border p-4 text-left transition-all focus:outline-none focus:ring-2 focus:ring-primary/50",
                matchLevel === level.id
                  ? "border-primary/60 bg-primary/5 shadow-sm"
                  : "border-border bg-card hover:border-primary/30",
              )}>
              <div className={cn("w-8 h-1.5 rounded-full bg-gradient-to-r mb-3", level.color)} />
              <p className="text-sm font-semibold text-foreground">{level.label}</p>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{level.desc}</p>
            </button>
          ))}
        </div>
      </div>

      {/* ── Exclusion Presets ── */}
      <div className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-muted-foreground" />
            <h2 className="text-base font-semibold text-foreground">Exclusion Presets</h2>
          </div>
          <button type="button" onClick={toggleAllPresets}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors">
            {activePresets.size === PRESETS.length ? "Deselect all" : "Select all"}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => {
            const active = activePresets.has(p.id);
            return (
              <button key={p.id} type="button" onClick={() => togglePreset(p.id)}
                className={cn(
                  "px-3 py-1 text-xs font-medium rounded-full border transition-all",
                  active
                    ? "border-fuchsia-400 bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-950/30 dark:text-fuchsia-400 dark:border-fuchsia-700"
                    : "border-border bg-muted text-muted-foreground hover:border-primary/40",
                )}>
                {active ? "\u2713 " : ""}{p.label}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground mt-3 flex items-center gap-1.5">
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          Selected presets mask matching patterns before diffing — changes to dates, prices or IDs will not be flagged.
        </p>

        {/* ── Custom regex rules ── */}
        <div className="mt-4 border-t border-border pt-4">
          <p className="text-xs font-semibold text-foreground mb-2 flex items-center gap-1.5">
            <Regex className="w-3.5 h-3.5" /> Custom regex rules
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={ruleInput}
              onChange={(e) => setRuleInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addCustomRule()}
              placeholder="e.g. \bv\d+\.\d+\b (version numbers)"
              className="flex-1 text-xs rounded-md border border-border bg-background px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
            <Button size="sm" variant="outline" onClick={addCustomRule} disabled={!ruleInput.trim()}>
              <Plus className="w-3.5 h-3.5" />
            </Button>
          </div>
          {customRules.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-2">
              {customRules.map((rule) => (
                <span key={rule} className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded-full border border-violet-300 bg-violet-50 text-violet-700 dark:border-violet-700 dark:bg-violet-950/30 dark:text-violet-400">
                  {rule}
                  <button type="button" onClick={() => removeCustomRule(rule)} className="hover:text-destructive transition-colors">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Compare button ── */}
      <div>
        <Button size="lg" disabled={!canCompare} onClick={runComparison}
          className="w-full gap-2 bg-gradient-to-r from-fuchsia-600 to-rose-600 hover:from-fuchsia-700 hover:to-rose-700 text-white shadow-md disabled:opacity-50">
          <Play className="w-4 h-4" />
          {!baseline || !candidate ? "Load both PDFs to compare" : "Compare PDFs"}
        </Button>
      </div>

      {/* ── Capabilities ── */}
      <div>
        <h2 className="text-base font-semibold text-foreground mb-3 flex items-center gap-2">
          <ListChecks className="w-4 h-4 text-muted-foreground" />
          Capabilities
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="rounded-xl border border-border bg-card p-5 flex gap-4">
                <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center ring-1 shrink-0", f.bg)}>
                  <Icon className={cn("w-5 h-5", f.color)} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">{f.title}</p>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{f.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Sample Picker Dialog ── */}
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Load a Sample PDF Pair</DialogTitle>
            <DialogDescription>
              Select a document type to load a pre-built baseline and candidate PDF pair.
              Each pair demonstrates specific comparison scenarios and exclusion rules.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            {SAMPLES.map((sample) => {
              const Icon = sample.icon;
              const isLoading = loadingId === sample.id;
              const isLoaded  = loadedSample === sample.id;
              return (
                <button key={sample.id} type="button"
                  disabled={isLoading || loadingId !== null}
                  onClick={() => loadSample(sample)}
                  className={cn(
                    "group flex flex-col items-start gap-3 rounded-xl border p-4 text-left transition-all focus:outline-none focus:ring-2 focus:ring-primary/50",
                    isLoaded
                      ? "border-fuchsia-400 dark:border-fuchsia-600 bg-fuchsia-50/40 dark:bg-fuchsia-950/20"
                      : "border-border bg-card hover:border-primary/50 hover:shadow-md",
                    (isLoading || (loadingId !== null && !isLoading)) && "opacity-60 cursor-not-allowed",
                  )}>
                  <div className="flex items-start justify-between w-full">
                    <div className={cn(
                      "w-11 h-11 rounded-xl bg-gradient-to-br flex items-center justify-center shadow-sm transition-transform group-hover:scale-105",
                      sample.gradient,
                    )}>
                      {isLoading
                        ? <Loader2 className="w-5 h-5 text-white animate-spin" />
                        : <Icon className="w-5 h-5 text-white" />}
                    </div>
                    {isLoaded && (
                      <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-900/30 dark:text-fuchsia-400">
                        Loaded
                      </span>
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground">{sample.label}</p>
                    <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{sample.description}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-auto">
                    {sample.tags.map((tag) => (
                      <span key={tag}
                        className="px-2 py-0.5 text-[10px] rounded-full border border-border bg-muted text-muted-foreground">
                        {tag}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
