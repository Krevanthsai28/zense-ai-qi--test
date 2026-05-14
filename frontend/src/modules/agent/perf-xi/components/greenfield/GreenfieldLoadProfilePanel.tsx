"use client";

/**
 * GreenfieldLoadProfilePanel
 *
 * Wraps the brownfield LoadProfilePanel for use in the Greenfield results.
 * Since greenfield has no real traffic traces we synthesise a persona_model
 * from the journey_funnel produced by the explainability layer so the
 * downstream generateLoadProfile API receives a well-formed payload.
 *
 * Journey → Persona mapping:
 *   name              = journey name
 *   share             = journey share_pct (0-100 percent — engine divides by 100)
 *   sessions          = derived from share × a nominal 10 000 sessions base
 *   avg_steps         = estimated from sess_min (longer session → more steps)
 *   dominant_path     = [journey name] (single step — BRD has no URL detail)
 *   entry/exit        = journey name
 *   think_times       = uniform estimate based on sess_min
 *   concurrency_vu    = cu from journey funnel
 */

import { useMemo } from "react";
import { LoadProfilePanel } from "../brownfield/LoadProfilePanel";
import type { GreenfieldResult, PersonaAllocation } from "../../types";

interface GreenfieldLoadProfilePanelProps {
  result: GreenfieldResult;
}

export function GreenfieldLoadProfilePanel({ result }: GreenfieldLoadProfilePanelProps) {
  const jf = result.explainability.journey_funnel ?? [];
  const peakTps = result.workload_model.tps_bands?.system_tps?.peak ?? 1;

  // Build a synthetic persona_model from the journey funnel
  const personaModel = useMemo(() => {
    if (!jf.length) {
      return { available: false, reason: "No journey funnel data in greenfield result." };
    }

    const NOMINAL_SESSIONS = 10_000;
    const personas = jf.map((row) => {
      // traffic_share must be in percent (0-100): the Python engine does share/100 internally
      const sharePct = row.share_pct;
      const sessions = Math.round((sharePct / 100) * NOMINAL_SESSIONS);

      // Estimate steps from session duration (rule of thumb: ~1 step per minute, min 2)
      const sessMin = typeof row.sess_min === "number" ? row.sess_min : parseFloat(String(row.sess_min)) || 5;
      const avgSteps = Math.max(2, Math.round(sessMin));

      // Estimate think time: session_duration / steps (in ms), with a minimum of 1 s
      const thinkMeanMs = Math.max(1000, Math.round((sessMin * 60 * 1000) / avgSteps));
      const thinkStdMs  = Math.round(thinkMeanMs * 0.3);   // 30 % std as a reasonable estimate

      return {
        name:           row.journey,
        sessions,
        share:          sharePct,     // percent (0-100) — engine divides by 100 internally
        dominant_path:  [row.journey],
        entry:          row.journey,
        exit:           row.journey,
        avg_steps:      avgSteps,
        think_times: {
          [row.journey]: { mean_ms: thinkMeanMs, std_ms: thinkStdMs },
        },
        concurrency_vu: row.cu,
      };
    });

    return {
      available:      true,
      total_sessions: NOMINAL_SESSIONS,
      signal:         "GREENFIELD_JOURNEY_FUNNEL",
      coverage:       1,
      detected_k:     personas.length,
      max_k_searched: personas.length,
      personas,
    };
  }, [jf]);

  // Map journey name → funnel row for expand content
  const journeyMap = useMemo(() => {
    const m = new Map<string, (typeof jf)[0]>();
    for (const row of jf) m.set(row.journey, row);
    return m;
  }, [jf]);

  // Build a minimal endpoints list — one entry per journey so the API is happy
  const endpoints = useMemo(
    () =>
      jf.map((row) => ({
        endpoint:    `/${row.journey.toLowerCase().replace(/\s+/g, "-")}`,
        count:       Math.round((row.share_pct / 100) * 100_000),
        error_count: 0,
        error_rate:  0,
        mean_ms:     200,
        p50_ms:      150,
        p90_ms:      400,
        p99_ms:      800,
        tps_mean:    parseFloat(row.tps_peak.toFixed(4)),
        tps_peak_1h: parseFloat(row.tps_peak.toFixed(4)),
      })),
    [jf],
  );

  /** Expand content: journey metrics shown when a row is opened */
  const expandContent = (a: PersonaAllocation) => {
    const row = journeyMap.get(a.name);
    if (!row) return null;
    const sessMin =
      typeof row.sess_min === "number" ? row.sess_min : parseFloat(String(row.sess_min)) || 0;
    const metrics = [
      { label: "Share",            value: `${row.share_pct.toFixed(1)}%` },
      { label: "Concurrent Users", value: String(row.cu) },
      { label: "Session Duration", value: `${sessMin.toFixed(1)} min` },
      { label: "Peak TPS",         value: row.tps_peak.toFixed(3) },
      { label: "SLA Tier",         value: row.sla  || "—" },
      { label: "Source",           value: row.source || "—" },
    ];
    return (
      <div className="space-y-2 py-1">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          Journey details — {row.journey}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
          {metrics.map(({ label, value }) => (
            <div
              key={label}
              className="rounded-lg border bg-muted/30 px-2.5 py-2 space-y-0.5"
            >
              <p className="text-[9px] text-muted-foreground leading-none">{label}</p>
              <p className="text-xs font-semibold truncate">{value}</p>
            </div>
          ))}
        </div>
      </div>
    );
  };

  if (!jf.length) {
    return (
      <div className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
        Load Profile generation requires a journey funnel. Re-run the pipeline with a BRD or FRD
        document so the explainability layer can produce journey data.
      </div>
    );
  }

  return (
    <LoadProfilePanel
      personaModel={personaModel}
      endpoints={endpoints}
      peakTps={peakTps}
      journeyMode
      expandContent={expandContent}
    />
  );
}
