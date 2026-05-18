/**
 * TestFlowsTab — third tab in the auto-playpilot Generated Files card.
 *
 * Shows the live-walk preview of test cases against the configured `appUrl`.
 * Each test renders as a timeline of natural-language steps; clicking a step
 * opens before/after screenshots (with locator-highlight overlay when
 * available) and any captured app signals (network, console) for the test.
 *
 * Trigger paths:
 *   - Auto: kicked off by `GenerationResult` after a successful generation
 *     when `config.flowPreview?.autoStart` is true.
 *   - Manual: user clicks "Run Preview" or "Re-run".
 *
 * Storage scope is handled in the service layer via `getScopeHeaders()`.
 */

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Circle,
  AlertTriangle,
  Loader2,
  PlayCircle,
  RotateCw,
  StopCircle,
  Image as ImageIcon,
  Video,
  ExternalLink,
  Globe,
  Terminal as TerminalIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  startFlowPreview,
  streamFlowPreview,
  getFlowPreview,
  cancelFlowPreview,
  previewArtifactUrl,
} from "../services/auto-playpilot.service";
import type {
  PreviewRunManifest,
  PreviewTestResult,
  PreviewStepArtifact,
  PreviewJobSnapshot,
} from "../types";

interface TestFlowsTabProps {
  configId: string;
  appUrl?: string;
  /** When true, kick off the preview automatically if no manifest exists yet. */
  autoStart?: boolean;
}

export function TestFlowsTab({ configId, appUrl, autoStart }: TestFlowsTabProps) {
  const [manifest, setManifest] = useState<PreviewRunManifest | null>(null);
  const [job, setJob] = useState<PreviewJobSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedTestIdx, setSelectedTestIdx] = useState(0);
  const [selectedStepIdx, setSelectedStepIdx] = useState(0);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const autoStartedRef = useRef(false);

  // Initial load: fetch any existing manifest.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await getFlowPreview(configId);
        if (cancelled) return;
        if (res.success) {
          setManifest(res.manifest ?? null);
          setJob(res.job ?? null);
          // If a job is still running on the server, start streaming.
          if (res.job && res.job.status === "running") attachStream();
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
      if (cleanupRef.current) cleanupRef.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configId]);

  // Auto-start once when applicable.
  useEffect(() => {
    if (!autoStart || autoStartedRef.current) return;
    if (manifest || (job && job.status === "running")) return;
    if (!appUrl) return;
    autoStartedRef.current = true;
    void handleStart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, appUrl, manifest, job]);

  function attachStream() {
    if (cleanupRef.current) cleanupRef.current();
    cleanupRef.current = streamFlowPreview(configId, (evt) => {
      switch (evt.type) {
        case "snapshot":
        case "status":
          if ((evt as unknown as { job?: PreviewJobSnapshot }).job) {
            setJob((evt as unknown as { job: PreviewJobSnapshot }).job);
          } else if (evt.type === "status") {
            setJob((prev) =>
              prev
                ? { ...prev, status: (evt.status as PreviewJobSnapshot["status"]) ?? prev.status }
                : prev,
            );
          }
          break;
        case "step-end":
          setJob((prev) =>
            prev
              ? {
                  ...prev,
                  stepsDone:
                    typeof evt.stepsDone === "number" ? (evt.stepsDone as number) : prev.stepsDone,
                  stepsTotal:
                    typeof evt.stepsTotal === "number"
                      ? (evt.stepsTotal as number)
                      : prev.stepsTotal,
                }
              : prev,
          );
          break;
        case "manifest":
          setManifest((evt as unknown as { manifest: PreviewRunManifest }).manifest);
          break;
      }
    });
  }

  async function handleStart() {
    setBusy(true);
    setError(null);
    try {
      const res = await startFlowPreview(configId);
      if (!res.success) {
        setError(res.error || "Failed to start preview");
        return;
      }
      setManifest(null);
      attachStream();
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    await cancelFlowPreview(configId);
  }

  // ── Rendering ──────────────────────────────────────────────────────────

  if (!appUrl) {
    return (
      <div className="flex items-center justify-center min-h-[200px] text-sm text-muted-foreground">
        Provide an App URL in the configuration to enable Test Flow Preview.
      </div>
    );
  }

  const running = job && job.status === "running";
  const tests = manifest?.tests ?? [];
  const selectedTest: PreviewTestResult | undefined = tests[selectedTestIdx];
  const selectedStep: PreviewStepArtifact | undefined = selectedTest?.steps[selectedStepIdx];

  return (
    <div className="space-y-4">
      {/* Header / controls */}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
        <div className="flex items-center gap-2 text-sm">
          {running ? (
            <Loader2 className="w-4 h-4 animate-spin text-primary" />
          ) : manifest ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          ) : (
            <Circle className="w-4 h-4 text-muted-foreground" />
          )}
          <span className="font-medium">
            {running ? "Walking flows…" : manifest ? "Flow preview ready" : "No preview yet"}
          </span>
          {running && job && (
            <span className="text-xs text-muted-foreground">
              {job.stepsDone}/{job.stepsTotal} steps · test {job.testsDone}/{job.testsTotal}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {running ? (
            <Button variant="outline" size="sm" onClick={handleCancel}>
              <StopCircle className="w-4 h-4 mr-1.5" /> Cancel
            </Button>
          ) : (
            <Button size="sm" onClick={handleStart} disabled={busy}>
              {manifest ? (
                <>
                  <RotateCw className="w-4 h-4 mr-1.5" /> Re-run
                </>
              ) : (
                <>
                  <PlayCircle className="w-4 h-4 mr-1.5" /> Run Preview
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-900/20 dark:text-amber-200">
          {error}
        </div>
      )}

      {!manifest && !running && (
        <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          Run a preview to capture screenshots and a step timeline for each test.
        </div>
      )}

      {running && !manifest && (
        <div className="rounded-lg border border-border bg-muted/20 p-6 text-sm text-muted-foreground">
          {job?.currentTestTitle ? (
            <>
              <div className="font-medium text-foreground mb-1">{job.currentTestTitle}</div>
              <div>{job.currentStepText || "Preparing browser…"}</div>
            </>
          ) : (
            "Launching browser…"
          )}
        </div>
      )}

      {manifest && tests.length > 0 && (
        <div className="grid grid-cols-12 gap-4">
          {/* Test list (left rail) */}
          <div className="col-span-12 md:col-span-3 rounded-lg border border-border bg-card overflow-hidden">
            <div className="px-3 py-2 border-b border-border text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Tests ({tests.length})
            </div>
            <div className="max-h-[520px] overflow-y-auto">
              {tests.map((t, i) => (
                <button
                  key={t.id || i}
                  onClick={() => {
                    setSelectedTestIdx(i);
                    setSelectedStepIdx(0);
                  }}
                  className={cn(
                    "w-full text-left px-3 py-2 border-b border-border last:border-b-0 flex items-start gap-2 hover:bg-muted/40 transition-colors",
                    selectedTestIdx === i && "bg-muted/60",
                  )}
                >
                  <StatusIcon status={t.status} className="mt-0.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-foreground truncate">{t.title}</div>
                    <div className="text-[10px] text-muted-foreground">
                      {t.steps.length} steps · {Math.round((t.durationMs || 0) / 1000)}s
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Selected test detail */}
          <div className="col-span-12 md:col-span-9 space-y-3">
            {selectedTest && (
              <>
                <div className="rounded-lg border border-border bg-card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-foreground">{selectedTest.title}</div>
                      {selectedTest.narrative && (
                        <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                          {selectedTest.narrative}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {selectedTest.videoFile && manifest && (
                        <a
                          href={previewArtifactUrl(
                            manifest.relUrl,
                            "tests",
                            selectedTest.dirName || String(selectedTest.id || `t${selectedTest.index}`),
                            selectedTest.videoFile,
                          )}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                        >
                          <Video className="w-3.5 h-3.5" /> Video
                        </a>
                      )}
                      {selectedTest.appSignals && (
                        <span className="text-[10px] text-muted-foreground">
                          <Globe className="inline w-3 h-3 mr-0.5" />
                          {selectedTest.appSignals.networkCount} ·{" "}
                          <TerminalIcon className="inline w-3 h-3 mr-0.5" />
                          {selectedTest.appSignals.consoleCount}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-12 gap-3">
                  {/* Step timeline */}
                  <div className="col-span-12 md:col-span-5 rounded-lg border border-border bg-card overflow-hidden">
                    <div className="px-3 py-2 border-b border-border text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                      Steps ({selectedTest.steps.length})
                    </div>
                    <div className="max-h-[480px] overflow-y-auto">
                      {selectedTest.steps.map((s, i) => (
                        <button
                          key={i}
                          onClick={() => setSelectedStepIdx(i)}
                          className={cn(
                            "w-full text-left px-3 py-2 border-b border-border last:border-b-0 flex items-start gap-2 hover:bg-muted/40 transition-colors",
                            selectedStepIdx === i && "bg-muted/60",
                          )}
                        >
                          <StatusIcon status={s.status} className="mt-0.5 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs text-foreground line-clamp-2">{s.text}</div>
                            <div className="text-[10px] text-muted-foreground mt-0.5">
                              {(() => {
                                const acts = s.actions && s.actions.length > 0
                                  ? s.actions
                                  : s.action ? [s.action] : [];
                                if (acts.length === 0) return "—";
                                if (acts.length === 1) return acts[0].action;
                                return `${acts.length} actions: ${acts.map((a) => a.action).join(" → ")}`;
                              })()}
                              {" · "}{Math.round(s.durationMs)}ms
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Step detail */}
                  <div className="col-span-12 md:col-span-7 rounded-lg border border-border bg-card p-3 space-y-3">
                    {selectedStep ? (
                      <>
                        <div className="text-xs text-muted-foreground uppercase tracking-wide font-semibold">
                          Step {selectedStep.index + 1}
                        </div>
                        <div className="text-sm text-foreground">{selectedStep.text}</div>
                        {(() => {
                          const acts = selectedStep.actions && selectedStep.actions.length > 0
                            ? selectedStep.actions
                            : selectedStep.action ? [selectedStep.action] : [];
                          if (acts.length === 0) return null;
                          return (
                            <div className="rounded-md bg-muted/40 p-2 text-xs space-y-1.5">
                              {acts.map((a, idx) => (
                                <div key={idx} className="font-mono text-[11px]">
                                  {acts.length > 1 && (
                                    <span className="text-muted-foreground mr-1.5">{idx + 1}.</span>
                                  )}
                                  <span className="text-primary">{a.action}</span>
                                  {a.locator && (
                                    <>
                                      {" "}
                                      → <span className="text-foreground">{a.locator}</span>
                                    </>
                                  )}
                                  {a.value && (
                                    <>
                                      {" "}
                                      · <span className="text-muted-foreground">{a.value}</span>
                                    </>
                                  )}
                                  {a.reasoning && (
                                    <div className="mt-0.5 text-[10px] text-muted-foreground italic">
                                      {a.reasoning}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                        {selectedStep.error && (
                          <div className="rounded-md border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs text-rose-900 dark:border-rose-900/40 dark:bg-rose-900/20 dark:text-rose-200">
                            <AlertTriangle className="inline w-3 h-3 mr-1" />
                            {selectedStep.error}
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-2">
                          {manifest &&
                            ["beforeScreenshot", "afterScreenshot"].map((kind) => {
                              const file =
                                kind === "beforeScreenshot"
                                  ? selectedStep.beforeScreenshot
                                  : selectedStep.afterScreenshot;
                              if (!file) return null;
                              const url = previewArtifactUrl(
                                manifest.relUrl,
                                "tests",
                                selectedTest.dirName || String(selectedTest.id || `t${selectedTest.index}`),
                                "steps",
                                String(selectedStep.index).padStart(3, "0"),
                                file,
                              );
                              return (
                                <button
                                  key={kind}
                                  onClick={() => setLightbox(url)}
                                  className="group relative rounded-md overflow-hidden border border-border hover:border-primary transition-colors"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={url}
                                    alt={kind}
                                    className="w-full h-auto object-cover"
                                  />
                                  <div className="absolute top-1 left-1 rounded bg-background/80 px-1.5 py-0.5 text-[10px] font-medium">
                                    {kind === "beforeScreenshot" ? "Before" : "After"}
                                  </div>
                                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors flex items-center justify-center">
                                    <ImageIcon className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                                  </div>
                                </button>
                              );
                            })}
                        </div>
                        {selectedStep.url && (
                          <a
                            href={selectedStep.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                          >
                            <ExternalLink className="w-3 h-3" /> {selectedStep.url}
                          </a>
                        )}
                      </>
                    ) : (
                      <div className="text-xs text-muted-foreground">Select a step</div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Lightbox */}
      {lightbox && (
        <button
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-6"
          onClick={() => setLightbox(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="" className="max-h-full max-w-full rounded-lg shadow-2xl" />
        </button>
      )}
    </div>
  );
}

function StatusIcon({
  status,
  className,
}: {
  status: PreviewStepArtifact["status"] | PreviewTestResult["status"];
  className?: string;
}) {
  if (status === "success") return <CheckCircle2 className={cn("w-3.5 h-3.5 text-emerald-500", className)} />;
  if (status === "error") return <AlertTriangle className={cn("w-3.5 h-3.5 text-rose-500", className)} />;
  if (status === "partial") return <AlertTriangle className={cn("w-3.5 h-3.5 text-amber-500", className)} />;
  if (status === "running") return <Loader2 className={cn("w-3.5 h-3.5 animate-spin text-primary", className)} />;
  return <Circle className={cn("w-3.5 h-3.5 text-muted-foreground", className)} />;
}
