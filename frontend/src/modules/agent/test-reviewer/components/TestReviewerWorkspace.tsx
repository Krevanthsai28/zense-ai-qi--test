"use client";

/**
 * Test Reviewer Workspace
 *
 * Reads CaseGeni's test_cases from pipeline data, evaluates selected policy
 * packs, and surfaces a verdict + per-rule gap report. Integrates with
 * pipeline context for Back-to-Project, save-output, validate, and continue
 * to Auto-PlayPilot.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Info,
  ClipboardCheck,
  FolderOpen,
  ShieldAlert,
  PlayCircle,
  RotateCcw,
  ChevronDown,
  ChevronRight,
  FileSearch,
  Send,
  Wrench,
  Lightbulb,
  Sparkles,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useSector } from "@/modules/sector";
import { usePipelineContext } from "@/modules/project/hooks/use-pipeline-context";
import { resolveAgentRoute, getNextAgentInPipeline, getAgentDisplayName } from "@/modules/project/utils/agent-routes";
import { getAgentIcon } from "../../agent-icons";
import type { CaseGeniResult, TestCase } from "@/modules/agent/casegeni/types";
import { POLICY_PACKS, getPacksForSector } from "../policy/packs";
import { runReview, runReviewWithLLM } from "../services/reviewer.service";
import { KnowledgeBaseMultiSelect, type KnowledgeBase } from "@/components/knowledge";
import { fetchKBProjects } from "@/modules/agent/defect-intelligence/services/defect-intelligence.service";
import { getDefaultLLMConfig } from "@/modules/integrations/services/integration.service";
import type {
  PolicySeverity,
  ReviewMode,
  ReviewVerdict,
  TestReviewerReport,
} from "../types";

// ─── visual helpers ──────────────────────────────────────────────────────────

const SEVERITY_STYLES: Record<PolicySeverity, { label: string; chip: string; icon: typeof AlertTriangle }> = {
  blocker: {
    label: "Blocker",
    chip: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300 border border-red-300 dark:border-red-800",
    icon: ShieldAlert,
  },
  warning: {
    label: "Warning",
    chip: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 border border-amber-300 dark:border-amber-800",
    icon: AlertTriangle,
  },
  info: {
    label: "Info",
    chip: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 border border-blue-300 dark:border-blue-800",
    icon: Info,
  },
};

const VERDICT_STYLES: Record<ReviewVerdict, { label: string; classes: string; icon: typeof CheckCircle2 }> = {
  pass: {
    label: "Pass — suite meets all selected policies",
    classes: "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200",
    icon: CheckCircle2,
  },
  warn: {
    label: "Warn — gaps detected, review recommended",
    classes: "bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200",
    icon: AlertTriangle,
  },
  fail: {
    label: "Fail — blocking gaps, do not promote",
    classes: "bg-red-50 dark:bg-red-950/30 border-red-300 dark:border-red-800 text-red-800 dark:text-red-200",
    icon: XCircle,
  },
};

// ─── component ───────────────────────────────────────────────────────────────

export function TestReviewerWorkspace() {
  const router = useRouter();
  const { sector } = useSector();
  const { Icon, gradient } = getAgentIcon("test-reviewer");
  const {
    context: pipelineContext,
    hydrated,
    backUrl,
    clearContext,
    getInputFromPreviousAgent,
    getOwnOutput,
    getRunHistory,
    saveOutput,
    validateOutput,
  } = usePipelineContext();

  const availablePacks = useMemo(() => getPacksForSector(sector), [sector]);
  const [selectedPackIds, setSelectedPackIds] = useState<string[]>(() =>
    availablePacks.map((p) => p.id),
  );
  const [mode, setMode] = useState<ReviewMode>("advisory");
  const [report, setReport] = useState<TestReviewerReport | null>(null);
  const [testSuite, setTestSuite] = useState<TestCase[]>([]);
  const [running, setRunning] = useState(false);
  const [runStage, setRunStage] = useState<string>("");
  const [runPercent, setRunPercent] = useState<number>(0);
  const [expandedRules, setExpandedRules] = useState<Set<string>>(new Set());
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [useLLM, setUseLLM] = useState(false);
  const [kbProjectIds, setKbProjectIds] = useState<string[]>([]);
  const llmConfig = useMemo(() => getDefaultLLMConfig(), []);
  const hasLoadedViewResults = useRef(false);
  const hasSavedReport = useRef(false);

  // Count of LLM-backed rules across selected packs
  const llmRuleCount = useMemo(() => {
    let count = 0;
    for (const id of selectedPackIds) {
      const pack = availablePacks.find((p) => p.id === id);
      if (!pack) continue;
      count += pack.rules.filter((r) => !!r.llm).length;
    }
    return count;
  }, [selectedPackIds, availablePacks]);

  // Load CaseGeni output from pipeline data.
  // Wait for `hydrated` so the in-memory cache is populated from the backend
  // (avoids a race when landing here from a fresh page load or directly after
  // CaseGeni completion before localStorage has caught up).
  useEffect(() => {
    if (!pipelineContext || !hydrated) return;
    const input = getInputFromPreviousAgent("test-reviewer");
    if (input?.data) {
      const cg = input.data as CaseGeniResult;
      if (Array.isArray(cg.test_cases)) {
        setTestSuite(cg.test_cases);
      }
    }
  }, [pipelineContext, hydrated, getInputFromPreviousAgent]);

  // Restore saved report when launched in viewResults mode
  useEffect(() => {
    if (pipelineContext?.viewResults && !hasLoadedViewResults.current) {
      hasLoadedViewResults.current = true;
      hasSavedReport.current = true;
      const history = getRunHistory("test-reviewer");
      const targetRunId = pipelineContext.selectedRunId;
      const target = targetRunId
        ? history.find((r) => r.runId === targetRunId) ?? null
        : getOwnOutput("test-reviewer");
      if (target?.data) {
        setReport(target.data as TestReviewerReport);
        setSelectedRunId(target.runId || null);
      }
    }
  }, [
    pipelineContext?.viewResults,
    pipelineContext?.selectedRunId,
    getOwnOutput,
    getRunHistory,
  ]);

  const togglePack = (id: string) => {
    setSelectedPackIds((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id],
    );
  };

  const toggleRule = (ruleId: string) => {
    setExpandedRules((prev) => {
      const next = new Set(prev);
      if (next.has(ruleId)) next.delete(ruleId);
      else next.add(ruleId);
      return next;
    });
  };

  const handleRun = useCallback(async () => {
    if (testSuite.length === 0 || selectedPackIds.length === 0) return;
    // Clear the previous report immediately so the progress panel is the only
    // thing visible while re-running (prevents the overlay/flicker the user
    // saw when clicking "Re-run review" with a report still on screen).
    setReport(null);
    setRunning(true);
    setRunPercent(5);
    setRunStage("Loading policy packs…");
    try {
      if (useLLM && llmRuleCount > 0) {
        await new Promise<void>((r) => setTimeout(r, 250));
        setRunPercent(20);
        setRunStage("Running deterministic rules…");
        await new Promise<void>((r) => setTimeout(r, 250));
        if (kbProjectIds.length > 0) {
          setRunPercent(40);
          setRunStage("Retrieving Knowledge Base context…");
          await new Promise<void>((r) => setTimeout(r, 250));
        }
        setRunPercent(60);
        setRunStage(
          kbProjectIds.length > 0
            ? "Evaluating LLM rules with KB grounding…"
            : "Evaluating LLM rules…",
        );
        const result = await runReviewWithLLM({
          testCases: testSuite,
          policyPackIds: selectedPackIds,
          mode,
          useLLM: true,
          kbProjectIds,
        });
        setRunPercent(95);
        setRunStage("Aggregating verdict…");
        await new Promise<void>((r) => setTimeout(r, 200));
        setReport(result);
      } else {
        await new Promise<void>((r) => setTimeout(r, 200));
        setRunPercent(35);
        setRunStage("Running deterministic rules…");
        await new Promise<void>((r) => setTimeout(r, 350));
        setRunPercent(75);
        setRunStage("Aggregating verdict…");
        const result = runReview({
          testCases: testSuite,
          policyPackIds: selectedPackIds,
          mode,
        });
        await new Promise<void>((r) => setTimeout(r, 200));
        setReport(result);
      }
      setRunPercent(100);
      hasSavedReport.current = false;
    } finally {
      setRunning(false);
      setRunStage("");
      setRunPercent(0);
    }
  }, [testSuite, selectedPackIds, mode, useLLM, llmRuleCount, kbProjectIds]);

  // Trigger handleRun once via a flag so callers (e.g. "Enable LLM review"
  // button in RemediationGuide) can flip state and immediately request a re-run
  // on the next render with the new state.
  const pendingRerunRef = useRef(false);
  useEffect(() => {
    if (pendingRerunRef.current && !running) {
      pendingRerunRef.current = false;
      handleRun();
    }
  }, [running, handleRun, useLLM]);

  // Auto-save the report on completion
  useEffect(() => {
    if (report && pipelineContext && !hasSavedReport.current) {
      hasSavedReport.current = true;
      const runId = saveOutput("test-reviewer", report, false);
      if (runId) setSelectedRunId(runId);
    }
  }, [report, pipelineContext, saveOutput]);

  const handleReset = () => {
    setReport(null);
    setSelectedRunId(null);
    hasSavedReport.current = false;
    setExpandedRules(new Set());
  };

  const handleBackToProject = () => {
    if (pipelineContext) {
      clearContext();
      router.push(backUrl);
    }
  };

  // Compute the next agent (whatever it is) following test-reviewer in this pipeline
  const nextAgentId = useMemo(
    () => getNextAgentInPipeline(pipelineContext?.pipelineAgentIds, "test-reviewer"),
    [pipelineContext?.pipelineAgentIds],
  );
  const nextAgentName = nextAgentId ? getAgentDisplayName(nextAgentId) : null;

  const canBlockContinue = mode === "gate" && report?.verdict === "fail";

  return (
    <div className="space-y-6">
      {/* Pipeline context banner */}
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
          {pipelineContext.viewResults && (
            <span className="ml-auto text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
              Viewing saved run
            </span>
          )}
        </div>
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center`}>
              <Icon className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold">Test Reviewer</h1>
          </div>
          <p className="text-sm text-muted-foreground max-w-xl">
            Validates the generated test suite against built-in policy packs
            (REST API, BFSI, HIPAA, UI quality) and surfaces coverage gaps before
            automation. Combines deterministic checks with optional LLM-powered
            review grounded in your Knowledge Base.
          </p>
        </div>
        {report && !pipelineContext?.viewResults && (
          <Button variant="outline" size="sm" onClick={handleReset} className="gap-2">
            <RotateCcw className="w-4 h-4" />
            Re-run
          </Button>
        )}
      </div>

      {/* No upstream data warning (within a pipeline) */}
      {pipelineContext && hydrated && testSuite.length === 0 && !report && (
        <div className="rounded-xl border-2 border-dashed border-border bg-muted/20 p-8 text-center space-y-3">
          <ClipboardCheck className="w-10 h-10 mx-auto text-muted-foreground/50" />
          <p className="font-medium">No test cases available</p>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            Test Reviewer needs CaseGeni output to evaluate. Run CaseGeni in this
            pipeline first, then return here.
          </p>
          <Button variant="outline" onClick={handleBackToProject}>
            Back to Pipeline
          </Button>
        </div>
      )}

      {/* Standalone visit (no pipeline context) — explain how to use it */}
      {!pipelineContext && testSuite.length === 0 && !report && (
        <div className="space-y-6">
          <div className="rounded-xl border-2 border-dashed border-border bg-muted/20 p-8 text-center space-y-3">
            <ClipboardCheck className="w-10 h-10 mx-auto text-muted-foreground/50" />
            <p className="font-medium">Test Reviewer is a pipeline-stage agent</p>
            <p className="text-sm text-muted-foreground max-w-xl mx-auto">
              It runs <strong>after CaseGeni</strong> in a pipeline and validates
              the generated test suite against your selected policy packs. Add it
              to a pipeline to use it.
            </p>
            <div className="flex items-center justify-center gap-2 pt-2">
              <Button variant="outline" onClick={() => router.push("/projects")}>
                <FolderOpen className="w-4 h-4 mr-2" />
                Go to Projects
              </Button>
              <Button variant="default" onClick={() => router.push("/projects")}>
                <PlayCircle className="w-4 h-4 mr-2" />
                Build a Pipeline
              </Button>
            </div>
          </div>

          {/* Preview of available packs so the page isn't empty */}
          <div className="bg-card border border-border rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Built-in Policy Packs</h3>
              <p className="text-xs text-muted-foreground">
                Deterministic rule sets plus optional LLM-powered checks that run against any CaseGeni-generated test suite.
              </p>
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              {POLICY_PACKS.map((pack) => (
                <div
                  key={pack.id}
                  className="flex items-start gap-3 p-3 rounded-lg border border-border bg-muted/20"
                >
                  <ClipboardCheck className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-foreground">{pack.name}</p>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                        {pack.rules.length} rule{pack.rules.length === 1 ? "" : "s"}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">{pack.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Progress panel — shown while a review is running */}
      {running && (
        <ReviewerProgress
          stage={runStage}
          percent={runPercent}
          useLLM={useLLM && llmRuleCount > 0}
          kbEnabled={kbProjectIds.length > 0}
        />
      )}

      {/* Configuration card (only when data is available, no report, not running) */}
      {testSuite.length > 0 && !report && !running && (
        <div className="bg-card border border-border rounded-xl p-6 space-y-6">
          {/* Suite summary */}
          <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/40 border border-border">
            <FileSearch className="w-5 h-5 text-muted-foreground shrink-0" />
            <div className="text-sm">
              <span className="font-medium text-foreground">{testSuite.length}</span>
              <span className="text-muted-foreground"> test cases loaded from CaseGeni</span>
            </div>
          </div>

          {/* Policy pack selection */}
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Policy Packs</h3>
              <p className="text-xs text-muted-foreground">
                Select which rule sets to apply. {sector ? `Sector-relevant packs prioritised for ${sector.toUpperCase()}.` : ""}
              </p>
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              {availablePacks.map((pack) => {
                const checked = selectedPackIds.includes(pack.id);
                return (
                  <button
                    key={pack.id}
                    type="button"
                    onClick={() => togglePack(pack.id)}
                    className={cn(
                      "flex items-start gap-3 p-3 rounded-lg border-2 text-left transition-all",
                      checked
                        ? "border-primary/60 bg-primary/5"
                        : "border-border bg-card hover:border-border/80",
                    )}
                  >
                    <div
                      className={cn(
                        "w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors",
                        checked ? "bg-primary border-primary" : "border-border",
                      )}
                    >
                      {checked && <CheckCircle2 className="w-3.5 h-3.5 text-primary-foreground" />}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-foreground">{pack.name}</p>
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                          {pack.rules.length} rule{pack.rules.length === 1 ? "" : "s"}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">{pack.description}</p>
                    </div>
                  </button>
                );
              })}
            </div>
            {availablePacks.length < POLICY_PACKS.length && (
              <p className="text-xs text-muted-foreground">
                Some packs are hidden because they target a different sector.
              </p>
            )}
          </div>

          {/* Mode selection */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-foreground">Review Mode</h3>
            <div className="flex gap-2">
              {(["advisory", "gate"] as ReviewMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={cn(
                    "flex-1 p-3 rounded-lg border-2 text-left transition-all",
                    mode === m
                      ? "border-primary/60 bg-primary/5"
                      : "border-border bg-card hover:border-border/80",
                  )}
                >
                  <p className="text-sm font-medium capitalize text-foreground">{m}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {m === "advisory"
                      ? "Surface gaps but allow downstream agents to run."
                      : "Block downstream agents if any blocker rule fails."}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* LLM + KB grounding */}
          <div className="space-y-3 border-t border-border pt-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  LLM-powered review
                  {llmRuleCount > 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/30">
                      {llmRuleCount} LLM rule{llmRuleCount === 1 ? "" : "s"}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-muted-foreground max-w-xl">
                  Evaluate the selected packs&apos; LLM rules with the configured
                  provider. Optionally ground the model in your Knowledge Base.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUseLLM((v) => !v)}
                disabled={!llmConfig || llmRuleCount === 0}
                className={cn(
                  "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
                  useLLM ? "bg-primary" : "bg-muted",
                  (!llmConfig || llmRuleCount === 0) && "opacity-50 cursor-not-allowed",
                )}
                aria-label="Toggle LLM review"
              >
                <span
                  className={cn(
                    "inline-block h-4 w-4 rounded-full bg-white transition-transform",
                    useLLM ? "translate-x-6" : "translate-x-1",
                  )}
                />
              </button>
            </div>
            {!llmConfig && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                No LLM provider configured. Add one in <strong>Integrations</strong> to enable LLM review.
              </p>
            )}
            {llmConfig && llmRuleCount === 0 && (
              <p className="text-xs text-muted-foreground">
                None of the selected packs have LLM rules. Select REST API, BFSI, HLS, or UI Quality packs to enable.
              </p>
            )}
            {useLLM && llmConfig && llmRuleCount > 0 && (
              <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
                <div className="text-xs text-muted-foreground">
                  Provider: <span className="font-mono text-foreground">{llmConfig.providerId}</span> · Model:{" "}
                  <span className="font-mono text-foreground">{llmConfig.model}</span>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-foreground mb-1">
                    Ground LLM in Knowledge Base (optional)
                  </h4>
                  <p className="text-[11px] text-muted-foreground mb-2">
                    Selected KB projects will be searched for context relevant to each LLM rule.
                  </p>
                  <KnowledgeBaseMultiSelect
                    selectedIds={kbProjectIds}
                    onChange={setKbProjectIds}
                    fetchProjects={async () => {
                      const projects = await fetchKBProjects();
                      return projects as KnowledgeBase[];
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Run button */}
          <div className="flex items-center justify-end gap-3">
            {running && runStage && (
              <span className="text-xs text-muted-foreground">{runStage}</span>
            )}
            <Button
              onClick={handleRun}
              disabled={running || selectedPackIds.length === 0}
              className="gap-2"
            >
              <PlayCircle className="w-4 h-4" />
              {running ? "Reviewing…" : "Run Review"}
            </Button>
          </div>
        </div>
      )}

      {/* Report — hidden while a re-run is in progress so the progress panel
          is the only thing visible (prevents the report overlay flicker). */}
      {report && !running && (
        <div className="space-y-4">
          <ReportSummary report={report} />
          <RemediationGuide
            report={report}
            mode={mode}
            useLLM={useLLM}
            llmConfigured={!!llmConfig}
            llmRuleCount={llmRuleCount}
            onExpandAllFailed={() => {
              setExpandedRules(
                new Set(
                  report.ruleResults
                    .filter((r) => !r.passed)
                    .map((r) => r.ruleId),
                ),
              );
              // Smooth-scroll to the rule list
              setTimeout(() => {
                document
                  .getElementById("test-reviewer-rule-list")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
              }, 50);
            }}
            onReRun={handleRun}
            onEnableLLM={() => {
              // Turn on LLM review and queue an immediate re-run so the
              // user sees feedback (previously the button just disappeared).
              setUseLLM(true);
              pendingRerunRef.current = true;
            }}
            onOpenCaseGeni={() => router.push("/agents/casegeni")}
            onSwitchToAdvisory={() => setMode("advisory")}
            running={running}
          />
          <RuleResultsList
            report={report}
            expandedRules={expandedRules}
            onToggleRule={toggleRule}
          />

          {/* Pipeline continue / validate CTA */}
          {pipelineContext && !pipelineContext.viewResults && (
            <div className="mt-2 p-4 rounded-xl border-2 border-primary/30 bg-primary/5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-medium text-primary">
                    {canBlockContinue
                      ? "Blocking gaps detected"
                      : nextAgentName
                        ? `Ready for ${nextAgentName}`
                        : "Review Complete"}
                  </h3>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {canBlockContinue
                      ? `Gate mode: ${report.summary.blockers} blocker rule(s) failed. Fix the suite in CaseGeni or switch to Advisory mode.`
                      : nextAgentName
                        ? `Validate this review and continue to ${nextAgentName}.`
                        : "Validate this review and return to the project."}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="outline"
                    onClick={() => {
                      validateOutput("test-reviewer", selectedRunId ?? undefined);
                      router.push(backUrl);
                    }}
                    className="gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Validate &amp; Return
                  </Button>
                  {nextAgentId && nextAgentName && !canBlockContinue && (
                    <Button
                      onClick={() => {
                        validateOutput("test-reviewer", selectedRunId ?? undefined);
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

          {/* Historical run pipeline footer */}
          {pipelineContext?.viewResults && (
            <div className="mt-2 p-4 rounded-xl border-2 border-primary/30 bg-primary/5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-medium text-muted-foreground">Saved Review Run</h3>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {nextAgentName
                      ? `This is a previous review. Continue with this saved run to ${nextAgentName} or return to the pipeline.`
                      : "This is a previous review. Return to the pipeline to start a new one."}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button variant="outline" onClick={handleBackToProject} className="gap-2">
                    <ArrowLeft className="w-4 h-4" />
                    Back to Pipeline
                  </Button>
                  {nextAgentId && nextAgentName && !canBlockContinue && (
                    <Button
                      onClick={() => {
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
        </div>
      )}
    </div>
  );
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function ReportSummary({ report }: { report: TestReviewerReport }) {
  const v = VERDICT_STYLES[report.verdict];
  const VerdictIcon = v.icon;
  return (
    <div className={cn("rounded-xl border-2 p-5 space-y-3", v.classes)}>
      <div className="flex items-center gap-3">
        <VerdictIcon className="w-6 h-6 shrink-0" />
        <div>
          <p className="text-sm uppercase font-semibold tracking-wide opacity-80">
            Verdict
          </p>
          <p className="text-lg font-semibold">{v.label}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-2 border-t border-current/20">
        <SummaryStat label="Suite size" value={report.summary.suiteSize} />
        <SummaryStat label="Rules run" value={report.summary.totalRules} />
        <SummaryStat label="Passed" value={report.summary.passed} />
        <SummaryStat label="Blockers" value={report.summary.blockers} accent={report.summary.blockers > 0} />
        <SummaryStat label="Warnings" value={report.summary.warnings} accent={report.summary.warnings > 0} />
      </div>
      <div className="text-xs opacity-70">
        Mode: <span className="font-medium uppercase">{report.mode}</span> · Packs:{" "}
        {report.policyPackIds.join(", ")}
      </div>
    </div>
  );
}

function SummaryStat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wide opacity-70">{label}</p>
      <p className={cn("text-xl font-bold", accent && "text-current")}>{value}</p>
    </div>
  );
}

// ─── Remediation Guide ───────────────────────────────────────────────────────

function RemediationGuide({
  report,
  mode,
  useLLM,
  llmConfigured,
  llmRuleCount,
  onExpandAllFailed,
  onReRun,
  onEnableLLM,
  onOpenCaseGeni,
  onSwitchToAdvisory,
  running,
}: {
  report: TestReviewerReport;
  mode: ReviewMode;
  useLLM: boolean;
  llmConfigured: boolean;
  llmRuleCount: number;
  onExpandAllFailed: () => void;
  onReRun: () => void;
  onEnableLLM: () => void;
  onOpenCaseGeni: () => void;
  onSwitchToAdvisory: () => void;
  running: boolean;
}) {
  // Only render guidance when there's something to fix
  if (report.verdict === "pass") return null;

  const failed = report.ruleResults.filter((r) => !r.passed);
  if (failed.length === 0) return null;

  const blockers = failed.filter((r) => r.severity === "blocker");
  const warnings = failed.filter((r) => r.severity === "warning");
  const infos = failed.filter((r) => r.severity === "info");

  // Group by category for "where to fix" hints
  const categoryCounts = failed.reduce<Record<string, number>>((acc, r) => {
    const key = r.category ?? "general";
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  const topCategories = Object.entries(categoryCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);

  const hasOffending = failed.some((r) => r.offendingIds.length > 0);
  const hasSuggestions = failed.some((r) => !!r.suggestion);
  const isFail = report.verdict === "fail";
  const gateBlocking = mode === "gate" && isFail;

  return (
    <div className="rounded-xl border-2 border-amber-300 dark:border-amber-700 bg-amber-50/60 dark:bg-amber-950/20 p-5 space-y-4">
      <div className="flex items-start gap-3">
        <Wrench className="w-5 h-5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="flex-1">
          <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-100">
            Recommended next steps
          </h3>
          <p className="text-xs text-amber-800/90 dark:text-amber-200/80 mt-0.5">
            {gateBlocking
              ? `Gate mode is blocking this pipeline because ${blockers.length} blocker rule${blockers.length === 1 ? "" : "s"} failed. Fix them in CaseGeni (or switch to Advisory) before continuing.`
              : `${failed.length} rule${failed.length === 1 ? "" : "s"} flagged gaps in your test suite. Review the items below to decide what to address.`}
          </p>
        </div>
      </div>

      {/* Severity breakdown */}
      <div className="grid gap-2 sm:grid-cols-3">
        {[
          { label: "Blockers", count: blockers.length, icon: ShieldAlert, color: "text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800" },
          { label: "Warnings", count: warnings.length, icon: AlertTriangle, color: "text-amber-600 dark:text-amber-400 bg-amber-100/60 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800" },
          { label: "Info", count: infos.length, icon: Info, color: "text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800" },
        ].map((s) => {
          const SIcon = s.icon;
          return (
            <div
              key={s.label}
              className={cn(
                "flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium",
                s.color,
                s.count === 0 && "opacity-50",
              )}
            >
              <SIcon className="w-4 h-4" />
              <span>
                {s.count} failed {s.label.toLowerCase()}
              </span>
            </div>
          );
        })}
      </div>

      {/* Top categories */}
      {topCategories.length > 0 && (
        <div className="text-xs text-amber-900/80 dark:text-amber-100/80">
          <span className="font-semibold">Hotspots: </span>
          {topCategories.map(([cat, count], i) => (
            <span key={cat}>
              {i > 0 && " · "}
              <span className="font-mono px-1.5 py-0.5 rounded bg-white/70 dark:bg-black/30 border border-amber-200 dark:border-amber-800">
                {cat}
              </span>{" "}
              <span className="opacity-70">({count})</span>
            </span>
          ))}
        </div>
      )}

      {/* Concrete fix checklist */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Lightbulb className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          <h4 className="text-xs font-semibold uppercase tracking-wide text-amber-900 dark:text-amber-100">
            How to fix
          </h4>
        </div>
        <ul className="text-xs text-amber-900/90 dark:text-amber-100/90 space-y-1.5 list-disc pl-5">
          {blockers.length > 0 && (
            <li>
              <strong>Address blockers first.</strong> Open the rule list below and read each
              blocker&apos;s suggestion — these are the hard requirements that {gateBlocking ? "are blocking the pipeline" : "would block in Gate mode"}.
            </li>
          )}
          {hasSuggestions && (
            <li>
              <strong>Use the per-rule suggestions.</strong> Each failed rule includes a
              one-line fix hint (and offending test IDs when applicable). Click a rule to expand
              the details.
            </li>
          )}
          {hasOffending && (
            <li>
              <strong>Edit the offending test cases in CaseGeni.</strong> The offending IDs in
              each failed rule map directly to <span className="font-mono">test_case_id</span>{" "}
              values from the CaseGeni run. Re-generate or edit them, then re-run this review.
            </li>
          )}
          {!useLLM && llmConfigured && llmRuleCount > 0 && (
            <li>
              <strong>Enable LLM-powered review.</strong> {llmRuleCount} additional LLM rule
              {llmRuleCount === 1 ? "" : "s"} from your selected packs would catch deeper gaps
              (auth, payments, PHI, accessibility depth) that deterministic rules miss.
            </li>
          )}
          {useLLM && (
            <li>
              <strong>Ground the LLM in your Knowledge Base.</strong> Selecting one or more KB
              projects in the configuration above lets the LLM cite domain-specific
              policies/standards when judging coverage.
            </li>
          )}
          {gateBlocking && (
            <li>
              <strong>Or switch the review to Advisory mode</strong> if you want to acknowledge
              the gaps and continue downstream anyway. Use this carefully — gate mode exists for
              a reason.
            </li>
          )}
          <li>
            <strong>Re-run the review</strong> after editing your test suite to confirm the
            verdict has improved.
          </li>
        </ul>
      </div>

      {/* Quick actions */}
      <div className="flex flex-wrap gap-2 pt-2 border-t border-amber-200 dark:border-amber-800">
        <Button size="sm" variant="outline" onClick={onExpandAllFailed} className="gap-1.5 h-8">
          <FileSearch className="w-3.5 h-3.5" />
          Expand all failed rules
        </Button>
        <Button size="sm" variant="outline" onClick={onOpenCaseGeni} className="gap-1.5 h-8">
          <ExternalLink className="w-3.5 h-3.5" />
          Open CaseGeni to edit tests
        </Button>
        {!useLLM && llmConfigured && llmRuleCount > 0 && (
          <Button size="sm" variant="outline" onClick={onEnableLLM} className="gap-1.5 h-8">
            <Sparkles className="w-3.5 h-3.5" />
            Enable LLM review
          </Button>
        )}
        {gateBlocking && (
          <Button size="sm" variant="outline" onClick={onSwitchToAdvisory} className="gap-1.5 h-8">
            <ShieldAlert className="w-3.5 h-3.5" />
            Switch to Advisory mode
          </Button>
        )}
        <Button size="sm" onClick={onReRun} disabled={running} className="gap-1.5 h-8 ml-auto">
          <RotateCcw className="w-3.5 h-3.5" />
          {running ? "Reviewing…" : "Re-run review"}
        </Button>
      </div>
    </div>
  );
}

function RuleResultsList({
  report,
  expandedRules,
  onToggleRule,
}: {
  report: TestReviewerReport;
  expandedRules: Set<string>;
  onToggleRule: (id: string) => void;
}) {
  // Sort: failed blockers → failed warnings → failed info → passed
  const sorted = [...report.ruleResults].sort((a, b) => {
    const score = (r: typeof a) => {
      const sevWeight = r.severity === "blocker" ? 0 : r.severity === "warning" ? 1 : 2;
      return (r.passed ? 1 : 0) * 10 + sevWeight;
    };
    return score(a) - score(b);
  });

  return (
    <div id="test-reviewer-rule-list" className="rounded-xl border border-border bg-card divide-y divide-border">
      <div className="px-4 py-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold">Rule Results</h3>
        <span className="text-xs text-muted-foreground">
          {report.summary.failed} of {report.summary.totalRules} rules failed
        </span>
      </div>
      {sorted.map((r) => {
        const sev = SEVERITY_STYLES[r.severity];
        const SevIcon = sev.icon;
        const expanded = expandedRules.has(r.ruleId);
        return (
          <div key={r.ruleId} className="px-4 py-3">
            <button
              type="button"
              onClick={() => onToggleRule(r.ruleId)}
              className="w-full flex items-start gap-3 text-left"
            >
              <div className="mt-0.5 shrink-0">
                {r.passed ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                ) : (
                  <XCircle className="w-5 h-5 text-red-500" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-medium text-foreground">{r.ruleTitle}</p>
                  <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-medium", sev.chip)}>
                    <SevIcon className="w-2.5 h-2.5 inline-block mr-0.5 -mt-0.5" />
                    {sev.label}
                  </span>
                  {r.category && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">
                      {r.category}
                    </span>
                  )}
                  {r.evaluatedByLLM && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300 border border-violet-300 dark:border-violet-800">
                      LLM
                    </span>
                  )}
                  {r.citations && r.citations.length > 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 border border-blue-300 dark:border-blue-800">
                      KB × {r.citations.length}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1">{r.message}</p>
              </div>
              <div className="shrink-0 mt-1">
                {expanded ? (
                  <ChevronDown className="w-4 h-4 text-muted-foreground" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-muted-foreground" />
                )}
              </div>
            </button>

            {expanded && (
              <div className="mt-3 ml-8 space-y-2 text-xs">
                {r.llmError && (
                  <div className="p-2 rounded-md bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-900 dark:text-red-200">
                    <span className="font-semibold">LLM error: </span>
                    {r.llmError}
                  </div>
                )}
                {r.suggestion && (
                  <div className="p-2 rounded-md bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200">
                    <span className="font-semibold">Suggestion: </span>
                    {r.suggestion}
                  </div>
                )}
                {r.offendingIds.length > 0 && (
                  <div>
                    <p className="text-muted-foreground mb-1">
                      Offending items ({r.offendingIds.length}):
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {r.offendingIds.slice(0, 30).map((id) => (
                        <span
                          key={id}
                          className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-mono text-[11px]"
                        >
                          {id}
                        </span>
                      ))}
                      {r.offendingIds.length > 30 && (
                        <span className="text-muted-foreground italic">
                          + {r.offendingIds.length - 30} more
                        </span>
                      )}
                    </div>
                  </div>
                )}
                {r.citations && r.citations.length > 0 && (
                  <div>
                    <p className="text-muted-foreground mb-1 font-semibold">
                      Knowledge Base context ({r.citations.length}):
                    </p>
                    <div className="space-y-1.5">
                      {r.citations.slice(0, 5).map((c, i) => (
                        <div
                          key={`${r.ruleId}-cit-${i}`}
                          className="p-2 rounded-md border border-border bg-muted/30"
                        >
                          <div className="flex items-center gap-2 mb-1">
                            <span className="font-medium text-foreground truncate max-w-[60%]">
                              {c.title || "(untitled)"}
                            </span>
                            {c.agentSource && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">
                                {c.agentSource}
                              </span>
                            )}
                            <span className="ml-auto text-[10px] text-muted-foreground">
                              score {c.score.toFixed(2)}
                            </span>
                          </div>
                          <p className="text-muted-foreground line-clamp-3">{c.snippet}</p>
                          {c.externalUrl && (
                            <a
                              href={c.externalUrl}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="text-blue-600 dark:text-blue-400 hover:underline text-[11px] mt-1 inline-block"
                            >
                              Open source →
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {!r.llmError &&
                  !r.suggestion &&
                  r.offendingIds.length === 0 &&
                  (!r.citations || r.citations.length === 0) && (
                    <p className="text-muted-foreground italic">No additional details.</p>
                  )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Progress Display ────────────────────────────────────────────────────────

function ReviewerProgress({
  stage,
  percent,
  useLLM,
  kbEnabled,
}: {
  stage: string;
  percent: number;
  useLLM: boolean;
  kbEnabled: boolean;
}) {
  const stages = useMemo(() => {
    const base = [
      { id: "load", label: "Load", description: "Loading policy packs", icon: ClipboardCheck, threshold: 5 },
      { id: "deterministic", label: "Rules", description: "Running deterministic rules", icon: FileSearch, threshold: 20 },
    ];
    if (useLLM && kbEnabled) {
      base.push({ id: "kb", label: "Knowledge", description: "Retrieving Knowledge Base context", icon: Lightbulb, threshold: 40 });
    }
    if (useLLM) {
      base.push({ id: "llm", label: "LLM", description: "Evaluating LLM rules", icon: Sparkles, threshold: 60 });
    }
    base.push({ id: "aggregate", label: "Verdict", description: "Aggregating verdict", icon: CheckCircle2, threshold: 95 });
    return base;
  }, [useLLM, kbEnabled]);

  // Active stage = highest stage whose threshold has been reached
  const activeIndex = useMemo(() => {
    let idx = 0;
    for (let i = 0; i < stages.length; i++) {
      if (percent >= stages[i].threshold) idx = i;
    }
    return idx;
  }, [percent, stages]);

  const safePercent = Math.min(100, Math.max(0, Math.round(percent)));

  return (
    <div className="bg-card border border-border rounded-xl p-8">
      <div className="flex flex-col items-center justify-center space-y-8 min-h-[360px]">
        {/* Circular progress ring */}
        <div className="relative">
          <svg className="w-32 h-32 -rotate-90" viewBox="0 0 100 100">
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="text-muted/40"
            />
            <circle
              cx="50"
              cy="50"
              r="45"
              fill="none"
              stroke="url(#testReviewerProgressGradient)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={`${safePercent * 2.83} 283`}
              className="transition-all duration-500 ease-out"
            />
            <defs>
              <linearGradient id="testReviewerProgressGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#6366f1" />
                <stop offset="100%" stopColor="#8b5cf6" />
              </linearGradient>
            </defs>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <ClipboardCheck className="w-8 h-8 text-indigo-500 animate-pulse" />
            <span className="text-xl font-bold text-foreground mt-1">{safePercent}%</span>
          </div>
          <div
            className="absolute inset-0 w-32 h-32 rounded-full border-4 border-transparent border-t-indigo-500/40 animate-spin"
            style={{ animationDuration: "3s" }}
          />
        </div>

        {/* Current stage label */}
        <div className="text-center space-y-1">
          <p className="text-sm font-semibold text-foreground">
            {stage || stages[activeIndex]?.description || "Reviewing test suite…"}
          </p>
          <p className="text-xs text-muted-foreground">
            Step {Math.min(activeIndex + 1, stages.length)} of {stages.length}
          </p>
        </div>

        {/* Stage stepper */}
        <div className="w-full max-w-2xl flex items-center justify-between gap-2">
          {stages.map((s, i) => {
            const StageIcon = s.icon;
            const done = i < activeIndex;
            const active = i === activeIndex;
            return (
              <div key={s.id} className="flex flex-col items-center flex-1 min-w-0">
                <div
                  className={cn(
                    "w-10 h-10 rounded-full flex items-center justify-center border-2 transition-all",
                    done && "bg-emerald-500 border-emerald-500 text-white",
                    active && "bg-indigo-500 border-indigo-500 text-white shadow-lg shadow-indigo-500/30 animate-pulse",
                    !done && !active && "bg-muted/40 border-border text-muted-foreground",
                  )}
                >
                  {done ? <CheckCircle2 className="w-5 h-5" /> : <StageIcon className="w-4 h-4" />}
                </div>
                <p
                  className={cn(
                    "text-[11px] mt-2 text-center truncate w-full",
                    active && "font-semibold text-foreground",
                    done && "text-muted-foreground",
                    !done && !active && "text-muted-foreground/70",
                  )}
                >
                  {s.label}
                </p>
              </div>
            );
          })}
        </div>

        {/* Linear progress bar */}
        <div className="w-full max-w-2xl">
          <div className="h-1.5 rounded-full bg-muted overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-500 ease-out"
              style={{ width: `${safePercent}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
