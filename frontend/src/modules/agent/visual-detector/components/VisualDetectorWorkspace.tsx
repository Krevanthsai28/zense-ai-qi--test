"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import {
  AlertTriangle,
  RotateCcw,
  Eye,
  Play,
  CheckCircle2,
  XCircle,
  Loader2,
  Monitor,
  Smartphone,
  Cloud,
  ExternalLink,
  ChevronRight,
  FlaskConical,
  Lock,
  EyeOff,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  LLMProviderModelPicker,
  getDefaultLLMPickerValue,
} from "@/components/ui/llm-provider-model-picker";
import { LLMStatusDot } from "@/components/ui/llm-status-dot";
import type { LLMPickerValue } from "@/components/ui/llm-provider-model-picker";
import { cn } from "@/lib/utils";
import { getConnectedSources } from "@/modules/integrations/services/integration.service";
import { useVisualDetectorBatch, type BatchRunState } from "../hooks/use-visual-detector-batch";
import { AIAnalysisPanel } from "./AIAnalysisPanel";
import { VisualEyesPanel } from "./VisualEyesPanel";
import { AxeAuditPanel } from "./AxeAuditPanel";
import { LinkHealthPanel } from "./LinkHealthPanel";
import {
  ConsolidatedReportPanel,
  type ConsolidatedNavTarget,
} from "./ConsolidatedReportPanel";
import { getAgentIcon } from "../../agent-icons";
import { ExcelImportModal, type ColumnMapping } from "./ExcelImportModal";
import type {
  VisualDetectorInput,
  WizardStep,
} from "../types";

// ─── Figma URL Parser ──────────────────────────────────────────────────────

function parseFigmaUrl(url: string): {
  fileKey: string | null;
  nodeId: string | null;
} {
  try {
    const u = new URL(url);
    const pathParts = u.pathname.split("/");
    // Handles /design/<key>/…, /file/<key>/…, and /proto/<key>/…
    const segmentIdx = ["design", "file", "proto"].reduce<number>(
      (found, seg) => (found !== -1 ? found : pathParts.indexOf(seg)),
      -1,
    );
    const fileKey = segmentIdx !== -1 ? pathParts[segmentIdx + 1] ?? null : null;
    const nodeId = u.searchParams.get("node-id");
    return { fileKey, nodeId };
  } catch {
    return { fileKey: null, nodeId: null };
  }
}

// ─── Default & Sample Inputs ────────────────────────────────────────────────

const DEFAULT_INPUT: VisualDetectorInput = {
  figmaFileKey: "",
  figmaNodeId: "",
  targetUrl: "",
  label: "",
  deviceProfile: "desktop",
};

const SAMPLE_DESKTOP = {
  label: "MK Outlet Page",
  figmaUrl:
    "https://www.figma.com/design/ZKO4sFq7ftdOMDp7KBEP6A/SS26?node-id=14075-22711&t=g9rhDx50MnKoUBc3-0",
  targetUrl:
    "https://storefront:MK2022@stg.michaelkors.com/outlet/?__siteDate=202605110531&__sourceCode=&__customerGroup=%22mobile%22&source=googleshopping",
};

const SAMPLE_MOBILE = {
  label: "MK Outlet Page (Mobile)",
  figmaUrl:
    "https://www.figma.com/design/ZKO4sFq7ftdOMDp7KBEP6A/SS26?node-id=14075-22712&t=g9rhDx50MnKoUBc3-0",
  targetUrl:
    "https://storefront:MK2022@stg.michaelkors.com/outlet/?__siteDate=202605110531&__sourceCode=&__customerGroup=%22mobile%22&source=googleshopping",
};

const SAMPLE_RUN_2 = {
  label: "MK Nolita Bag",
  figmaUrl:
    "https://www.figma.com/design/jqQ4W0q1YcWZ1YjbtYqY9C/Desktop-updates?node-id=3173-11975&t=7cf1CDqfzbqxYrfE-0",
  targetUrl:
    "https://www.michaelkors.global/in/en/nolita-medium-signature-logo-print-denim-convertible-shoulder-bag/30S6GY5L2C.html?dwvar_30S6GY5L2C_color=3765",
};

// ─── ExcelJS cell → string ────────────────────────────────────────────────────
// ExcelJS cells can be plain scalars, rich-text objects, hyperlink objects,
// formula-result objects, or Date objects. Normalise them all to a plain string.

function excelCellToString(c: unknown): string {
  if (c == null) return "";
  if (typeof c !== "object") return String(c);
  const obj = c as Record<string, unknown>;
  // Hyperlink: { text?: string, hyperlink: string }
  if (typeof obj.hyperlink === "string") return obj.hyperlink;
  // Rich text: { richText: [{ text: string }] }
  if (Array.isArray(obj.richText)) {
    return (obj.richText as Array<{ text?: string }>).map((r) => r.text ?? "").join("");
  }
  // Formula: { formula: string, result: string | number }
  if (obj.result != null) return String(obj.result);
  // Date or other object — fallback
  return String(c);
}

// ─── CSV Parser ──────────────────────────────────────────────────────────────

function parseCSV(text: string): string[][] {
  const lines: string[][] = [];
  let cur: string[] = [];
  let field = "";
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') { inQ = false; }
      else { field += ch; }
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ",") {
      cur.push(field); field = "";
    } else if (ch === "\n" || ch === "\r") {
      cur.push(field); field = "";
      lines.push(cur); cur = [];
      if (ch === "\r" && text[i + 1] === "\n") i++;
    } else {
      field += ch;
    }
  }
  if (field || cur.length) { cur.push(field); lines.push(cur); }
  return lines;
}

// ─── Stepper ────────────────────────────────────────────────────────────────

const WIZARD_STEPS: Array<{ key: WizardStep; label: string }> = [
  { key: "configure", label: "Configure" },
  { key: "running", label: "Running" },
  { key: "results", label: "Results" },
];

function StepperBar({
  current,
  onStepClick,
}: {
  current: WizardStep;
  onStepClick: (step: WizardStep) => void;
}) {
  const currentIdx = WIZARD_STEPS.findIndex((s) => s.key === current);
  return (
    <div className="flex items-center gap-2">
      {WIZARD_STEPS.map((step, i) => {
        const isComplete = i < currentIdx;
        const isCurrent = step.key === current;
        const isClickable = i < currentIdx;
        return (
          <div key={step.key} className="flex items-center gap-2">
            {i > 0 && (
              <ChevronRight
                className={cn(
                  "w-4 h-4",
                  isComplete ? "text-primary" : "text-muted-foreground/40",
                )}
              />
            )}
            <button
              onClick={() => isClickable && onStepClick(step.key)}
              disabled={!isClickable}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all",
                isCurrent &&
                  "bg-primary text-primary-foreground shadow-sm",
                isComplete &&
                  "bg-primary/10 text-primary hover:bg-primary/20 cursor-pointer",
                !isCurrent &&
                  !isComplete &&
                  "text-muted-foreground/60 cursor-default",
              )}
            >
              {isComplete && <CheckCircle2 className="w-3.5 h-3.5" />}
              {step.label}
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ─── Progress Display ───────────────────────────────────────────────────────

function runDisplayName(run: BatchRunState, fallbackIndex?: number): string {
  if (run.input.label && run.input.label.trim()) return run.input.label.trim();
  if (run.input.targetUrl) {
    try {
      return new URL(run.input.targetUrl).hostname;
    } catch {
      // not a valid URL — fall through
    }
  }
  return `Run ${(fallbackIndex ?? run.index) + 1}`;
}

function BatchProgressDisplay({ runs }: { runs: BatchRunState[] }) {
  if (runs.length === 1) {
    const r = runs[0]!;
    return (
      <div className="space-y-6 py-8">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-12 h-12 text-primary animate-spin" />
          <div className="text-center">
            <p className="text-lg font-semibold">{r.progress.message || "Processing..."}</p>
            <p className="text-sm text-muted-foreground mt-1">
              Stage: {r.progress.stage || "initializing"}
            </p>
          </div>
        </div>
        <div className="w-full max-w-md mx-auto">
          <div className="h-2 bg-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-primary rounded-full transition-all duration-500"
              style={{ width: `${r.progress.percent}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground text-center mt-2">
            {r.progress.percent}% complete
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 py-4">
      <p className="text-sm text-muted-foreground">
        Running {runs.length} executions in parallel
      </p>
      {runs.map((r, idx) => {
        const isDone = r.status === "complete";
        const isFailed = r.status === "error";
        return (
          <div key={idx} className="rounded-xl border p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Badge variant="secondary" className="text-xs shrink-0">
                  Run {idx + 1}
                </Badge>
                <span className="text-sm font-medium truncate">{runDisplayName(r, idx)}</span>
              </div>
              <div className="shrink-0 flex items-center gap-2">
                {isDone && <CheckCircle2 className="w-4 h-4 text-green-600" />}
                {isFailed && <XCircle className="w-4 h-4 text-destructive" />}
                {!isDone && !isFailed && (
                  <Loader2 className="w-4 h-4 text-primary animate-spin" />
                )}
                <span className="text-xs text-muted-foreground tabular-nums">
                  {r.progress.percent}%
                </span>
              </div>
            </div>
            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
              <div
                className={cn(
                  "h-full rounded-full transition-all duration-500",
                  isFailed ? "bg-destructive" : "bg-primary",
                )}
                style={{ width: `${r.progress.percent}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground truncate">
              {isFailed
                ? r.error || "Failed"
                : r.progress.message || (isDone ? "Complete" : "Initializing…")}
            </p>
          </div>
        );
      })}
    </div>
  );
}

// ─── Results Dashboard ──────────────────────────────────────────────────────

function BatchResultsDashboard({
  runs,
  selectedIndex,
  onSelect,
  batchError,
}: {
  runs: BatchRunState[];
  selectedIndex: number;
  onSelect: (idx: number) => void;
  batchError: string | null;
}) {
  if (batchError) {
    return (
      <div className="flex items-center gap-3 p-4 rounded-lg border border-destructive/30 bg-destructive/5">
        <XCircle className="w-5 h-5 text-destructive shrink-0" />
        <div>
          <p className="text-sm font-medium text-destructive">Batch Failed</p>
          <p className="text-xs text-muted-foreground mt-1">{batchError}</p>
        </div>
      </div>
    );
  }

  if (runs.length === 0) return null;

  const selected = runs[selectedIndex] ?? runs[0]!;

  return (
    <div className="space-y-4">
      {/* Run switcher — visible only when there's more than one run */}
      {runs.length > 1 && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            Showing {selectedIndex + 1} of {runs.length} runs
          </p>
          <div className="w-72">
            <Select
              value={String(selectedIndex)}
              onValueChange={(v) => onSelect(Number(v))}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {runs.map((r, idx) => {
                  return (
                    <SelectItem key={idx} value={String(idx)} className="text-xs">
                      <span className="inline-flex items-center gap-1.5">
                        {r.status === "complete" && (
                          <CheckCircle2 className="w-3 h-3 text-green-600" />
                        )}
                        {r.status === "error" && (
                          <XCircle className="w-3 h-3 text-destructive" />
                        )}
                        {r.status === "cancelled" && (
                          <XCircle className="w-3 h-3 text-muted-foreground" />
                        )}
                        {(r.status === "queued" || r.status === "running") && (
                          <Loader2 className="w-3 h-3 text-primary animate-spin" />
                        )}
                        Run {idx + 1} · {runDisplayName(r, idx)}
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {selected.status === "cancelled" && !selected.result ? (
        <div className="flex items-center gap-3 p-4 rounded-lg border border-muted bg-muted/30">
          <XCircle className="w-5 h-5 text-muted-foreground shrink-0" />
          <div>
            <p className="text-sm font-medium">Run cancelled</p>
            <p className="text-xs text-muted-foreground mt-1">
              This run did not finish — start a new run to retry.
            </p>
          </div>
        </div>
      ) : (
        <ResultsDashboard
          result={selected.result}
          error={selected.error}
          figmaFileKey={selected.input.figmaFileKey}
          figmaNodeId={selected.input.figmaNodeId}
          deviceProfile={selected.input.deviceProfile}
          mobileMode={selected.input.mobileMode}
          cloudDeviceId={selected.input.cloudDeviceId}
          label={selected.input.label}
          targetUrl={selected.input.targetUrl}
        />
      )}
    </div>
  );
}

function ResultsDashboard({
  result,
  error,
  figmaFileKey,
  figmaNodeId,
  deviceProfile,
  mobileMode,
  cloudDeviceId,
  label,
  targetUrl,
}: {
  result: BatchRunState["result"];
  error: string | null;
  figmaFileKey?: string;
  figmaNodeId?: string;
  deviceProfile?: "desktop" | "mobile";
  mobileMode?: string;
  cloudDeviceId?: string;
  label?: string;
  targetUrl?: string;
}) {
  const [tab, setTab] = useState<
    "summary" | "analysis" | "axe" | "links" | "neural" | "report"
  >("summary");
  const [forcedSubTab, setForcedSubTab] = useState<string | null>(null);

  const handleNavigate = useCallback((target: ConsolidatedNavTarget) => {
    if (typeof target === "string") {
      setTab(target);
      setForcedSubTab(null);
      return;
    }
    setTab(target.tab);
    setForcedSubTab(target.subTab);
  }, []);

  if (error) {
    return (
      <div className="flex items-center gap-3 p-4 rounded-lg border border-destructive/30 bg-destructive/5">
        <XCircle className="w-5 h-5 text-destructive shrink-0" />
        <div>
          <p className="text-sm font-medium text-destructive">Run Failed</p>
          <p className="text-xs text-muted-foreground mt-1">{error}</p>
        </div>
      </div>
    );
  }

  if (!result) return null;

  const summary = result.summary;
  const analysis = result.analysis;
  const axe = result.axe ?? null;
  const linkHealth = result.linkHealth ?? null;
  const axeViolationCount = axe?.totals?.violations ?? 0;
  const linkBrokenCount = linkHealth?.totals?.broken ?? 0;
  // Iframes can't carry Bearer tokens; the Common Backend exposes an
  // unauthenticated proxy that 302-redirects into its own artifacts route,
  // so the report and all its embedded assets stay on our hostname.
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001/api";
  const reportUrl = `${apiBase}/visual-detector-public/report/${result.run_id}/html`;

  const tabs = [
    { id: "summary" as const, label: "Summary", badge: null as number | null },
    { id: "analysis" as const, label: "AI Analysis", badge: null },
    { id: "axe" as const, label: "Accessibility (axe)", badge: axe ? axeViolationCount : null },
    { id: "links" as const, label: "Link Health", badge: linkHealth ? linkBrokenCount : null },
    { id: "neural" as const, label: "Neural Analysis", badge: null },
    { id: "report" as const, label: "Playwright Report", badge: null },
  ];

  return (
    <div className="space-y-4">
      {/* Tab bar */}
      <div className="flex gap-1 border-b overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setTab(t.id);
              setForcedSubTab(null);
            }}
            className={cn(
              "flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap",
              tab === t.id
                ? "border-primary text-primary"
                : "border-transparent text-foreground/70 hover:text-foreground",
            )}
          >
            {t.label}
            {t.badge !== null && t.badge > 0 && (
              <Badge
                variant={t.id === "axe" || t.id === "links" ? "destructive" : "secondary"}
                className="h-4 px-1.5 text-[11px] font-bold"
              >
                {t.badge}
              </Badge>
            )}
          </button>
        ))}
      </div>

      {/* Summary tab */}
      {tab === "summary" && result?.run_id && (
        <ConsolidatedReportPanel
          runId={result.run_id}
          summary={summary}
          analysis={analysis}
          label={label}
          targetUrl={targetUrl}
          deviceProfile={deviceProfile}
          mobileMode={mobileMode}
          cloudDeviceId={cloudDeviceId}
          createdAt={result.run?.createdAt}
          onNavigate={handleNavigate}
        />
      )}

      {/* AI Analysis tab */}
      {tab === "analysis" && analysis && (
        <AIAnalysisPanel analysis={analysis} forcedSubTab={forcedSubTab} />
      )}
      {tab === "analysis" && !analysis && (
        <p className="text-sm text-muted-foreground py-4">
          AI analysis data not available for this run.
        </p>
      )}

      {/* Accessibility (axe-core, DOM-based) tab */}
      {tab === "axe" && axe && <AxeAuditPanel axe={axe} />}
      {tab === "axe" && !axe && (
        <p className="text-sm text-muted-foreground py-4">
          Accessibility audit not available for this run.
        </p>
      )}

      {/* Link health tab */}
      {tab === "links" && linkHealth && <LinkHealthPanel linkHealth={linkHealth} />}
      {tab === "links" && !linkHealth && (
        <p className="text-sm text-muted-foreground py-4">
          Link health check not available for this run.
        </p>
      )}

      {/* Neural Analysis (Visual Eyes) tab */}
      {tab === "neural" && result?.run_id && (
        <VisualEyesPanel
          runId={result.run_id}
          figmaFileKey={figmaFileKey}
          figmaNodeId={figmaNodeId}
          deviceProfile={deviceProfile}
          mobileMode={mobileMode}
          cloudDeviceId={cloudDeviceId}
        />
      )}

      {/* Playwright Report tab */}
      {tab === "report" && (
        <div className="space-y-4">
          {/* Summary cards */}
          {summary && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="p-4 rounded-lg border">
                <p className="text-xs font-semibold uppercase tracking-wide text-foreground/70">Result</p>
                <Badge
                  className={cn(
                    "mt-1.5 text-sm font-bold px-2.5 py-0.5",
                    summary.result === "PASSED"
                      ? "bg-green-500 text-white"
                      : "bg-red-500 text-white",
                  )}
                >
                  {summary.result}
                </Badge>
              </div>
              <div className="p-4 rounded-lg border">
                <p className="text-xs font-semibold uppercase tracking-wide text-foreground/70">Tests</p>
                <p className="text-2xl font-bold mt-1 text-foreground">{summary.totalTests}</p>
              </div>
              <div className="p-4 rounded-lg border">
                <p className="text-xs font-semibold uppercase tracking-wide text-foreground/70">Passed</p>
                <p className="text-2xl font-bold text-green-600 mt-1">
                  {summary.passed}
                </p>
              </div>
              <div className="p-4 rounded-lg border">
                <p className="text-xs font-semibold uppercase tracking-wide text-foreground/70">Duration</p>
                <p className="text-2xl font-bold mt-1 text-foreground">
                  {((summary.durationMs || 0) / 1000).toFixed(1)}s
                </p>
              </div>
            </div>
          )}

          {/* Playwright HTML report iframe */}
          <div className="rounded-xl border overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 bg-muted/50 border-b">
              <span className="text-sm font-semibold text-foreground/80">Playwright HTML Report</span>
              <button
                onClick={() => window.open(reportUrl, "_blank")}
                className="flex items-center gap-1.5 px-3 py-1 rounded-md text-sm font-semibold text-foreground/70 hover:text-foreground hover:bg-muted transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Full Screen
              </button>
            </div>
            <iframe
              src={reportUrl}
              className="w-full border-0"
              style={{ minHeight: 700 }}
              title="Playwright HTML Report"
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main Workspace ─────────────────────────────────────────────────────────

export function VisualDetectorWorkspace() {
  const {
    status,
    runs: batchRuns,
    error,
    run,
    cancel: cancelRun,
    reset: resetRun,
  } = useVisualDetectorBatch();
  const { Icon, gradient } = getAgentIcon("visual-detector");

  // Wizard
  const [step, setStep] = useState<WizardStep>("configure");
  const [form, setForm] = useState<VisualDetectorInput>(DEFAULT_INPUT);
  const [figmaUrl, setFigmaUrl] = useState("");
  const [httpAuthEnabled, setHttpAuthEnabled] = useState(false);
  const [httpAuthUser, setHttpAuthUser] = useState("");
  const [httpAuthPass, setHttpAuthPass] = useState("");
  const [showHttpPass, setShowHttpPass] = useState(false);
  // Active run shown on the Results page; first run by default
  const [selectedRunIndex, setSelectedRunIndex] = useState(0);

  // Extra runs are real — they're dispatched as a batch alongside the primary run
  const extraRunCounter = useRef(0);
  const [extraRuns, setExtraRuns] = useState<
    Array<{ id: number; label: string; figmaUrl: string; figmaFileKey: string; figmaNodeId: string; targetUrl: string }>
  >([]);

  const addExtraRun = useCallback(() => {
    extraRunCounter.current += 1;
    setExtraRuns((prev) => [
      ...prev,
      { id: extraRunCounter.current, label: "", figmaUrl: "", figmaFileKey: "", figmaNodeId: "", targetUrl: "" },
    ]);
  }, []);

  const removeExtraRun = useCallback((id: number) => {
    setExtraRuns((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const updateExtraRun = useCallback((id: number, field: string, value: string) => {
    setExtraRuns((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        if (field === "figmaUrl") {
          const { fileKey, nodeId } = parseFigmaUrl(value);
          return { ...r, figmaUrl: value, figmaFileKey: fileKey ?? "", figmaNodeId: nodeId ?? "" };
        }
        return { ...r, [field]: value };
      }),
    );
  }, []);

  // Integration checks
  const [hasFigma, setHasFigma] = useState(false);
  const [hasLambdaTest, setHasLambdaTest] = useState(false);

  useEffect(() => {
    void getConnectedSources().then((sources) => {
      setHasFigma(sources.some((s) => s.id === "figma"));
      setHasLambdaTest(sources.some((s) => s.id === "lambdatest"));
    });
  }, []);

  // Cloud device catalog (static — matches agents/visual-detector/backend/app/core/cloud_device_catalog.json)
  const CLOUD_DEVICE_CATALOG: Record<string, Array<{ id: string; label: string }>> = {
    android: [
      { id: "galaxy-s26-ultra", label: "Samsung Galaxy S26 Ultra (Android 16)" },
      { id: "galaxy-s25", label: "Samsung Galaxy S25 (Android 15)" },
      { id: "galaxy-s24", label: "Samsung Galaxy S24 (Android 14)" },
      { id: "pixel-9", label: "Google Pixel 9 (Android 15)" },
      { id: "pixel-8", label: "Google Pixel 8 (Android 14)" },
    ],
    ios: [
      { id: "iphone-17", label: "iPhone 17 (iOS 26)" },
      { id: "iphone-17-pro", label: "iPhone 17 Pro (iOS 26)" },
      { id: "iphone-16-pro", label: "iPhone 16 Pro (iOS 18)" },
      { id: "iphone-16", label: "iPhone 16 (iOS 18)" },
      { id: "iphone-15-pro", label: "iPhone 15 Pro (iOS 17)" },
      { id: "iphone-15", label: "iPhone 15 (iOS 17)" },
    ],
  };

  const [cloudDevices, setCloudDevices] = useState<
    Array<{ id: string; label: string }>
  >([]);

  const fetchCloudDevices = useCallback((platform: string) => {
    setCloudDevices(CLOUD_DEVICE_CATALOG[platform] ?? []);
  }, []);

  // LLM picker
  const [llmPicker, setLlmPicker] = useState<LLMPickerValue>(() => {
    const defaults = getDefaultLLMPickerValue();
    return defaults ?? { providerId: "", model: "gemini-2.5-flash", temperature: 1.0 };
  });
  const [showSettings, setShowSettings] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);
  const [excelModalData, setExcelModalData] = useState<{
    headers: string[];
    previewRows: string[][];
    allRows: string[][];
  } | null>(null);
  const [excelImportError, setExcelImportError] = useState<string | null>(null);

  // Re-seed LLM picker if provider was added after mount
  useEffect(() => {
    if (!llmPicker.providerId) {
      const d = getDefaultLLMPickerValue();
      if (d) setLlmPicker(d);
    }
  }, [llmPicker.providerId]);

  // Close settings panel on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setShowSettings(false);
      }
    };
    if (showSettings) document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [showSettings]);

  // Auto-parse Figma URL
  const handleFigmaUrlChange = useCallback((url: string) => {
    setFigmaUrl(url);
    const { fileKey, nodeId } = parseFigmaUrl(url);
    if (fileKey) {
      setForm((prev) => ({
        ...prev,
        figmaFileKey: fileKey,
        figmaNodeId: nodeId ?? prev.figmaNodeId,
      }));
    }
  }, []);

  // Auto-advance to running/results when status changes
  useEffect(() => {
    if (status === "running") setStep("running");
    if (status === "complete" || status === "error" || status === "cancelled") setStep("results");
  }, [status]);

  const cloudDeviceValid =
    form.mobileMode !== "cloud-device" ||
    (hasLambdaTest && form.cloudPlatform && form.cloudDeviceId);

  const extraRunsValid = extraRuns.every(
    (er) => er.figmaFileKey && er.figmaNodeId && er.targetUrl,
  );

  const canRun =
    hasFigma &&
    form.figmaFileKey &&
    form.figmaNodeId &&
    form.targetUrl &&
    llmPicker.providerId &&
    cloudDeviceValid &&
    extraRunsValid;

  const handleRun = useCallback(async () => {
    const httpAuth =
      httpAuthEnabled && httpAuthUser.trim()
        ? { username: httpAuthUser.trim(), password: httpAuthPass }
        : undefined;

    // Primary + extra runs become one batch. Extra runs inherit the primary's
    // device/cloud config — only Figma URL, target URL and label differ.
    const inputs: VisualDetectorInput[] = [
      { ...form, httpAuth },
      ...extraRuns.map((er) => ({
        ...form,
        label: er.label || undefined,
        figmaFileKey: er.figmaFileKey,
        figmaNodeId: er.figmaNodeId,
        targetUrl: er.targetUrl,
        httpAuth,
      })),
    ];

    setSelectedRunIndex(0);
    await run(inputs, {
      model: llmPicker.model,
      temperature: llmPicker.temperature,
    });
  }, [form, httpAuthEnabled, httpAuthUser, httpAuthPass, extraRuns, llmPicker, run]);

  const loadSample = useCallback(() => {
    const isMobile = form.deviceProfile === "mobile";
    const sample = isMobile ? SAMPLE_MOBILE : SAMPLE_DESKTOP;
    const { fileKey, nodeId } = parseFigmaUrl(sample.figmaUrl);
    setFigmaUrl(sample.figmaUrl);
    setForm((prev) => ({
      ...prev,
      label: sample.label,
      figmaFileKey: fileKey ?? "",
      figmaNodeId: nodeId ?? "",
      targetUrl: sample.targetUrl,
    }));
    const auth = (sample as { httpAuth?: { username: string; password: string } }).httpAuth;
    if (auth) {
      setHttpAuthEnabled(true);
      setHttpAuthUser(auth.username);
      setHttpAuthPass(auth.password);
    } else {
      setHttpAuthEnabled(false);
      setHttpAuthUser("");
      setHttpAuthPass("");
    }
    // Pre-fill Run 2
    const { fileKey: fk2, nodeId: ni2 } = parseFigmaUrl(SAMPLE_RUN_2.figmaUrl);
    extraRunCounter.current = 1;
    setExtraRuns([{
      id: 1,
      label: SAMPLE_RUN_2.label,
      figmaUrl: SAMPLE_RUN_2.figmaUrl,
      figmaFileKey: fk2 ?? "",
      figmaNodeId: ni2 ?? "",
      targetUrl: SAMPLE_RUN_2.targetUrl,
    }]);
  }, [form.deviceProfile]);

  const handleReset = useCallback(() => {
    resetRun();
    setForm(DEFAULT_INPUT);
    setFigmaUrl("");
    setExtraRuns([]);
    setSelectedRunIndex(0);
    setStep("configure");
  }, [resetRun]);

  const handleExcelFileChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      if (file.name.toLowerCase().endsWith(".csv")) {
        const text = await file.text();
        const rows = parseCSV(text).filter((r) => r.some((c) => c.trim()));
        if (rows.length < 2) return;
        const [headers, ...dataRows] = rows;
        setExcelModalData({ headers, previewRows: dataRows.slice(0, 3), allRows: dataRows });
      } else {
        const ExcelJS = (await import("exceljs")).default;
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await file.arrayBuffer());
        const sheet = wb.worksheets[0];
        const raw: string[][] = [];
        sheet.eachRow((row) => {
          // exceljs row.values is 1-indexed; slice(1) drops the leading undefined.
          // Cells may be plain scalars, rich-text objects, hyperlink objects, or
          // formula-result objects — normalise them all to plain trimmed strings.
          // Use Array.from to convert sparse arrays to dense ones so indexOf works.
          const cells = Array.from({ length: (row.values as unknown[]).length - 1 }, (_, i) =>
            excelCellToString((row.values as unknown[])[i + 1]),
          );
          raw.push(cells.map((s) => s.trim()));
        });
        if (raw.length < 2) return;
        const dataRows = raw.slice(1).filter((r) => r.some((c) => c.trim()));
        if (!dataRows.length) return;
        setExcelModalData({ headers: raw[0], previewRows: dataRows.slice(0, 3), allRows: dataRows });
      }
    } catch (err) {
      console.error("Excel parse error", err);
    }
  }, []);

  const handleExcelConfirm = useCallback(async (
    mapping: ColumnMapping,
    headers: string[],
    allRows: string[][],
  ) => {
    setExcelModalData(null);

    const colIdx = (col: string | null) => (col ? headers.indexOf(col) : -1);
    const labelIdx = colIdx(mapping.label);
    const figmaIdx = colIdx(mapping.figmaUrl);
    const targetIdx = colIdx(mapping.targetUrl);

    console.log("[Excel Import] headers:", headers);
    console.log("[Excel Import] mapping → figmaIdx:", figmaIdx, "targetIdx:", targetIdx, "labelIdx:", labelIdx);
    console.log("[Excel Import] allRows:", allRows);

    const inputs: VisualDetectorInput[] = allRows
      .map((row) => {
        const figmaUrlStr = figmaIdx >= 0 ? (row[figmaIdx] ?? "").trim() : "";
        const { fileKey, nodeId } = parseFigmaUrl(figmaUrlStr);
        const targetUrl = (targetIdx >= 0 ? (row[targetIdx] ?? "") : "").trim();
        const label = (labelIdx >= 0 ? (row[labelIdx] ?? "") : "").trim();
        console.log("[Excel Import] row →", { figmaUrlStr, fileKey, nodeId, targetUrl, label });
        return {
          ...form,
          figmaFileKey: fileKey ?? "",
          figmaNodeId: nodeId ?? "",
          targetUrl,
          label: label || undefined,
        };
      })
      // Only drop rows that are completely unusable (no Figma file key or no target URL).
      // Missing node-id is allowed through so the run surfaces a real error instead of
      // silently disappearing.
      .filter((i) => i.figmaFileKey && i.targetUrl);

    console.log("[Excel Import] valid inputs:", inputs.length, inputs);

    if (!inputs.length) {
      const rowReasons = allRows.map((row, i) => {
        const figmaRaw = figmaIdx >= 0 ? (row[figmaIdx] ?? "") : "";
        const targetRaw = targetIdx >= 0 ? (row[targetIdx] ?? "") : "";
        const { fileKey } = parseFigmaUrl(figmaRaw);
        const reasons: string[] = [];
        if (!figmaRaw) reasons.push("Figma URL cell is empty");
        else if (!fileKey) reasons.push(`Figma URL has no file key — expected figma.com/design/<KEY>/… or figma.com/file/<KEY>/…`);
        if (!targetRaw) reasons.push("Target URL cell is empty");
        return { row: i + 1, figmaRaw, reasons };
      });
      console.error("[Excel Import] No usable rows:", rowReasons);
      const lines = rowReasons
        .filter((r) => r.reasons.length > 0)
        .map((r) => {
          const urlSnippet = r.figmaRaw ? ` (read: "${r.figmaRaw.slice(0, 80)}")` : "";
          return `Row ${r.row}: ${r.reasons.join("; ")}${urlSnippet}`;
        });
      setExcelImportError(
        lines.length
          ? lines.join("\n")
          : "No rows passed validation. Ensure Figma URLs follow the format: https://figma.com/design/<KEY>/…",
      );
      return;
    }
    setExcelImportError(null);

    // Update primary run display card
    const firstFigmaUrl = figmaIdx >= 0 ? (allRows[0]?.[figmaIdx] ?? "") : "";
    setFigmaUrl(firstFigmaUrl);
    setForm((prev) => ({ ...prev, ...inputs[0] }));

    // Populate extra-run display cards
    extraRunCounter.current = inputs.length - 1;
    setExtraRuns(
      inputs.slice(1).map((inp, i) => ({
        id: i + 1,
        label: inp.label ?? "",
        figmaUrl: "",
        figmaFileKey: inp.figmaFileKey,
        figmaNodeId: inp.figmaNodeId,
        targetUrl: inp.targetUrl,
      })),
    );

    // Auto-start all runs
    const httpAuth =
      httpAuthEnabled && httpAuthUser.trim()
        ? { username: httpAuthUser.trim(), password: httpAuthPass }
        : undefined;

    setSelectedRunIndex(0);
    await run(
      inputs.map((i) => ({ ...i, httpAuth })),
      { model: llmPicker.model, temperature: llmPicker.temperature },
    );
  }, [form, httpAuthEnabled, httpAuthUser, httpAuthPass, llmPicker, run]);

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div
              className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}
            >
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">Visual Xi</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            Figma-to-live visual comparison with AI-powered design analysis
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* LLM Settings popover */}
          {status === "idle" && (
            <div className="relative" ref={settingsRef}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowSettings((v) => !v)}
                className={showSettings ? "border-primary text-primary" : ""}
              >
                <LLMStatusDot providerId={llmPicker.providerId} model={llmPicker.model} icon="settings" />
                <span className="ml-1.5">{llmPicker.model || "LLM Settings"}</span>
              </Button>
              {showSettings && (
                <div className="absolute right-0 top-full mt-2 z-50 w-80 rounded-xl border bg-card shadow-lg p-4">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">
                    LLM Configuration
                  </p>
                  <LLMProviderModelPicker
                    value={llmPicker}
                    onChange={setLlmPicker}
                  />
                </div>
              )}
            </div>
          )}

          {(step === "results" || status === "error") && (
            <Button variant="outline" size="sm" onClick={handleReset} className="gap-1.5">
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              New Run
            </Button>
          )}
        </div>
      </div>

      {/* Stepper */}
      <StepperBar current={step} onStepClick={setStep} />

      {/* Step: Configure */}
      {step === "configure" && (
        <div className="space-y-5">
          {/* ── Device selector + Load Sample ── */}
          <div className="rounded-xl border p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Device Profile</h2>
              <div className="flex items-center gap-2">
                <input
                  ref={excelInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={handleExcelFileChange}
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => excelInputRef.current?.click()}
                  className="gap-1.5 text-xs"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload Design Excel
                </Button>
                <button
                  type="button"
                  onClick={loadSample}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 dark:text-indigo-400 dark:bg-indigo-950/30 dark:hover:bg-indigo-900/40 transition-colors"
                >
                  <FlaskConical className="w-3.5 h-3.5" />
                  Load Sample
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    deviceProfile: "desktop",
                    mobileMode: undefined,
                    cloudPlatform: undefined,
                    cloudDeviceId: undefined,
                  }))
                }
                className={cn(
                  "flex items-center gap-3 p-4 rounded-xl border-2 transition-all",
                  form.deviceProfile === "desktop"
                    ? "border-primary bg-primary/5 shadow-sm"
                    : "border-border hover:border-primary/30 hover:bg-muted/50",
                )}
              >
                <div className={cn(
                  "w-10 h-10 rounded-lg flex items-center justify-center",
                  form.deviceProfile === "desktop"
                    ? "bg-primary/10 text-primary"
                    : "bg-muted text-muted-foreground",
                )}>
                  <Monitor className="w-5 h-5" />
                </div>
                <div className="text-left">
                  <p className={cn(
                    "text-sm font-semibold",
                    form.deviceProfile === "desktop" ? "text-primary" : "text-foreground",
                  )}>Desktop</p>
                  <p className="text-xs text-muted-foreground">Browser viewport (1920 x 1080)</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    deviceProfile: "mobile",
                    mobileMode: "browser-responsive",
                    cloudPlatform: undefined,
                    cloudDeviceId: undefined,
                  }))
                }
                className={cn(
                  "flex items-center gap-3 p-4 rounded-xl border-2 transition-all",
                  form.deviceProfile === "mobile"
                    ? "border-primary bg-primary/5 shadow-sm"
                    : "border-border hover:border-primary/30 hover:bg-muted/50",
                )}
              >
                <div className={cn(
                  "w-10 h-10 rounded-lg flex items-center justify-center",
                  form.deviceProfile === "mobile"
                    ? "bg-primary/10 text-primary"
                    : "bg-muted text-muted-foreground",
                )}>
                  <Smartphone className="w-5 h-5" />
                </div>
                <div className="text-left">
                  <p className={cn(
                    "text-sm font-semibold",
                    form.deviceProfile === "mobile" ? "text-primary" : "text-foreground",
                  )}>Mobile</p>
                  <p className="text-xs text-muted-foreground">Responsive or real cloud device</p>
                </div>
              </button>
            </div>

            {/* ── Mobile sub-options ── */}
            {form.deviceProfile === "mobile" && (
              <div className="space-y-4 animate-in slide-in-from-top-2 duration-200">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        mobileMode: "browser-responsive",
                        cloudPlatform: undefined,
                        cloudDeviceId: undefined,
                      }))
                    }
                    className={cn(
                      "flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold border-2 transition-all",
                      form.mobileMode === "browser-responsive"
                        ? "bg-primary/10 border-primary/40 text-primary"
                        : "bg-card border-border text-muted-foreground hover:border-primary/20",
                    )}
                  >
                    <Monitor className="w-4 h-4" />
                    Browser Responsive
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForm((f) => ({ ...f, mobileMode: "cloud-device", cloudPlatform: "android", cloudBrowser: "chrome" as const }));
                      fetchCloudDevices("android");
                    }}
                    className={cn(
                      "flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold border-2 transition-all",
                      form.mobileMode === "cloud-device"
                        ? "bg-primary/10 border-primary/40 text-primary"
                        : "bg-card border-border text-muted-foreground hover:border-primary/20",
                    )}
                  >
                    <Cloud className="w-4 h-4" />
                    Cloud Device
                  </button>
                </div>

                {/* Cloud device: TestMu AI warning or platform/device/browser pickers */}
                {form.mobileMode === "cloud-device" && (
                  <div className="animate-in slide-in-from-top-1 duration-200">
                    {!hasLambdaTest ? (
                      <div className="flex items-start gap-3 p-3 rounded-lg border border-amber-200 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20">
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                        <div>
                          <p className="text-sm font-medium text-amber-700 dark:text-amber-300">
                            TestMu AI not configured
                          </p>
                          <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                            Go to{" "}
                            <a href="/integrations" className="underline font-medium">
                              Integrations
                            </a>{" "}
                            to add your TestMu AI credentials before using cloud device testing.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-3">
                        {/* Platform selector */}
                        <div className="space-y-1.5">
                          <Label className="text-xs">Platform</Label>
                          <div className="flex items-center bg-muted rounded-lg p-0.5 h-9">
                            <button
                              type="button"
                              onClick={() => {
                                setForm((f) => ({ ...f, cloudPlatform: "android", cloudDeviceId: undefined, cloudBrowser: "chrome" as const }));
                                fetchCloudDevices("android");
                              }}
                              className={cn(
                                "flex-1 px-3 py-1.5 rounded-md text-xs font-semibold transition-all",
                                form.cloudPlatform === "android"
                                  ? "bg-card text-green-700 dark:text-green-400 shadow-sm"
                                  : "text-muted-foreground hover:bg-card/50",
                              )}
                            >
                              Android
                            </button>
                          </div>
                        </div>

                        {/* Device dropdown */}
                        <div className="space-y-1.5">
                          <Label className="text-xs">Device</Label>
                          <Select
                            value={form.cloudDeviceId ?? ""}
                            onValueChange={(v) => setForm((f) => ({ ...f, cloudDeviceId: v }))}
                          >
                            <SelectTrigger className="h-9 text-xs">
                              <SelectValue placeholder="Select device..." />
                            </SelectTrigger>
                            <SelectContent>
                              {cloudDevices.map((d) => (
                                <SelectItem key={d.id} value={d.id} className="text-xs">
                                  {d.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Browser indicator */}
                        <div className="space-y-1.5">
                          <Label className="text-xs">Browser</Label>
                          <div className="h-9 px-3 flex items-center rounded-md text-xs font-semibold bg-muted text-muted-foreground">
                            Chrome
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── Warnings ── */}
          {!hasFigma && (
            <div className="flex items-start gap-3 p-3 rounded-lg border border-destructive/30 bg-destructive/5">
              <AlertTriangle className="w-4 h-4 text-destructive mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-medium text-destructive">
                  Figma token not configured
                </p>
                <p className="text-xs text-destructive/80 mt-0.5">
                  Go to{" "}
                  <a href="/integrations" className="underline font-medium">
                    Integrations
                  </a>{" "}
                  and connect your Figma account to use Visual Xi.
                </p>
              </div>
            </div>
          )}
          {!llmPicker.providerId && (
            <div className="flex items-start gap-3 p-3 rounded-lg border border-amber-200 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-medium text-amber-700 dark:text-amber-300">
                  No LLM provider configured
                </p>
                <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                  Go to{" "}
                  <a href="/integrations" className="underline font-medium">
                    Integrations
                  </a>{" "}
                  to connect an LLM provider.
                </p>
              </div>
            </div>
          )}

          {/* ── Run Configuration ── */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Eye className="w-4 h-4 text-primary" />
                Run Configuration
              </h2>
              <Button variant="outline" size="sm" onClick={addExtraRun} className="gap-1.5 text-xs">
                <Plus className="w-3.5 h-3.5" />
                Add Run
              </Button>
            </div>

            {/* Primary run (always used for execution) */}
            <div className="rounded-xl border p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="text-xs">Run 1</Badge>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-2 space-y-1.5">
                  <Label>
                    Label <span className="text-muted-foreground font-normal text-xs">(optional)</span>
                  </Label>
                  <Input
                    placeholder="My test run"
                    value={form.label ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
                  />
                </div>
                <div className="md:col-span-5 space-y-1.5">
                  <Label>Figma Design URL</Label>
                  <Input
                    placeholder="https://www.figma.com/design/ABC123/MyFile?node-id=1-234"
                    value={figmaUrl}
                    onChange={(e) => handleFigmaUrlChange(e.target.value)}
                  />
                  {figmaUrl && !form.figmaNodeId && (
                    <p className="text-[11px] text-destructive">
                      No node-id found in URL. Select the specific frame in Figma before copying.
                    </p>
                  )}
                  {figmaUrl && form.figmaFileKey && form.figmaNodeId && (
                    <p className="text-[11px] text-green-600 dark:text-green-400">
                      File: {form.figmaFileKey} | Node: {form.figmaNodeId}
                    </p>
                  )}
                </div>
                <div className="md:col-span-5 space-y-1.5">
                  <Label>Target Site URL</Label>
                  <Input
                    placeholder="https://www.example.com/product-page"
                    value={form.targetUrl}
                    onChange={(e) => setForm((f) => ({ ...f, targetUrl: e.target.value }))}
                  />
                </div>
              </div>
            </div>

            {/* Extra runs — dispatched as a parallel batch alongside Run 1 */}
            {extraRuns.map((er, idx) => (
              <div key={er.id} className="rounded-xl border p-6 space-y-4 animate-in slide-in-from-top-2 duration-200">
                <div className="flex items-center justify-between">
                  <Badge variant="secondary" className="text-xs">Run {idx + 2}</Badge>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => removeExtraRun(er.id)}
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                  <div className="md:col-span-2 space-y-1.5">
                    <Label>
                      Label <span className="text-muted-foreground font-normal text-xs">(optional)</span>
                    </Label>
                    <Input
                      placeholder="My test run"
                      value={er.label}
                      onChange={(e) => updateExtraRun(er.id, "label", e.target.value)}
                    />
                  </div>
                  <div className="md:col-span-5 space-y-1.5">
                    <Label>Figma Design URL</Label>
                    <Input
                      placeholder="https://www.figma.com/design/ABC123/MyFile?node-id=1-234"
                      value={er.figmaUrl}
                      onChange={(e) => updateExtraRun(er.id, "figmaUrl", e.target.value)}
                    />
                    {er.figmaUrl && !er.figmaNodeId && (
                      <p className="text-[11px] text-destructive">
                        No node-id found in URL. Select the specific frame in Figma before copying.
                      </p>
                    )}
                    {er.figmaUrl && er.figmaFileKey && er.figmaNodeId && (
                      <p className="text-[11px] text-green-600 dark:text-green-400">
                        File: {er.figmaFileKey} | Node: {er.figmaNodeId}
                      </p>
                    )}
                  </div>
                  <div className="md:col-span-5 space-y-1.5">
                    <Label>Target Site URL</Label>
                    <Input
                      placeholder="https://www.example.com/product-page"
                      value={er.targetUrl}
                      onChange={(e) => updateExtraRun(er.id, "targetUrl", e.target.value)}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* ── HTTP Basic Auth (optional) ── */}
          <div className="rounded-xl border p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Lock className="w-4 h-4 text-muted-foreground" />
                HTTP Authentication
                <span className="text-muted-foreground font-normal text-xs">(optional)</span>
              </h2>
              <button
                type="button"
                onClick={() => setHttpAuthEnabled(!httpAuthEnabled)}
                className={cn(
                  "relative inline-flex h-5 w-9 items-center rounded-full transition-colors",
                  httpAuthEnabled ? "bg-primary" : "bg-muted",
                )}
              >
                <span className={cn(
                  "inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform shadow-sm",
                  httpAuthEnabled ? "translate-x-4.5" : "translate-x-0.5",
                )} />
              </button>
            </div>
            {httpAuthEnabled && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-in slide-in-from-top-1 duration-200">
                <div className="space-y-1.5">
                  <Label>Username</Label>
                  <Input
                    placeholder="username"
                    value={httpAuthUser}
                    onChange={(e) => setHttpAuthUser(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Password</Label>
                  <div className="relative">
                    <Input
                      type={showHttpPass ? "text" : "password"}
                      placeholder="password"
                      value={httpAuthPass}
                      onChange={(e) => setHttpAuthPass(e.target.value)}
                      className="pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowHttpPass(!showHttpPass)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      {showHttpPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground md:col-span-2">
                  For staging sites behind server-level HTTP Basic Authentication.
                </p>
              </div>
            )}
          </div>

          {/* ── Excel import error ── */}
          {excelImportError && (
            <div className="flex items-start gap-3 p-3 rounded-lg border border-destructive/30 bg-destructive/5">
              <AlertTriangle className="w-4 h-4 text-destructive mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-destructive mb-1">
                  Excel import failed — no valid rows found
                </p>
                <p className="text-xs text-destructive/80 whitespace-pre-line">{excelImportError}</p>
                <p className="text-xs text-destructive/60 mt-1.5">
                  Figma URLs must look like:{" "}
                  <code className="font-mono">
                    https://www.figma.com/design/&lt;KEY&gt;/Name?node-id=1-2
                  </code>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExcelImportError(null)}
                className="text-destructive/60 hover:text-destructive shrink-0"
              >
                <XCircle className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* ── Run ── */}
          <div className="flex justify-end">
            <Button
              onClick={handleRun}
              disabled={!canRun}
              className="gap-2"
            >
              <Play className="w-4 h-4" />
              Run Visual Detection
            </Button>
          </div>
        </div>
      )}

      {/* Step: Running */}
      {step === "running" && (
        <div className="space-y-4">
          <BatchProgressDisplay runs={batchRuns} />
          <div className="flex justify-center">
            <Button variant="outline" size="sm" onClick={cancelRun} className="gap-1.5">
              <XCircle className="w-3.5 h-3.5" />
              Cancel {batchRuns.length > 1 ? "All" : "Run"}
            </Button>
          </div>
        </div>
      )}

      {/* Step: Results */}
      {step === "results" && (
        <BatchResultsDashboard
          runs={batchRuns}
          selectedIndex={selectedRunIndex}
          onSelect={setSelectedRunIndex}
          batchError={error}
        />
      )}

      {/* Excel column mapping modal */}
      {excelModalData && (
        <ExcelImportModal
          headers={excelModalData.headers}
          previewRows={excelModalData.previewRows}
          allRows={excelModalData.allRows}
          onConfirm={handleExcelConfirm}
          onClose={() => setExcelModalData(null)}
        />
      )}
    </div>
  );
}
