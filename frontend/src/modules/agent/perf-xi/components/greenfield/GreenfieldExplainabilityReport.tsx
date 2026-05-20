"use client";

import React, { useState } from "react";
import JSZip from "jszip";
import {
  AlertTriangle,
  BookOpen,
  Calculator,
  Download,
  FileText,
  Layers,
  Target,
  TrendingUp,
  Zap,
} from "lucide-react";
import type { CpmConfidenceScore, GreenfieldResult } from "../../types";

// ─────────────────────────────────────────────────────────────────────────────
// Local helpers
// ─────────────────────────────────────────────────────────────────────────────

function fmt(n: number | undefined | null): string {
  if (n == null || isNaN(+n)) return "—";
  const v = +n;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000)     return `${(v / 1_000).toFixed(1)}k`;
  return v.toFixed(v < 10 ? 1 : 0);
}

function tc(s: string): string {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Expand symbolic CPM formula tokens (SS CU, Burst CU) to actual values and append result. */
/** Return the numeric VU that the formula computes, or null if no formula / unrecognised. */
function formulaVU(formula: string | undefined, ss: number, burst: number): number | null {
  if (!formula) return null;
  const pctMatch = formula.match(/(\d+(?:\.\d+)?)\s*%/);
  const pctFrac  = pctMatch ? parseFloat(pctMatch[1]) / 100 : null;
  // "SS CU × 50%" → 12 × 0.5 = 6   |   "SS CU" (no pct) → 12
  if (/\bSS CU\b/i.test(formula))    return pctFrac != null ? Math.round(ss    * pctFrac) : ss;
  // "Burst CU × 150%" → 23 × 1.5 = 35  |  "Burst CU" (no pct) → 23
  if (/\bBurst CU\b/i.test(formula)) return pctFrac != null ? Math.round(burst * pctFrac) : burst;
  return null;
}

function expandFormula(formula: string | undefined, ss: number, burst: number, actual: number): string {
  if (!formula) return "";
  // Use the same ss/burst values shown in Executive Summary.
  // Compute the result mathematically from those values so the equation is self-consistent:
  //   e.g. ss=12, "SS CU × 50%"  → "12 × 50% = 6"
  //        burst=23, "Burst CU × 150%" → "23 × 150% = 35"
  const pctMatch = formula.match(/(\d+(?:\.\d+)?)\s*%/);
  const pctFrac  = pctMatch ? parseFloat(pctMatch[1]) / 100 : null;
  let s = formula;
  let computedResult: number | null = null;
  if (/\bSS CU\b/i.test(s)) {
    s = s.replace(/\bSS CU\b/gi, fmt(ss));
    computedResult = pctFrac != null ? ss * pctFrac : ss;
  }
  if (/\bBurst CU\b/i.test(s)) {
    s = s.replace(/\bBurst CU\b/gi, fmt(burst));
    computedResult = pctFrac != null ? burst * pctFrac : burst;
  }
  if (/[×x*÷/]/.test(s) && !s.includes("=")) {
    s += ` = ${fmt(computedResult ?? actual)}`;
  }
  return s;
}

/** Generate a plain-English justification from the CPM formula. */
function justifyFormula(
  formula: string | undefined,
  actual: number,
  ss: number,
  burst: number,
  burstAmp: number | string,
): string {
  const f        = (formula ?? "").toUpperCase();
  const pctMatch  = formula?.match(/(\d+(?:\.\d+)?)\s*%/);
  const pctFrac   = pctMatch ? parseFloat(pctMatch[1]) / 100 : null;

  if (f.includes("SS CU")) {
    // Use ss directly — same value as shown in Executive Summary KPI card
    const pct = pctMatch ? parseFloat(pctMatch[1]) : (ss > 0 ? Math.round((actual / ss) * 100) : 0);
    if (pct <= 55) return (
      `${pct}% of steady-state CU (${fmt(ss)}) — targets the single highest-traffic journey, ` +
      `isolating the dominant load path in a controlled window. ` +
      `Full-system load (${fmt(ss)} CU across all journeys) is exercised in Soak / Stress tests.`
    );
    if (pct >= 95) return (
      `${pct}% of steady-state CU (${fmt(ss)}) — exercises all journeys simultaneously at system capacity.`
    );
    return (
      `${pct}% of steady-state CU (${fmt(ss)}) — sustained realistic traffic at ${pct}% of system capacity.`
    );
  }

  if (f.includes("BURST CU")) {
    // Use burst directly — same value as shown in Executive Summary KPI card
    const pct       = pctMatch ? parseFloat(pctMatch[1]) : (burst > 0 ? Math.round((actual / burst) * 100) : 0);
    const burstNote = `Burst CU (${fmt(burst)}) = steady-state (${fmt(ss)}) × ${burstAmp}× amplification.`;
    if (pct <= 105) return `${fmt(pctFrac != null ? burst * pctFrac : actual)} = burst CU (${fmt(burst)}). ${burstNote} Tests system under full campaign / festive surge.`;
    return `${pct}% of burst CU (${fmt(burst)}). ${burstNote} Tests auto-scaling, queue resilience, and spike recovery.`;
  }

  // Fallback — derive from numbers
  const isBurstLevel = burst > 0 && actual > ss;
  const ref = isBurstLevel ? burst : ss;
  const pct = ref > 0 ? Math.round((actual / ref) * 100) : 0;
  return `${pct}% of ${isBurstLevel ? `burst CU (${fmt(burst)})` : `steady-state CU (${fmt(ss)})`} — CPM Layer 5 output.`;
}

// ─────────────────────────────────────────────────────────────────────────────
// UI primitives
// ─────────────────────────────────────────────────────────────────────────────

function ExplainSection({
  num,
  title,
  icon: Icon,
  children,
}: {
  num: number | string;
  title: string;
  icon: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <div className="px-5 py-3 border-b bg-pink-500/5 border-l-4 border-l-pink-500 flex items-center gap-3">
        <span className="flex-shrink-0 w-6 h-6 rounded-full bg-[#0d1b4b] text-white text-[10px] font-bold flex items-center justify-center">
          {num}
        </span>
        <Icon className="w-4 h-4 text-pink-500 shrink-0" />
        <h3 className="font-semibold text-sm text-foreground">{title}</h3>
      </div>
      <div className="p-5 space-y-4">{children}</div>
    </div>
  );
}

function ETable({
  headers,
  rows,
  totalRow,
}: {
  headers: string[];
  rows: React.ReactNode[][];
  totalRow?: React.ReactNode[];
}) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-[#0d1b4b] text-white">
            {headers.map((h, i) => (
              <th
                key={i}
                className="px-3 py-2.5 font-semibold uppercase tracking-wide text-[10px] text-left"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr
              key={ri}
              className={`border-b last:border-0 ${ri % 2 !== 0 ? "bg-muted/20" : ""}`}
            >
              {row.map((cell, ci) => (
                <td key={ci} className="px-3 py-2 align-top">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
          {totalRow && (
            <tr className="bg-[#0d1b4b] text-white font-bold">
              {totalRow.map((cell, ci) => (
                <td key={ci} className="px-3 py-2.5">
                  {cell}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function FormulaBox({ lines }: { lines: string[] }) {
  return (
    <pre className="bg-[#0d1117] text-[#c9d1d9] text-[11px] font-mono rounded-lg p-4 overflow-x-auto leading-relaxed whitespace-pre">
      {lines.join("\n")}
    </pre>
  );
}

function NoteBox({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 px-4 py-3">
      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
      <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">{text}</p>
    </div>
  );
}

function KVGrid({
  pairs,
}: {
  pairs: Array<{ label: string; value: string; sub?: string }>;
}) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {pairs.map(({ label, value, sub }) => (
        <div key={label} className="rounded-lg border bg-muted/20 px-4 py-3">
          <div className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</div>
          <div className="font-bold font-mono text-sm mt-0.5">{value}</div>
          {sub && <div className="text-[10px] text-muted-foreground mt-0.5">{sub}</div>}
        </div>
      ))}
    </div>
  );
}

function ConfidencePill({ zone }: { zone: string }) {
  const cls =
    zone === "HIGH"
      ? "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400"
      : zone === "MODERATE"
      ? "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400"
      : "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/40 dark:text-rose-400";
  return (
    <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${cls}`}>
      {zone}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────────────────────

export function ExplainabilityReportView({ result }: { result: GreenfieldResult }) {
  const [downloading,    setDownloading]    = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const wl      = result.workload_model;
  const step0   = wl.step0_domain_classification;
  const step1   = wl.step1_parameter_block as Record<string, unknown> & {
    confidence_score?: CpmConfidenceScore;
  };
  const step2   = wl.step2_steady_state;
  const step3   = wl.step3_burst_workload;
  const targets = wl.performance_test_targets ?? [];
  const confScore: CpmConfidenceScore | undefined =
    step1?.confidence_score ?? (wl.confidence_score as CpmConfidenceScore | undefined);

  if (!step0 || !step2) {
    return (
      <div className="rounded-xl border bg-card p-6 text-sm text-muted-foreground text-center">
        Structured workload model not available — run the full pipeline first.
      </div>
    );
  }

  // ── Derived values (consistent with WorkloadOutputDropdown + KPI strip) ───
  const isPathB     = !(step0.routing_path?.includes("A") ?? false);
  const peakConc    = step0.peak_concentration ?? 0.3;
  const peakPct     = Math.round(peakConc * 100);
  const sessionMin  = (step1?.session_min as number | undefined) ?? 8;
  const sessionSec  = sessionMin * 60;

  // PATH B (Little's Law)
  const mauRaw   = step1?.mau as { low?: number; mid?: number; high?: number } | number | undefined;
  const mau      = typeof mauRaw === "object" && mauRaw !== null ? (mauRaw.mid ?? 0) : (typeof mauRaw === "number" ? mauRaw : 0);
  const dau      = Math.round(mau / 30);
  const peakUsersB = Math.round(dau * peakConc);
  const arrRate    = peakUsersB / 3600;
  const beCalls    = (step1?.backend_calls as number | undefined) ?? 5;

  // PATH A (Transactional)
  const appsPerMinDictRaw = !isPathB ? (step1?.apps_per_min as Record<string, unknown> | undefined) : undefined;
  const appsPerMinVals    = appsPerMinDictRaw?.apps_per_min as { low?: number; mid?: number; high?: number } | undefined;
  const appsPerMinMid     = appsPerMinVals?.mid ?? 0;
  const beCallsPathA      = (step1?.backend_calls_per_app as number | undefined) ?? 10;

  // System totals
  const ssApplicantCU = step2.total_applicant_cu ?? step2.total_system_cu ?? 0;
  const ssTPS         = step2.backend_tps ?? 0;
  const journeys      = step2.journey_workload ?? [];

  // Burst
  const steadyCU_b  = step3?.steady_cu ?? step2.total_applicant_cu ?? step2.total_system_cu ?? 0;
  const burstCU_b   = step3?.burst_applicant_cu ?? step3?.total_burst_system_cu ?? step3?.active_burst_cu ?? 0;
  const steadyTPS_b = step3?.steady_tps ?? ssTPS;
  const burstTPS_b  = step3?.burst_tps ?? 0;
  const burstAmpCU  = step3?.burst_amplification_cu ?? step3?.burst_multiplier ?? 2;
  const burstAmpTPS = step3?.burst_amplification_tps ?? (steadyTPS_b > 0 ? +(burstTPS_b / steadyTPS_b).toFixed(2) : burstAmpCU);
  const burstModel  = step3?.model ?? "Concurrency Burst";
  const burstTrig   = step3?.burst_trigger ?? "FESTIVE / CAMPAIGN";

  const modelDate = wl.metadata?.model_date ?? new Date().toISOString().slice(0, 10);
  const domain    = tc(step0.domain?.replace(/_/g, " ") ?? "Unknown");
  const geoName   = step0.geography_display ?? step0.geography ?? "Unknown";
  const pathLabel = isPathB ? "PATH B — Catalogue / Little's Law" : "PATH A — Transactional (3A/3B/3C)";

  const confPct  = Math.round((confScore?.score ?? 0) * 100);
  const confZone = confScore?.operating_zone ?? "LOW";

  // ── Journey rows ──────────────────────────────────────────────────────────
  const journeyRows: React.ReactNode[][] = journeys.map((j) => {
    const split   = (j.split_pct ?? 0).toFixed(1);
    const formula = isPathB
      ? `${fmt(ssApplicantCU)} × ${split}% = ${j.concurrent_users}`
      : `(${appsPerMinMid} × ${split}%) × ${sessionMin} ÷ 60 = ${j.concurrent_users}`;
    const tpsFormula = isPathB
      ? `${ssTPS.toFixed(3)} × ${split}% = ${(j.tps ?? 0).toFixed(3)}`
      : `(${appsPerMinMid} × ${split}%) ÷ 60 × ${beCallsPathA} = ${(j.tps ?? 0).toFixed(3)}`;
    const slaBasis =
      j.sla_tier === "P1" ? "Business-critical, ≤200 ms p95"
      : j.sla_tier === "P2" ? "Operational, ≤500 ms p95"
      : "Standard, ≤1 s p95";
    return [
      <span key="j" className="font-medium">{j.journey}</span>,
      `${split}%`,
      <code key="cu" className="text-[10px] font-mono text-muted-foreground">{formula}</code>,
      <span key="cuv" className="font-mono font-semibold">{fmt(j.concurrent_users)}</span>,
      <code key="tps" className="text-[10px] font-mono text-muted-foreground">{tpsFormula}</code>,
      <span key="tpsv" className="font-mono font-semibold">{(j.tps ?? 0).toFixed(3)}</span>,
      <span key="sla" className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${j.sla_tier === "P1" ? "bg-rose-100 text-rose-700" : j.sla_tier === "P2" ? "bg-amber-100 text-amber-700" : "bg-sky-100 text-sky-700"}`}>
        {j.sla_tier}
      </span>,
      <span key="basis" className="text-muted-foreground text-[10px]">{slaBasis}</span>,
    ];
  });

  // ── Concurrency formula lines ─────────────────────────────────────────────
  const concurrencyLines = isPathB ? [
    "Algorithm : PATH B — Little's Law  N = λ × W",
    "",
    `Given:`,
    `  MAU (Monthly Active Users) = ${fmt(mau)}  [BRD / industry default]`,
    `  DAU = MAU ÷ 30  = ${fmt(mau)} ÷ 30  = ${fmt(dau)}  users/day`,
    `  Peak Hour %  = ${peakPct}%  → Peak Users = DAU × ${peakPct}%  = ${fmt(dau)} × ${peakConc.toFixed(2)} = ${fmt(peakUsersB)}`,
    `  Arrival Rate λ = Peak Users ÷ 3600  = ${fmt(peakUsersB)} ÷ 3600  = ${arrRate.toFixed(4)} users/sec`,
    `  Session Duration W = ${sessionMin} min  = ${sessionSec} sec`,
    ``,
    `  N (Concurrent Users) = λ × W`,
    `                       = ${arrRate.toFixed(4)} × ${sessionSec}`,
    `                       = ${fmt(ssApplicantCU)}`,
    ``,
    `  Backend TPS = Arrival Rate × Backend Calls/Txn`,
    `              = ${arrRate.toFixed(4)} × ${beCalls}  = ${ssTPS.toFixed(3)} TPS`,
  ] : [
    "Algorithm : PATH A — Transactional (3A/3B/3C)",
    "",
    "Given:",
    `  Applications / Encounters per minute (peak) = ${appsPerMinMid}  [BRD source]`,
    `  Backend Calls per Application               = ${beCallsPathA}  [domain benchmark]`,
    `  Session Duration                            = ${sessionMin} min`,
    "",
    "Journey CU Formula:",
    "  CU  = (Apps/min × Journey_Split%) × Session_min ÷ 60",
    "  TPS = (Apps/min × Journey_Split%) ÷ 60 × Backend_Calls_per_App",
    "",
    "Backend TPS (system total):",
    `  TPS = (${appsPerMinMid} ÷ 60) × ${beCallsPathA}  = ${ssTPS.toFixed(3)} TPS`,
  ];

  // ── Burst formula lines ───────────────────────────────────────────────────
  const burstLines = [
    `Burst Model  : ${burstModel}`,
    `Trigger      : ${burstTrig}`,
    `CU  Factor   : ${burstAmpCU}×`,
    `TPS Factor   : ${burstAmpTPS}×`,
    "",
    `Steady-State CU  = ${fmt(steadyCU_b)}`,
    `Burst CU         = Steady CU × CU Factor`,
    `                 = ${fmt(steadyCU_b)} × ${burstAmpCU}  = ${fmt(burstCU_b)}`,
    "",
    `Steady-State TPS = ${steadyTPS_b.toFixed(3)}`,
    `Burst TPS        = Steady TPS × TPS Factor`,
    `                 = ${steadyTPS_b.toFixed(3)} × ${burstAmpTPS}  = ${burstTPS_b.toFixed(3)}`,
  ];

  // ── Download handlers ─────────────────────────────────────────────────────
  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      const blob = await buildPdfBlob(result, {
        domain, geoName, pathLabel, isPathB, peakPct, peakConc, sessionMin, sessionSec,
        appsPerMinMid, beCallsPathA, beCalls, mau, dau, peakUsersB, arrRate,
        ssApplicantCU, ssTPS, journeys, steadyCU_b, burstCU_b, steadyTPS_b, burstTPS_b,
        burstAmpCU, burstAmpTPS, burstModel, burstTrig, confScore, confZone, confPct,
        targets, modelDate, step0, concurrencyLines, burstLines,
      });
      const url  = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href     = url;
      link.download = `explainability-report-${domain.replace(/\s+/g, "-").toLowerCase()}-${modelDate}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const blob = await buildDocxBlob(result, {
        domain, geoName, pathLabel, isPathB, peakPct, peakConc, sessionMin, sessionSec,
        appsPerMinMid, beCallsPathA, beCalls, mau, dau, peakUsersB, arrRate,
        ssApplicantCU, ssTPS, journeys, steadyCU_b, burstCU_b, steadyTPS_b, burstTPS_b,
        burstAmpCU, burstAmpTPS, burstModel, burstTrig, confScore, confZone, confPct,
        targets, modelDate, step0, concurrencyLines, burstLines,
      });
      const url  = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href     = url;
      link.download = `explainability-report-${domain.replace(/\s+/g, "-").toLowerCase()}-${modelDate}.docx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div id="explainability-report-print" className="space-y-4">
      {/* Header */}
      <div className="rounded-xl border bg-card p-4 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <BookOpen className="w-4 h-4 text-pink-500" />
            <span className="font-semibold text-sm">Explainability Report</span>
            <ConfidencePill zone={confZone} />
          </div>
          <p className="text-xs text-muted-foreground">
            {domain} · {geoName} · {pathLabel} · {modelDate}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloadingPdf}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold transition-colors disabled:opacity-60"
          >
            <FileText className="w-3.5 h-3.5" />
            {downloadingPdf ? "Generating…" : "Download Report (.pdf)"}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0d1b4b] hover:bg-[#1a2d6b] text-white text-xs font-semibold transition-colors disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            {downloading ? "Generating…" : "Download Report (.docx)"}
          </button>
        </div>
      </div>

      {/* ── Section 1: Methodology ── */}
      <ExplainSection num="1" title="Methodology Overview" icon={BookOpen}>
        <p className="text-xs text-muted-foreground leading-relaxed">
          This report was generated using the <strong className="text-foreground">CPM (Concurrent Peak Method)</strong> — a structured
          workload modelling framework that derives peak concurrency and backend TPS from business
          requirement documents. The pipeline progresses through five layers: domain classification,
          parameter extraction, pattern mapping, workload computation, and test strategy generation.
        </p>
        <ETable
          headers={["Layer", "Algorithm", "Output"]}
          rows={[
            ["Layer 0 — Pre-flight",      "Domain & Geography Classifier",    "Portal type, geography, CPM path selection"],
            ["Layer 1 — RAG Ingestion",   "Chunk & embed BRD / FRD sections", "Vector index of source document"],
            ["Layer 2 — Extraction",      "LLM extraction per category",      "Raw parameters (MAU, Apps/min, sessions, …)"],
            ["Layer 3 — Pattern Mapper",  "Primary traffic pattern detection", "Pattern classification + assumption engine"],
            ["Layer 4 — Workload Engine", isPathB ? "Little's Law (N = λ × W)" : "Transactional Algorithm 3A/3B/3C", `${fmt(ssApplicantCU)} CU, ${ssTPS.toFixed(2)} TPS`],
            ["Layer 5 — Test Strategy",  "SLA-driven scenario generator",    `${result.test_scenarios.length} test scenarios`],
          ]}
        />
        <div className="rounded-lg border bg-muted/20 px-4 py-3 text-xs">
          <span className="font-semibold text-foreground">Path Selected: </span>
          <span className="font-mono text-pink-600 dark:text-pink-400">{pathLabel}</span>
          <span className="text-muted-foreground ml-2">
            {isPathB
              ? "— Portal type indicates catalogue / ecommerce traffic; Little's Law (N = λ × W) governs concurrency."
              : `— Portal type "${tc(step0.portal_type?.replace(/_/g, " ") ?? "")}" indicates transactional workflows; Algorithm 3A derives CU from application throughput.`}
          </span>
        </div>
      </ExplainSection>

      {/* ── Section 2: Domain Classification ── */}
      <ExplainSection num="2" title="Domain & Application Classification" icon={Layers}>
        <ETable
          headers={["Dimension", "Classification", "Basis / Derivation"]}
          rows={[
            [
              "Portal Application Type",
              <strong key="pt">{tc(step0.portal_type?.replace(/_/g, " ") ?? "—")}</strong>,
              "Keyword pattern matching against BRD title, scope, and workflow descriptions",
            ],
            [
              "Domain",
              <strong key="d">{domain}</strong>,
              "NLP classification of business context (clinical, financial, retail, …)",
            ],
            [
              "Geography / Timezone",
              <strong key="g">{geoName}</strong>,
              `Timezone: ${step0.geography_tz ?? "UTC"} — affects peak-hour concentration default`,
            ],
            [
              "Peak Hour Concentration",
              `${peakPct}%`,
              `${peakPct}% of daily active users are concurrently active during the peak 1-hour window. Sourced from ${step0.geography ?? "generic"} benchmark.`,
            ],
            ...(step0.operational_users?.length
              ? [[
                  "Operational Users (Algorithm 3B)",
                  step0.operational_users.map((u) => `${tc(u.role)}: ${u.concurrent} CU`).join(" | "),
                  "Agent/admin headcounts from BRD staffing section; additive background tier.",
                ]]
              : []),
          ]}
        />
      </ExplainSection>

      {/* ── Section 3: Input Parameters ── */}
      <ExplainSection num="3" title="Workload Input Parameters" icon={Calculator}>
        {isPathB ? (
          <>
            <KVGrid pairs={[
              { label: "MAU",            value: fmt(mau),            sub: "Monthly Active Users (BRD / default)" },
              { label: "DAU",            value: fmt(dau),            sub: "MAU ÷ 30" },
              { label: "Peak Hour %",    value: `${peakPct}%`,       sub: `${fmt(peakUsersB)} peak-hour users` },
              { label: "Session Length", value: `${sessionMin} min`, sub: `${sessionSec} sec` },
              { label: "Backend Calls",  value: String(beCalls),     sub: "Calls per transaction" },
              { label: "Arrival Rate λ", value: `${arrRate.toFixed(4)}`, sub: "Peak users ÷ 3600 (users/sec)" },
            ]} />
            <ETable
              headers={["Parameter", "Value", "Source", "Confidence"]}
              rows={[
                ["Monthly Active Users (MAU)", fmt(mau),            "BRD / industry default", mau > 0 ? "MEDIUM" : "DEFAULT"],
                ["Daily Active Users (DAU)",   fmt(dau),            "Derived: MAU ÷ 30",      "DERIVED"],
                ["Peak Hour %",                `${peakPct}%`,       `${step0.geography ?? "Generic"} benchmark`,    "MEDIUM"],
                ["Avg Session Duration",        `${sessionMin} min`, "BRD / domain benchmark", "MEDIUM"],
                ["Backend Calls / Txn",         String(beCalls),    "Domain benchmark",        "MEDIUM"],
              ]}
            />
          </>
        ) : (
          <>
            <KVGrid pairs={[
              { label: "Apps/min (peak)",   value: String(appsPerMinMid), sub: "Application throughput at peak" },
              { label: "Backend Calls/App", value: String(beCallsPathA),  sub: "Domain benchmark" },
              { label: "Session Duration",  value: `${sessionMin} min`,   sub: "Avg user session length" },
              { label: "Peak Hour %",       value: `${peakPct}%`,         sub: "Fraction of daily traffic" },
              { label: "Total CU",          value: fmt(ssApplicantCU),    sub: "Sum of all journey CUs" },
              { label: "Total TPS",         value: ssTPS.toFixed(3),      sub: "Backend requests per second" },
            ]} />
            <ETable
              headers={["Parameter", "Value", "Source", "Confidence"]}
              rows={[
                ["Applications / Encounters per Minute (peak)", String(appsPerMinMid), "BRD explicit or derived",  appsPerMinMid > 0 ? "HIGH" : "DEFAULT"],
                ["Backend Calls per Application",                String(beCallsPathA),  "Domain benchmark",         "MEDIUM"],
                ["Avg Session Duration",                         `${sessionMin} min`,   "BRD / domain benchmark",   "MEDIUM"],
                ["Peak Hour Concentration",                      `${peakPct}%`,         `${step0.geography ?? "Generic"} benchmark`, "MEDIUM"],
              ]}
            />
          </>
        )}
        {(confScore?.validation_priority?.length ?? 0) > 0 && (
          <NoteBox
            text={`Parameters flagged for validation: ${confScore!.validation_priority!.join(", ")}. These were sourced from defaults or industry benchmarks — confirm with the business team before infrastructure procurement.`}
          />
        )}
      </ExplainSection>

      {/* ── Section 4: Concurrency Derivation ── */}
      <ExplainSection num="4" title="Concurrency Derivation" icon={Calculator}>
        <p className="text-xs text-muted-foreground leading-relaxed">
          {isPathB
            ? "Little's Law (N = λ × W) relates concurrent users N to the arrival rate λ and average time in system W. The formula converts DAU and session length into a peak concurrency figure."
            : "Algorithm 3A derives concurrent users per journey directly from the application throughput rate and average session duration. Each journey absorbs a fraction of total throughput proportional to its traffic split."}
        </p>
        <FormulaBox lines={concurrencyLines} />
        <KVGrid pairs={[
          { label: "Total CU",  value: fmt(ssApplicantCU), sub: "Sum of all journey concurrent users" },
          { label: "Total TPS", value: ssTPS.toFixed(3),   sub: "Backend requests per second (peak)" },
          { label: "Peak Hour", value: `${peakPct}%`,      sub: "Traffic concentration window" },
          { label: "Algorithm", value: isPathB ? "PATH B" : "PATH A", sub: pathLabel },
        ]} />
      </ExplainSection>

      {/* ── Section 5: Journey Distribution ── */}
      <ExplainSection num="5" title="Journey Workload Distribution" icon={Layers}>
        <p className="text-xs text-muted-foreground leading-relaxed">
          The total system concurrency is distributed across user journeys based on traffic split
          percentages derived from the BRD. Each journey has its own CU and TPS budget and an
          SLA tier that determines test acceptance thresholds.
        </p>
        <FormulaBox lines={[
          isPathB
            ? "Journey CU  = Total_CU × (Journey_Split% ÷ 100)"
            : "Journey CU  = (Apps/min × Journey_Split% ÷ 100) × Session_min ÷ 60",
          isPathB
            ? "Journey TPS = Total_TPS × (Journey_Split% ÷ 100)"
            : "Journey TPS = (Apps/min × Journey_Split% ÷ 100) ÷ 60 × Backend_Calls_per_App",
        ]} />
        <ETable
          headers={["Journey", "Split%", "CU Formula", "CU", "TPS Formula", "TPS", "SLA", "SLA Basis"]}
          rows={journeyRows}
          totalRow={[
            <strong key="t">TOTAL</strong>, "100%", "", <strong key="cu">{fmt(ssApplicantCU)}</strong>,
            "", <strong key="tps">{ssTPS.toFixed(3)}</strong>, "—", "",
          ]}
        />
        <div className="grid grid-cols-3 gap-3 text-xs">
          {[
            { tier: "P1", label: "Critical", sla: "≤ 200 ms p95 response time", cls: "bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/20 dark:text-rose-400" },
            { tier: "P2", label: "High Priority", sla: "≤ 500 ms p95 response time", cls: "bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/20 dark:text-amber-400" },
            { tier: "P3", label: "Standard", sla: "≤ 1 s p95 response time", cls: "bg-sky-50 border-sky-200 text-sky-800 dark:bg-sky-950/20 dark:text-sky-400" },
          ].map(({ tier, label, sla, cls }) => (
            <div key={tier} className={`rounded-lg border px-3 py-2 ${cls}`}>
              <div className="font-bold text-[10px] uppercase tracking-wide">{tier} — {label}</div>
              <div className="mt-0.5">{sla}</div>
            </div>
          ))}
        </div>
      </ExplainSection>

      {/* ── Section 6: Burst / Festive Workload ── */}
      {step3 && (
        <ExplainSection num="6" title="Burst / Festive Workload Derivation" icon={Zap}>
          <p className="text-xs text-muted-foreground leading-relaxed">
            The burst model applies an amplification factor to the steady-state concurrency to simulate
            campaign, festive, or flash-sale traffic spikes. CU amplification and TPS amplification are
            modelled independently to reflect real-world burst behaviour patterns.
          </p>
          <FormulaBox lines={burstLines} />
          <ETable
            headers={["Metric", "Steady-State", "Burst", "Amplification", "Derivation"]}
            rows={[
              [
                "Concurrent Users",
                fmt(steadyCU_b),
                <strong key="bcu" className="text-rose-600">{fmt(burstCU_b)}</strong>,
                `${burstAmpCU}×`,
                `Steady CU × ${burstAmpCU}`,
              ],
              [
                "Backend TPS",
                steadyTPS_b.toFixed(3),
                <strong key="btps" className="text-rose-600">{burstTPS_b.toFixed(3)}</strong>,
                `${burstAmpTPS}×`,
                `Steady TPS × ${burstAmpTPS}`,
              ],
            ]}
          />
          {step3.india_api_ceiling_check?.triggered && (
            <NoteBox text={`🚨 India API Ceiling: ${step3.india_api_ceiling_check.message}`} />
          )}
        </ExplainSection>
      )}

      {/* ── Section 7: CPM Confidence Score ── */}
      {confScore && (
        <ExplainSection num={step3 ? "7" : "6"} title="CPM Confidence Score — Model Reliability" icon={TrendingUp}>
          <p className="text-xs text-muted-foreground leading-relaxed">
            The confidence score (ROC/AUC analogy) measures how reliably the model's workload parameters
            are sourced from the BRD vs. inferred from defaults. A score ≥ 0.80 indicates HIGH confidence;
            0.50–0.79 = MODERATE; below 0.50 = LOW. Parameters sourced from BRD text have higher weight.
          </p>
          <KVGrid pairs={[
            { label: "Overall Score", value: `${confPct}%`, sub: `${(confScore.score ?? 0).toFixed(3)} / 1.00` },
            { label: "Operating Zone", value: confZone, sub: confZone === "HIGH" ? "Suitable for procurement" : confZone === "MODERATE" ? "Validate flagged params" : "Significant defaults used" },
            ...(confScore.roc_point ? [
              { label: "ROC TPR", value: String(confScore.roc_point.tpr), sub: "True positive rate" },
              { label: "ROC FPR", value: String(confScore.roc_point.fpr), sub: "False positive rate" },
            ] : []),
          ]} />
          {confScore.parameter_breakdown && confScore.parameter_breakdown.length > 0 && (
            <ETable
              headers={["Parameter", "Source", "Source Weight", "Importance", "Contribution", "Interpretation"]}
              rows={confScore.parameter_breakdown.map((p) => [
                p.parameter,
                <span key={p.parameter} className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${p.source === "BRD" ? "bg-emerald-100 text-emerald-800" : p.source === "DERIVED" ? "bg-blue-100 text-blue-800" : "bg-amber-100 text-amber-800"}`}>
                  {p.source}
                </span>,
                (p.source_weight ?? 0).toFixed(1),
                (p.importance ?? 0).toFixed(2),
                <strong key="c">{(p.contribution ?? 0).toFixed(4)}</strong>,
                p.source === "BRD"
                  ? "Extracted directly from document — high reliability"
                  : p.source === "DERIVED"
                  ? "Inferred from related data — medium reliability"
                  : "Industry benchmark used — validate before sizing",
              ])}
              totalRow={["TOTAL", "", "", "1.00", <strong key="t">{(confScore.score ?? 0).toFixed(3)}</strong>, ""]}
            />
          )}
          {(confScore.validation_priority?.length ?? 0) > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-700 p-4 space-y-1.5">
              <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                Parameters to validate (in priority order):
              </p>
              {confScore.validation_priority!.map((p, i) => (
                <div key={i} className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
                  <span className="font-bold shrink-0">{i + 1}.</span>
                  <span>
                    <strong>{p}</strong> — confirm value with business team and update BRD before infrastructure sizing.
                  </span>
                </div>
              ))}
            </div>
          )}
          {confScore.interpretation && (
            <p className="text-xs text-muted-foreground italic">{confScore.interpretation}</p>
          )}
        </ExplainSection>
      )}

      {/* ── Section 8: Performance Test Sizing ── */}
      {targets.length > 0 && (
        <ExplainSection num={step3 ? (confScore ? "8" : "7") : (confScore ? "7" : "6")} title="Performance Test Sizing Rationale" icon={Target}>
          <p className="text-xs text-muted-foreground leading-relaxed">
            VU and TPS targets are computed by the CPM Layer 5 test strategy generator from the
            workload model above. The <strong className="text-foreground">VU Derivation</strong> column
            shows the exact formula used; percentages express each target as a fraction of the
            steady-state (<strong className="text-foreground">{fmt(ssApplicantCU)} CU</strong>)
            {burstCU_b > 0 && <> or burst (<strong className="text-foreground">{fmt(burstCU_b)} CU</strong>)</>} reference.
          </p>
          <ETable
            headers={["Test Type", "VU Target", "TPS Target", "Duration", "VU Derivation", "Pass Gate"]}
            rows={targets.map((t) => {
              const tl          = t.test_type.toLowerCase();
              const isBaseline  = tl.includes("baseline");
              const isBurstType = tl.includes("burst") || tl.includes("spike") || tl.includes("peak");
              const refCU       = isBurstType && burstCU_b > 0 ? burstCU_b : ssApplicantCU;
              // Use formula-computed VU so VU Target matches VU Derivation column
              const vuDisplay   = formulaVU(t.formula, ssApplicantCU, burstCU_b) ?? t.concurrent_users;
              const pct         = refCU > 0 ? Math.round((vuDisplay / refCU) * 100) : 0;
              const refLabel    = isBurstType && burstCU_b > 0 ? `burst CU ${fmt(burstCU_b)}` : `steady-state CU ${fmt(ssApplicantCU)}`;
              const basis       = expandFormula(t.formula, ssApplicantCU, burstCU_b, t.concurrent_users)
                || `${fmt(vuDisplay)} = ${pct}% of ${refLabel}`;
              return [
                <span key="tt" className="font-semibold">{isBaseline ? "Baseline Load" : t.test_type}</span>,
                <span key="vu" className="font-mono font-semibold">{fmt(vuDisplay)}</span>,
                <span key="tps" className="font-mono">{t.tps_target.toFixed(2)}</span>,
                <span key="dur" className="font-mono">{isBaseline ? "60" : t.duration_min} min</span>,
                <code key="basis" className="text-[10px] font-mono text-muted-foreground">{basis}</code>,
                <span key="gate" className="text-muted-foreground text-[10px]">{t.acceptance_gate}</span>,
              ];
            })}
          />
          <ETable
            headers={["Test Type", "Objective", "Risk Covered"]}
            rows={targets.map((t) => {
              const tl = t.test_type.toLowerCase();
              const objective = tl.includes("baseline") || tl.includes("load")
                ? "Verify system meets SLA at expected peak load"
                : tl.includes("soak") || tl.includes("endurance")
                ? "Detect memory leaks and degradation over extended periods"
                : tl.includes("stress")
                ? "Find the breaking point beyond expected load"
                : tl.includes("spike") || tl.includes("burst")
                ? "Validate recovery from sudden traffic surges"
                : "Validate system behaviour under defined load pattern";
              const risk = tl.includes("baseline") || tl.includes("load")
                ? "SLA breach at peak; infrastructure under-sizing"
                : tl.includes("soak") || tl.includes("endurance")
                ? "Memory leaks, connection pool exhaustion, log overflow"
                : tl.includes("stress")
                ? "Cascading failures, data corruption under saturation"
                : tl.includes("spike") || tl.includes("burst")
                ? "Auto-scaling lag, queue overflow, timeout cascades"
                : "General capacity risk";
              return [
                <span key="tt" className="font-semibold">{tl.includes("baseline") ? "Baseline Load" : t.test_type}</span>,
                objective,
                risk,
              ];
            })}
          />

          {/* ── VU Sizing Justification ── */}
          <div className="rounded-lg border bg-muted/10 p-4 space-y-3">
            <p className="text-[11px] font-semibold text-foreground uppercase tracking-wide">How VU targets are sized</p>
            <div className="grid gap-2">
              {targets.map((t) => {
                const tl          = t.test_type.toLowerCase();
                const isBaseline  = tl.includes("baseline");
                const isBurstType = tl.includes("burst") || tl.includes("spike") || tl.includes("peak");
                const vuDisplay   = formulaVU(t.formula, ssApplicantCU, burstCU_b) ?? t.concurrent_users;
                const justText    = justifyFormula(t.formula, vuDisplay, ssApplicantCU, burstCU_b, burstAmpCU);
                const colors = isBaseline
                  ? { wrap: "bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800", hd: "text-blue-800 dark:text-blue-300", bd: "text-blue-700 dark:text-blue-400" }
                  : isBurstType
                  ? { wrap: "bg-rose-50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800", hd: "text-rose-800 dark:text-rose-300", bd: "text-rose-700 dark:text-rose-400" }
                  : { wrap: "bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800", hd: "text-emerald-800 dark:text-emerald-300", bd: "text-emerald-700 dark:text-emerald-400" };
                return (
                  <div key={t.test_type} className={`rounded-md border px-3 py-2.5 text-xs ${colors.wrap}`}>
                    <span className={`font-bold ${colors.hd}`}>
                      {isBaseline ? "Baseline Load" : t.test_type} ({fmt(vuDisplay)} VU)
                    </span>
                    <span className={`ml-2 ${colors.bd}`}>{justText}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </ExplainSection>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// OOXML / .docx generator (uses jszip)
// ─────────────────────────────────────────────────────────────────────────────

function xmlEsc(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function wParagraph(
  text: string,
  opts: {
    style?: string;
    bold?: boolean;
    italic?: boolean;
    size?: number;
    color?: string;
    indent?: number;
    spaceBefore?: number;
    spaceAfter?: number;
  } = {},
): string {
  const pParts: string[] = [];
  if (opts.style) pParts.push(`<w:pStyle w:val="${opts.style}"/>`);
  const spaceParts: string[] = [];
  if (opts.spaceBefore != null) spaceParts.push(`w:before="${opts.spaceBefore}"`);
  if (opts.spaceAfter != null) spaceParts.push(`w:after="${opts.spaceAfter}"`);
  if (spaceParts.length) pParts.push(`<w:spacing ${spaceParts.join(" ")}/>`);
  if (opts.indent != null) pParts.push(`<w:ind w:left="${opts.indent}"/>`);
  const pPr = pParts.length ? `<w:pPr>${pParts.join("")}</w:pPr>` : "";

  const rParts: string[] = [];
  if (opts.bold) rParts.push("<w:b/>");
  if (opts.italic) rParts.push("<w:i/>");
  if (opts.size) rParts.push(`<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>`);
  if (opts.color) rParts.push(`<w:color w:val="${opts.color}"/>`);
  const rPr = rParts.length ? `<w:rPr>${rParts.join("")}</w:rPr>` : "";

  if (!text.trim()) return `<w:p>${pPr}</w:p>`;

  // Handle multi-line text (e.g. formula boxes) — each line as its own run with line break
  const lines = text.split("\n");
  if (lines.length === 1) {
    return `<w:p>${pPr}<w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`;
  }
  const runs = lines
    .map((l, i) =>
      i === 0
        ? `<w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(l)}</w:t></w:r>`
        : `<w:r><w:br/></w:r><w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(l)}</w:t></w:r>`,
    )
    .join("");
  return `<w:p>${pPr}${runs}</w:p>`;
}

function wTable(headers: string[], rows: string[][]): string {
  const numCols = headers.length;
  const colW    = Math.floor(8640 / numCols);

  const borders = `<w:tblBorders>
    <w:top    w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>
    <w:left   w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>
    <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>
    <w:right  w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>
    <w:insideH w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>
    <w:insideV w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>
  </w:tblBorders>`;

  const tblPr = `<w:tblPr>
    <w:tblW w:w="0" w:type="auto"/>
    ${borders}
    <w:tblCellMar>
      <w:top    w:w="72"  w:type="dxa"/>
      <w:left   w:w="108" w:type="dxa"/>
      <w:bottom w:w="72"  w:type="dxa"/>
      <w:right  w:w="108" w:type="dxa"/>
    </w:tblCellMar>
  </w:tblPr>`;

  const tblGrid = Array.from({ length: numCols }, () => `<w:gridCol w:w="${colW}"/>`).join("");

  function cell(txt: string, isHdr: boolean, fill: string): string {
    const tcPr = `<w:tcPr><w:tcW w:w="${colW}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/></w:tcPr>`;
    const rPr  = isHdr
      ? `<w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>`
      : `<w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>`;
    return `<w:tc>${tcPr}<w:p><w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(txt)}</w:t></w:r></w:p></w:tc>`;
  }

  const headerRow = `<w:tr>${headers.map((h) => cell(h, true, "0D1B4B")).join("")}</w:tr>`;
  const dataRows  = rows.map((row, ri) =>
    `<w:tr>${row.map((c) => cell(String(c ?? ""), false, ri % 2 === 0 ? "FFFFFF" : "F5F5F5")).join("")}</w:tr>`,
  ).join("");

  return `<w:tbl>${tblPr}<w:tblGrid>${tblGrid}</w:tblGrid>${headerRow}${dataRows}</w:tbl>`;
}

function wSpace(): string {
  return `<w:p><w:pPr><w:spacing w:before="0" w:after="120"/></w:pPr></w:p>`;
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
</Types>`;

const PACKAGE_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const DOCUMENT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
</Relationships>`;

const SETTINGS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:defaultTabStop w:val="708"/>
  <w:compat>
    <w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>
  </w:compat>
</w:settings>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault><w:rPr>
      <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
      <w:sz w:val="22"/><w:szCs w:val="22"/>
      <w:lang w:val="en-US"/>
    </w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr>
      <w:spacing w:after="160" w:line="276" w:lineRule="auto"/>
    </w:pPr></w:pPrDefault>
  </w:docDefaults>

  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:spacing w:before="0" w:after="240"/><w:jc w:val="center"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="0D1B4B"/><w:sz w:val="48"/><w:szCs w:val="48"/></w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Subtitle">
    <w:name w:val="Subtitle"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:spacing w:before="0" w:after="480"/><w:jc w:val="center"/></w:pPr>
    <w:rPr><w:color w:val="666666"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:pPr>
      <w:keepNext/>
      <w:spacing w:before="480" w:after="160"/>
      <w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="0D1B4B"/></w:pBdr>
    </w:pPr>
    <w:rPr><w:b/><w:color w:val="0D1B4B"/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="320" w:after="80"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="E11D48"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Code">
    <w:name w:val="Code"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr>
      <w:spacing w:before="0" w:after="0" w:line="280" w:lineRule="auto"/>
      <w:contextualSpacing w:val="1"/>
      <w:shd w:val="clear" w:color="auto" w:fill="1E2530"/>
      <w:ind w:left="216" w:right="216"/>
    </w:pPr>
    <w:rPr>
      <w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>
      <w:color w:val="C9D1D9"/>
      <w:sz w:val="18"/><w:szCs w:val="18"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Note">
    <w:name w:val="Note"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr>
      <w:spacing w:before="80" w:after="80"/>
      <w:shd w:val="clear" w:color="auto" w:fill="FFFBEB"/>
      <w:ind w:left="180" w:right="180"/>
    </w:pPr>
    <w:rPr><w:color w:val="92400E"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>
  </w:style>
</w:styles>`;

// ─────────────────────────────────────────────────────────────────────────────
// Build full OOXML document body
// ─────────────────────────────────────────────────────────────────────────────

interface DocxBuildParams {
  domain: string; geoName: string; pathLabel: string; isPathB: boolean;
  peakPct: number; peakConc: number; sessionMin: number; sessionSec: number;
  appsPerMinMid: number; beCallsPathA: number; beCalls: number;
  mau: number; dau: number; peakUsersB: number; arrRate: number;
  ssApplicantCU: number; ssTPS: number;
  journeys: Array<{ journey: string; split_pct?: number; concurrent_users: number; tps?: number; sla_tier?: string }>;
  steadyCU_b: number; burstCU_b: number; steadyTPS_b: number; burstTPS_b: number;
  burstAmpCU: number; burstAmpTPS: number; burstModel: string; burstTrig: string;
  confScore: CpmConfidenceScore | undefined; confZone: string; confPct: number;
  targets: Array<{ test_type: string; concurrent_users: number; tps_target: number; duration_min: number; acceptance_gate: string; formula?: string }>;
  modelDate: string;
  step0: NonNullable<GreenfieldResult["workload_model"]["step0_domain_classification"]>;
  concurrencyLines: string[];
  burstLines: string[];
}

function buildDocumentXml(p: DocxBuildParams, result: GreenfieldResult): string {
  const elems: string[] = [];

  const h1  = (t: string) => wParagraph(t, { style: "Heading1" });
  const h2  = (t: string) => wParagraph(t, { style: "Heading2" });
  const body = (t: string) => wParagraph(t);
  const bold = (t: string) => wParagraph(t, { bold: true });
  const code = (t: string) => wParagraph(t, { style: "Code" });
  const note = (t: string) => wParagraph(`⚠ ${t}`, { style: "Note" });
  const sp   = () => wSpace();

  // Cover
  elems.push(wParagraph("Greenfield Workload — Explainability Report", { style: "Title" }));
  elems.push(wParagraph(`${p.domain}  ·  ${p.geoName}  ·  ${p.modelDate}`, { style: "Subtitle" }));
  elems.push(wParagraph(`Algorithm Path: ${p.pathLabel}`, { style: "Subtitle" }));

  // ── Section 1: Methodology ────────────────────────────────────────────────
  elems.push(h1("Section 1 — Methodology Overview"));
  elems.push(body(
    "This report was generated using the CPM (Concurrent Peak Method) — a structured workload modelling framework that derives " +
    "peak concurrency and backend TPS from business requirement documents. The pipeline runs five layers: domain classification, " +
    "parameter extraction, pattern mapping, workload computation, and test strategy generation.",
  ));
  elems.push(sp());
  elems.push(wTable(
    ["Layer", "Algorithm", "Output"],
    [
      ["Layer 0 — Pre-flight",      "Domain & Geography Classifier",    "Portal type, geography, CPM path"],
      ["Layer 1 — RAG Ingestion",   "Chunk & embed BRD sections",       "Vector index of source document"],
      ["Layer 2 — Extraction",      "LLM extraction per category",      "Raw parameters (MAU, Apps/min, …)"],
      ["Layer 3 — Pattern Mapper",  "Traffic pattern detection",        "Pattern classification"],
      ["Layer 4 — Workload Engine", p.isPathB ? "Little's Law (N = λ × W)" : "Transactional Algorithm 3A/3B/3C", `${fmt(p.ssApplicantCU)} CU, ${p.ssTPS.toFixed(2)} TPS`],
      ["Layer 5 — Test Strategy",   "SLA-driven scenario generator",    `${result.test_scenarios.length} scenarios`],
    ],
  ));
  elems.push(sp());
  elems.push(bold(`Path Selected: ${p.pathLabel}`));
  elems.push(body(p.isPathB
    ? "Portal type indicates catalogue / ecommerce traffic; Little's Law (N = λ × W) governs concurrency derivation."
    : `Portal type "${tc(p.step0.portal_type?.replace(/_/g, " ") ?? "")}" indicates transactional workflows; Algorithm 3A derives CU from application throughput.`,
  ));

  // ── Section 2: Domain Classification ─────────────────────────────────────
  elems.push(h1("Section 2 — Domain & Application Classification"));
  const domainRows: string[][] = [
    ["Portal Application Type", tc(p.step0.portal_type?.replace(/_/g, " ") ?? "—"), "Keyword pattern matching from BRD title/scope"],
    ["Domain",                  p.domain, "NLP classification of business context"],
    ["Geography / Timezone",    p.geoName, `Timezone: ${p.step0.geography_tz ?? "UTC"}`],
    ["Peak Hour Concentration", `${p.peakPct}%`, `${p.peakPct}% of DAU active during peak 1-hour window`],
  ];
  if (p.step0.operational_users?.length) {
    domainRows.push(["Operational Users", p.step0.operational_users.map((u) => `${tc(u.role)}: ${u.concurrent} CU`).join(" | "), "Agent/admin tier (Algorithm 3B)"]);
  }
  elems.push(wTable(["Dimension", "Classification", "Basis / Derivation"], domainRows));

  // ── Section 3: Input Parameters ──────────────────────────────────────────
  elems.push(h1("Section 3 — Workload Input Parameters"));
  if (p.isPathB) {
    elems.push(wTable(
      ["Parameter", "Value", "Source", "Confidence"],
      [
        ["Monthly Active Users (MAU)", fmt(p.mau),             "BRD / industry default",               p.mau > 0 ? "MEDIUM" : "DEFAULT"],
        ["Daily Active Users (DAU)",   fmt(p.dau),             "Derived: MAU ÷ 30",                    "DERIVED"],
        ["Peak Hour %",                `${p.peakPct}%`,        `${p.step0.geography ?? "Generic"} benchmark`, "MEDIUM"],
        ["Avg Session Duration",       `${p.sessionMin} min`,  "BRD / domain benchmark",               "MEDIUM"],
        ["Backend Calls / Txn",        String(p.beCalls),      "Domain benchmark",                     "MEDIUM"],
        ["Arrival Rate λ",             `${p.arrRate.toFixed(4)} users/sec`, "Derived: Peak Users ÷ 3600", "DERIVED"],
      ],
    ));
  } else {
    elems.push(wTable(
      ["Parameter", "Value", "Source", "Confidence"],
      [
        ["Applications / Encounters per Minute (peak)", String(p.appsPerMinMid), "BRD explicit or derived",  p.appsPerMinMid > 0 ? "HIGH" : "DEFAULT"],
        ["Backend Calls per Application",               String(p.beCallsPathA),  "Domain benchmark",         "MEDIUM"],
        ["Avg Session Duration",                        `${p.sessionMin} min`,   "BRD / domain benchmark",   "MEDIUM"],
        ["Peak Hour Concentration",                     `${p.peakPct}%`,         `${p.step0.geography ?? "Generic"} benchmark`, "MEDIUM"],
      ],
    ));
  }

  // ── Section 4: Concurrency Derivation ────────────────────────────────────
  elems.push(h1("Section 4 — Concurrency Derivation"));
  elems.push(body(p.isPathB
    ? "Little's Law (N = λ × W) relates concurrent users N to arrival rate λ and average time in system W."
    : "Algorithm 3A derives journey CU directly from application throughput rate and session duration.",
  ));
  if (p.concurrencyLines.length) elems.push(code(p.concurrencyLines.join("\n")));
  elems.push(sp());
  elems.push(wTable(
    ["Metric", "Value", "Derivation"],
    [
      ["Total Concurrent Users (CU)", fmt(p.ssApplicantCU), p.isPathB ? `N = λ × W = ${p.arrRate.toFixed(4)} × ${p.sessionSec}` : `Sum of all journey CUs`],
      ["Total Backend TPS",           p.ssTPS.toFixed(3),   p.isPathB ? `Arrival Rate × Backend Calls = ${p.arrRate.toFixed(4)} × ${p.beCalls}` : `(${p.appsPerMinMid} ÷ 60) × ${p.beCallsPathA}`],
      ["Peak Hour Window",            `${p.peakPct}%`,      `${p.peakPct}% of daily users are active in the peak hour`],
    ],
  ));

  // ── Section 5: Journey Distribution ──────────────────────────────────────
  elems.push(h1("Section 5 — Journey Workload Distribution"));
  elems.push(body("Total concurrency is distributed across user journeys proportional to their traffic split derived from the BRD."));
  elems.push(code(p.isPathB
    ? "Journey CU = Total_CU × (Split% ÷ 100)    |    Journey TPS = Total_TPS × (Split% ÷ 100)"
    : `Journey CU = (${p.appsPerMinMid} × Split% ÷ 100) × ${p.sessionMin} ÷ 60    |    Journey TPS = (${p.appsPerMinMid} × Split% ÷ 100) ÷ 60 × ${p.beCallsPathA}`,
  ));
  elems.push(sp());
  elems.push(wTable(
    ["Journey", "Split %", "CU", "TPS", "SLA Tier", "SLA Target"],
    [
      ...p.journeys.map((j) => [
        j.journey,
        `${(j.split_pct ?? 0).toFixed(1)}%`,
        String(j.concurrent_users),
        (j.tps ?? 0).toFixed(3),
        j.sla_tier ?? "—",
        j.sla_tier === "P1" ? "≤ 200 ms p95" : j.sla_tier === "P2" ? "≤ 500 ms p95" : "≤ 1 s p95",
      ]),
      ["TOTAL", "100%", fmt(p.ssApplicantCU), p.ssTPS.toFixed(3), "—", "—"],
    ],
  ));

  // ── Section 6: Burst Workload ─────────────────────────────────────────────
  if (result.workload_model.step3_burst_workload) {
    elems.push(h1("Section 6 — Burst / Festive Workload Derivation"));
    elems.push(body(`The burst model applies an amplification factor (${p.burstAmpCU}×) to steady-state concurrency to simulate campaign or festive traffic spikes.`));
    if (p.burstLines.length) elems.push(code(p.burstLines.join("\n")));
    elems.push(sp());
    elems.push(wTable(
      ["Metric", "Steady-State", "Burst", "Amplification", "Derivation"],
      [
        ["Concurrent Users", fmt(p.steadyCU_b), fmt(p.burstCU_b), `${p.burstAmpCU}×`, `${fmt(p.steadyCU_b)} × ${p.burstAmpCU}`],
        ["Backend TPS",      p.steadyTPS_b.toFixed(3), p.burstTPS_b.toFixed(3), `${p.burstAmpTPS}×`, `${p.steadyTPS_b.toFixed(3)} × ${p.burstAmpTPS}`],
      ],
    ));
  }

  // ── Section 7: Confidence Score ───────────────────────────────────────────
  if (p.confScore) {
    const sIdx = result.workload_model.step3_burst_workload ? 7 : 6;
    elems.push(h1(`Section ${sIdx} — CPM Confidence Score`));
    elems.push(body(
      `Overall confidence: ${p.confPct}% (${p.confZone}). ` +
      "The score measures how reliably workload parameters are sourced from the BRD vs. inferred from defaults. " +
      "BRD-sourced parameters have the highest weight; DEFAULT parameters need validation.",
    ));
    if (p.confScore.parameter_breakdown?.length) {
      elems.push(wTable(
        ["Parameter", "Source", "Source Weight", "Importance", "Contribution"],
        [
          ...p.confScore.parameter_breakdown.map((pb) => [
            pb.parameter,
            pb.source,
            (pb.source_weight ?? 0).toFixed(1),
            (pb.importance ?? 0).toFixed(2),
            (pb.contribution ?? 0).toFixed(4),
          ]),
          ["TOTAL", "", "", "1.00", (p.confScore.score ?? 0).toFixed(3)],
        ],
      ));
    }
    if (p.confScore.validation_priority?.length) {
      elems.push(sp());
      elems.push(bold("Parameters requiring validation (priority order):"));
      p.confScore.validation_priority.forEach((vp, i) => {
        elems.push(wParagraph(`${i + 1}. ${vp} — confirm with business team before infrastructure sizing.`, { indent: 360 }));
      });
    }
    if (p.confScore.interpretation) {
      elems.push(sp());
      elems.push(wParagraph(p.confScore.interpretation, { italic: true }));
    }
  }

  // ── Section 8: Performance Test Sizing ───────────────────────────────────
  if (p.targets.length) {
    const sIdx = (result.workload_model.step3_burst_workload ? 7 : 6) + (p.confScore ? 1 : 0);
    elems.push(h1(`Section ${sIdx} — Performance Test Sizing Rationale`));
    elems.push(body(
      `VU and TPS targets are computed by CPM Layer 5 (test strategy generator) from the workload model. ` +
      `Steady-state reference: ${fmt(p.ssApplicantCU)} CU` +
      (p.burstCU_b > 0 ? ` | Burst reference: ${fmt(p.burstCU_b)} CU.` : `.`),
    ));
    elems.push(wTable(
      ["Test Type", "VU Target", "TPS Target", "Duration", "VU Derivation", "Pass Gate"],
      p.targets.map((t) => {
        const tl          = t.test_type.toLowerCase();
        const isBaseline  = tl.includes("baseline");
        const isBurstType = tl.includes("burst") || tl.includes("spike") || tl.includes("peak");
        const refCU       = isBurstType && p.burstCU_b > 0 ? p.burstCU_b : p.ssApplicantCU;
        const vuDisplay   = formulaVU(t.formula, p.ssApplicantCU, p.burstCU_b) ?? t.concurrent_users;
        const pct         = refCU > 0 ? Math.round((vuDisplay / refCU) * 100) : 0;
        const refLabel    = isBurstType && p.burstCU_b > 0
          ? `burst CU ${fmt(p.burstCU_b)}`
          : `steady-state CU ${fmt(p.ssApplicantCU)}`;
        const basis = expandFormula(t.formula, p.ssApplicantCU, p.burstCU_b, t.concurrent_users)
          || `${fmt(vuDisplay)} = ${pct}% of ${refLabel}`;
        return [
          isBaseline ? "Baseline Load" : t.test_type,
          fmt(vuDisplay),
          t.tps_target.toFixed(2),
          `${isBaseline ? 60 : t.duration_min} min`,
          basis,
          t.acceptance_gate,
        ];
      }),
    ));
    elems.push(wTable(
      ["Test Type", "VU Derivation (expanded)", "Objective", "Risk Covered"],
      p.targets.map((t) => {
        const tl          = t.test_type.toLowerCase();
        const isBaseline  = tl.includes("baseline");
        const isBurstType = tl.includes("burst") || tl.includes("spike") || tl.includes("peak");
        const refCU       = isBurstType && p.burstCU_b > 0 ? p.burstCU_b : p.ssApplicantCU;
        const vuDisplay   = formulaVU(t.formula, p.ssApplicantCU, p.burstCU_b) ?? t.concurrent_users;
        const pct         = refCU > 0 ? Math.round((vuDisplay / refCU) * 100) : 0;
        const refLabel    = isBurstType && p.burstCU_b > 0 ? `burst CU ${fmt(p.burstCU_b)}` : `SS CU ${fmt(p.ssApplicantCU)}`;
        const derivation  = expandFormula(t.formula, p.ssApplicantCU, p.burstCU_b, t.concurrent_users)
          || `${fmt(vuDisplay)} = ${pct}% of ${refLabel}`;
        const obj = tl.includes("baseline") || tl.includes("load")
          ? "Verify system meets SLA at expected peak load"
          : tl.includes("soak") || tl.includes("endurance")
          ? "Detect memory leaks and degradation over time"
          : tl.includes("stress")
          ? "Find the breaking point beyond expected load"
          : tl.includes("spike") || tl.includes("burst")
          ? "Validate recovery from sudden traffic surges"
          : "Validate system under defined load pattern";
        const risk = tl.includes("baseline") || tl.includes("load")
          ? "SLA breach at peak; infrastructure under-sizing"
          : tl.includes("soak") || tl.includes("endurance")
          ? "Memory leaks, connection exhaustion, log overflow"
          : tl.includes("stress")
          ? "Cascading failures under saturation"
          : tl.includes("spike") || tl.includes("burst")
          ? "Auto-scaling lag, queue overflow"
          : "General capacity risk";
        return [isBaseline ? "Baseline Load" : t.test_type, derivation, obj, risk];
      }),
    ));

    // VU Sizing Justification — formula-aware, one entry per target
    elems.push(sp());
    elems.push(bold("How VU Targets Are Sized"));
    p.targets.forEach(t => {
      const tl         = t.test_type.toLowerCase();
      const isBaseline = tl.includes("baseline");
      const justText   = justifyFormula(t.formula, t.concurrent_users, p.ssApplicantCU, p.burstCU_b, p.burstAmpCU);
      elems.push(wParagraph(
        `${isBaseline ? "Baseline Load" : t.test_type} (${fmt(t.concurrent_users)} VU): ${justText}`,
        { indent: 360 },
      ));
    });
  }

  // Assemble document XML
  const body_xml = elems.join("\n    ");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${body_xml}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1080" w:bottom="1440" w:left="1080"
               w:header="708" w:footer="708" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;
}

async function buildDocxBlob(
  result: GreenfieldResult,
  params: DocxBuildParams,
): Promise<Blob> {
  const documentXml = buildDocumentXml(params, result);
  const zip = new JSZip();
  zip.file("[Content_Types].xml", CONTENT_TYPES_XML);
  zip.file("_rels/.rels", PACKAGE_RELS_XML);
  zip.file("word/document.xml", documentXml);
  zip.file("word/_rels/document.xml.rels", DOCUMENT_RELS_XML);
  zip.file("word/styles.xml", STYLES_XML);
  zip.file("word/settings.xml", SETTINGS_XML);
  return zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

// ─────────────────────────────────────────────────────────────────────────────
// PDF builder — programmatic document (text + tables), mirrors .docx structure
// ─────────────────────────────────────────────────────────────────────────────
async function buildPdfBlob(result: GreenfieldResult, p: DocxBuildParams): Promise<Blob> {
  const { default: jsPDF }    = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");

  const doc     = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const marginL = 15;
  const marginR = 15;
  const pageW   = doc.internal.pageSize.getWidth();
  const pageH   = doc.internal.pageSize.getHeight();
  const usableW = pageW - marginL - marginR;
  const marginBottom = 20;
  let y = 20;

  const NAVY    : [number, number, number] = [13,  27,  75];
  const DARK    : [number, number, number] = [30,  30,  30];
  const GRAY    : [number, number, number] = [90,  90,  90];
  const ALT_ROW : [number, number, number] = [248, 249, 252];

  const checkPage = (need = 10) => {
    if (y + need > pageH - marginBottom) { doc.addPage(); y = 20; }
  };

  const drawH1 = (text: string) => {
    y += 4; checkPage(14);
    doc.setFont("helvetica", "bold").setFontSize(12).setTextColor(...NAVY);
    doc.text(text, marginL, y);
    doc.setDrawColor(...NAVY).setLineWidth(0.35).line(marginL, y + 1.5, pageW - marginR, y + 1.5);
    y += 7;
  };

  const drawBody = (text: string) => {
    checkPage(6);
    doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...DARK);
    doc.splitTextToSize(text, usableW).forEach((line: string) => { checkPage(5); doc.text(line, marginL, y); y += 5; });
    y += 1;
  };

  const drawBold = (text: string) => {
    checkPage(7);
    doc.setFont("helvetica", "bold").setFontSize(8.5).setTextColor(...DARK);
    doc.text(text, marginL, y); y += 5;
  };

  const drawCode = (text: string) => {
    const lines = text.split("\n");
    const bH = lines.length * 4.5 + 5;
    checkPage(bH);
    doc.setFillColor(30, 37, 48).rect(marginL, y - 3, usableW, bH, "F");
    doc.setFont("courier", "normal").setFontSize(7.5).setTextColor(201, 209, 217);
    lines.forEach((l) => { doc.text(l, marginL + 3, y + 1); y += 4.5; });
    y += 4; doc.setTextColor(...DARK);
  };

  const drawTable = (headers: string[], rows: string[][]) => {
    checkPage(20);
    autoTable(doc, {
      head: [headers], body: rows, startY: y,
      margin: { left: marginL, right: marginR },
      styles:         { fontSize: 7.5, cellPadding: 2, lineWidth: 0.1, lineColor: [210, 210, 210], textColor: DARK },
      headStyles:     { fillColor: NAVY, textColor: [255, 255, 255] as [number, number, number], fontStyle: "bold", fontSize: 7.5 },
      alternateRowStyles: { fillColor: ALT_ROW },
      tableWidth: usableW,
    });
    y = (doc as any).lastAutoTable.finalY + 4;
  };

  // ── Cover ────────────────────────────────────────────────────────────────
  doc.setFont("helvetica", "bold").setFontSize(18).setTextColor(...NAVY);
  doc.text("Greenfield Workload", marginL, y); y += 8;
  doc.setFontSize(13); doc.text("Explainability Report", marginL, y); y += 7;
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...GRAY);
  doc.text(`${p.domain}  ·  ${p.geoName}  ·  ${p.modelDate}`, marginL, y); y += 5;
  doc.text(`Algorithm Path: ${p.pathLabel}`, marginL, y); y += 8;

  // ── Section 1 ─────────────────────────────────────────────────────────────
  drawH1("Section 1 — Methodology Overview");
  drawBody(
    "This report was generated using the CPM (Concurrent Peak Method) — a structured workload modelling framework that derives " +
    "peak concurrency and backend TPS from business requirement documents. The pipeline runs five layers: domain classification, " +
    "parameter extraction, pattern mapping, workload computation, and test strategy generation.",
  );
  drawTable(["Layer", "Algorithm", "Output"], [
    ["Layer 0 — Pre-flight",     "Domain & Geography Classifier",   "Portal type, geography, CPM path"],
    ["Layer 1 — RAG Ingestion",  "Chunk & embed BRD sections",      "Vector index of source document"],
    ["Layer 2 — Extraction",     "LLM extraction per category",     "Raw parameters (MAU, Apps/min, …)"],
    ["Layer 3 — Pattern Mapper", "Traffic pattern detection",       "Pattern classification"],
    ["Layer 4 — Workload Engine", p.isPathB ? "Little's Law (N = λ × W)" : "Transactional Algorithm 3A/3B/3C",
      `${fmt(p.ssApplicantCU)} CU, ${p.ssTPS.toFixed(2)} TPS`],
    ["Layer 5 — Test Strategy",  "SLA-driven scenario generator",   `${result.test_scenarios.length} scenarios`],
  ]);
  drawBold(`Path Selected: ${p.pathLabel}`);
  drawBody(p.isPathB
    ? "Portal type indicates catalogue / ecommerce traffic; Little's Law governs concurrency derivation."
    : `Portal type "${tc(p.step0.portal_type?.replace(/_/g, " ") ?? "")}" indicates transactional workflows; Algorithm 3A derives CU from application throughput.`,
  );

  // ── Section 2 ─────────────────────────────────────────────────────────────
  drawH1("Section 2 — Domain & Application Classification");
  const domainRows: string[][] = [
    ["Portal Application Type", tc(p.step0.portal_type?.replace(/_/g, " ") ?? "—"), "Keyword pattern matching from BRD"],
    ["Domain",                  p.domain,    "NLP classification of business context"],
    ["Geography / Timezone",    p.geoName,   `Timezone: ${p.step0.geography_tz ?? "UTC"}`],
    ["Peak Hour Concentration", `${p.peakPct}%`, `${p.peakPct}% of DAU active in peak 1-hour window`],
  ];
  if (p.step0.operational_users?.length) {
    domainRows.push(["Operational Users",
      p.step0.operational_users.map((u) => `${tc(u.role)}: ${u.concurrent} CU`).join(", "),
      "Agent/admin tier (Algorithm 3B)"]);
  }
  drawTable(["Dimension", "Classification", "Basis / Derivation"], domainRows);

  // ── Section 3 ─────────────────────────────────────────────────────────────
  drawH1("Section 3 — Workload Input Parameters");
  if (p.isPathB) {
    drawTable(["Parameter", "Value", "Source", "Confidence"], [
      ["Monthly Active Users (MAU)", fmt(p.mau),             "BRD / industry default",        p.mau > 0 ? "MEDIUM" : "DEFAULT"],
      ["Daily Active Users (DAU)",   fmt(p.dau),             "Derived: MAU ÷ 30",             "DERIVED"],
      ["Peak Hour %",                `${p.peakPct}%`,        `${p.step0.geography ?? "Generic"} benchmark`, "MEDIUM"],
      ["Avg Session Duration",       `${p.sessionMin} min`,  "BRD / domain benchmark",        "MEDIUM"],
      ["Backend Calls / Txn",        String(p.beCalls),      "Domain benchmark",              "MEDIUM"],
      ["Arrival Rate λ",             `${p.arrRate.toFixed(4)} users/sec`, "Derived: Peak Users ÷ 3600", "DERIVED"],
    ]);
  } else {
    drawTable(["Parameter", "Value", "Source", "Confidence"], [
      ["Applications / Encounters per Minute (peak)", String(p.appsPerMinMid), "BRD explicit or derived",       p.appsPerMinMid > 0 ? "HIGH" : "DEFAULT"],
      ["Backend Calls per Application",               String(p.beCallsPathA),  "Domain benchmark",              "MEDIUM"],
      ["Avg Session Duration",                        `${p.sessionMin} min`,   "BRD / domain benchmark",        "MEDIUM"],
      ["Peak Hour Concentration",                     `${p.peakPct}%`,         `${p.step0.geography ?? "Generic"} benchmark`, "MEDIUM"],
    ]);
  }

  // ── Section 4 ─────────────────────────────────────────────────────────────
  drawH1("Section 4 — Concurrency Derivation");
  drawBody(p.isPathB
    ? "Little's Law (N = λ × W) relates concurrent users N to arrival rate λ and average time in system W."
    : "Algorithm 3A derives journey CU directly from application throughput rate and session duration.",
  );
  if (p.concurrencyLines.length) drawCode(p.concurrencyLines.join("\n"));
  drawTable(["Metric", "Value", "Derivation"], [
    ["Total Concurrent Users (CU)", fmt(p.ssApplicantCU),
      p.isPathB ? `N = λ × W = ${p.arrRate.toFixed(4)} × ${p.sessionSec}` : "Sum of all journey CUs"],
    ["Total Backend TPS", p.ssTPS.toFixed(3),
      p.isPathB ? `Arrival Rate × Backend Calls = ${p.arrRate.toFixed(4)} × ${p.beCalls}` : `(${p.appsPerMinMid} ÷ 60) × ${p.beCallsPathA}`],
    ["Peak Hour Window", `${p.peakPct}%`, `${p.peakPct}% of daily users are active in the peak hour`],
  ]);

  // ── Section 5 ─────────────────────────────────────────────────────────────
  drawH1("Section 5 — Journey Workload Distribution");
  drawBody("Total concurrency is distributed across user journeys proportional to their traffic split derived from the BRD.");
  drawCode(p.isPathB
    ? "Journey CU  = Total_CU × (Split% ÷ 100)    |    Journey TPS = Total_TPS × (Split% ÷ 100)"
    : `Journey CU  = (${p.appsPerMinMid} × Split% ÷ 100) × ${p.sessionMin} ÷ 60\nJourney TPS = (${p.appsPerMinMid} × Split% ÷ 100) ÷ 60 × ${p.beCallsPathA}`,
  );
  drawTable(["Journey", "Split %", "CU", "TPS", "SLA Tier", "SLA Target"], [
    ...p.journeys.map((j) => [
      j.journey, `${(j.split_pct ?? 0).toFixed(1)}%`, String(j.concurrent_users),
      (j.tps ?? 0).toFixed(3), j.sla_tier ?? "—",
      j.sla_tier === "P1" ? "≤ 200 ms p95" : j.sla_tier === "P2" ? "≤ 500 ms p95" : "≤ 1 s p95",
    ]),
    ["TOTAL", "100%", fmt(p.ssApplicantCU), p.ssTPS.toFixed(3), "—", "—"],
  ]);

  // ── Section 6: Burst ──────────────────────────────────────────────────────
  if (result.workload_model.step3_burst_workload) {
    drawH1("Section 6 — Burst / Festive Workload Derivation");
    drawBody(`The burst model applies an amplification factor (${p.burstAmpCU}×) to steady-state concurrency to simulate campaign or festive traffic spikes.`);
    if (p.burstLines.length) drawCode(p.burstLines.join("\n"));
    drawTable(["Metric", "Steady-State", "Burst", "Amplification", "Derivation"], [
      ["Concurrent Users", fmt(p.steadyCU_b), fmt(p.burstCU_b), `${p.burstAmpCU}×`, `${fmt(p.steadyCU_b)} × ${p.burstAmpCU}`],
      ["Backend TPS", p.steadyTPS_b.toFixed(3), p.burstTPS_b.toFixed(3), `${p.burstAmpTPS}×`, `${p.steadyTPS_b.toFixed(3)} × ${p.burstAmpTPS}`],
    ]);
  }

  // ── Section 7: Confidence Score ───────────────────────────────────────────
  if (p.confScore) {
    const sIdx = result.workload_model.step3_burst_workload ? 7 : 6;
    drawH1(`Section ${sIdx} — CPM Confidence Score`);
    drawBody(`Overall confidence: ${p.confPct}% (${p.confZone}). The score measures how reliably workload parameters are sourced from the BRD vs. inferred from defaults.`);
    if (p.confScore.parameter_breakdown?.length) {
      drawTable(["Parameter", "Source", "Src Weight", "Importance", "Contribution"], [
        ...p.confScore.parameter_breakdown.map((pb) => [
          pb.parameter, pb.source,
          (pb.source_weight ?? 0).toFixed(1), (pb.importance ?? 0).toFixed(2), (pb.contribution ?? 0).toFixed(4),
        ]),
        ["TOTAL", "", "", "1.00", (p.confScore.score ?? 0).toFixed(3)],
      ]);
    }
    if (p.confScore.validation_priority?.length) {
      drawBold("Parameters requiring validation (priority order):");
      p.confScore.validation_priority.forEach((vp, i) => drawBody(`  ${i + 1}. ${vp}`));
    }
    if (p.confScore.interpretation) drawBody(p.confScore.interpretation);
  }

  // ── Section 8: Performance Test Sizing ───────────────────────────────────
  if (p.targets.length) {
    const sIdx = (result.workload_model.step3_burst_workload ? 7 : 6) + (p.confScore ? 1 : 0);
    drawH1(`Section ${sIdx} — Performance Test Sizing Rationale`);
    drawBody(`VU and TPS targets computed by CPM Layer 5 from the workload model. SS reference: ${fmt(p.ssApplicantCU)} CU` +
      (p.burstCU_b > 0 ? ` | Burst: ${fmt(p.burstCU_b)} CU.` : "."));
    drawTable(["Test Type", "VU Target", "TPS Target", "Duration", "VU Derivation", "Pass Gate"],
      p.targets.map((t) => {
        const tl         = t.test_type.toLowerCase();
        const isBaseline = tl.includes("baseline");
        const isBurst    = tl.includes("burst") || tl.includes("spike") || tl.includes("peak");
        const refCU      = isBurst && p.burstCU_b > 0 ? p.burstCU_b : p.ssApplicantCU;
        const vuDisplay  = formulaVU(t.formula, p.ssApplicantCU, p.burstCU_b) ?? t.concurrent_users;
        const pct        = refCU > 0 ? Math.round((vuDisplay / refCU) * 100) : 0;
        const refLabel   = isBurst && p.burstCU_b > 0 ? `burst CU ${fmt(p.burstCU_b)}` : `SS CU ${fmt(p.ssApplicantCU)}`;
        const basis      = expandFormula(t.formula, p.ssApplicantCU, p.burstCU_b, t.concurrent_users)
          || `${fmt(vuDisplay)} = ${pct}% of ${refLabel}`;
        return [isBaseline ? "Baseline Load" : t.test_type, fmt(vuDisplay),
          t.tps_target.toFixed(2), `${isBaseline ? 60 : t.duration_min} min`, basis, t.acceptance_gate];
      }),
    );
    drawBold("How VU Targets Are Sized");
    p.targets.forEach((t) => {
      const tl         = t.test_type.toLowerCase();
      const isBaseline = tl.includes("baseline");
      const vuDisplay  = formulaVU(t.formula, p.ssApplicantCU, p.burstCU_b) ?? t.concurrent_users;
      const justText   = justifyFormula(t.formula, vuDisplay, p.ssApplicantCU, p.burstCU_b, p.burstAmpCU);
      drawBody(`  • ${isBaseline ? "Baseline Load" : t.test_type} (${fmt(vuDisplay)} VU): ${justText}`);
    });
  }

  return new Blob([doc.output("arraybuffer")], { type: "application/pdf" });
}
