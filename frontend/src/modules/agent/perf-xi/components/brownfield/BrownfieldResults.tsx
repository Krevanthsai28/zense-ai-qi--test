"use client";

import { useState } from "react";
import {
  Activity,
  Users,
  Globe,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  Target,
  Zap,
  Clock,
  TrendingUp,
  Layers,
  BarChart2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { LoadProfilePanel } from "./LoadProfilePanel";
import type {
  BrownfieldEndpointStat,
  BrownfieldPersona,
  BrownfieldResult,
} from "../../types";

interface BrownfieldResultsProps {
  result: BrownfieldResult;
}

type Tab = "overview" | "endpoints" | "personas" | "load-profile";

const TABS: Array<{ id: Tab; label: string; Icon: typeof Activity }> = [
  { id: "overview", label: "Overview", Icon: Activity },
  { id: "endpoints", label: "Endpoints", Icon: Globe },
  { id: "personas", label: "Personas", Icon: Users },
  { id: "load-profile", label: "Load Profile", Icon: BarChart2 },
];


export function BrownfieldResults({ result }: BrownfieldResultsProps) {
  const [tab, setTab] = useState<Tab>("overview");
  const tx = result.transaction_model;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                Analysis complete
              </span>
            </div>
            <h2 className="text-lg font-semibold">Transaction Model</h2>
            <p className="text-sm text-muted-foreground">
              Source: <span className="font-medium">{result.source_type.toUpperCase()}</span>
              {" · "}Observed for {tx.obs_days} day{tx.obs_days === 1 ? "" : "s"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatChip label="Total" value={fmt(tx.total)} />
            <StatChip label="Filtered" value={fmt(tx.filtered)} />
            <StatChip label="Bots" value={fmt(tx.bot_count)} />
            <StatChip label="Errors" value={fmt(tx.error_count)} tone="warn" />
            <StatChip label="Peak TPS" value={tx.peak_tps_1h.toFixed(1)} />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors ${tab === id
                ? "border-pink-500 text-pink-600 dark:text-pink-400"
                : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {tab === "overview" && <Overview result={result} />}
      {tab === "endpoints" && <EndpointsTable endpoints={tx.endpoints} />}
      {tab === "personas" && <PersonasView result={result} />}
      {tab === "load-profile" && (
        <LoadProfilePanel
          personaModel={result.persona_model}
          endpoints={tx.endpoints}
          peakTps={tx.peak_tps_1h}
        />
      )}
    </div>
  );
}

// ─── Overview tab ─────────────────────────────────────────────────────────────

function Overview({ result }: { result: BrownfieldResult }) {
  const tx = result.transaction_model;
  const hourly = Object.entries(tx.hourly_tps)
    .map(([h, v]) => ({ hour: h, tps: Number(v) }))
    .sort((a, b) => Number(a.hour) - Number(b.hour));

  return (
    <div className="space-y-4">
      {/* KPI tiles — CaseGeni flavour */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <KpiTile
          label="Peak Hour"
          value={tx.peak_hour_label}
          sub={`${tx.peak_tps_1h.toFixed(1)} TPS`}
          Icon={Clock}
          grad="from-violet-500/15 to-purple-500/5"
          ring="ring-violet-500/20"
          valueColor="text-violet-700"
          iconColor="text-violet-600"
        />
        <KpiTile
          label="Idle Hour"
          value={`${tx.idle_hour}:00`}
          sub={`${(tx.hourly_tps[String(tx.idle_hour)] ?? 0).toFixed(2)} TPS`}
          Icon={TrendingUp}
          grad="from-blue-500/15 to-indigo-500/5"
          ring="ring-blue-500/20"
          valueColor="text-blue-700"
          iconColor="text-blue-600"
        />
        <KpiTile
          label="Load Shape"
          value={tx.load_shape}
          sub={`${tx.endpoints.length} endpoints`}
          Icon={Layers}
          grad="from-amber-500/15 to-orange-500/5"
          ring="ring-amber-500/20"
          valueColor="text-amber-700"
          iconColor="text-amber-600"
        />
      </div>

      <div className="rounded-xl border bg-card p-5">
        <h3 className="font-semibold text-sm mb-3">Hourly TPS Profile</h3>
        <HourlyBar data={hourly} />
      </div>

      {tx.daily_stats.length > 0 && (
        <div className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold text-sm mb-3">Daily Volume</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted-foreground border-b">
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4 text-right">Count</th>
                  <th className="py-2 pr-4 text-right">Mean TPS</th>
                  <th className="py-2 text-right">Peak TPS</th>
                </tr>
              </thead>
              <tbody>
                {tx.daily_stats.map((d) => (
                  <tr key={d.date} className="border-b last:border-0">
                    <td className="py-2 pr-4 font-mono">{d.date}</td>
                    <td className="py-2 pr-4 text-right">{fmt(d.count)}</td>
                    <td className="py-2 pr-4 text-right">{d.tps_mean.toFixed(2)}</td>
                    <td className="py-2 text-right">{d.tps_peak.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function HourlyBar({ data }: { data: Array<{ hour: string; tps: number }> }) {
  const max = Math.max(...data.map((d) => d.tps), 1);
  const BAR_AREA_PX = 96;
  return (
    <div className="flex items-end gap-0.5">
      {data.map((d) => {
        const barH = Math.max((d.tps / max) * BAR_AREA_PX, 2);
        return (
          <div key={d.hour} className="flex-1 flex flex-col items-center gap-0.5">
            <div
              className="w-full bg-gradient-to-t from-violet-500 to-violet-300 rounded-t"
              style={{ height: barH }}
              title={`${d.hour}:00 — ${d.tps.toFixed(2)} TPS`}
            />
            <span className="text-[9px] text-muted-foreground font-mono">{d.hour}</span>
          </div>
        );
      })}
    </div>
  );
}

// ─── Endpoints tab ────────────────────────────────────────────────────────────

function EndpointsTable({ endpoints }: { endpoints: BrownfieldEndpointStat[] }) {
  if (!endpoints.length) {
    return (
      <div className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
        No endpoint data captured.
      </div>
    );
  }

  const totalCount = endpoints.reduce((sum, e) => sum + e.count, 0);

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-muted/30">
            <tr className="text-left">
              <th className="py-2 px-4">Endpoint</th>
              <th className="py-2 px-4 text-right">Count</th>
              <th className="py-2 px-4 text-right">Traffic %</th>
              <th className="py-2 px-4 text-right">Errors</th>
              <th className="py-2 px-4 text-right">Mean ms</th>
              <th className="py-2 px-4 text-right">p50</th>
              <th className="py-2 px-4 text-right">p90</th>
              <th className="py-2 px-4 text-right">p99</th>
              <th className="py-2 px-4 text-right">TPS mean</th>
              <th className="py-2 px-4 text-right">TPS peak</th>
            </tr>
          </thead>
          <tbody>
            {endpoints.map((e) => (
              <tr key={e.endpoint} className="border-t hover:bg-muted/20 transition-colors">
                <td className="py-2 px-4 font-mono truncate max-w-xs">{e.endpoint}</td>
                <td className="py-2 px-4 text-right">{fmt(e.count)}</td>
                <td className="py-2 px-4 text-right">
                  {totalCount > 0 ? ((e.count / totalCount) * 100).toFixed(1) : "0.0"}%
                </td>
                <td className="py-2 px-4 text-right">
                  <span
                    className={
                      e.error_rate > 5
                        ? "text-rose-600"
                        : e.error_rate > 1
                          ? "text-amber-600"
                          : "text-muted-foreground"
                    }
                  >
                    {e.error_count} ({e.error_rate.toFixed(1)}%)
                  </span>
                </td>
                <td className="py-2 px-4 text-right">{e.mean_ms.toFixed(0)}</td>
                <td className="py-2 px-4 text-right">{e.p50_ms.toFixed(0)}</td>
                <td className="py-2 px-4 text-right">{e.p90_ms.toFixed(0)}</td>
                <td className="py-2 px-4 text-right">{e.p99_ms.toFixed(0)}</td>
                <td className="py-2 px-4 text-right">{e.tps_mean.toFixed(2)}</td>
                <td className="py-2 px-4 text-right">{e.tps_peak_1h.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Personas tab ─────────────────────────────────────────────────────────────

function PersonasView({ result }: { result: BrownfieldResult }) {
  const pm = result.persona_model;

  if (!pm.available) {
    return (
      <div className="rounded-xl border bg-card p-6 space-y-2">
        <p className="text-sm font-semibold">Persona model not available</p>
        <p className="text-xs text-muted-foreground">
          {pm.reason ?? "Insufficient session data to derive personas."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Insight tiles — CaseGeni KPI style */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KpiTile
          label="Total Sessions"
          value={fmt(pm.total_sessions ?? 0)}
          Icon={Users}
          grad="from-indigo-500/15 to-blue-500/5"
          ring="ring-indigo-500/20"
          valueColor="text-indigo-700"
          iconColor="text-indigo-600"
        />
        <KpiTile
          label="Personas Detected"
          value={String(pm.detected_k ?? 0)}
          sub={`searched up to k=${pm.max_k_searched ?? 0}`}
          Icon={LayoutGrid}
          grad="from-violet-500/15 to-purple-500/5"
          ring="ring-violet-500/20"
          valueColor="text-violet-700"
          iconColor="text-violet-600"
        />
        <KpiTile
          label="Session Coverage"
          value={`${(pm.coverage ?? 0).toFixed(0)}%`}
          Icon={Target}
          grad="from-emerald-500/15 to-teal-500/5"
          ring="ring-emerald-500/20"
          valueColor="text-emerald-700"
          iconColor="text-emerald-600"
        />
        <KpiTile
          label="Signal Quality"
          value={pm.signal ?? "—"}
          Icon={Zap}
          grad="from-amber-500/15 to-orange-500/5"
          ring="ring-amber-500/20"
          valueColor="text-amber-700"
          iconColor="text-amber-600"
        />
      </div>

      {/* Persona cards */}
      <div className="space-y-3">
        {(pm.personas ?? []).map((p) => (
          <PersonaCard key={p.name} persona={p} />
        ))}
      </div>
    </div>
  );
}

function PersonaCard({ persona }: { persona: BrownfieldPersona }) {
  const [expanded, setExpanded] = useState(false);
  const thinkEntries = Object.entries(persona.think_times ?? {});

  return (
    <div className="rounded-xl border bg-card p-4 space-y-3">
      {/* Header: name + entry→exit */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <h3 className="text-sm font-semibold">{persona.name}</h3>
        <div className="flex items-center gap-1.5 rounded-md border bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground">
          <span className="font-mono">{persona.entry}</span>
          <span className="opacity-40">→</span>
          <span className="font-mono">{persona.exit}</span>
        </div>
      </div>

      {/* Stat chips */}
      <div className="flex flex-wrap gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">
          {fmt(persona.sessions)} sessions
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">
          {(persona.share).toFixed(1)}% share
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">
          {persona.avg_steps.toFixed(1)} avg steps
        </span>
        {persona.concurrency_vu !== undefined && persona.concurrency_vu > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 dark:bg-indigo-900/30 px-2.5 py-0.5 text-xs font-medium text-indigo-700 dark:text-indigo-400">
            ~{persona.concurrency_vu} VUs
          </span>
        )}
      </div>

      {/* Think times — collapsible */}
      {thinkEntries.length > 0 && (
        <div className="rounded-lg border overflow-hidden">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="w-full flex items-center justify-between px-3 py-2 bg-muted/30 hover:bg-muted/50 transition-colors text-xs font-medium"
          >
            <span className="text-muted-foreground">
              Think Times ({thinkEntries.length})
            </span>
            {expanded
              ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" />
              : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />}
          </button>
          {expanded && (
            <table className="w-full text-xs">
              <thead className="bg-muted/20">
                <tr className="text-left text-muted-foreground border-b">
                  <th className="py-1.5 px-3 font-medium">Transition</th>
                  <th className="py-1.5 px-3 text-right font-medium">Mean (ms)</th>
                  <th className="py-1.5 px-3 text-right font-medium">Std Dev (ms)</th>
                </tr>
              </thead>
              <tbody>
                {thinkEntries.map(([key, val]) => (
                  <tr key={key} className="border-b last:border-0 hover:bg-muted/20 transition-colors">
                    <td className="py-1.5 px-3 font-mono text-[10px] text-muted-foreground">{key}</td>
                    <td className="py-1.5 px-3 text-right font-semibold">{val.mean_ms.toFixed(0)}</td>
                    <td className="py-1.5 px-3 text-right text-muted-foreground">{val.std_ms.toFixed(0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Shared sub-components ────────────────────────────────────────────────────

function KpiTile({
  label,
  value,
  sub,
  Icon,
  grad,
  ring,
  valueColor,
  iconColor,
}: {
  label: string;
  value: string;
  sub?: string;
  Icon: React.ElementType;
  grad: string;
  ring: string;
  valueColor: string;
  iconColor: string;
}) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border border-border bg-gradient-to-br p-4 ring-1 transition-shadow hover:shadow-md",
        grad,
        ring,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          <p className={cn("mt-1 text-2xl font-bold leading-none", valueColor)}>{value}</p>
          {sub && <p className="mt-2 text-xs text-muted-foreground truncate">{sub}</p>}
        </div>
        <div className={cn("shrink-0 rounded-lg bg-white/70 p-2 shadow-sm", iconColor)}>
          <Icon className="w-4 h-4" />
        </div>
      </div>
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
  value: string | number;
  tone?: "default" | "warn";
}) {
  return (
    <div
      className={`rounded-lg border px-3 py-1.5 ${tone === "warn" ? "border-amber-500/30 bg-amber-50/50 dark:bg-amber-950/20" : ""
        }`}
    >
      <div className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</div>
      <div className="text-sm font-semibold">{value}</div>
    </div>
  );
}

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}
