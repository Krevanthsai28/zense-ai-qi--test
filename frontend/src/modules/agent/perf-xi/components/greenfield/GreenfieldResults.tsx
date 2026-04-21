"use client";

import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  FileText,
  Gauge,
  ListChecks,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type {
  GreenfieldGapEntry,
  GreenfieldResult,
  GreenfieldTestScenario,
} from "../../types";

interface GreenfieldResultsProps {
  result: GreenfieldResult;
}

type Tab = "summary" | "workload" | "scenarios" | "gaps" | "explainability";

const TABS: Array<{ id: Tab; label: string; Icon: typeof Activity }> = [
  { id: "summary", label: "Executive Summary", Icon: Sparkles },
  { id: "workload", label: "Workload Model", Icon: Activity },
  { id: "scenarios", label: "Test Strategy", Icon: ListChecks },
  { id: "gaps", label: "Gap Analysis", Icon: AlertTriangle },
  { id: "explainability", label: "Explainability", Icon: FileText },
];

export function GreenfieldResults({ result }: GreenfieldResultsProps) {
  const [tab, setTab] = useState<Tab>("summary");

  return (
    <div className="space-y-4">
      {/* Header card with key facts */}
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                Pipeline complete
              </span>
            </div>
            <h2 className="text-lg font-semibold">
              {result.application_type ?? "Predictive Workload Model"}
            </h2>
            {result.primary_pattern && (
              <p className="text-sm text-muted-foreground">
                Primary pattern: <span className="font-medium">{result.primary_pattern}</span>
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <StatChip
              label="Sections read"
              value={result.pipeline_summary.sections_read}
            />
            <StatChip
              label="Chunks indexed"
              value={result.pipeline_summary.chunks_indexed}
            />
            <StatChip
              label="Categories"
              value={result.pipeline_summary.extraction_categories}
            />
            <StatChip
              label="Assumptions"
              value={result.pipeline_summary.total_assumptions}
            />
            <StatChip
              label="Flagged"
              value={result.pipeline_summary.flagged_for_review}
              tone="warn"
            />
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
              tab === id
                ? "border-pink-500 text-pink-600 dark:text-pink-400"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {tab === "summary" && <ExecutiveSummary result={result} />}
      {tab === "workload" && <WorkloadModelView result={result} />}
      {tab === "scenarios" && <TestStrategyView result={result} />}
      {tab === "gaps" && <GapAnalysisView result={result} />}
      {tab === "explainability" && <ExplainabilityView result={result} />}
    </div>
  );
}

// ─── Executive Summary ───────────────────────────────────────────────────────

function ExecutiveSummary({ result }: { result: GreenfieldResult }) {
  const conf = result.explainability.confidence_scores?.overall;
  const summary = result.gap_analysis.summary;

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div className="md:col-span-2 rounded-xl border bg-card p-5 space-y-4">
        <div>
          <h3 className="font-semibold text-sm mb-2 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-pink-500" />
            Executive Summary
          </h3>
          <p className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">
            {result.explainability.executive_summary ??
              "No executive summary available."}
          </p>
        </div>

        {result.test_strategy_summary && (
          <div className="grid grid-cols-3 gap-3 pt-3 border-t">
            <KeyFact
              label="Test Scenarios"
              value={String(result.test_strategy_summary.total_scenarios)}
            />
            <KeyFact
              label="Total Duration"
              value={`${result.test_strategy_summary.estimated_total_duration_hours.toFixed(1)} h`}
            />
            <KeyFact
              label="Pattern"
              value={result.test_strategy_summary.primary_pattern_basis ?? "—"}
            />
          </div>
        )}
      </div>

      <div className="rounded-xl border bg-card p-5 space-y-4">
        <div>
          <h3 className="font-semibold text-sm mb-3">Confidence</h3>
          {conf ? (
            <div className="space-y-3">
              <div className="text-center">
                <div className="text-3xl font-bold text-pink-600 dark:text-pink-400">
                  {(conf.score * 100).toFixed(0)}%
                </div>
                <Badge
                  variant="outline"
                  className={`mt-1 ${labelTone(conf.label)}`}
                >
                  {conf.label}
                </Badge>
              </div>
              <div className="space-y-1.5 text-xs">
                <Row label="BRD coverage" value={`${conf.brd_coverage_pct.toFixed(0)}%`} />
                <Row
                  label="Benchmark defaults"
                  value={`${conf.benchmark_defaults_pct.toFixed(0)}%`}
                />
                {conf.critical_gap_present && (
                  <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 pt-1">
                    <AlertTriangle className="w-3 h-3" />
                    Critical gap present
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No confidence data.</p>
          )}
        </div>

        <div className="pt-3 border-t">
          <h3 className="font-semibold text-sm mb-2">BRD Completeness</h3>
          <div className="text-2xl font-bold mb-1">
            {summary.completeness_score.toFixed(0)}%
          </div>
          <p className="text-xs text-muted-foreground capitalize">
            {summary.overall_completeness}
          </p>
          <div className="flex gap-2 mt-2 text-xs">
            <span className="text-emerald-600">{summary.green} green</span>
            <span className="text-amber-600">{summary.amber} amber</span>
            <span className="text-rose-600">{summary.red} red</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Workload Model ──────────────────────────────────────────────────────────

function WorkloadModelView({ result }: { result: GreenfieldResult }) {
  const w = result.workload_model;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {w.tps_bands?.system_tps && (
          <MetricCard title="System TPS" Icon={Gauge}>
            <Row label="Min" value={fmt(w.tps_bands.system_tps.min)} />
            <Row label="Avg" value={fmt(w.tps_bands.system_tps.avg)} />
            <Row label="Peak" value={fmt(w.tps_bands.system_tps.peak)} />
          </MetricCard>
        )}

        {w.concurrency_model && (
          <MetricCard title="Concurrency" Icon={Activity}>
            {w.concurrency_model.concurrent_sessions && (
              <Row
                label="Concurrent sessions"
                value={`${fmt(w.concurrency_model.concurrent_sessions.mid)} – ${fmt(w.concurrency_model.concurrent_sessions.high)}`}
              />
            )}
            {w.concurrency_model.active_connections && (
              <Row
                label="Connections"
                value={`${fmt(w.concurrency_model.active_connections.low)} – ${fmt(w.concurrency_model.active_connections.high)}`}
              />
            )}
            {w.concurrency_model.arrival_rate_per_sec && (
              <Row
                label="Arrival rate/sec"
                value={`${fmt(w.concurrency_model.arrival_rate_per_sec.mid)} – ${fmt(w.concurrency_model.arrival_rate_per_sec.high)}`}
              />
            )}
            {w.concurrency_model.session_duration_seconds !== undefined && (
              <Row
                label="Session duration"
                value={`${w.concurrency_model.session_duration_seconds}s`}
              />
            )}
          </MetricCard>
        )}

        {w.traffic_distribution && (
          <MetricCard title="Traffic Distribution" Icon={Activity}>
            {w.traffic_distribution.monthly_visitors && (
              <Row
                label="Monthly visitors"
                value={`${fmt(w.traffic_distribution.monthly_visitors.low)} – ${fmt(w.traffic_distribution.monthly_visitors.high)}`}
              />
            )}
            {w.traffic_distribution.daily_visitors && (
              <Row
                label="Daily visitors"
                value={`${fmt(w.traffic_distribution.daily_visitors.low)} – ${fmt(w.traffic_distribution.daily_visitors.high)}`}
              />
            )}
            {w.traffic_distribution.peak_hour_users && (
              <Row
                label="Peak hour users"
                value={`${fmt(w.traffic_distribution.peak_hour_users.low)} – ${fmt(w.traffic_distribution.peak_hour_users.high)}`}
              />
            )}
          </MetricCard>
        )}
      </div>

      {w.transaction_mix?.transactions && (
        <div className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold text-sm mb-3">Transaction Mix</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted-foreground border-b">
                  <th className="py-2 pr-4">Transaction</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2 pr-4 text-right">Share %</th>
                  <th className="py-2 pr-4 text-right">TPS Mid</th>
                  <th className="py-2 text-right">TPS Peak</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(w.transaction_mix.transactions).map(([name, tx]) => (
                  <tr key={name} className="border-b last:border-0">
                    <td className="py-2 pr-4 font-mono">{name}</td>
                    <td className="py-2 pr-4 text-muted-foreground">{tx.type ?? "—"}</td>
                    <td className="py-2 pr-4 text-right">{tx.share_pct.toFixed(1)}%</td>
                    <td className="py-2 pr-4 text-right">{fmt(tx.tps_mid)}</td>
                    <td className="py-2 text-right">{fmt(tx.tps_peak)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {w.hourly_distribution?.hourly_breakdown && (
        <div className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold text-sm mb-3">Hourly TPS Profile</h3>
          {w.hourly_distribution.peak_hour !== undefined && (
            <p className="text-xs text-muted-foreground mb-3">
              Peak hour: <span className="font-mono">{w.hourly_distribution.peak_hour}:00</span>
              {" · "}Idle hour:{" "}
              <span className="font-mono">{w.hourly_distribution.idle_hour}:00</span>
            </p>
          )}
          <HourlyBar
            data={Object.entries(w.hourly_distribution.hourly_breakdown).map(
              ([hour, val]) => ({
                hour,
                tps: val.tps ?? 0,
              }),
            )}
          />
        </div>
      )}

      {w.campaign_scenario && (
        <div className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold text-sm mb-3">Campaign Scenario</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            {w.campaign_scenario.uplift_multiplier && (
              <KeyFact
                label="Uplift"
                value={`${w.campaign_scenario.uplift_multiplier.low}× – ${w.campaign_scenario.uplift_multiplier.high}×`}
              />
            )}
            {w.campaign_scenario.campaign_peak_users && (
              <KeyFact
                label="Peak users"
                value={`${fmt(w.campaign_scenario.campaign_peak_users.mid)} – ${fmt(w.campaign_scenario.campaign_peak_users.high)}`}
              />
            )}
            {w.campaign_scenario.campaign_concurrent_sessions && (
              <KeyFact
                label="Concurrent"
                value={`${fmt(w.campaign_scenario.campaign_concurrent_sessions.mid)} – ${fmt(w.campaign_scenario.campaign_concurrent_sessions.high)}`}
              />
            )}
            {w.campaign_scenario.campaign_tps && (
              <KeyFact
                label="TPS"
                value={`${fmt(w.campaign_scenario.campaign_tps.mid)} – ${fmt(w.campaign_scenario.campaign_tps.high)}`}
              />
            )}
          </div>
          {w.campaign_scenario.note && (
            <p className="text-xs text-muted-foreground mt-3">{w.campaign_scenario.note}</p>
          )}
        </div>
      )}
    </div>
  );
}

function HourlyBar({ data }: { data: Array<{ hour: string; tps: number }> }) {
  const max = Math.max(...data.map((d) => d.tps), 1);
  return (
    <div className="flex items-end gap-1 h-32">
      {data.map((d) => (
        <div key={d.hour} className="flex-1 flex flex-col items-center gap-1">
          <div
            className="w-full bg-gradient-to-t from-pink-600 to-pink-400 rounded-t"
            style={{ height: `${(d.tps / max) * 100}%`, minHeight: 2 }}
            title={`${d.hour}: ${d.tps.toFixed(2)} TPS`}
          />
          <span className="text-[9px] text-muted-foreground font-mono">{d.hour}</span>
        </div>
      ))}
    </div>
  );
}

// ─── Test Strategy ───────────────────────────────────────────────────────────

function TestStrategyView({ result }: { result: GreenfieldResult }) {
  if (!result.test_scenarios.length) {
    return (
      <div className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
        No test scenarios were produced.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {result.test_scenarios.map((s) => (
        <ScenarioCard key={s.scenario_id} scenario={s} />
      ))}
    </div>
  );
}

function ScenarioCard({ scenario }: { scenario: GreenfieldTestScenario }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="w-full text-left px-5 py-4 hover:bg-muted/30 flex items-center justify-between gap-4"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="font-mono text-[10px] text-muted-foreground">
              {scenario.scenario_id}
            </span>
            <Badge variant="outline" className="text-[10px]">
              {scenario.type}
            </Badge>
            <Badge variant="secondary" className="text-[10px]">
              criticality {scenario.criticality}
            </Badge>
          </div>
          <p className="font-medium text-sm truncate">{scenario.name}</p>
          <p className="text-xs text-muted-foreground line-clamp-1">{scenario.objective}</p>
        </div>
        <ChevronRight
          className={`w-4 h-4 text-muted-foreground transition-transform ${
            expanded ? "rotate-90" : ""
          }`}
        />
      </button>
      {expanded && (
        <div className="border-t px-5 py-4 space-y-3 text-xs">
          <div>
            <p className="font-medium mb-1">Rationale</p>
            <p className="text-muted-foreground">{scenario.rationale}</p>
          </div>
          {scenario.workload_profile && (
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
              {scenario.workload_profile.target_tps !== undefined && (
                <KeyFact label="Target TPS" value={fmt(scenario.workload_profile.target_tps)} />
              )}
              {scenario.workload_profile.target_concurrent_users !== undefined && (
                <KeyFact
                  label="Concurrent"
                  value={fmt(scenario.workload_profile.target_concurrent_users)}
                />
              )}
              {scenario.workload_profile.sustain_minutes !== undefined && (
                <KeyFact
                  label="Sustain"
                  value={`${scenario.workload_profile.sustain_minutes}m`}
                />
              )}
              {scenario.workload_profile.ramp_up_minutes !== undefined && (
                <KeyFact
                  label="Ramp up"
                  value={`${scenario.workload_profile.ramp_up_minutes}m`}
                />
              )}
              {scenario.workload_profile.ramp_down_minutes !== undefined && (
                <KeyFact
                  label="Ramp down"
                  value={`${scenario.workload_profile.ramp_down_minutes}m`}
                />
              )}
            </div>
          )}
          {scenario.entry_criteria?.length ? (
            <div>
              <p className="font-medium mb-1">Entry criteria</p>
              <ul className="list-disc list-inside text-muted-foreground space-y-0.5">
                {scenario.entry_criteria.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {scenario.exit_criteria?.length ? (
            <div>
              <p className="font-medium mb-1">Exit criteria</p>
              <ul className="list-disc list-inside text-muted-foreground space-y-0.5">
                {scenario.exit_criteria.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {scenario.critical_transactions?.length ? (
            <div>
              <p className="font-medium mb-1">Critical transactions</p>
              <div className="flex flex-wrap gap-1">
                {scenario.critical_transactions.map((t) => (
                  <Badge key={t} variant="outline" className="text-[10px] font-mono">
                    {t}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

// ─── Gap Analysis ────────────────────────────────────────────────────────────

function GapAnalysisView({ result }: { result: GreenfieldResult }) {
  const cats = Object.entries(result.gap_analysis.categories);
  return (
    <div className="space-y-3">
      {cats.map(([key, gap]) => (
        <GapRow key={key} categoryKey={key} gap={gap} />
      ))}
    </div>
  );
}

function GapRow({ categoryKey, gap }: { categoryKey: string; gap: GreenfieldGapEntry }) {
  return (
    <div className="rounded-xl border bg-card p-4 flex items-center gap-4">
      <div
        className={`w-3 h-3 rounded-full shrink-0 ${
          gap.quality === "GREEN"
            ? "bg-emerald-500"
            : gap.quality === "AMBER"
              ? "bg-amber-500"
              : "bg-rose-500"
        }`}
      />
      <div className="flex-1 min-w-0">
        <p className="font-medium text-sm capitalize">{categoryKey.replace(/_/g, " ")}</p>
        <p className="text-xs text-muted-foreground">{gap.action}</p>
      </div>
      <div className="text-right text-xs text-muted-foreground space-y-0.5 shrink-0">
        <div>
          {gap.items_extracted} / {gap.minimum_expected}
        </div>
        <div>relevance {gap.avg_relevance.toFixed(2)}</div>
      </div>
    </div>
  );
}

// ─── Explainability ──────────────────────────────────────────────────────────

function ExplainabilityView({ result }: { result: GreenfieldResult }) {
  const e = result.explainability;
  const sections: Array<{ title: string; body?: string }> = [
    { title: "Justification Narrative", body: e.justification_narrative },
    { title: "LLM Narrative", body: e.llm_narrative },
    { title: "LLM Assumptions Review", body: e.llm_assumptions_review },
    { title: "Confidence Section", body: e.confidence_section },
    { title: "Benchmark Rationale", body: e.benchmark_rationale },
  ];

  return (
    <div className="space-y-4">
      {sections
        .filter((s) => !!s.body)
        .map((s) => (
          <div key={s.title} className="rounded-xl border bg-card p-5">
            <h3 className="font-semibold text-sm mb-2">{s.title}</h3>
            <p className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">
              {s.body}
            </p>
          </div>
        ))}
    </div>
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function StatChip({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: number;
  tone?: "default" | "warn";
}) {
  return (
    <div
      className={`rounded-lg border px-3 py-1.5 ${
        tone === "warn" ? "border-amber-500/30 bg-amber-50/50 dark:bg-amber-950/20" : ""
      }`}
    >
      <div className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</div>
      <div className="text-sm font-semibold">{value}</div>
    </div>
  );
}

function MetricCard({
  title,
  Icon,
  children,
}: {
  title: string;
  Icon: typeof Activity;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border bg-card p-5">
      <h3 className="font-semibold text-sm flex items-center gap-1.5 mb-3">
        <Icon className="w-4 h-4 text-pink-500" />
        {title}
      </h3>
      <div className="space-y-1.5 text-xs">{children}</div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono font-medium">{value}</span>
    </div>
  );
}

function KeyFact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</div>
      <div className="font-semibold text-sm">{value}</div>
    </div>
  );
}

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toFixed(n < 10 ? 1 : 0);
}

function labelTone(label: "HIGH" | "MEDIUM" | "LOW"): string {
  if (label === "HIGH") return "text-emerald-600 border-emerald-500/30";
  if (label === "MEDIUM") return "text-amber-600 border-amber-500/30";
  return "text-rose-600 border-rose-500/30";
}
