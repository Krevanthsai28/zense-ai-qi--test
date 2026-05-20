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
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  startFlowPreview,
  streamFlowPreview,
  getFlowPreview,
  cancelFlowPreview,
  previewArtifactUrl,
  applyFeatureFix,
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

// Module-level cache so switching tabs (Files / Traceability / Flows) does NOT
// re-trigger the preview. The Generation Result tabs use conditional rendering
// which unmounts the component; without this cache the manifest/job state
// would be lost on every switch and `autoStart` could fire a fresh job before
// the disk-backed manifest re-fetch completes.
const previewStateCache = new Map<
  string,
  {
    manifest: PreviewRunManifest | null;
    job: PreviewJobSnapshot | null;
    logs: string[];
    selectedTestIdx: number;
    selectedStepIdx: number;
  }
>();

export function TestFlowsTab({ configId, appUrl, autoStart }: TestFlowsTabProps) {
  const cached = previewStateCache.get(configId);
  const [manifest, setManifest] = useState<PreviewRunManifest | null>(cached?.manifest ?? null);
  const [job, setJob] = useState<PreviewJobSnapshot | null>(cached?.job ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedTestIdx, setSelectedTestIdx] = useState(cached?.selectedTestIdx ?? 0);
  const [selectedStepIdx, setSelectedStepIdx] = useState(cached?.selectedStepIdx ?? 0);
  const [lightbox, setLightbox] = useState<string | null>(null);
  // Recorded walkthrough collapsed by default so the steps + screenshots
  // stay above-the-fold. User-controlled, not cached (always opens fresh).
  const [videoOpen, setVideoOpen] = useState(false);
  // Surface recent server-side log events ("Launching chromium…",
  // "Browser ready — walking N test case(s).", "Navigation failed: …") so
  // the user can see what the preview job is doing while it sets up,
  // instead of just a static "Launching browser…" string.
  const [logs, setLogs] = useState<string[]>(cached?.logs ?? []);
  // True after the initial disk-backed manifest load completes. Gates the
  // auto-start effect so it never fires before we know whether a manifest
  // already exists on disk (avoids duplicate runs on tab switch).
  const [loaded, setLoaded] = useState<boolean>(Boolean(cached));
  const cleanupRef = useRef<(() => void) | null>(null);
  const autoStartedRef = useRef(false);

  // Keep the module-level cache in sync so future remounts see the latest
  // snapshot synchronously (no flicker, no duplicate runs).
  useEffect(() => {
    previewStateCache.set(configId, {
      manifest,
      job,
      logs,
      selectedTestIdx,
      selectedStepIdx,
    });
  }, [configId, manifest, job, logs, selectedTestIdx, selectedStepIdx]);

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
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
      if (cleanupRef.current) cleanupRef.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configId]);

  // Auto-start once when applicable. Guarded by `loaded` so we never start a
  // duplicate run before learning that the previous run's manifest is already
  // on disk.
  useEffect(() => {
    if (!loaded || !autoStart || autoStartedRef.current) return;
    if (manifest || (job && job.status === "running")) return;
    if (!appUrl) return;
    autoStartedRef.current = true;
    void handleStart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, autoStart, appUrl, manifest, job]);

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
        case "log": {
          const msg = (evt as unknown as { message?: string }).message;
          if (msg) setLogs((prev) => [...prev.slice(-9), msg]);
          break;
        }
      }
    });
  }

  async function handleStart() {
    setBusy(true);
    setError(null);
    setLogs([]);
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
  // BDD detection: prefer the manifest flag, fall back to inspecting step
  // text in case the manifest predates the flag. Drives "Tests" → "Scenarios"
  // labelling so the UI matches the generated Gherkin terminology.
  const bddMode = useMemo(() => {
    if (manifest?.bddMode === true) return true;
    if (manifest?.bddMode === false) return false;
    return tests.some((t) =>
      (t.steps || []).some((s) => /^\s*(Given|When|Then|And|But)\b/i.test(s.text || "")),
    );
  }, [manifest, tests]);
  const testNoun = bddMode ? "Scenarios" : "Tests";

  // Run-quality summary. Surfaced as a confidence banner above the
  // scenario list so users have realistic expectations: the upstream
  // test-case generator (DeepSpeci → CaseGeni) writes assertion literals
  // from the requirement, not from the live app, so a portion of every
  // run is expected to be auto-corrected or to need manual review.
  const runStats = useMemo(() => {
    let total = 0;
    let success = 0;
    let error = 0;
    let partial = 0;
    let autoApplied = 0;
    let rewritten = 0;
    for (const t of tests) {
      for (const s of t.steps || []) {
        total++;
        if (s.status === "success") success++;
        else if (s.status === "error") error++;
        else if ((s.status as string) === "partial") partial++;
        if (s.assertion?.autoApplied) autoApplied++;
        if (s.featureRewrite) rewritten++;
      }
    }
    const accuracy = total > 0 ? Math.round((success / total) * 100) : 0;
    return { total, success, error, partial, autoApplied, rewritten, accuracy };
  }, [tests]);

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
        <div className="rounded-lg border border-border bg-muted/20 p-6 text-sm text-muted-foreground space-y-3">
          {job?.currentTestTitle ? (
            <>
              <div className="font-medium text-foreground mb-1">{job.currentTestTitle}</div>
              <div>{job.currentStepText || "Preparing browser…"}</div>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              {logs[logs.length - 1] || "Launching browser…"}
            </div>
          )}
          {logs.length > 0 && (
            <div className="rounded-md border border-border bg-background/60 px-3 py-2 max-h-32 overflow-y-auto">
              {logs.map((m, i) => (
                <div key={i} className="text-[11px] font-mono text-muted-foreground leading-relaxed">
                  {m}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {manifest && tests.length > 0 && (
        <>
          {/* Confidence / disclaimer banner. The LLM walks the script
              against the live app — when the script's literals (error
              messages, button labels, expected text) were generated from
              the requirement spec rather than the real UI, mismatches are
              auto-corrected during the walk. This banner sets the
              expectation that 100% is rarely achievable without at least
              one self-correcting run, and may need manual review. */}
          <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2.5 text-xs dark:border-amber-900/40 dark:bg-amber-900/10">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300 mt-0.5 shrink-0" />
              <div className="space-y-1.5 flex-1">
                <div className="font-semibold text-amber-900 dark:text-amber-200">
                  Script accuracy: ~{runStats.accuracy}% ({runStats.success}/{runStats.total} steps passed cleanly)
                </div>
                <div className="text-amber-900/90 dark:text-amber-100/90 leading-relaxed">
                  Generated test scripts are inferred from the requirement
                  spec, not the live application — so labels, error
                  messages and other literals may not match what the app
                  actually renders. The walk auto-corrects these as it
                  finds them; results above 95% are typical only after at
                  least one self-correcting run. <strong>Manual review of
                  failing or auto-corrected steps is recommended before
                  promoting these tests.</strong>
                </div>
                {(manifest.preWalkRewrites?.length ?? 0) > 0 && (
                  <div className="mt-1 rounded bg-amber-100/60 dark:bg-amber-900/30 px-2 py-1.5 text-[11px] text-amber-900 dark:text-amber-100">
                    <strong>Pre-walk discovery</strong> rewrote{" "}
                    {manifest.preWalkRewrites!.length} step
                    {manifest.preWalkRewrites!.length === 1 ? "" : "s"}{" "}
                    to match the live UI before the walk started — this is why the first run looks closer to 100%.
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-amber-900/80 dark:text-amber-100/80">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    {runStats.success} passed
                  </span>
                  {runStats.partial > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 text-amber-600" />
                      {runStats.partial} partial
                    </span>
                  )}
                  {runStats.error > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 text-rose-600" />
                      {runStats.error} failed
                    </span>
                  )}
                  {runStats.autoApplied > 0 && (
                    <span>· {runStats.autoApplied} assertion auto-corrected</span>
                  )}
                  {runStats.rewritten > 0 && (
                    <span>· {runStats.rewritten} step rewritten to match app</span>
                  )}
                </div>
              </div>
            </div>
          </div>

        <div className="grid grid-cols-12 gap-4">
          {/* Test list (left rail) */}
          <div className="col-span-12 md:col-span-3 rounded-lg border border-border bg-card overflow-hidden">
            <div className="px-3 py-2 border-b border-border text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              {testNoun} ({tests.length})
            </div>
            <div className="max-h-[520px] overflow-y-auto">
              {tests.map((t, i) => (
                <button
                  key={`${t.id || 'tc'}-${i}`}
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

                {/* Inline video playback (only present when `recordVideo` was
                    enabled on the flow-preview config — Playwright writes a
                    .webm per test that we serve from /api/preview/files).
                    Collapsed by default to keep the steps + screenshots in
                    view; the user opens it on demand. */}
                {selectedTest.videoFile && manifest && (
                  <div className="rounded-lg border border-border bg-card">
                    <button
                      type="button"
                      onClick={() => setVideoOpen((v) => !v)}
                      className="w-full flex items-center justify-between px-3 py-2 hover:bg-muted/30 transition-colors"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                        {videoOpen ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        <Video className="w-3.5 h-3.5" />
                        Recorded walkthrough
                      </div>
                      {videoOpen && (
                        <a
                          href={previewArtifactUrl(
                            manifest.relUrl,
                            "tests",
                            selectedTest.dirName || String(selectedTest.id || `t${selectedTest.index}`),
                            selectedTest.videoFile,
                          )}
                          download
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                        >
                          Download .webm
                        </a>
                      )}
                    </button>
                    {videoOpen && (
                      <div className="px-3 pb-3">
                        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                        <video
                          key={selectedTest.videoFile}
                          src={previewArtifactUrl(
                            manifest.relUrl,
                            "tests",
                            selectedTest.dirName || String(selectedTest.id || `t${selectedTest.index}`),
                            selectedTest.videoFile,
                          )}
                          controls
                          preload="metadata"
                          className="w-full rounded-md border border-border bg-black"
                        />
                      </div>
                    )}
                  </div>
                )}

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
                        {selectedStep.featureRewrite && (
                          <div className="rounded-md border border-sky-300 bg-sky-50/60 px-3 py-2 text-xs text-sky-900 dark:border-sky-900/40 dark:bg-sky-900/10 dark:text-sky-200 space-y-1">
                            <div className="font-semibold flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Test script updated to match application flow
                            </div>
                            <div>
                              {selectedStep.featureRewrite.kind === "credentials"
                                ? "The step did not specify exact credentials, so the configured demo creds were used and embedded into the .feature line."
                                : "The .feature line was rewritten to match the application's actual behavior."}
                            </div>
                            <div className="font-mono text-[11px] mt-1 bg-background/60 rounded px-2 py-1 break-words">
                              {selectedStep.featureRewrite.newStepText}
                            </div>
                          </div>
                        )}
                        {selectedStep.assertion && selectedStep.assertion.autoApplied && (
                          <div className="rounded-md border border-emerald-300 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/40 dark:bg-emerald-900/10 dark:text-emerald-200 space-y-1">
                            <div className="font-semibold flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Assertion auto-corrected
                            </div>
                            <div>
                              The script asserted{" "}
                              <span className="font-mono text-rose-700 dark:text-rose-300">
                                &ldquo;{selectedStep.assertion.expected}&rdquo;
                              </span>{" "}
                              but the page actually showed{" "}
                              <span className="font-mono text-emerald-700 dark:text-emerald-300">
                                &ldquo;{(selectedStep.assertion.actual || "").split(" | ")[0]}&rdquo;
                              </span>
                              . The <code>.feature</code> file has been updated; re-run the preview to verify.
                            </div>
                          </div>
                        )}
                        {selectedStep.assertion && !selectedStep.assertion.autoApplied && selectedTest.sourceFile && (
                          <AssertionFixPanel
                            configId={configId}
                            sourceFile={selectedTest.sourceFile}
                            stepText={selectedStep.text}
                            assertion={selectedStep.assertion}
                            onApplied={() => {
                              // Mark the step as fixed locally so the user
                              // sees immediate feedback. A re-run will then
                              // verify against the updated .feature.
                              setManifest((m) => {
                                if (!m) return m;
                                const next = { ...m, tests: m.tests.map((t, ti) => {
                                  if (ti !== selectedTestIdx) return t;
                                  return {
                                    ...t,
                                    steps: t.steps.map((s, si) =>
                                      si === selectedStepIdx ? { ...s, assertion: undefined } : s,
                                    ),
                                  };
                                }) };
                                return next;
                              });
                            }}
                          />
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
        </>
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

/**
 * AssertionFixPanel — shown when a step has a failing `assert` action.
 * The user sees the literal that was expected vs the page's actual text
 * (with a closest-match suggestion for `containsText` mismatches) and can
 * click "Apply Fix" to rewrite the .feature file with the real value.
 */
function AssertionFixPanel({
  configId,
  sourceFile,
  stepText,
  assertion,
  onApplied,
}: {
  configId: string;
  sourceFile: string;
  stepText: string;
  assertion: NonNullable<PreviewStepArtifact["assertion"]>;
  onApplied: () => void;
}) {
  // Default the suggested replacement to whatever the page actually showed
  // — the user can edit it before applying. We try to find the quoted
  // segment of the original step (the literal we asserted on) and offer
  // to replace it; if there's no quoted segment we fall back to a
  // full-step rewrite.
  const quotedMatch = stepText.match(/(["'])(.*?)\1/);
  const oldLiteral = quotedMatch?.[2] ?? assertion.expected;
  const [draft, setDraft] = useState(assertion.actual.split(" | ")[0] || assertion.actual);
  const [applying, setApplying] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const handleApply = async () => {
    setApplying(true);
    setResult(null);
    try {
      // We rewrite the entire step line: replace the OLD quoted literal in
      // the step text with the user-edited draft, then patch the .feature
      // file's matching line.
      const newStepText = quotedMatch
        ? stepText.replace(quotedMatch[0], `${quotedMatch[1]}${draft}${quotedMatch[1]}`)
        : stepText.replace(oldLiteral, draft);
      const r = await applyFeatureFix(configId, {
        file: sourceFile,
        oldText: stepText,
        newText: newStepText,
      });
      if (r.success) {
        setResult({ ok: true, message: "Feature file updated. Re-run the preview to verify." });
        onApplied();
      } else {
        setResult({ ok: false, message: r.error || "Failed to apply fix." });
      }
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : String(e) });
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="rounded-md border border-amber-300 bg-amber-50/60 px-3 py-2.5 text-xs space-y-2 dark:border-amber-900/40 dark:bg-amber-900/10">
      <div className="font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
        <AlertTriangle className="w-3.5 h-3.5" /> Assertion mismatch — suggested fix
      </div>
      <div className="grid grid-cols-1 gap-1.5">
        <div>
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Expected</div>
          <div className="font-mono text-[11px] text-rose-700 dark:text-rose-300 break-words">
            {assertion.expected || "(none)"}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Actual on page
          </div>
          <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300 break-words">
            {assertion.actual || "(empty)"}
          </div>
        </div>
      </div>
      <div>
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-0.5">
          Rewrite the asserted text as:
        </div>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={2}
          className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-[11px] focus:outline-none focus:ring-1 focus:ring-primary"
        />
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="default" disabled={applying || !draft.trim()} onClick={handleApply}>
          {applying ? (
            <>
              <Loader2 className="w-3 h-3 mr-1 animate-spin" /> Applying…
            </>
          ) : (
            "Apply Fix"
          )}
        </Button>
        {result && (
          <span
            className={cn(
              "text-[11px]",
              result.ok ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300",
            )}
          >
            {result.message}
          </span>
        )}
      </div>
    </div>
  );
}
