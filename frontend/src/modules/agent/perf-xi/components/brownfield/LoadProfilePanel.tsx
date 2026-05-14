"use client";

import { useState } from "react";
import type React from "react";
import {
  Activity,
  AlertCircle,
  BarChart2,
  ChevronDown,
  Loader2,
  Play,
  RefreshCw,
  Users,
  Zap,
  Clock,
  Timer,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { generateLoadProfile } from "../../services/perf-xi.service";
import type {
  BrownfieldEndpointStat,
  BrownfieldResult,
  LoadProfile,
  PersonaAllocation,
  RampSchedulePoint,
} from "../../types";

// ΓöÇΓöÇΓöÇ Props ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

interface LoadProfilePanelProps {
  personaModel: BrownfieldResult["persona_model"];
  endpoints: BrownfieldEndpointStat[];
  peakTps: number;
  /** When true, labels say "Journey" instead of "Persona" */
  journeyMode?: boolean;
  /** Optional custom expand content per allocation row */
  expandContent?: (allocation: PersonaAllocation) => React.ReactNode;
}

// ΓöÇΓöÇΓöÇ Main component ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

export function LoadProfilePanel({
  personaModel,
  endpoints,
  peakTps,
  journeyMode = false,
  expandContent,
}: LoadProfilePanelProps) {
  const [mode, setMode] = useState<"auto" | "manual">("manual");
  const [targetVu, setTargetVu] = useState<number>(200);
  const [observedTps, setObservedTps] = useState<number>(peakTps);
  const [rampUpMin, setRampUpMin] = useState<number>(10);
  const [steadyMin, setSteadyMin] = useState<number>(45);
  const [rampDownMin, setRampDownMin] = useState<number>(5);

  // Think time ΓÇö "observed" uses trace data; "custom" lets the user set a min/max range.
  const [thinkMode, setThinkMode] = useState<"observed" | "custom">("observed");
  const [thinkMinSec, setThinkMinSec] = useState<number>(3);
  const [thinkMaxSec, setThinkMaxSec] = useState<number>(5);
  // Advanced Gaussian ╧â (hidden under an expander; defaults to 1 when custom range is used).
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [sigmaFactor, setSigmaFactor] = useState<number>(0);

  const [profile, setProfile] = useState<LoadProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await generateLoadProfile({
        mode,
        target_vu: mode === "manual" ? targetVu : undefined,
        observed_tps: observedTps,
        ramp_up_min: rampUpMin,
        steady_state_min: steadyMin,
        ramp_down_min: rampDownMin,
        think_sigma_factor: sigmaFactor,
        think_override_min_ms: thinkMode === "custom" ? thinkMinSec * 1000 : undefined,
        think_override_max_ms: thinkMode === "custom" ? thinkMaxSec * 1000 : undefined,
        persona_model: personaModel,
        endpoints,
      });
      setProfile(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate load profile");
    } finally {
      setLoading(false);
    }
  };

  if (profile) {
    return (
      <LoadProfileResults
        profile={profile}
        onReset={() => setProfile(null)}
        journeyMode={journeyMode}
        expandContent={expandContent}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border bg-card p-5 space-y-5">
        <div>
          <h3 className="font-semibold text-sm">Load Profile Configuration</h3>
          <p className="text-xs text-muted-foreground">
            Generate VU distribution, pacing, and ramp schedule from the {journeyMode ? "journey" : "persona"} model.
          </p>
        </div>

        {/* Mode toggle */}
        <div className="grid grid-cols-2 gap-3">
          <ModeCard
            active={mode === "auto"}
            onClick={() => setMode("auto")}
            title="Auto-detect VUs"
            description="VU count derived from Little's Law (observed traffic)"
          />
          <ModeCard
            active={mode === "manual"}
            onClick={() => setMode("manual")}
            title="Manual (set target VUs)"
            description="Specify VU count ΓÇö pacing locked to observed TPS"
          />
        </div>

        {/* Inputs */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {mode === "manual" && (
            <div className="space-y-1.5">
              <Label className="text-xs">Target VU count</Label>
              <Input
                type="number"
                value={targetVu}
                min={1}
                max={100000}
                className="h-8 text-xs"
                onChange={(e) => setTargetVu(Number(e.target.value))}
              />
            </div>
          )}
          <div className="space-y-1.5">
            <Label className="text-xs">Observed peak TPS</Label>
            <Input
              type="number"
              value={observedTps}
              min={0.001}
              step={0.001}
              className="h-8 text-xs"
              onChange={(e) => setObservedTps(Number(e.target.value))}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Ramp-up (minutes)</Label>
            <Input
              type="number"
              value={rampUpMin}
              min={0}
              max={120}
              className="h-8 text-xs"
              onChange={(e) => setRampUpMin(Number(e.target.value))}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Steady state (minutes)</Label>
            <Input
              type="number"
              value={steadyMin}
              min={1}
              max={1440}
              className="h-8 text-xs"
              onChange={(e) => setSteadyMin(Number(e.target.value))}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Ramp-down (minutes)</Label>
            <Input
              type="number"
              value={rampDownMin}
              min={0}
              max={120}
              className="h-8 text-xs"
              onChange={(e) => setRampDownMin(Number(e.target.value))}
            />
          </div>
        </div>

        {/* Think time section */}
        <div className="space-y-3">
          <Label className="text-xs font-semibold">Think Time (per transaction)</Label>

          {/* Source toggle */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setThinkMode("observed")}
              className={cn(
                "text-left rounded-lg border p-2.5 transition-all text-xs",
                thinkMode === "observed"
                  ? "border-pink-500 bg-pink-50/50 dark:bg-pink-950/20 text-pink-700 font-medium"
                  : "hover:border-pink-500/40 text-muted-foreground",
              )}
            >
              <p className="font-medium">From traces</p>
              <p className="text-[10px] mt-0.5 opacity-75">Use think times measured in traffic data</p>
            </button>
            <button
              type="button"
              onClick={() => setThinkMode("custom")}
              className={cn(
                "text-left rounded-lg border p-2.5 transition-all text-xs",
                thinkMode === "custom"
                  ? "border-pink-500 bg-pink-50/50 dark:bg-pink-950/20 text-pink-700 font-medium"
                  : "hover:border-pink-500/40 text-muted-foreground",
              )}
            >
              <p className="font-medium">Custom range</p>
              <p className="text-[10px] mt-0.5 opacity-75">Specify min / max seconds per step</p>
            </button>
          </div>

          {/* Custom range inputs */}
          {thinkMode === "custom" && (
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <div className="flex-1 space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Min (seconds)</Label>
                  <Input
                    type="number"
                    value={thinkMinSec}
                    min={0}
                    step={0.5}
                    className="h-8 text-xs"
                    onChange={(e) => setThinkMinSec(Math.max(0, Number(e.target.value)))}
                  />
                </div>
                <span className="text-muted-foreground text-sm mt-4">ΓÇô</span>
                <div className="flex-1 space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Max (seconds)</Label>
                  <Input
                    type="number"
                    value={thinkMaxSec}
                    min={0}
                    step={0.5}
                    className="h-8 text-xs"
                    onChange={(e) => setThinkMaxSec(Math.max(0, Number(e.target.value)))}
                  />
                </div>
              </div>
              <p className="text-[10px] text-muted-foreground">
                Gaussian meanΓÇë=ΓÇë{(((thinkMinSec + thinkMaxSec) / 2)).toFixed(1)}ΓÇësΓÇë&nbsp;┬▒ΓÇë{((thinkMaxSec - thinkMinSec) / 2).toFixed(1)}ΓÇës stdΓÇëΓÇöΓÇëVU count will be sized for this range.
              </p>
            </div>
          )}

          {/* Advanced: ╧â factor */}
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
          >
            <span>{showAdvanced ? "Γû╛" : "Γû╕"}</span>
            Advanced ΓÇö Gaussian percentile (╧â factor)
          </button>

          {showAdvanced && (
            <div className="space-y-2 pl-3 border-l-2 border-muted">
              <p className="text-[10px] text-muted-foreground">
                Scales effective thinkΓÇë=ΓÇë╬╝ΓÇë+ΓÇë╧âΓÇë├ùΓÇëstd. Use this to size VUs for slower-user percentiles.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {([
                  { v: 0,     label: "0ΓÇëΓÇöΓÇëMean" },
                  { v: 1.0,   label: "1╧âΓÇëΓÇöΓÇë84th" },
                  { v: 1.645, label: "1.645╧âΓÇëΓÇöΓÇë95th" },
                  { v: 2.0,   label: "2╧âΓÇëΓÇöΓÇë97.7th" },
                ] as { v: number; label: string }[]).map((p) => (
                  <button
                    key={p.v}
                    type="button"
                    onClick={() => setSigmaFactor(p.v)}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-[11px] transition-all",
                      sigmaFactor === p.v
                        ? "border-violet-500 bg-violet-50/60 dark:bg-violet-950/30 text-violet-700 font-semibold"
                        : "hover:border-violet-400/50 text-muted-foreground",
                    )}
                  >
                    {p.label}
                  </button>
                ))}
                <Input
                  type="number"
                  value={sigmaFactor}
                  min={0}
                  max={5}
                  step={0.1}
                  className="h-7 w-20 text-xs"
                  onChange={(e) => setSigmaFactor(Math.max(0, Number(e.target.value)))}
                />
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-lg bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {error}
          </div>
        )}

        <div className="flex justify-end">
          <Button
            onClick={handleGenerate}
            disabled={loading || !personaModel.available}
            className="bg-pink-600 hover:bg-pink-700 text-white"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 mr-1.5" />
            )}
            Generate Load Profile
          </Button>
        </div>
      </div>

      {!personaModel.available && (
        <div className="rounded-xl border bg-muted/30 p-4 text-sm text-muted-foreground">
          {journeyMode
            ? "Journey model is unavailable ΓÇö run the Greenfield pipeline first to enable load profile generation."
            : "Persona model is unavailable ΓÇö run traffic analysis first to enable load profile generation."}
        </div>
      )}
    </div>
  );
}

// ΓöÇΓöÇΓöÇ Results view ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

function LoadProfileResults({
  profile,
  onReset,
  journeyMode = false,
  expandContent,
}: {
  profile: LoadProfile;
  onReset: () => void;
  journeyMode?: boolean;
  expandContent?: (allocation: PersonaAllocation) => React.ReactNode;
}) {
  const totalMin = (profile.total_duration_sec / 60).toFixed(1);
  const rampUpMin = (profile.ramp_up_sec / 60).toFixed(1);
  const steadyMin = (profile.steady_state_sec / 60).toFixed(1);
  const rampDownMin = (profile.ramp_down_sec / 60).toFixed(1);

  return (
    <div className="space-y-5">
      {/* KPI cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KpiCard
          label="Total VUs"
          value={String(profile.total_vus)}
          Icon={Users}
          grad="from-indigo-500/15 to-blue-500/5"
          ring="ring-indigo-500/20"
          valueColor="text-indigo-700"
          iconColor="text-indigo-600"
        />
        <KpiCard
          label="Target TPS"
          value={profile.overall_target_tps.toFixed(4)}
          Icon={Zap}
          grad="from-violet-500/15 to-purple-500/5"
          ring="ring-violet-500/20"
          valueColor="text-violet-700"
          iconColor="text-violet-600"
        />
        <KpiCard
          label="Test Duration"
          value={`${totalMin} min`}
          sub={`${rampUpMin}Γåæ ┬╖ ${steadyMin} ┬╖ ${rampDownMin}Γåô`}
          Icon={Clock}
          grad="from-emerald-500/15 to-teal-500/5"
          ring="ring-emerald-500/20"
          valueColor="text-emerald-700"
          iconColor="text-emerald-600"
        />
        <KpiCard
          label="Mode"
          value={profile.mode.charAt(0).toUpperCase() + profile.mode.slice(1)}
          sub={profile.think_sigma_factor > 0 ? `╧âΓÇë=ΓÇë${profile.think_sigma_factor.toFixed(3)}` : undefined}
          Icon={Activity}
          grad="from-amber-500/15 to-orange-500/5"
          ring="ring-amber-500/20"
          valueColor="text-amber-700"
          iconColor="text-amber-600"
        />
      </div>

      {/* TPS-lock info box ΓÇö manual mode only */}
      {profile.mode === "manual" && (
        <div className="flex items-center gap-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/20 px-4 py-2.5 text-xs text-blue-700 dark:text-blue-400">
          <Timer className="w-3.5 h-3.5 shrink-0" />
          <span>
            Locked to <strong>{profile.observed_tps_used.toFixed(4)} txn/s</strong> ΓÇö increasing VUs
            extends pacing, not throughput. See <em>Rec. think time</em> column for per-persona
            values.
          </span>
        </div>
      )}

      {/* Gaussian timer info ΓÇö when ╧â > 0 */}
      {profile.think_sigma_factor > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-violet-200 dark:border-violet-800 bg-violet-50/60 dark:bg-violet-950/20 px-4 py-2.5 text-xs text-violet-700 dark:text-violet-400">
          <Activity className="w-3.5 h-3.5 shrink-0" />
          <span>
            Gaussian timer: ╧âΓÇë=ΓÇë<strong>{profile.think_sigma_factor.toFixed(3)}</strong> applied ΓÇö
            effective thinkΓÇë=ΓÇë╬╝ΓÇë+ΓÇë{profile.think_sigma_factor.toFixed(3)}ΓÇë├ùΓÇë╧â. VU counts sized for this percentile.
          </span>
        </div>
      )}

      {/* Custom think time override info */}
      {profile.think_override_min_ms != null && profile.think_override_max_ms != null && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/20 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-400">
          <Timer className="w-3.5 h-3.5 shrink-0" />
          <span>
            Custom think time range:{" "}
            <strong>{(profile.think_override_min_ms / 1000).toFixed(1)}ΓÇës</strong>
            {" "}ΓÇô{" "}
            <strong>{(profile.think_override_max_ms / 1000).toFixed(1)}ΓÇës</strong>
            {" "}(meanΓÇë{((profile.think_override_min_ms + profile.think_override_max_ms) / 2000).toFixed(1)}ΓÇës
            , ┬▒{((profile.think_override_max_ms - profile.think_override_min_ms) / 2000).toFixed(1)}ΓÇës std).
            Trace think times overridden.
          </span>
        </div>
      )}

      {/* Allocation table */}
      <div className="rounded-xl border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b flex items-center gap-2">
          <BarChart2 className="w-3.5 h-3.5 text-muted-foreground" />
          <span className="text-sm font-semibold">VU Allocation</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/30">
              <tr className="text-left">
                <th className="py-2 px-4">{journeyMode ? "Journey" : "Persona"}</th>
                <th className="py-2 px-4 text-right">VUs</th>
                <th className="py-2 px-4 text-right">Traffic %</th>
                <th className="py-2 px-4 text-right">Iter. dur (s)</th>
                <th className="py-2 px-4 text-right">Iter/s</th>
                <th className="py-2 px-4 text-right">TPS</th>
                <th className="py-2 px-4 text-right" title="Average pause between steps measured from real traffic traces">Avg Think (ms)</th>
                <th className="py-2 px-4 text-right" title="How much the think time varied in real traffic (standard deviation)">Variation (ms)</th>
                <th className="py-2 px-4 text-right" title="Think time that will be scripted into the load test">Script Think (ms)</th>
                <th className="py-2 px-4 text-right">Steps</th>
              </tr>
            </thead>
            <tbody>
              {profile.allocations.map((a) => (
                <AllocationRow key={a.name} allocation={a} expandContent={expandContent} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ramp chart */}
      <div className="rounded-xl border bg-card p-5 space-y-3">
        <h3 className="font-semibold text-sm">Ramp Schedule</h3>
        <RampChart
          schedule={profile.ramp_schedule}
          rampUpSec={profile.ramp_up_sec}
          steadyStateSec={profile.steady_state_sec}
          rampDownSec={profile.ramp_down_sec}
          totalVus={profile.total_vus}
        />
      </div>

      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={onReset}>
          <RefreshCw className="w-3 h-3 mr-1.5" />
          Reconfigure
        </Button>
      </div>
    </div>
  );
}

function AllocationRow({
  allocation: a,
  expandContent,
}: {
  allocation: PersonaAllocation;
  expandContent?: (a: PersonaAllocation) => React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);

  // Default expand content: numbered list of journey steps
  const defaultContent =
    a.journey_steps.length > 0 ? (
      <div className="space-y-2 py-1">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          Transaction steps
        </p>
        <ol className="space-y-1">
          {a.journey_steps.map((step, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-muted flex items-center justify-center text-[9px] font-semibold text-muted-foreground shrink-0">
                {i + 1}
              </span>
              <span className="text-xs font-mono">{step}</span>
            </li>
          ))}
        </ol>
      </div>
    ) : null;

  const content = expandContent ? expandContent(a) : defaultContent;

  return (
    <>
      <tr
        className="border-t hover:bg-muted/20 transition-colors cursor-pointer select-none"
        onClick={() => content && setExpanded((v) => !v)}
      >
        <td className="py-2 px-4 font-medium">
          <span className="flex items-center gap-1.5">
            {content && (
              <ChevronDown
                className={cn(
                  "w-3.5 h-3.5 text-muted-foreground transition-transform duration-150 shrink-0",
                  expanded && "rotate-180",
                )}
              />
            )}
            {a.name}
          </span>
        </td>
        <td className="py-2 px-4 text-right font-semibold">{a.allocated_vus}</td>
        <td className="py-2 px-4 text-right">{a.traffic_share_pct.toFixed(1)}%</td>
        <td className="py-2 px-4 text-right">{a.pacing_sec.toFixed(1)}</td>
        <td className="py-2 px-4 text-right">{a.iteration_rate.toFixed(4)}</td>
        <td className="py-2 px-4 text-right">{a.target_tps.toFixed(4)}</td>
        <td
          className="py-2 px-4 text-right text-muted-foreground"
          title="Average think time from traffic traces"
        >
          {a.think_time_mean_ms.toFixed(0)}
        </td>
        <td
          className="py-2 px-4 text-right text-muted-foreground"
          title="How much think time varied in traces"
        >
          ┬▒{a.think_time_std_ms.toFixed(0)}
        </td>
        <td
          className="py-2 px-4 text-right font-semibold text-violet-700"
          title="Think time scripted into the load test (Gaussian mean + ╧â offset if set)"
        >
          {a.gaussian_think_ms.toFixed(0)}
        </td>
        <td className="py-2 px-4 text-right">{a.step_count}</td>
      </tr>
      {expanded && content && (
        <tr className="bg-muted/10 border-t">
          <td colSpan={10} className="px-8 py-3">
            {content}
          </td>
        </tr>
      )}
    </>
  );
}

// ΓöÇΓöÇΓöÇ Ramp Chart (custom SVG) ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

function RampChart({
  schedule,
  rampUpSec,
  steadyStateSec,
  rampDownSec,
  totalVus,
}: {
  schedule: RampSchedulePoint[];
  rampUpSec: number;
  steadyStateSec: number;
  rampDownSec: number;
  totalVus: number;
}) {
  if (!schedule.length) return null;

  const W = 700;
  const H = 200;
  const PAD = { top: 16, right: 16, bottom: 36, left: 52 };
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const totalSec = schedule[schedule.length - 1].time_sec;
  const maxVu = Math.max(totalVus, 1);

  // x-axis uses decimal minutes.
  const xScale = (sec: number) => (sec / totalSec) * innerW;
  const yScale = (vu: number) => innerH - (vu / maxVu) * innerH;

  const points = schedule
    .map((p) => `${xScale(p.time_sec).toFixed(1)},${yScale(p.total_vus).toFixed(1)}`)
    .join(" ");

  const rampUpMin = (rampUpSec / 60).toFixed(1);
  const steadyEndMin = ((rampUpSec + steadyStateSec) / 60).toFixed(1);
  const totalMin = (totalSec / 60).toFixed(1);

  const xRampUp = xScale(rampUpSec);
  const xSteadyEnd = xScale(rampUpSec + steadyStateSec);

  // Y-axis ticks.
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => ({
    vu: Math.round(f * maxVu),
    y: yScale(f * maxVu),
  }));

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        style={{ minWidth: 400, maxHeight: 220 }}
      >
        <g transform={`translate(${PAD.left},${PAD.top})`}>
          {/* Phase zones */}
          <rect
            x={0}
            y={0}
            width={xRampUp}
            height={innerH}
            fill="rgba(99,102,241,0.06)"
          />
          <rect
            x={xRampUp}
            y={0}
            width={xSteadyEnd - xRampUp}
            height={innerH}
            fill="rgba(16,185,129,0.06)"
          />
          <rect
            x={xSteadyEnd}
            y={0}
            width={innerW - xSteadyEnd}
            height={innerH}
            fill="rgba(245,158,11,0.06)"
          />

          {/* Phase dividers */}
          {[xRampUp, xSteadyEnd].map((x, i) => (
            <line
              key={i}
              x1={x}
              y1={0}
              x2={x}
              y2={innerH}
              stroke="rgba(148,163,184,0.4)"
              strokeDasharray="4 3"
            />
          ))}

          {/* Phase labels */}
          <text x={xRampUp / 2} y={-4} textAnchor="middle" fontSize={9} fill="rgb(99,102,241)">
            Ramp-up
          </text>
          <text
            x={(xRampUp + xSteadyEnd) / 2}
            y={-4}
            textAnchor="middle"
            fontSize={9}
            fill="rgb(16,185,129)"
          >
            Steady state
          </text>
          <text
            x={(xSteadyEnd + innerW) / 2}
            y={-4}
            textAnchor="middle"
            fontSize={9}
            fill="rgb(245,158,11)"
          >
            Ramp-down
          </text>

          {/* Y-axis gridlines + labels */}
          {yTicks.map(({ vu, y }, idx) => (
            <g key={idx}>
              <line
                x1={0}
                y1={y}
                x2={innerW}
                y2={y}
                stroke="rgba(148,163,184,0.2)"
              />
              <text
                x={-6}
                y={y + 3}
                textAnchor="end"
                fontSize={8}
                fill="rgb(148,163,184)"
              >
                {vu}
              </text>
            </g>
          ))}

          {/* Area fill under the line */}
          <polygon
            points={`0,${innerH} ${points} ${xScale(totalSec).toFixed(1)},${innerH}`}
            fill="rgba(236,72,153,0.12)"
          />

          {/* Line */}
          <polyline
            points={points}
            fill="none"
            stroke="rgb(236,72,153)"
            strokeWidth={1.8}
            strokeLinejoin="round"
          />

          {/* X-axis */}
          <line x1={0} y1={innerH} x2={innerW} y2={innerH} stroke="rgba(148,163,184,0.4)" />

          {/* X-axis labels: 0, ramp-up, steady-end, total */}
          {[
            { min: "0", x: 0 },
            { min: rampUpMin, x: xRampUp },
            { min: steadyEndMin, x: xSteadyEnd },
            { min: totalMin, x: innerW },
          ].map(({ min, x }, idx) => (
            <text
              key={idx}
              x={x}
              y={innerH + 14}
              textAnchor="middle"
              fontSize={8}
              fill="rgb(148,163,184)"
            >
              {min}m
            </text>
          ))}

          {/* Y-axis label */}
          <text
            x={-30}
            y={innerH / 2}
            textAnchor="middle"
            fontSize={8}
            fill="rgb(148,163,184)"
            transform={`rotate(-90, -30, ${innerH / 2})`}
          >
            VUs
          </text>
        </g>
      </svg>
    </div>
  );
}

// ΓöÇΓöÇΓöÇ Sub-components ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ

function ModeCard({
  active,
  onClick,
  title,
  description,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  description: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "text-left rounded-lg border p-3 transition-all",
        active
          ? "border-pink-500 bg-pink-50/50 dark:bg-pink-950/20"
          : "hover:border-pink-500/50",
      )}
    >
      <p className={cn("font-medium text-sm", active ? "text-pink-600" : "")}>{title}</p>
      <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
    </button>
  );
}

function KpiCard({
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
