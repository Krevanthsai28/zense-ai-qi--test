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
import { useVisualDetector } from "../hooks/use-visual-detector";
import { AIAnalysisPanel } from "./AIAnalysisPanel";
import { VisualEyesPanel } from "./VisualEyesPanel";
import { getAgentIcon } from "../../agent-icons";
import type {
  VisualDetectorInput,
  WizardStep,
  ProgressEvent,
  AIAnalysis,
} from "../types";

// ─── Figma URL Parser ──────────────────────────────────────────────────────

function parseFigmaUrl(url: string): {
  fileKey: string | null;
  nodeId: string | null;
} {
  try {
    const u = new URL(url);
    const pathParts = u.pathname.split("/");
    // URL format: /design/<fileKey>/... or /file/<fileKey>/...
    const designIdx = pathParts.indexOf("design");
    const fileIdx = pathParts.indexOf("file");
    const idx = designIdx !== -1 ? designIdx : fileIdx;
    const fileKey = idx !== -1 ? pathParts[idx + 1] ?? null : null;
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
  label: "MK Product Page",
  figmaUrl:
    "https://www.figma.com/design/1VU55sAh7dj5hk7Fuc5A1k/MK-Sample?node-id=1-1127&t=RAHoSIdV77syHNfN-0",
  targetUrl:
    "https://www.michaelkors.global/in/en/nolita-medium-signature-logo-print-denim-convertible-shoulder-bag/30S6GY5L2C.html?dwvar_30S6GY5L2C_color=3765",
};

const SAMPLE_MOBILE = {
  label: "MK Product Page (Mobile)",
  figmaUrl:
    "https://www.figma.com/design/ZKO4sFq7ftdOMDp7KBEP6A/SS26?node-id=14075-22712&t=g9rhDx50MnKoUBc3-0",
  targetUrl:
    "https://www.michaelkors.global/in/en/nolita-medium-signature-logo-print-denim-convertible-shoulder-bag/30S6GY5L2C.html?dwvar_30S6GY5L2C_color=3765",
};

// ─── Stepper ────────────────────────────────────────────────────────────────

const WIZARD_STEPS: Array<{ key: WizardStep; label: string }> = [
  { key: "configure", label: "Configure" },
  { key: "review", label: "Review" },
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

function ProgressDisplay({ progress }: { progress: ProgressEvent }) {
  return (
    <div className="space-y-6 py-8">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="w-12 h-12 text-primary animate-spin" />
        <div className="text-center">
          <p className="text-lg font-semibold">{progress.message || "Processing..."}</p>
          <p className="text-sm text-muted-foreground mt-1">
            Stage: {progress.stage || "initializing"}
          </p>
        </div>
      </div>
      <div className="w-full max-w-md mx-auto">
        <div className="h-2 bg-muted rounded-full overflow-hidden">
          <div
            className="h-full bg-primary rounded-full transition-all duration-500"
            style={{ width: `${progress.percent}%` }}
          />
        </div>
        <p className="text-xs text-muted-foreground text-center mt-2">
          {progress.percent}% complete
        </p>
      </div>
    </div>
  );
}

// ─── Results Dashboard ──────────────────────────────────────────────────────

function ResultsDashboard({
  result,
  error,
  figmaFileKey,
  figmaNodeId,
  deviceProfile,
  mobileMode,
  cloudDeviceId,
}: {
  result: ReturnType<typeof useVisualDetector>["result"];
  error: string | null;
  figmaFileKey?: string;
  figmaNodeId?: string;
  deviceProfile?: "desktop" | "mobile";
  mobileMode?: string;
  cloudDeviceId?: string;
}) {
  const [tab, setTab] = useState<"analysis" | "neural" | "report">("analysis");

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
  const AGENT_API = process.env.NEXT_PUBLIC_VISUAL_DETECTOR_URL ?? "http://localhost:8013";
  const reportUrl = `${AGENT_API}/api/reports/${result.run_id}/html`;

  const tabs = [
    { id: "analysis" as const, label: "AI Analysis" },
    { id: "neural" as const, label: "Neural Analysis" },
    { id: "report" as const, label: "Playwright Report" },
  ];

  return (
    <div className="space-y-4">
      {/* Tab bar */}
      <div className="flex gap-1 border-b">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "px-4 py-2 text-sm font-medium border-b-2 transition-colors",
              tab === t.id
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* AI Analysis tab */}
      {tab === "analysis" && analysis && (
        <AIAnalysisPanel analysis={analysis} />
      )}
      {tab === "analysis" && !analysis && (
        <p className="text-sm text-muted-foreground py-4">
          AI analysis data not available for this run.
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
                <p className="text-xs text-muted-foreground">Result</p>
                <Badge
                  className={cn(
                    "mt-1",
                    summary.result === "PASSED"
                      ? "bg-green-500 text-white"
                      : "bg-red-500 text-white",
                  )}
                >
                  {summary.result}
                </Badge>
              </div>
              <div className="p-4 rounded-lg border">
                <p className="text-xs text-muted-foreground">Tests</p>
                <p className="text-2xl font-bold mt-1">{summary.totalTests}</p>
              </div>
              <div className="p-4 rounded-lg border">
                <p className="text-xs text-muted-foreground">Passed</p>
                <p className="text-2xl font-bold text-green-600 mt-1">
                  {summary.passed}
                </p>
              </div>
              <div className="p-4 rounded-lg border">
                <p className="text-xs text-muted-foreground">Duration</p>
                <p className="text-2xl font-bold mt-1">
                  {((summary.durationMs || 0) / 1000).toFixed(1)}s
                </p>
              </div>
            </div>
          )}

          {/* Playwright HTML report iframe */}
          <div className="rounded-xl border overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2 bg-muted/50 border-b">
              <span className="text-xs font-medium text-muted-foreground">Playwright HTML Report</span>
              <button
                onClick={() => window.open(reportUrl, "_blank")}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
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

// ─── AI Analysis Summary ────────────────────────────────────────────────────

function AIAnalysisSummary({ analysis }: { analysis?: AIAnalysis | null }) {
  if (!analysis) {
    return (
      <p className="text-sm text-muted-foreground py-4">
        AI analysis data not available for this run.
      </p>
    );
  }

  const sections = [
    {
      key: "narration",
      label: "Visual Diff",
      available: !!analysis.narration,
      score: analysis.narration?.overallFidelity,
    },
    {
      key: "compliance",
      label: "Compliance",
      available: !!analysis.compliance,
      score: analysis.compliance?.overallScore,
    },
    {
      key: "components",
      label: "Components",
      available: !!analysis.components,
      score: analysis.components?.overallComponentScore,
    },
    {
      key: "designTokens",
      label: "Design Tokens",
      available: !!analysis.designTokens,
      score: analysis.designTokens?.summary?.tokenCoverage
        ? Math.round(analysis.designTokens.summary.tokenCoverage * 100)
        : undefined,
    },
    {
      key: "accessibility",
      label: "Accessibility",
      available: !!analysis.accessibility,
      score: analysis.accessibility?.overallScore,
    },
    {
      key: "cssFixes",
      label: "CSS Fixes",
      available: !!analysis.cssFixes,
      score: undefined,
    },
  ];

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
      {sections.map((s) => (
        <div
          key={s.key}
          className={cn(
            "p-4 rounded-lg border",
            s.available ? "bg-card" : "bg-muted/30 opacity-60",
          )}
        >
          <p className="text-xs text-muted-foreground">{s.label}</p>
          {s.score !== undefined ? (
            <p
              className={cn(
                "text-2xl font-bold mt-1",
                s.score >= 80
                  ? "text-green-600"
                  : s.score >= 50
                    ? "text-amber-600"
                    : "text-red-600",
              )}
            >
              {s.score}%
            </p>
          ) : (
            <p className="text-sm mt-1 text-muted-foreground">
              {s.available ? "Available" : "Not run"}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

// ─── Main Workspace ─────────────────────────────────────────────────────────

export function VisualDetectorWorkspace() {
  const {
    status,
    progress,
    result,
    error,
    run,
    reset: resetRun,
  } = useVisualDetector();
  const { Icon, gradient } = getAgentIcon("visual-detector");

  // Wizard
  const [step, setStep] = useState<WizardStep>("configure");
  const [form, setForm] = useState<VisualDetectorInput>(DEFAULT_INPUT);
  const [figmaUrl, setFigmaUrl] = useState("");
  const [httpAuthEnabled, setHttpAuthEnabled] = useState(false);
  const [httpAuthUser, setHttpAuthUser] = useState("");
  const [httpAuthPass, setHttpAuthPass] = useState("");
  const [showHttpPass, setShowHttpPass] = useState(false);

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
    if (status === "complete" || status === "error") setStep("results");
  }, [status]);

  const cloudDeviceValid =
    form.mobileMode !== "cloud-device" ||
    (hasLambdaTest && form.cloudPlatform && form.cloudDeviceId);

  const canRun =
    hasFigma &&
    form.figmaFileKey &&
    form.figmaNodeId &&
    form.targetUrl &&
    llmPicker.providerId &&
    cloudDeviceValid;

  const handleRun = useCallback(async () => {
    const input = {
      ...form,
      httpAuth: httpAuthEnabled && httpAuthUser.trim()
        ? { username: httpAuthUser.trim(), password: httpAuthPass }
        : undefined,
    };
    await run(input, {
      model: llmPicker.model,
      temperature: llmPicker.temperature,
    });
  }, [form, httpAuthEnabled, httpAuthUser, httpAuthPass, llmPicker, run]);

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
    const auth = "httpAuth" in sample ? (sample as Record<string, unknown>).httpAuth as { username?: string; password?: string } : null;
    if (auth) {
      setHttpAuthEnabled(true);
      setHttpAuthUser(auth.username ?? "");
      setHttpAuthPass(auth.password ?? "");
    } else {
      setHttpAuthEnabled(false);
      setHttpAuthUser("");
      setHttpAuthPass("");
    }
  }, [form.deviceProfile]);

  const handleReset = useCallback(() => {
    resetRun();
    setForm(DEFAULT_INPUT);
    setFigmaUrl("");
    setStep("configure");
  }, [resetRun]);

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
            <h1 className="text-2xl font-semibold">Visual Detector</h1>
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
          {/* ── Top bar: Device toggle + Load Sample ── */}
          <div className="flex items-center justify-between">
            <div className="flex items-center bg-muted rounded-lg p-0.5">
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
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all",
                  form.deviceProfile === "desktop"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-card/50",
                )}
              >
                <Monitor className="w-3.5 h-3.5" />
                Desktop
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
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all",
                  form.deviceProfile === "mobile"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-card/50",
                )}
              >
                <Smartphone className="w-3.5 h-3.5" />
                Mobile
              </button>
            </div>
            <button
              type="button"
              onClick={loadSample}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 dark:text-indigo-400 dark:bg-indigo-950/30 dark:hover:bg-indigo-900/40 transition-colors"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              Load Sample
            </button>
          </div>

          {/* ── Mobile sub-options (responsive vs cloud) ── */}
          {form.deviceProfile === "mobile" && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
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
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all",
                    form.mobileMode === "browser-responsive"
                      ? "bg-primary/10 border-primary/30 text-primary"
                      : "bg-card border-border text-muted-foreground hover:border-primary/20",
                  )}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  Browser Responsive
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setForm((f) => ({ ...f, mobileMode: "cloud-device", cloudPlatform: "android", cloudBrowser: "chrome" as const }));
                    fetchCloudDevices("android");
                  }}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all",
                    form.mobileMode === "cloud-device"
                      ? "bg-primary/10 border-primary/30 text-primary"
                      : "bg-card border-border text-muted-foreground hover:border-primary/20",
                  )}
                >
                  <Cloud className="w-3.5 h-3.5" />
                  Cloud Device
                </button>
              </div>

              {/* Cloud device: LambdaTest warning or platform/device pickers */}
              {form.mobileMode === "cloud-device" && (
                <div className="animate-in slide-in-from-top-1 duration-200">
                  {!hasLambdaTest ? (
                    <div className="flex items-start gap-3 p-3 rounded-lg border border-amber-200 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20">
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                      <div>
                        <p className="text-sm font-medium text-amber-700 dark:text-amber-300">
                          LambdaTest not configured
                        </p>
                        <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                          Go to{" "}
                          <a href="/integrations" className="underline font-medium">
                            Integrations
                          </a>{" "}
                          to add your LambdaTest credentials before using cloud device testing.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 flex-wrap">
                      {/* Platform selector — iOS disabled pending LambdaTest WebKit fixes */}
                      <div className="flex items-center bg-muted rounded-lg p-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setForm((f) => ({ ...f, cloudPlatform: "android", cloudDeviceId: undefined, cloudBrowser: "chrome" as const }));
                            fetchCloudDevices("android");
                          }}
                          className={cn(
                            "px-3 py-1.5 rounded-md text-xs font-semibold transition-all",
                            form.cloudPlatform === "android"
                              ? "bg-card text-green-700 dark:text-green-400 shadow-sm"
                              : "text-muted-foreground hover:bg-card/50",
                          )}
                        >
                          Android
                        </button>
                      </div>

                      {/* Device dropdown */}
                      {form.cloudPlatform && (
                        <div className="flex-1 max-w-xs">
                          <Select
                            value={form.cloudDeviceId ?? ""}
                            onValueChange={(v) => setForm((f) => ({ ...f, cloudDeviceId: v }))}
                          >
                            <SelectTrigger className="h-8 text-xs">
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
                      )}

                      {/* Browser indicator */}
                      {form.cloudPlatform && (
                        <span className="px-3 py-1.5 rounded-md text-xs font-semibold bg-muted text-muted-foreground">
                          Chrome
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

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
                  and connect your Figma account to use Visual Detector.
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

          {/* ── Run Configuration — single row ── */}
          <div className="rounded-xl border p-6 space-y-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Eye className="w-4 h-4 text-primary" />
              Run Configuration
            </h2>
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

          {/* ── Next ── */}
          <div className="flex justify-end">
            <Button
              onClick={() => setStep("review")}
              disabled={!canRun}
              className="gap-2"
            >
              Review & Run
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Step: Review */}
      {step === "review" && (
        <div className="space-y-6">
          <div className="rounded-xl border p-6 space-y-3">
            <h2 className="text-sm font-semibold">Review Configuration</h2>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Figma</p>
                <p className="font-mono text-xs mt-0.5 truncate">{form.figmaFileKey} / {form.figmaNodeId}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Target URL</p>
                <p className="text-xs mt-0.5 truncate">{form.targetUrl}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Device</p>
                <p className="text-xs mt-0.5 capitalize">
                  {form.deviceProfile}
                  {form.deviceProfile === "mobile" && form.mobileMode && (
                    <span className="text-muted-foreground">
                      {" "}
                      ({form.mobileMode === "cloud-device"
                        ? `Cloud — ${form.cloudPlatform ?? ""} ${form.cloudDeviceId ?? ""} (${form.cloudBrowser ?? "chrome"})`
                        : "Browser Responsive"})
                    </span>
                  )}
                </p>
              </div>
            </div>
            {form.label && (
              <div>
                <p className="text-xs text-muted-foreground">Label</p>
                <p className="text-xs mt-0.5">{form.label}</p>
              </div>
            )}
            <div>
              <p className="text-xs text-muted-foreground">LLM</p>
              <p className="text-xs mt-0.5">
                {llmPicker.model || "Default"} (temp:{" "}
                {llmPicker.temperature ?? 1.0})
              </p>
            </div>
            {httpAuthEnabled && httpAuthUser && (
              <div>
                <p className="text-xs text-muted-foreground">HTTP Auth</p>
                <p className="text-xs mt-0.5">{httpAuthUser} / ********</p>
              </div>
            )}
          </div>

          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep("configure")}>
              Back
            </Button>
            <Button onClick={handleRun} className="gap-2">
              <Play className="w-4 h-4" />
              Run Visual Detection
            </Button>
          </div>
        </div>
      )}

      {/* Step: Running */}
      {step === "running" && <ProgressDisplay progress={progress} />}

      {/* Step: Results */}
      {step === "results" && (
        <ResultsDashboard
          result={result}
          error={error}
          figmaFileKey={form.figmaFileKey}
          figmaNodeId={form.figmaNodeId}
          deviceProfile={form.deviceProfile}
          mobileMode={form.mobileMode}
          cloudDeviceId={form.cloudDeviceId}
        />
      )}
    </div>
  );
}
