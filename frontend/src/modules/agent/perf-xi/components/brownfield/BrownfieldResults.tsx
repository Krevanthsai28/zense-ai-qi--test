"use client";

import { useState } from "react";
import { Activity, Users, Globe, CheckCircle2, ChevronDown, ChevronUp } from "lucide-react";
import type {
  BrownfieldEndpointStat,
  BrownfieldPersona,
  BrownfieldResult,
} from "../../types";

interface BrownfieldResultsProps {
  result: BrownfieldResult;
}

type Tab = "overview" | "endpoints" | "personas";

const TABS: Array<{ id: Tab; label: string; Icon: typeof Activity }> = [
  { id: "overview", label: "Overview", Icon: Activity },
  { id: "endpoints", label: "Endpoints", Icon: Globe },
  { id: "personas", label: "Personas", Icon: Users },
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

      {tab === "overview" && <Overview result={result} />}
      {tab === "endpoints" && <EndpointsTable endpoints={tx.endpoints} />}
      {tab === "personas" && <PersonasView result={result} />}
    </div>
  );
}

function Overview({ result }: { result: BrownfieldResult }) {
  const tx = result.transaction_model;
  const hourly = Object.entries(tx.hourly_tps)
    .map(([h, v]) => ({ hour: h, tps: Number(v) }))
    .sort((a, b) => Number(a.hour) - Number(b.hour));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <KeyCard
          label="Peak hour"
          primary={tx.peak_hour_label}
          secondary={`${tx.peak_tps_1h.toFixed(1)} TPS`}
        />
        <KeyCard
          label="Idle hour"
          primary={`${tx.idle_hour}:00`}
          secondary={`${(tx.hourly_tps[String(tx.idle_hour)] ?? 0).toFixed(2)} TPS`}
        />
        <KeyCard
          label="Load shape"
          primary={tx.load_shape}
          secondary={`${tx.endpoints.length} endpoints`}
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

// Fix 1: Use pixel-based heights so bars render correctly regardless of parent flex context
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
              className="w-full bg-gradient-to-t from-pink-600 to-pink-400 rounded-t"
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

function EndpointsTable({ endpoints }: { endpoints: BrownfieldEndpointStat[] }) {
  if (!endpoints.length) {
    return (
      <div className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
        No endpoint data captured.
      </div>
    );
  }

  // Fix 3: compute total count for Traffic %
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
              <tr key={e.endpoint} className="border-t">
                <td className="py-2 px-4 font-mono truncate max-w-xs">{e.endpoint}</td>
                <td className="py-2 px-4 text-right">{fmt(e.count)}</td>
                {/* Fix 3: Traffic % */}
                <td className="py-2 px-4 text-right">
                  {totalCount > 0 ? ((e.count / totalCount) * 100).toFixed(1) : "0.0"}%
                </td>
                {/* Fix 2: error_rate already comes as a percentage from backend — display as-is */}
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

function PersonasView({ result }: { result: BrownfieldResult }) {
  const pm = result.persona_model;

  if (!pm.available) {
    return (
      <div className="rounded-xl border bg-card p-5 space-y-2">
        <p className="text-sm font-medium">Persona model not available</p>
        <p className="text-xs text-muted-foreground">
          {pm.reason ?? "Insufficient session data to derive personas."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KeyCard label="Total sessions" primary={fmt(pm.total_sessions ?? 0)} secondary="" />
        <KeyCard label="Detected k" primary={String(pm.detected_k ?? 0)} secondary={`max ${pm.max_k_searched ?? 0}`} />
        {/* Fix 4: coverage already comes as a percentage (e.g. 100) — display as-is */}
        <KeyCard
          label="Coverage"
          primary={`${(pm.coverage ?? 0).toFixed(0)}%`}
          secondary=""
        />
        <KeyCard label="Signal" primary={pm.signal ?? "—"} secondary="" />
      </div>

      <div className="space-y-3">
        {(pm.personas ?? []).map((p) => (
          <PersonaCard key={p.name} persona={p} />
        ))}
      </div>
    </div>
  );
}

// Fix 5: Replace dominant_path with collapsible think_times table
function PersonaCard({ persona }: { persona: BrownfieldPersona }) {
  const [expanded, setExpanded] = useState(false);
  const thinkEntries = Object.entries(persona.think_times ?? {});

  return (
    <div className="rounded-xl border bg-card p-5 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-sm">{persona.name}</h3>
          <p className="text-xs text-muted-foreground">
            {fmt(persona.sessions)} sessions · {(persona.share * 100).toFixed(1)}% share ·{" "}
            avg {persona.avg_steps.toFixed(1)} steps
          </p>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <div>
            entry: <span className="font-mono">{persona.entry}</span>
          </div>
          <div>
            exit: <span className="font-mono">{persona.exit}</span>
          </div>
        </div>
      </div>

      {thinkEntries.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex items-center gap-1 text-[10px] text-muted-foreground uppercase tracking-wider hover:text-foreground transition-colors"
          >
            {expanded ? (
              <ChevronUp className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
            Think Times ({thinkEntries.length})
          </button>
          {expanded && (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-muted-foreground border-b">
                    <th className="py-1.5 pr-4">Transition</th>
                    <th className="py-1.5 pr-4 text-right">Mean (ms)</th>
                    <th className="py-1.5 text-right">Std Dev (ms)</th>
                  </tr>
                </thead>
                <tbody>
                  {thinkEntries.map(([key, val]) => (
                    <tr key={key} className="border-b last:border-0">
                      <td className="py-1.5 pr-4 font-mono text-[10px]">{key}</td>
                      <td className="py-1.5 pr-4 text-right">{val.mean_ms.toFixed(0)}</td>
                      <td className="py-1.5 text-right">{val.std_ms.toFixed(0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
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
      className={`rounded-lg border px-3 py-1.5 ${
        tone === "warn" ? "border-amber-500/30 bg-amber-50/50 dark:bg-amber-950/20" : ""
      }`}
    >
      <div className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</div>
      <div className="text-sm font-semibold">{value}</div>
    </div>
  );
}

function KeyCard({
  label,
  primary,
  secondary,
}: {
  label: string;
  primary: string;
  secondary: string;
}) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</div>
      <div className="text-xl font-semibold mt-1">{primary}</div>
      {secondary && <div className="text-xs text-muted-foreground">{secondary}</div>}
    </div>
  );
}

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}
