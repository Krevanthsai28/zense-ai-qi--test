"use client";

import {
  FlaskConical,
  ClipboardList,
  Target,
  Zap,
  Sparkles,
  TrendingDown,
  ArrowRight,
  ShieldCheck,
  Layers,
  Filter,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { Dashboard, OptimizationImpact, ReadinessVerdict } from "../types";

interface DashboardPanelProps {
  dashboard?: Dashboard | null;
  optimizationImpact?: OptimizationImpact;
}

const VERDICT_CONFIG: Record<ReadinessVerdict, { bg: string; text: string; dotBg: string; label: string }> = {
  Ready: {
    bg: "bg-green-50 border-green-200",
    text: "text-green-800",
    dotBg: "bg-green-500",
    label: "Ready for QA Execution",
  },
  "Needs Review": {
    bg: "bg-yellow-50 border-yellow-200",
    text: "text-yellow-800",
    dotBg: "bg-yellow-500",
    label: "Needs Review Before Execution",
  },
  "At Risk": {
    bg: "bg-red-50 border-red-200",
    text: "text-red-800",
    dotBg: "bg-red-500",
    label: "At Risk — Action Required",
  },
};

function CountBar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  return (
    <div className="flex items-center gap-3">
      <span className="text-xs text-muted-foreground w-28 truncate">{label}</span>
      <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
        <div className={cn("h-full rounded-full", color)} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
      <span className="text-xs font-medium w-6 text-right">{value}</span>
    </div>
  );
}

export function DashboardPanel({ dashboard, optimizationImpact }: DashboardPanelProps) {
  if (!dashboard) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        <p>Dashboard data not available</p>
      </div>
    );
  }

  const summary = dashboard.summary ?? {};
  const finalVerdict = dashboard.final_verdict ?? {};
  const qualityGaps = dashboard.quality_gaps ?? {};
  const coverageSnapshot = dashboard.coverage_snapshot ?? {};
  // optimization_impact lives inside the dashboard dict (set by A10)
  const optImpact = (dashboard.optimization_impact as OptimizationImpact | undefined) ?? optimizationImpact;

  const verdict = (finalVerdict.release_readiness ?? "Needs Review") as ReadinessVerdict;
  const v = VERDICT_CONFIG[verdict] ?? VERDICT_CONFIG["Needs Review"];
  const recommendations: string[] = Array.isArray(finalVerdict.top_recommendations)
    ? finalVerdict.top_recommendations
    : [];

  const coveragePct = summary.traceability_coverage_percent ?? 0;
  const automationPct = summary.automation_readiness_percent ?? 0;
  const testsBefore = summary.total_tests_before ?? 0;
  const testsAfter = summary.total_tests_after ?? 0;
  const reductionPct = summary.reduction_percent ?? 0;

  const coverageTone =
    coveragePct >= 80
      ? { grad: "from-emerald-500/15 to-emerald-500/5", ring: "ring-emerald-500/20", icon: "text-emerald-600", value: "text-emerald-700", bar: "bg-emerald-500" }
      : coveragePct >= 60
        ? { grad: "from-amber-500/15 to-amber-500/5", ring: "ring-amber-500/20", icon: "text-amber-600", value: "text-amber-700", bar: "bg-amber-500" }
        : { grad: "from-rose-500/15 to-rose-500/5", ring: "ring-rose-500/20", icon: "text-rose-600", value: "text-rose-700", bar: "bg-rose-500" };

  const automationTone =
    automationPct >= 70
      ? { grad: "from-amber-500/15 to-orange-500/5", ring: "ring-amber-500/20", icon: "text-amber-600", value: "text-amber-700", bar: "bg-amber-500" }
      : automationPct >= 40
        ? { grad: "from-amber-500/15 to-orange-500/5", ring: "ring-amber-500/20", icon: "text-amber-600", value: "text-amber-700", bar: "bg-amber-500" }
        : { grad: "from-zinc-500/10 to-zinc-500/5", ring: "ring-zinc-500/15", icon: "text-zinc-600", value: "text-zinc-700", bar: "bg-zinc-400" };

  const kpiTiles = [
    {
      label: "Total ACs",
      value: summary.total_acs ?? "—",
      sub: "Acceptance criteria covered",
      icon: ClipboardList,
      tone: { grad: "from-indigo-500/15 to-blue-500/5", ring: "ring-indigo-500/20", icon: "text-indigo-600", value: "text-indigo-700" },
    },
    {
      label: "Original Test Cases",
      value: testsBefore || "—",
      sub: testsBefore > testsAfter ? `Optimized to ${testsAfter}` : "Generated & optimized",
      icon: FlaskConical,
      tone: { grad: "from-violet-500/15 to-purple-500/5", ring: "ring-violet-500/20", icon: "text-violet-600", value: "text-violet-700" },
    },
    {
      label: "AC Coverage",
      value: `${coveragePct.toFixed(1)}%`,
      sub: "Traceability score",
      icon: Target,
      tone: coverageTone,
      progress: coveragePct,
    },
    {
      label: "Automation Ready",
      value: `${automationPct.toFixed(1)}%`,
      sub: "Tests suitable for automation",
      icon: Zap,
      tone: automationTone,
      progress: automationPct,
    },
  ];

  const byLayer = coverageSnapshot.by_layer ?? {};
  const byScenario = coverageSnapshot.by_scenario_type ?? {};
  const byPriority = coverageSnapshot.by_priority ?? {};
  const byExecTags = coverageSnapshot.by_execution_tags ?? {};
  const maxLayer = Math.max(1, ...Object.values(byLayer));
  const maxScenario = Math.max(1, ...Object.values(byScenario));
  const maxPriority = Math.max(1, ...Object.values(byPriority));
  const maxExecTag = Math.max(1, ...Object.values(byExecTags));

  const layerColors: Record<string, string> = {
    UI: "bg-purple-400",
    API: "bg-blue-400",
    Database: "bg-green-400",
    ETL: "bg-teal-400",
  };
  const scenarioColors: Record<string, string> = {
    Positive: "bg-green-400",
    Negative: "bg-red-400",
    "Edge Case": "bg-yellow-400",
    "Exception Handling": "bg-orange-400",
    Security: "bg-rose-400",
    Performance: "bg-sky-400",
    Compatibility: "bg-indigo-400",
  };
  const priorityColors: Record<string, string> = {
    P0: "bg-purple-400",
    P1: "bg-red-400",
    P2: "bg-orange-400",
    P3: "bg-yellow-400",
  };

  return (
    <div className="space-y-6">
      {/* Readiness verdict */}
      <div className={cn("rounded-xl border p-5 flex items-center gap-4", v.bg)}>
        <div className="w-12 h-12 rounded-full bg-white/60 flex items-center justify-center">
          <div className={cn("w-5 h-5 rounded-full", v.dotBg)} />
        </div>
        <div>
          <p className={cn("text-lg font-semibold", v.text)}>{v.label}</p>
          <p className={cn("text-sm opacity-80", v.text)}>AC Coverage: {coveragePct.toFixed(1)}%</p>
        </div>
      </div>

      {/* KPI grid — colorful quality & coverage tiles */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {kpiTiles.map(({ label, value, sub, icon: Icon, tone, progress }) => (
          <div
            key={label}
            className={cn(
              "relative overflow-hidden rounded-xl border border-border bg-gradient-to-br p-4 ring-1 transition-shadow hover:shadow-md",
              tone.grad,
              tone.ring,
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
                <p className={cn("mt-1 text-3xl font-bold leading-none", tone.value)}>{value}</p>
                {sub && <p className="mt-2 text-xs text-muted-foreground truncate">{sub}</p>}
              </div>
              <div className={cn("shrink-0 rounded-lg bg-white/70 p-2 shadow-sm", tone.icon)}>
                <Icon className="w-4 h-4" />
              </div>
            </div>
            {typeof progress === "number" && (
              <div className="mt-3 h-1.5 rounded-full bg-white/60 overflow-hidden">
                <div
                  className={cn("h-full rounded-full transition-all", "bar" in tone ? (tone as { bar: string }).bar : "bg-primary")}
                  style={{ width: `${Math.min(progress, 100)}%` }}
                />
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Optimization impact — dedicated block */}
      {(optImpact || testsBefore > 0) && (
        <div className="rounded-2xl border border-teal-500/20 bg-gradient-to-br from-teal-500/10 via-cyan-500/5 to-transparent p-5 space-y-5">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-teal-500/15 p-1.5 text-teal-600">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <p className="text-sm font-semibold">Optimization Impact</p>
              <p className="text-xs text-muted-foreground">Redundancy removal and priority-based test suite reduction</p>
            </div>
          </div>

          {/* Before → After hero */}
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-3 md:gap-4">
            <div className="rounded-xl border border-border/60 bg-white/70 p-4 text-center">
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Tests Before</p>
              <p className="mt-1 text-3xl font-bold text-zinc-500 line-through decoration-zinc-400/60">{testsBefore || "—"}</p>
            </div>
            <div className="flex md:flex-col items-center justify-center text-muted-foreground">
              <ArrowRight className="w-5 h-5 rotate-90 md:rotate-0" />
            </div>
            <div className="rounded-xl border border-teal-500/40 bg-white p-4 text-center shadow-sm ring-1 ring-teal-500/15">
              <p className="text-[11px] font-medium uppercase tracking-wide text-teal-700">Tests After</p>
              <p className="mt-1 text-3xl font-bold text-teal-700">{testsAfter || "—"}</p>
            </div>
            <div className="flex md:flex-col items-center justify-center text-muted-foreground">
              <ArrowRight className="w-5 h-5 rotate-90 md:rotate-0" />
            </div>
            <div className="rounded-xl bg-gradient-to-br from-emerald-500/20 to-teal-500/10 border border-emerald-500/30 p-4 text-center">
              <div className="flex items-center justify-center gap-1.5 text-emerald-700">
                <TrendingDown className="w-3.5 h-3.5" />
                <p className="text-[11px] font-medium uppercase tracking-wide">Reduction</p>
              </div>
              <p className="mt-1 text-3xl font-bold text-emerald-700">{reductionPct}%</p>
            </div>
          </div>

          {optImpact && (
            <>
              {/* Optimization detail metrics */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  {
                    label: "Total Removed",
                    value: optImpact.tests_removed ?? 0,
                    icon: Filter,
                    color: "text-rose-600",
                    bg: "bg-rose-500/10",
                  },
                  {
                    label: "Dedup Reduction",
                    value: `${optImpact.deduplication_reduction_percent ?? 0}%`,
                    icon: Layers,
                    color: "text-sky-600",
                    bg: "bg-sky-500/10",
                  },
                  {
                    label: "Priority Capped",
                    value: `${optImpact.priority_scoring_reduction_percent ?? 0}%`,
                    icon: TrendingDown,
                    color: "text-orange-600",
                    bg: "bg-orange-500/10",
                  },
                  {
                    label: "Critical Preserved",
                    value: optImpact.critical_coverage_preserved ?? "—",
                    icon: ShieldCheck,
                    color: "text-emerald-600",
                    bg: "bg-emerald-500/10",
                  },
                ].map(({ label, value, icon: Icon, color, bg }) => (
                  <div
                    key={label}
                    className="flex items-center gap-3 rounded-xl border border-border/60 bg-white/70 p-3"
                  >
                    <div className={cn("shrink-0 rounded-lg p-2", bg, color)}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-lg font-semibold leading-tight text-foreground">{value}</p>
                      <p className="text-[11px] text-muted-foreground truncate">{label}</p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Category breakdown */}
              {((optImpact.smoke_count ?? 0) > 0 ||
                (optImpact.functional_count ?? 0) > 0 ||
                (optImpact.non_functional_count ?? 0) > 0) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-xs text-muted-foreground mr-1">Final mix:</span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 text-rose-700 px-2.5 py-1 text-xs font-medium">
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                      Smoke <strong>{optImpact.smoke_count ?? 0}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/10 text-indigo-700 px-2.5 py-1 text-xs font-medium">
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                      Functional <strong>{optImpact.functional_count ?? 0}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/10 text-teal-700 px-2.5 py-1 text-xs font-medium">
                      <span className="w-1.5 h-1.5 rounded-full bg-teal-500" />
                      Non-Functional <strong>{optImpact.non_functional_count ?? 0}</strong>
                    </span>
                  </div>
                )}
            </>
          )}
        </div>
      )}

      {/* Coverage breakdown */}
      {(Object.keys(byLayer).length > 0 || Object.keys(byScenario).length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {Object.keys(byLayer).length > 0 && (
            <div className="rounded-xl border border-border bg-card p-4 space-y-3">
              <p className="text-sm font-medium">By Layer</p>
              <div className="space-y-2">
                {Object.entries(byLayer).sort(([, a], [, b]) => b - a).map(([k, v]) => (
                  <CountBar key={k} label={k} value={v} max={maxLayer} color={layerColors[k] ?? "bg-primary"} />
                ))}
              </div>
            </div>
          )}
          {Object.keys(byScenario).length > 0 && (
            <div className="rounded-xl border border-border bg-card p-4 space-y-3">
              <p className="text-sm font-medium">By Scenario Type</p>
              <div className="space-y-2">
                {Object.entries(byScenario).sort(([, a], [, b]) => b - a).map(([k, v]) => (
                  <CountBar key={k} label={k} value={v} max={maxScenario} color={scenarioColors[k] ?? "bg-primary"} />
                ))}
              </div>
            </div>
          )}
          {Object.keys(byPriority).length > 0 && (
            <div className="rounded-xl border border-border bg-card p-4 space-y-3">
              <p className="text-sm font-medium">By Priority</p>
              <div className="space-y-2">
                {Object.entries(byPriority).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => (
                  <CountBar key={k} label={k} value={v} max={maxPriority} color={priorityColors[k] ?? "bg-primary"} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Execution tags breakdown */}
      {Object.keys(byExecTags).length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <p className="text-sm font-medium">By Execution Tag</p>
          <div className="space-y-2">
            {Object.entries(byExecTags).sort(([, a], [, b]) => b - a).map(([k, v]) => (
              <CountBar key={k} label={k} value={v} max={maxExecTag} color="bg-teal-400" />
            ))}
          </div>
        </div>
      )}

      {/* Quality gaps */}
      {Object.keys(qualityGaps).length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <p className="text-sm font-medium">Quality Gaps</p>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-center">
            {[
              { label: "ACs Without Tests", value: qualityGaps.acs_without_tests, warn: true },
              { label: "Missing Negative", value: qualityGaps.acs_missing_negative, warn: true },
              { label: "Missing Edge Cases", value: qualityGaps.acs_missing_edge, warn: true },
              { label: "Needs Human Review", value: qualityGaps.tests_needing_human_review },
              { label: "Low Quality Tests", value: qualityGaps.low_quality_tests, warn: true },
            ].map(({ label, value, warn }) => (
              <div key={label}>
                <p className={cn("text-xl font-semibold", warn && (value ?? 0) > 0 ? "text-red-600" : "text-foreground")}>
                  {value ?? "—"}
                </p>
                <p className="text-xs text-muted-foreground">{label}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recommendations */}
      {recommendations.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <p className="text-sm font-medium">Recommendations</p>
          <ul className="space-y-2">
            {recommendations.map((rec, i) => (
              <li key={i} className="flex gap-2.5 text-sm">
                <span className="shrink-0 w-5 h-5 rounded-full bg-primary/10 text-primary text-xs flex items-center justify-center font-medium">
                  {i + 1}
                </span>
                <span className="text-muted-foreground">{rec}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
