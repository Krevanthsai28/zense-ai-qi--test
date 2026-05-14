"use client";

import { Fragment, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Gauge,
  ListChecks,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { GreenfieldLoadProfilePanel } from "./GreenfieldLoadProfilePanel";
import type {
  GreenfieldFlaggedAssumption,
  GreenfieldGapEntry,
  GreenfieldResult,
  GreenfieldTestScenario,
} from "../../types";

interface GreenfieldResultsProps {
  result: GreenfieldResult;
  onReRun?: (additionalContext: string) => void;
}

type Tab = "summary" | "scenarios" | "gaps" | "load_profile" | "explainability";

export function GreenfieldResults({ result, onReRun }: GreenfieldResultsProps) {
  const [tab, setTab] = useState<Tab>("summary");
  const hasJourneyFunnel =
    (result.explainability.journey_funnel?.length ?? 0) > 0;

  const TABS: Array<{ id: Tab; label: string; Icon: typeof Activity }> = [
    { id: "summary",        label: "Executive Summary", Icon: Sparkles },
    { id: "scenarios",      label: "Test Strategy",     Icon: ListChecks },
    { id: "gaps",           label: "Gap Analysis",      Icon: AlertTriangle },
    ...(hasJourneyFunnel
      ? [{ id: "load_profile" as Tab, label: "Load Profile", Icon: BarChart2 }]
      : []),
    { id: "explainability", label: "Explainability",    Icon: FileText },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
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
                Primary pattern:{" "}
                <span className="font-medium">{result.primary_pattern}</span>
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <StatChip label="Sections read"   value={result.pipeline_summary.sections_read} />
            <StatChip label="Chunks indexed"  value={result.pipeline_summary.chunks_indexed} />
            <StatChip label="Categories"      value={result.pipeline_summary.extraction_categories} />
            <StatChip label="Assumptions"     value={result.pipeline_summary.total_assumptions} />
            <StatChip label="Flagged"         value={result.pipeline_summary.flagged_for_review} tone="warn" />
          </div>
        </div>
      </div>

      {/* Tab bar */}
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

      {tab === "summary"        && <ExecutiveSummary    result={result} />}
      {tab === "scenarios"      && <TestStrategyView    result={result} />}
      {tab === "gaps"           && <GapAnalysisView     result={result} onReRun={onReRun} />}
      {tab === "load_profile"   && hasJourneyFunnel && (
        <GreenfieldLoadProfilePanel
          journeyFunnel={result.explainability.journey_funnel!}
          systemPeakTps={result.workload_model.tps_bands?.system_tps?.peak}
        />
      )}
      {tab === "explainability" && <ExplainabilityView  result={result} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Confidence Bar
// ---------------------------------------------------------------------------

function ConfidenceBar({ score, label }: { score: number; label: "HIGH" | "MEDIUM" | "LOW" }) {
  const pct = Math.round(score * 100);

  // Colour per zone
  const barColor =
    pct >= 75 ? "from-emerald-500 to-emerald-400"
    : pct >= 50 ? "from-amber-500 to-amber-400"
    : "from-rose-600 to-rose-400";

  const badgeStyle =
    pct >= 75 ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-700"
    : pct >= 50 ? "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-700"
    : "bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-700";

  // Segment markers at 25 / 50 / 75
  return (
    <div className="space-y-3">
      {/* Score + label row */}
      <div className="flex items-end justify-between">
        <div>
          <span className="text-4xl font-extrabold leading-none tracking-tight">
            {pct}
          </span>
          <span className="text-lg font-semibold text-muted-foreground">%</span>
        </div>
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${badgeStyle}`}>
          {label}
        </span>
      </div>

      {/* Bar track */}
      <div className="relative h-4 rounded-full bg-muted/50 overflow-hidden">
        {/* Coloured fill */}
        <div
          className={`absolute inset-y-0 left-0 rounded-full bg-gradient-to-r ${barColor} transition-all duration-700`}
          style={{ width: `${pct}%` }}
        />
        {/* Segment dividers */}
        {[25, 50, 75].map((tick) => (
          <div
            key={tick}
            className="absolute inset-y-0 w-px bg-background/60"
            style={{ left: `${tick}%` }}
          />
        ))}
      </div>

      {/* Tick labels */}
      <div className="flex justify-between text-[10px] text-muted-foreground px-0.5">
        <span>0</span>
        <span>25</span>
        <span>50</span>
        <span>75</span>
        <span>100</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Simple linear progress bar (for coverage / completeness)
// ---------------------------------------------------------------------------

function ProgressBar({
  value,
  color = "bg-pink-500",
}: {
  value: number;
  color?: string;
}) {
  return (
    <div className="h-2 rounded-full bg-muted/50 overflow-hidden">
      <div
        className={`h-full rounded-full ${color} transition-all duration-500`}
        style={{ width: `${Math.min(value, 100)}%` }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// ASCII Report Parser + Block Renderer
// ---------------------------------------------------------------------------

interface RSection { title: string; lines: string[] }
type RBlock =
  | { k: "kv"; pairs: Array<{ key: string; value: string }> }
  | { k: "table"; headers: string[]; rows: string[][] }
  | { k: "numbered"; items: string[] }
  | { k: "priority"; groups: Array<{ level: string; items: string[] }> }
  | { k: "integration"; items: Array<{ name: string; sla: string }> }
  | { k: "validation"; items: string[] }
  | { k: "sub-header"; text: string }
  | { k: "text"; lines: string[] };

function parseRSections(raw: string): RSection[] {
  const lines = raw.split("\n");
  const out: RSection[] = [];
  let title = "";
  let acc: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    // Only strip standalone separator lines that have NO leading whitespace.
    // Indented separators (e.g. "  ----...") are inner table delimiters — keep them
    // so that parseRBlocks can use them for table detection.
    if (/^[-=]{10,}$/.test(t) && !lines[i].startsWith(" ")) continue;
    const rawNt = lines[i + 1] ?? "";
    const nt = rawNt.trim();
    if (/^[-=]{10,}$/.test(nt) && t && !t.includes(":") && t.length < 100) {
      const isIndentedSep = rawNt.startsWith(" ");
      // For indented separators (e.g. _ruler() output), only promote to section title when
      // the line is a SINGLE token — a multi-token line (e.g. "Metric   Value") is a table
      // column header, not a section heading.
      const tokens = isIndentedSep ? t.split(/\s{2,}/).filter((s) => s.trim() !== "") : [];
      if (!isIndentedSep || tokens.length < 2) {
        if (title || acc.some((l) => l.trim())) out.push({ title, lines: acc });
        title = t; acc = []; i++;
        continue;
      }
    }
    acc.push(lines[i]);
  }
  if (title || acc.some((l) => l.trim())) out.push({ title, lines: acc });
  return out
    .filter((s) => !["EXECUTIVE SUMMARY", "CONFIDENCE SCORE", "AUDIT STATEMENT"].includes(s.title))
    .filter((s) => s.title || s.lines.some((l) => l.trim()));
}

function fmtSTitle(t: string): string {
  return t.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

function parseRBlocks(lines: string[]): RBlock[] {
  const out: RBlock[] = [];
  let kvBuf: Array<{ key: string; value: string }> = [];
  let numBuf: string[] = [];
  let txtBuf: string[] = [];
  const flush = () => {
    if (kvBuf.length) { out.push({ k: "kv", pairs: [...kvBuf] }); kvBuf = []; }
    if (numBuf.length) { out.push({ k: "numbered", items: [...numBuf] }); numBuf = []; }
    if (txtBuf.length) { out.push({ k: "text", lines: [...txtBuf] }); txtBuf = []; }
  };
  let i = 0;
  while (i < lines.length) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t) { flush(); i++; continue; }
    if (/^[-=]{10,}$/.test(t)) { i++; continue; }

    // Table: next line is a dash separator
    const isTableSep = (l: string) => l.trim().length > 5 && /^[-\s]+$/.test(l) && l.includes("--");
    if (i + 1 < lines.length && isTableSep(lines[i + 1])) {
      flush();
      const headerLine = raw;
      const sepLine = lines[i + 1];
      const cols: number[] = [];
      let inRun = false;
      for (let ci = 0; ci < sepLine.length; ci++) {
        if (sepLine[ci] === "-" && !inRun) { cols.push(ci); inRun = true; }
        else if (sepLine[ci] === " " && inRun) inRun = false;
      }
      // Helper: split a fixed-width line by 2+ consecutive spaces
      const splitByDoubleSpace = (line: string): string[] =>
        line.split(/\s{2,}/).map((c) => c.trim()).filter((c, idx, arr) =>
          // drop leading empty token that comes from leading indentation
          !(idx === 0 && c === "") || arr.length === 1
        ).filter((c) => c !== "" || false);

      if (cols.length >= 2) {
        const headers = cols.map((c, ci) => headerLine.slice(c, cols[ci + 1] ?? headerLine.length).trim());
        const rows: string[][] = [];
        let j = i + 2;
        while (j < lines.length && lines[j].trim() && !/^[-=]{10,}$/.test(lines[j].trim())) {
          const rl = lines[j];
          rows.push(cols.map((c, ci) => (rl.slice(c, cols[ci + 1] ?? rl.length) ?? "").trim()));
          j++;
        }
        // Normalize "Share %" column so rows always sum to 100%
        const shareColIdx = headers.findIndex((h) => /share/i.test(h));
        if (shareColIdx >= 0 && rows.length > 0) {
          const rawVals = rows.map((r) => parseFloat((r[shareColIdx] ?? "0").replace("%", "")) || 0);
          const total = rawVals.reduce((a, b) => a + b, 0);
          if (total > 0 && Math.abs(total - 100) > 0.5) {
            rows.forEach((row, ri) => {
              row[shareColIdx] = (rawVals[ri] / total * 100).toFixed(1) + "%";
            });
          }
        }
        if (rows.length) out.push({ k: "table", headers, rows });
        i = j; continue;
      }

      // Fallback: separator is one continuous run (e.g. "  ----...----").
      // Use 2+ consecutive whitespace as column boundaries on the header line.
      {
        const headers = splitByDoubleSpace(headerLine);
        if (headers.length >= 2) {
          const rows: string[][] = [];
          let j = i + 2;
          while (j < lines.length && lines[j].trim() && !/^[-=]{10,}$/.test(lines[j].trim())) {
            const cells = splitByDoubleSpace(lines[j]);
            // Pad short rows to header length
            while (cells.length < headers.length) cells.push("");
            rows.push(cells);
            j++;
          }
          if (rows.length) out.push({ k: "table", headers, rows });
          i = j; continue;
        }
        // Neither table path fired: the "separator" is really a section/sub-section divider.
        // Treat the header line as a sub-header and skip past the separator.
        out.push({ k: "sub-header", text: headerLine.trim() });
        i += 2;
        continue;
      }
    }

    // Numbered item
    const nm = t.match(/^\d+\.\s+(.+)$/);
    if (nm) {
      if (kvBuf.length) { out.push({ k: "kv", pairs: [...kvBuf] }); kvBuf = []; }
      if (txtBuf.length) { out.push({ k: "text", lines: [...txtBuf] }); txtBuf = []; }
      numBuf.push(nm[1]); i++; continue;
    }

    // Priority P1/P2/P3
    if (/^P[123]\s+(Must|Should|Nice)/.test(t)) {
      flush();
      const groups: Array<{ level: string; items: string[] }> = [];
      while (i < lines.length) {
        const pl = lines[i].trim();
        const pm = pl.match(/^(P[123])\s+[\w\s]+:\s*(.+)$/);
        if (!pm) break;
        groups.push({ level: pm[1], items: pm[2].split(",").map((s) => s.trim()).filter(Boolean) });
        i++;
      }
      out.push({ k: "priority", groups }); continue;
    }

    // Integration items
    if (t.includes("[external system dependency]")) {
      flush();
      const items: Array<{ name: string; sla: string }> = [];
      while (i < lines.length) {
        const il = lines[i].trim();
        if (!il || !il.includes("[external system dependency]")) break;
        const m = il.match(/^(.+?)\s*\[external system dependency\]\s*(?:--\s*SLA:\s*(.+))?$/);
        if (m) items.push({ name: m[1].trim(), sla: m[2]?.trim() ?? "" });
        i++;
      }
      out.push({ k: "integration", items }); continue;
    }

    // Validation [VOL-xxx]
    if (/^\[VOL-\d+\]/.test(t)) {
      flush();
      const items: string[] = [];
      while (i < lines.length && /^\[VOL-\d+\]/.test(lines[i].trim())) { items.push(lines[i].trim()); i++; }
      out.push({ k: "validation", items }); continue;
    }

    // KV pair
    const kvm = t.match(/^(.{1,50}?)\s*:\s+(.+)$/);
    if (kvm && !t.startsWith("[")) {
      if (txtBuf.length) { out.push({ k: "text", lines: [...txtBuf] }); txtBuf = []; }
      if (numBuf.length) { out.push({ k: "numbered", items: [...numBuf] }); numBuf = []; }
      kvBuf.push({ key: kvm[1].trim(), value: kvm[2].trim() }); i++; continue;
    }

    // Sub-header: short text ending with ":"
    if (t.endsWith(":") && t.length < 60 && !t.includes(" : ")) {
      flush(); out.push({ k: "sub-header", text: t.slice(0, -1) }); i++; continue;
    }

    // Default text
    if (kvBuf.length) { out.push({ k: "kv", pairs: [...kvBuf] }); kvBuf = []; }
    if (numBuf.length) { out.push({ k: "numbered", items: [...numBuf] }); numBuf = []; }
    txtBuf.push(t); i++;
  }
  flush();
  return out;
}

function RSectionCard({ title, lines }: RSection) {
  const blocks = parseRBlocks(lines);
  if (!blocks.length) return null;
  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      {title && (
        <div className="px-5 py-3 border-b bg-pink-500/5">
          <h3 className="font-semibold text-sm text-pink-700 dark:text-pink-300">{fmtSTitle(title)}</h3>
        </div>
      )}
      <div className="p-5 space-y-4">
        {blocks.map((b, idx) => <RBlockView key={idx} block={b} />)}
      </div>
    </div>
  );
}

function RBlockView({ block }: { block: RBlock }) {
  if (block.k === "kv") {
    return (
      <div className="divide-y">
        {block.pairs.map((p, i) => (
          <div key={i} className="flex items-baseline justify-between gap-6 py-1.5">
            <span className="text-xs text-muted-foreground shrink-0">{p.key}</span>
            <span className="text-sm font-medium text-right">{p.value}</span>
          </div>
        ))}
      </div>
    );
  }
  if (block.k === "table") {
    return (
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-pink-500/5 border-b">
              {block.headers.map((h, i) => (
                <th key={i} className={`px-4 py-2.5 font-semibold text-pink-700 dark:text-pink-300 ${i === 0 ? "text-left" : "text-right"}`}>{h || "-"}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, ri) => (
              <tr key={ri} className={`border-b last:border-0 ${ri % 2 !== 0 ? "bg-muted/20" : ""}`}>
                {row.map((cell, ci) => (
                  <td key={ci} className={`px-4 py-2 ${ci === 0 ? "font-medium" : "text-right font-mono text-muted-foreground"}`}>{cell || "-"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (block.k === "numbered") {
    return (
      <ol className="space-y-2.5">
        {block.items.map((item, i) => (
          <li key={i} className="flex items-start gap-3">
            <span className="flex-shrink-0 w-5 h-5 rounded-full bg-pink-100 dark:bg-pink-900/40 text-pink-700 dark:text-pink-300 text-[10px] font-bold flex items-center justify-center mt-0.5">{i + 1}</span>
            <span className="text-sm text-muted-foreground leading-relaxed">{item}</span>
          </li>
        ))}
      </ol>
    );
  }
  if (block.k === "priority") {
    const pStyles: Record<string, string> = {
      P1: "bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-900/30 dark:text-rose-400 dark:border-rose-800",
      P2: "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800",
      P3: "bg-muted/50 text-muted-foreground border-border",
    };
    const pLabels: Record<string, string> = { P1: "Must Test", P2: "Should Test", P3: "Nice to Have" };
    return (
      <div className="space-y-3">
        {block.groups.map((g) => (
          <div key={g.level}>
            <div className="flex items-center gap-2 mb-1.5">
              <span className={`px-2 py-0.5 text-[10px] font-bold rounded border ${pStyles[g.level] ?? ""}`}>{g.level}</span>
              <span className="text-xs text-muted-foreground">{pLabels[g.level]}</span>
            </div>
            <div className="flex flex-wrap gap-1.5 pl-7">
              {g.items.map((item, i) => (
                <span key={i} className="px-2.5 py-0.5 text-xs bg-muted/30 rounded border border-border font-mono">{item}</span>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (block.k === "integration") {
    return (
      <div className="space-y-2">
        {block.items.map((item, i) => (
          <div key={i} className="rounded-lg border bg-muted/20 px-4 py-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold">{item.name}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border text-muted-foreground">external</span>
            </div>
            {item.sla && <p className="text-xs text-muted-foreground mt-1">SLA: {item.sla}</p>}
          </div>
        ))}
      </div>
    );
  }
  if (block.k === "validation") {
    return (
      <div className="space-y-2">
        {block.items.map((item, i) => {
          const m = item.match(/^\[([^\]]+)\]\s+(.+?)(?:\s+\(provenance:\s*([^)]+)\))?$/);
          return (
            <div key={i} className="flex items-start gap-3 text-xs rounded-lg bg-muted/20 px-3 py-2">
              <span className="font-mono font-bold text-pink-600 dark:text-pink-400 shrink-0">{m?.[1]}</span>
              <span className="text-muted-foreground flex-1">{m?.[2] ?? item}</span>
              {m?.[3] && <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 shrink-0">{m[3]}</span>}
            </div>
          );
        })}
      </div>
    );
  }
  if (block.k === "sub-header") {
    return <h4 className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest pt-3 border-t">{block.text}</h4>;
  }
  return (
    <div className="space-y-1">
      {block.lines.filter((l) => l.trim()).map((l, i) => (
        <p key={i} className="text-sm text-muted-foreground leading-relaxed">{l}</p>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Confidence section line filter
// Strips ASCII gauge block and Parameter Breakdown table from raw text lines
// ---------------------------------------------------------------------------

function filterConfidenceLines(lines: string[]): string[] {
  const out: string[] = [];
  let skipParamBlock = false;
  for (const line of lines) {
    const t = line.trim();
    // Skip ASCII gauge block lines
    if (
      t.startsWith("Gauge ") ||
      t.startsWith("|--") ||
      /^\[[-#]+\]$/.test(t) ||
      /\^\s*\d+%/.test(t)
    ) continue;
    // Enter skip mode at Parameter Breakdown header
    if (t.startsWith("Parameter Breakdown")) { skipParamBlock = true; continue; }
    // Exit skip mode at Validation Priority (keep that line)
    if (skipParamBlock) {
      if (t.startsWith("Validation Priority")) { skipParamBlock = false; }
      else continue;
    }
    out.push(line);
  }
  return out;
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Journey Funnel Accordion
// ---------------------------------------------------------------------------

type JourneyFunnelEntry = NonNullable<GreenfieldResult["explainability"]["journey_funnel"]>[number];

const SLA_META: Record<string, { label: string; target: string; color: string; dot: string; ring: string }> = {
  P1: {
    label: "Critical",
    target: "≤ 200 ms p95 response time",
    color: "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400",
    dot: "bg-rose-500",
    ring: "ring-rose-200 dark:ring-rose-800",
  },
  P2: {
    label: "High Priority",
    target: "≤ 500 ms p95 response time",
    color: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
    dot: "bg-amber-500",
    ring: "ring-amber-200 dark:ring-amber-800",
  },
  P3: {
    label: "Standard",
    target: "≤ 1 s p95 response time",
    color: "bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-400",
    dot: "bg-sky-500",
    ring: "ring-sky-200 dark:ring-sky-800",
  },
};

function buildJustification(j: JourneyFunnelEntry, totalJourneys: number): string[] {
  const lines: string[] = [];
  const slaInfo = SLA_META[j.sla] ?? { label: j.sla, target: "See SLA documentation" };
  const sessStr = typeof j.sess_min === "number" ? `${j.sess_min.toFixed(1)} min` : `${j.sess_min} min`;
  const impact = j.share_pct >= 30 ? "dominant" : j.share_pct >= 15 ? "significant" : "supporting";

  lines.push(
    `${j.journey} is a ${impact} user journey representing ${j.share_pct.toFixed(1)}% of total system traffic ` +
    `(${totalJourneys} journeys modelled). During peak load it sustains ${j.cu.toLocaleString()} concurrent users ` +
    `over a ${sessStr} average session, generating ${j.tps_peak.toFixed(3)} TPS at the system boundary.`,
  );
  lines.push(
    `SLA classification ${j.sla} (${slaInfo.label}) requires ${slaInfo.target}. ` +
    `This tier was assigned based on the journey's business criticality as derived from the BRD.`,
  );
  lines.push(
    `Workload evidence was sourced from "${j.source}". ` +
    (j.share_pct >= 20
      ? "Given its high traffic share, this journey must be represented in all load test scenarios including soak and spike runs."
      : "This journey should be represented in baseline and peak load scenarios proportional to its traffic share."),
  );
  return lines;
}

function JourneyFunnelAccordion({
  journeys,
}: {
  journeys: JourneyFunnelEntry[];
}) {
  const [openIdx, setOpenIdx] = useState<number | null>(null);

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      {/* Header */}
      <div className="px-5 py-3 border-b bg-pink-500/5 flex items-center justify-between">
        <h3 className="font-semibold text-sm text-pink-700 dark:text-pink-300">
          Journey Funnel
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {journeys.length} user journey{journeys.length !== 1 ? "s" : ""} — click to expand justification
          </span>
        </h3>
        <div className="flex gap-1.5 text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-500 inline-block" />P1</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />P2</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-sky-500 inline-block" />P3+</span>
        </div>
      </div>

      {/* Accordion rows */}
      <div className="divide-y">
        {journeys.map((row, idx) => {
          const isOpen = openIdx === idx;
          const sla = SLA_META[row.sla] ?? SLA_META["P3"];
          const justification = buildJustification(row, journeys.length);
          const barWidth = Math.min(100, row.share_pct);

          return (
            <div key={idx}>
              {/* Collapsed header */}
              <button
                type="button"
                onClick={() => setOpenIdx(isOpen ? null : idx)}
                className="w-full text-left px-5 py-3 hover:bg-muted/20 transition-colors flex items-center gap-4"
              >
                {/* Index + dot */}
                <span className="text-[10px] font-mono text-muted-foreground w-6 shrink-0 text-right">
                  {idx + 1}
                </span>
                <span className={`w-2 h-2 rounded-full shrink-0 ${sla.dot}`} />

                {/* Journey name + share bar */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium text-sm truncate">{row.journey}</span>
                    <span className="text-xs font-mono text-muted-foreground shrink-0">{row.share_pct.toFixed(1)}%</span>
                  </div>
                  <div className="mt-1 h-1 rounded-full bg-muted/40 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-pink-400/70"
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </div>

                {/* Quick stats */}
                <div className="hidden sm:flex items-center gap-4 text-xs text-muted-foreground shrink-0">
                  <div className="text-center">
                    <div className="font-mono font-semibold text-foreground">{row.cu.toLocaleString()}</div>
                    <div className="text-[9px] uppercase tracking-wide">CU</div>
                  </div>
                  <div className="text-center">
                    <div className="font-mono font-semibold text-foreground">{row.tps_peak.toFixed(3)}</div>
                    <div className="text-[9px] uppercase tracking-wide">TPS</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${sla.color}`}>
                    {row.sla}
                  </span>
                </div>

                <ChevronDown
                  className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`}
                />
              </button>

              {/* Expanded justification */}
              {isOpen && (
                <div className="border-t bg-muted/10 px-5 py-5 space-y-4">
                  {/* Metrics row */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { label: "Traffic Share", value: `${row.share_pct.toFixed(1)}%` },
                      { label: "Concurrent Users", value: row.cu.toLocaleString() },
                      { label: "Avg Session", value: typeof row.sess_min === "number" ? `${row.sess_min.toFixed(1)} min` : `${row.sess_min} min` },
                      { label: "Peak TPS", value: row.tps_peak.toFixed(3) },
                    ].map((m) => (
                      <div key={m.label} className="rounded-lg border bg-card px-4 py-3 space-y-0.5">
                        <div className="text-[10px] text-muted-foreground uppercase tracking-wide">{m.label}</div>
                        <div className="text-base font-semibold font-mono">{m.value}</div>
                      </div>
                    ))}
                  </div>

                  {/* SLA badge + target */}
                  <div className={`flex items-start gap-3 rounded-lg border px-4 py-3 ring-1 ${sla.ring} bg-card`}>
                    <span className={`mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${sla.color}`}>
                      {row.sla} — {sla.label}
                    </span>
                    <div className="text-xs text-muted-foreground leading-relaxed">
                      <span className="font-semibold text-foreground">SLA target: </span>
                      {sla.target}. This tier governs test pass/fail thresholds, alerting rules, and the required concurrency coverage in your load test plan.
                    </div>
                  </div>

                  {/* Structured justification paragraphs */}
                  <div className="rounded-lg border bg-card px-5 py-4 space-y-3">
                    <div className="text-[10px] text-muted-foreground uppercase tracking-wide font-semibold">
                      Justification
                    </div>
                    {justification.map((para, pi) => (
                      <p key={pi} className="text-xs text-muted-foreground leading-relaxed">
                        {para}
                      </p>
                    ))}
                  </div>

                  {/* Source traceability */}
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Workload evidence sourced from:{" "}
                      <span className="font-medium text-foreground">{row.source}</span>
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Executive Summary Tab
// ---------------------------------------------------------------------------

function ExecutiveSummary({ result }: { result: GreenfieldResult }) {
  const conf         = result.explainability.confidence_scores?.overall;
  const confSections = result.explainability.confidence_scores?.sections;
  const summary      = result.gap_analysis.summary;
  const meta         = result.explainability.model_metadata;
  const wl           = result.workload_model;
  const parsedSecs   = parseRSections(result.explainability.executive_summary ?? "");

  return (
    <div className="space-y-4">

      {/* Confidence + Completeness row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="md:col-span-2 rounded-xl border bg-card overflow-hidden">
          <div className="px-5 py-3 border-b bg-pink-500/5 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-pink-500" />
            <h3 className="font-semibold text-sm text-pink-700 dark:text-pink-300">Model Confidence</h3>
          </div>
          <div className="px-5 py-5">
            {conf ? (
              <div className="space-y-5">
                <ConfidenceBar score={conf.score} label={conf.label} />
                <div className="grid grid-cols-2 gap-4 border-t pt-4 text-xs">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-muted-foreground">
                      <span>BRD coverage</span>
                      <span className="font-semibold text-foreground">{conf.brd_coverage_pct.toFixed(0)}%</span>
                    </div>
                    <ProgressBar value={conf.brd_coverage_pct} color="bg-pink-400" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-muted-foreground">
                      <span>Benchmark defaults</span>
                      <span className="font-semibold text-foreground">{conf.benchmark_defaults_pct.toFixed(0)}%</span>
                    </div>
                    <ProgressBar value={conf.benchmark_defaults_pct} color="bg-slate-400/60" />
                  </div>
                </div>
                {conf.critical_gap_present && (
                  <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 text-xs">
                    <AlertTriangle className="w-3 h-3" />
                    Critical gap present
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No confidence data.</p>
            )}
          </div>
        </div>

        <div className="rounded-xl border bg-card overflow-hidden">
          <div className="px-5 py-3 border-b bg-pink-500/5 flex items-center gap-2">
            <Gauge className="w-4 h-4 text-pink-500" />
            <h3 className="font-semibold text-sm text-pink-700 dark:text-pink-300">BRD Completeness</h3>
          </div>
          <div className="px-5 py-5 space-y-4">
            <div>
              <div className="text-4xl font-extrabold leading-none mb-1">
                {summary.completeness_score.toFixed(0)}
                <span className="text-xl font-semibold text-muted-foreground">%</span>
              </div>
              <p className="text-xs text-muted-foreground capitalize">{summary.overall_completeness}</p>
            </div>
            <ProgressBar value={summary.completeness_score} />
            <div className="grid grid-cols-3 gap-2 text-xs border-t pt-3">
              <div className="text-center">
                <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{summary.green}</div>
                <div className="text-[10px] text-muted-foreground">Green</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">{summary.amber}</div>
                <div className="text-[10px] text-muted-foreground">Amber</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-rose-600 dark:text-rose-400">{summary.red}</div>
                <div className="text-[10px] text-muted-foreground">Red</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Key workload metrics strip */}
      {(wl.tps_bands?.system_tps || wl.concurrency_model || wl.traffic_distribution) && (
        <div className="rounded-xl border bg-card overflow-hidden">
          <div className="px-5 py-3 border-b bg-pink-500/5">
            <h3 className="font-semibold text-sm text-pink-700 dark:text-pink-300">Key Workload Metrics</h3>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 divide-x divide-y lg:divide-y-0">
            {wl.tps_bands?.system_tps && (
              <>
                <div className="px-5 py-3">
                  <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">TPS Avg</div>
                  <div className="text-xl font-bold">{fmt(wl.tps_bands.system_tps.avg)}</div>
                </div>
                <div className="px-5 py-3">
                  <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">TPS Peak</div>
                  <div className="text-xl font-bold text-pink-600 dark:text-pink-400">{fmt(wl.tps_bands.system_tps.peak)}</div>
                </div>
              </>
            )}
            {wl.concurrency_model?.concurrent_sessions && (
              <div className="px-5 py-3">
                <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">Concurrent</div>
                <div className="text-xl font-bold">{fmt(wl.concurrency_model.concurrent_sessions.mid)}</div>
                <div className="text-[10px] text-muted-foreground">peak {fmt(wl.concurrency_model.concurrent_sessions.high)}</div>
              </div>
            )}
            {wl.traffic_distribution?.monthly_visitors && (
              <div className="px-5 py-3">
                <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">Monthly Visitors</div>
                <div className="text-lg font-bold">{fmt(wl.traffic_distribution.monthly_visitors.low)}<span className="text-xs font-normal text-muted-foreground"> - {fmt(wl.traffic_distribution.monthly_visitors.high)}</span></div>
              </div>
            )}
            {wl.traffic_distribution?.peak_hour_users && (
              <div className="px-5 py-3">
                <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">Peak Hour Users</div>
                <div className="text-lg font-bold">{fmt(wl.traffic_distribution.peak_hour_users.low)}<span className="text-xs font-normal text-muted-foreground"> - {fmt(wl.traffic_distribution.peak_hour_users.high)}</span></div>
              </div>
            )}
            {wl.hourly_distribution?.peak_hour !== undefined && (
              <div className="px-5 py-3">
                <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">Peak Hour</div>
                <div className="text-xl font-bold font-mono">{wl.hourly_distribution.peak_hour}:00</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Parsed report sections (METADATA, CRITICAL NOTICES, STEP 1-3, SCRIPTING, AUDIT) */}
      {/* Journey Funnel is injected after STEP 2 inside the map below */}
      {parsedSecs.map((s, i) => {
        if (s.title.includes("CONFIDENCE SCORE")) {
          const filteredLines = filterConfidenceLines(s.lines);
          const blocks = parseRBlocks(filteredLines);
          const pct = conf ? Math.round(conf.score * 100) : 0;
          const barColor =
            pct >= 76 ? "from-emerald-500 to-emerald-400"
            : pct >= 51 ? "from-amber-500 to-amber-400"
            : "from-rose-600 to-rose-400";
          const zoneLabel = pct >= 76 ? "HIGH" : pct >= 51 ? "MODERATE" : "LOW";
          const badgeStyle =
            pct >= 76 ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-700"
            : pct >= 51 ? "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-700"
            : "bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-700";
          return (
            <div key={i} className="rounded-xl border bg-card overflow-hidden">
              <div className="px-5 py-3 border-b bg-pink-500/5 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-pink-500" />
                <h3 className="font-semibold text-sm text-pink-700 dark:text-pink-300">
                  {fmtSTitle(s.title)}
                </h3>
              </div>
              <div className="px-5 py-5 space-y-5">
                {conf && (
                  <div className="space-y-3">
                    {/* Score + label row */}
                    <div className="flex items-end justify-between">
                      <div>
                        <span className="text-4xl font-extrabold leading-none tracking-tight">{pct}</span>
                        <span className="text-lg font-semibold text-muted-foreground">%</span>
                      </div>
                      <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${badgeStyle}`}>
                        {zoneLabel}
                      </span>
                    </div>
                    {/* Confidence bar */}
                    <div className="relative h-4 rounded-full bg-muted/50 overflow-hidden">
                      <div
                        className={`absolute inset-y-0 left-0 rounded-full bg-gradient-to-r ${barColor} transition-all duration-700`}
                        style={{ width: `${pct}%` }}
                      />
                      {/* Zone dividers at 50% and 75% */}
                      <div className="absolute inset-y-0 w-px bg-background/60" style={{ left: "50%" }} />
                      <div className="absolute inset-y-0 w-px bg-background/60" style={{ left: "76%" }} />
                    </div>
                    {/* Zone labels */}
                    <div className="flex text-[10px] text-muted-foreground">
                      <span className="w-1/2">Low (0–0.50)</span>
                      <span className="w-[26%] text-center">Moderate (0.51–0.75)</span>
                      <span className="flex-1 text-right">High (0.76–1.00)</span>
                    </div>
                  </div>
                )}
                {blocks.length > 0 && (
                  <div className="space-y-4 border-t pt-4">
                    {blocks.map((b, bi) => <RBlockView key={bi} block={b} />)}
                  </div>
                )}
              </div>
            </div>
          );
        }
        // Journey Funnel goes under Step 2 — user journeys are end-to-end flows, not transactions
        const isStep2 = s.title.includes("STEP 2");
        const jf = result.explainability.journey_funnel;
        if (isStep2 && jf && jf.length > 0) {
          return (
            <Fragment key={i}>
              <RSectionCard title={s.title} lines={s.lines} />
              <JourneyFunnelAccordion journeys={jf} />
            </Fragment>
          );
        }
        return <RSectionCard key={i} title={s.title} lines={s.lines} />;
      })}

      {/* Section-level confidence table */}
      {confSections && Object.keys(confSections).length > 0 && (
        <div className="rounded-xl border bg-card overflow-hidden">
          <div className="px-5 py-3 border-b bg-pink-500/5">
            <h3 className="font-semibold text-sm text-pink-700 dark:text-pink-300">Section-Level Confidence</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b bg-pink-500/5">
                  <th className="text-left px-5 py-2.5 font-semibold text-pink-700 dark:text-pink-300">Section</th>
                  <th className="text-center px-4 py-2.5 font-semibold text-pink-700 dark:text-pink-300">Rating</th>
                  <th className="text-right px-4 py-2.5 font-semibold text-pink-700 dark:text-pink-300">Score</th>
                  <th className="px-4 py-2.5 font-semibold text-pink-700 dark:text-pink-300 w-36">Bar</th>
                  <th className="text-right px-4 py-2.5 font-semibold text-pink-700 dark:text-pink-300">Items</th>
                  <th className="text-right px-5 py-2.5 font-semibold text-pink-700 dark:text-pink-300">Weight</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(confSections).map(([key, sec], ri) => {
                  const pct = Math.round(sec.score * 100);
                  const barColor = pct >= 75 ? "bg-emerald-500" : pct >= 50 ? "bg-amber-500" : "bg-rose-500";
                  const lStyle = sec.label === "HIGH"
                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400"
                    : sec.label === "MEDIUM"
                    ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400"
                    : "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-400";
                  return (
                    <tr key={key} className={`border-b last:border-0 ${ri % 2 !== 0 ? "bg-muted/20" : ""}`}>
                      <td className="px-5 py-2.5 font-medium capitalize">{key.replace(/_/g, " ")}</td>
                      <td className="px-4 py-2.5 text-center">
                        <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${lStyle}`}>{sec.label}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold">{pct}%</td>
                      <td className="px-4 py-2.5">
                        <div className="h-2 rounded-full bg-muted/50 overflow-hidden">
                          <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">{sec.items_extracted}</td>
                      <td className="px-5 py-2.5 text-right font-mono text-muted-foreground">{(sec.weight * 100).toFixed(0)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Test strategy strip */}
      {result.test_strategy_summary && (
        <div className="rounded-xl border bg-card grid grid-cols-3 divide-x">
          <div className="px-5 py-3">
            <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">Test Scenarios</div>
            <div className="text-2xl font-bold">{result.test_strategy_summary.total_scenarios}</div>
          </div>
          <div className="px-5 py-3">
            <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">Est. Duration</div>
            <div className="text-2xl font-bold">{result.test_strategy_summary.estimated_total_duration_hours.toFixed(1)}<span className="text-sm font-normal text-muted-foreground ml-1">h</span></div>
          </div>
          <div className="px-5 py-3">
            <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">Primary Pattern</div>
            <div className="text-sm font-semibold">{result.test_strategy_summary.primary_pattern_basis ?? "-"}</div>
          </div>
        </div>
      )}

      {/* Metadata footer */}
      {meta && (
        <div className="rounded-xl border bg-muted/20 px-5 py-3 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs text-muted-foreground">
          {meta.application_type && <span><span className="font-medium text-foreground">Application:</span> {meta.application_type}</span>}
          {meta.primary_pattern  && <span><span className="font-medium text-foreground">Pattern:</span> {meta.primary_pattern}</span>}
          {meta.llm_model_used   && <span><span className="font-medium text-foreground">Model:</span> {meta.llm_model_used}</span>}
          {meta.generated_at     && <span><span className="font-medium text-foreground">Generated:</span> {new Date(meta.generated_at).toLocaleString()}</span>}
        </div>
      )}
    </div>
  );
}
// Workload Model Tab
// ---------------------------------------------------------------------------

function WorkloadModelView({ result }: { result: GreenfieldResult }) {
  const w = result.workload_model;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {w.tps_bands?.system_tps && (
          <MetricCard title="System TPS" Icon={Gauge}>
            <Row label="Min"  value={fmt(w.tps_bands.system_tps.min)} />
            <Row label="Avg"  value={fmt(w.tps_bands.system_tps.avg)} />
            <Row label="Peak" value={fmt(w.tps_bands.system_tps.peak)} />
          </MetricCard>
        )}

        {w.concurrency_model && (
          <MetricCard title="Concurrency" Icon={Activity}>
            {w.concurrency_model.concurrent_sessions && (
              <Row label="Concurrent sessions"
                   value={`${fmt(w.concurrency_model.concurrent_sessions.mid)} - ${fmt(w.concurrency_model.concurrent_sessions.high)}`} />
            )}
            {w.concurrency_model.active_connections && (
              <Row label="Connections"
                   value={`${fmt(w.concurrency_model.active_connections.low)} - ${fmt(w.concurrency_model.active_connections.high)}`} />
            )}
            {w.concurrency_model.arrival_rate_per_sec && (
              <Row label="Arrival rate/sec"
                   value={`${fmt(w.concurrency_model.arrival_rate_per_sec.mid)} - ${fmt(w.concurrency_model.arrival_rate_per_sec.high)}`} />
            )}
            {w.concurrency_model.session_duration_seconds !== undefined && (
              <Row label="Session duration" value={`${w.concurrency_model.session_duration_seconds}s`} />
            )}
          </MetricCard>
        )}

        {w.traffic_distribution && (
          <MetricCard title="Traffic Distribution" Icon={Activity}>
            {w.traffic_distribution.monthly_visitors && (
              <Row label="Monthly visitors"
                   value={`${fmt(w.traffic_distribution.monthly_visitors.low)} - ${fmt(w.traffic_distribution.monthly_visitors.high)}`} />
            )}
            {w.traffic_distribution.daily_visitors && (
              <Row label="Daily visitors"
                   value={`${fmt(w.traffic_distribution.daily_visitors.low)} - ${fmt(w.traffic_distribution.daily_visitors.high)}`} />
            )}
            {w.traffic_distribution.peak_hour_users && (
              <Row label="Peak hour users"
                   value={`${fmt(w.traffic_distribution.peak_hour_users.low)} - ${fmt(w.traffic_distribution.peak_hour_users.high)}`} />
            )}
          </MetricCard>
        )}
      </div>

      {/* Transaction Mix table */}
      {w.transaction_mix?.transactions && (
        <div className="rounded-xl border bg-card overflow-hidden">
          <div className="px-5 py-3 border-b bg-pink-500/5">
            <h3 className="font-semibold text-sm">Transaction Mix</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b bg-pink-500/5">
                  <th className="text-left px-5 py-2.5 font-semibold text-pink-700 dark:text-pink-300">Transaction</th>
                  <th className="text-left px-4 py-2.5 font-semibold text-pink-700 dark:text-pink-300">Type</th>
                  <th className="text-right px-4 py-2.5 font-semibold text-pink-700 dark:text-pink-300">Share %</th>
                  <th className="text-right px-4 py-2.5 font-semibold text-pink-700 dark:text-pink-300">TPS Mid</th>
                  <th className="text-right px-5 py-2.5 font-semibold text-pink-700 dark:text-pink-300">TPS Peak</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(w.transaction_mix.transactions).map(([name, tx], i) => (
                  <tr key={name} className={`border-b last:border-0 ${i % 2 === 0 ? "" : "bg-muted/20"}`}>
                    <td className="px-5 py-2.5 font-mono font-medium">{name}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{tx.type ?? "-"}</td>
                    <td className="px-4 py-2.5 text-right">
                      <span className="inline-flex items-center gap-1">
                        <span className="inline-block h-1.5 rounded-full bg-pink-400"
                              style={{ width: `${Math.max(tx.share_pct, 2)}px` }} />
                        {tx.share_pct.toFixed(1)}%
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono">{fmt(tx.tps_mid)}</td>
                    <td className="px-5 py-2.5 text-right font-mono">{fmt(tx.tps_peak)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Hourly TPS Profile */}
      {w.hourly_distribution?.hourly_breakdown && (
        <div className="rounded-xl border bg-card overflow-hidden">
          <div className="px-5 py-3 border-b bg-pink-500/5 flex items-center justify-between">
            <h3 className="font-semibold text-sm">Hourly TPS Profile</h3>
            {w.hourly_distribution.peak_hour !== undefined && (
              <p className="text-xs text-muted-foreground">
                Peak <span className="font-mono font-medium text-foreground">{w.hourly_distribution.peak_hour}:00</span>
                {" / "}Idle <span className="font-mono font-medium text-foreground">{w.hourly_distribution.idle_hour}:00</span>
              </p>
            )}
          </div>
          <div className="p-5">
            <HourlyBar
              data={Object.entries(w.hourly_distribution.hourly_breakdown).map(([hour, val]) => ({
                hour,
                tps: val.tps ?? 0,
              }))}
            />
          </div>
        </div>
      )}

      {/* Campaign Scenario */}
      {w.campaign_scenario && (
        <div className="rounded-xl border bg-card overflow-hidden">
          <div className="px-5 py-3 border-b bg-pink-500/5">
            <h3 className="font-semibold text-sm">Campaign Scenario</h3>
          </div>
          <div className="p-5 grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
            {w.campaign_scenario.uplift_multiplier && (
              <KeyFact label="Uplift"
                       value={`${w.campaign_scenario.uplift_multiplier.low}x - ${w.campaign_scenario.uplift_multiplier.high}x`} />
            )}
            {w.campaign_scenario.campaign_peak_users && (
              <KeyFact label="Peak users"
                       value={`${fmt(w.campaign_scenario.campaign_peak_users.mid)} - ${fmt(w.campaign_scenario.campaign_peak_users.high)}`} />
            )}
            {w.campaign_scenario.campaign_concurrent_sessions && (
              <KeyFact label="Concurrent"
                       value={`${fmt(w.campaign_scenario.campaign_concurrent_sessions.mid)} - ${fmt(w.campaign_scenario.campaign_concurrent_sessions.high)}`} />
            )}
            {w.campaign_scenario.campaign_tps && (
              <KeyFact label="TPS"
                       value={`${fmt(w.campaign_scenario.campaign_tps.mid)} - ${fmt(w.campaign_scenario.campaign_tps.high)}`} />
            )}
          </div>
          {w.campaign_scenario.note && (
            <p className="text-xs text-muted-foreground px-5 pb-4">{w.campaign_scenario.note}</p>
          )}
        </div>
      )}
    </div>
  );
}

function HourlyBar({ data }: { data: Array<{ hour: string; tps: number }> }) {
  const max = Math.max(...data.map((d) => d.tps), 1);
  return (
    <div className="flex items-end gap-1 h-28">
      {data.map((d) => (
        <div key={d.hour} className="flex-1 flex flex-col items-center gap-1">
          <div
            className="w-full bg-gradient-to-t from-pink-600 to-pink-300 rounded-t"
            style={{ height: `${(d.tps / max) * 100}%`, minHeight: 2 }}
            title={`${d.hour}:00 - ${d.tps.toFixed(2)} TPS`}
          />
          <span className="text-[9px] text-muted-foreground font-mono">{d.hour}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Test Strategy Tab
// ---------------------------------------------------------------------------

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

  const critColor =
    scenario.criticality === 1 ? "bg-rose-500"
    : scenario.criticality === 2 ? "bg-amber-500"
    : "bg-emerald-500";

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="w-full text-left px-5 py-4 hover:bg-muted/30 flex items-center justify-between gap-4"
      >
        <div className="min-w-0 flex items-start gap-3">
          <div className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${critColor}`} />
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-0.5 flex-wrap">
              <span className="font-mono text-[10px] text-muted-foreground">{scenario.scenario_id}</span>
              <Badge variant="outline" className="text-[10px]">{scenario.type}</Badge>
              <span className="text-[10px] text-muted-foreground">criticality {scenario.criticality}</span>
            </div>
            <p className="font-medium text-sm truncate">{scenario.name}</p>
            <p className="text-xs text-muted-foreground line-clamp-1">{scenario.objective}</p>
          </div>
        </div>
        <ChevronRight className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${expanded ? "rotate-90" : ""}`} />
      </button>

      {expanded && (
        <div className="border-t px-5 py-4 space-y-4 text-xs">
          {scenario.rationale && (
            <div>
              <p className="font-semibold mb-1 text-pink-600 dark:text-pink-400">Rationale</p>
              <p className="text-muted-foreground leading-relaxed">{scenario.rationale}</p>
            </div>
          )}

          {scenario.workload_profile && (
            <div className="rounded-lg border overflow-hidden">
              <div className="px-4 py-2 bg-pink-500/5 border-b">
                <span className="font-semibold text-pink-700 dark:text-pink-300">Workload Profile</span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-5 divide-x divide-y md:divide-y-0">
                {scenario.workload_profile.target_tps !== undefined && (
                  <div className="px-4 py-3"><KeyFact label="Target TPS" value={fmt(scenario.workload_profile.target_tps)} /></div>
                )}
                {scenario.workload_profile.target_concurrent_users !== undefined && (
                  <div className="px-4 py-3"><KeyFact label="Concurrent" value={fmt(scenario.workload_profile.target_concurrent_users)} /></div>
                )}
                {scenario.workload_profile.sustain_minutes !== undefined && (
                  <div className="px-4 py-3"><KeyFact label="Sustain" value={`${scenario.workload_profile.sustain_minutes}m`} /></div>
                )}
                {scenario.workload_profile.ramp_up_minutes !== undefined && (
                  <div className="px-4 py-3"><KeyFact label="Ramp up" value={`${scenario.workload_profile.ramp_up_minutes}m`} /></div>
                )}
                {scenario.workload_profile.ramp_down_minutes !== undefined && (
                  <div className="px-4 py-3"><KeyFact label="Ramp down" value={`${scenario.workload_profile.ramp_down_minutes}m`} /></div>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {!!scenario.entry_criteria?.length && (
              <div>
                <p className="font-semibold mb-2 text-pink-600 dark:text-pink-400">Entry Criteria</p>
                <ul className="space-y-1">
                  {scenario.entry_criteria.map((c, i) => (
                    <li key={i} className="flex items-start gap-2 text-muted-foreground">
                      <span className="mt-0.5 w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                      {c}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!!scenario.exit_criteria?.length && (
              <div>
                <p className="font-semibold mb-2 text-pink-600 dark:text-pink-400">Exit Criteria</p>
                <ul className="space-y-1">
                  {scenario.exit_criteria.map((c, i) => (
                    <li key={i} className="flex items-start gap-2 text-muted-foreground">
                      <span className="mt-0.5 w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                      {c}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {!!scenario.critical_transactions?.length && (
            <div>
              <p className="font-semibold mb-2 text-pink-600 dark:text-pink-400">Critical Transactions</p>
              <div className="flex flex-wrap gap-1">
                {scenario.critical_transactions.map((t) => (
                  <Badge key={t} variant="outline" className="text-[10px] font-mono border-pink-300 dark:border-pink-700">
                    {t}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Gap Analysis Tab
// ---------------------------------------------------------------------------

function GapAnalysisView({
  result,
  onReRun,
}: {
  result: GreenfieldResult;
  onReRun?: (additionalContext: string) => void;
}) {
  type GapTab = "categories" | "assumptions";
  const [gapTab, setGapTab] = useState<GapTab>("categories");
  const cats = Object.entries(result.gap_analysis.categories);
  const flaggedAssumptions = result.flagged_assumptions ?? [];

  return (
    <div className="space-y-4">
      {/* Sub-tabs */}
      <div className="flex gap-1 border-b">
        {([
          { id: "categories" as GapTab, label: "Gap Table" },
          { id: "assumptions" as GapTab, label: `Assumptions & Override${flaggedAssumptions.length ? ` (${flaggedAssumptions.length} flagged)` : ""}` },
        ]).map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => setGapTab(id)}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
              gapTab === id
                ? "border-pink-500 text-pink-600 dark:text-pink-400"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {gapTab === "categories" && <GapCategoriesTable cats={cats} />}
      {gapTab === "assumptions" && (
        <AssumptionsOverrideView result={result} flaggedAssumptions={flaggedAssumptions} onReRun={onReRun} />
      )}
    </div>
  );
}

function GapCategoriesTable({
  cats,
}: {
  cats: [string, GreenfieldGapEntry][];
}) {
  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <div className="px-5 py-3 border-b bg-pink-500/5">
        <h3 className="font-semibold text-sm">Gap Analysis by Category</h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b bg-pink-500/5">
              <th className="text-left px-5 py-3 font-semibold text-pink-700 dark:text-pink-300">Category</th>
              <th className="text-center px-4 py-3 font-semibold text-pink-700 dark:text-pink-300">Status</th>
              <th className="text-right px-4 py-3 font-semibold text-pink-700 dark:text-pink-300">Extracted</th>
              <th className="text-right px-4 py-3 font-semibold text-pink-700 dark:text-pink-300">Minimum</th>
              <th className="text-right px-4 py-3 font-semibold text-pink-700 dark:text-pink-300">Relevance</th>
              <th className="text-left px-5 py-3 font-semibold text-pink-700 dark:text-pink-300">Action</th>
            </tr>
          </thead>
          <tbody>
            {cats.map(([key, gap], i) => {
              const dot =
                gap.quality === "GREEN"
                  ? "bg-emerald-500"
                  : gap.quality === "AMBER"
                  ? "bg-amber-500"
                  : "bg-rose-500";
              const rowBg =
                gap.quality === "RED"
                  ? "bg-rose-50/40 dark:bg-rose-950/20"
                  : gap.quality === "AMBER"
                  ? "bg-amber-50/40 dark:bg-amber-950/20"
                  : i % 2 !== 0 ? "bg-muted/20" : "";
              return (
                <tr key={key} className={`border-b last:border-0 ${rowBg}`}>
                  <td className="px-5 py-3 font-medium capitalize">{key.replace(/_/g, " ")}</td>
                  <td className="px-4 py-3 text-center">
                    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold
                      ${gap.quality === "GREEN" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400"
                        : gap.quality === "AMBER" ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400"
                        : "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-400"}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
                      {gap.quality}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono">{gap.items_extracted}</td>
                  <td className="px-4 py-3 text-right font-mono text-muted-foreground">{gap.minimum_expected}</td>
                  <td className="px-4 py-3 text-right">
                    <span className="font-mono">{gap.avg_relevance.toFixed(2)}</span>
                    <div className="mt-0.5 h-1 w-16 ml-auto rounded-full bg-muted/50 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-pink-400"
                        style={{ width: `${Math.min(gap.avg_relevance * 100, 100)}%` }}
                      />
                    </div>
                  </td>
                  <td className="px-5 py-3 text-muted-foreground max-w-xs">{gap.action}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Assumptions & Override View
// ---------------------------------------------------------------------------

function AssumptionsOverrideView({
  result: _result,
  flaggedAssumptions,
  onReRun,
}: {
  result: GreenfieldResult;
  flaggedAssumptions: GreenfieldFlaggedAssumption[];
  onReRun?: (additionalContext: string) => void;
}) {
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [additionalAssumptions, setAdditionalAssumptions] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(
    flaggedAssumptions[0]?.assumption_id ?? null,
  );

  const handleReRun = () => {
    if (!onReRun) return;
    const parts: string[] = [];
    const overrideEntries = Object.entries(overrides).filter(([, v]) => v.trim());
    if (overrideEntries.length) {
      parts.push(
        "--- Assumption Overrides (architect-supplied) ---\n" +
          overrideEntries
            .map(([id, val]) => {
              const a = flaggedAssumptions.find((x) => x.assumption_id === id);
              return `${a?.name ?? id}: ${val.trim()}`;
            })
            .join("\n"),
      );
    }
    if (additionalAssumptions.trim()) {
      parts.push("--- Additional Assumptions ---\n" + additionalAssumptions.trim());
    }
    onReRun(parts.join("\n\n"));
  };

  const confidenceDot: Record<string, string> = {
    HIGH:   "bg-emerald-500",
    MEDIUM: "bg-amber-500",
    LOW:    "bg-rose-500",
  };
  const confidenceBadge: Record<string, string> = {
    HIGH:   "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400",
    MEDIUM: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400",
    LOW:    "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-400",
  };

  return (
    <div className="space-y-5">
      {/* Flagged assumptions — one by one */}
      {flaggedAssumptions.length > 0 ? (
        <div className="space-y-2.5">
          <h3 className="text-sm font-semibold">
            Flagged Reviews
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {flaggedAssumptions.length} assumption{flaggedAssumptions.length === 1 ? "" : "s"} flagged for architect review
            </span>
          </h3>

          {flaggedAssumptions.map((a, idx) => {
            const isOpen = expandedId === a.assumption_id;
            const hasOverride = !!overrides[a.assumption_id]?.trim();

            return (
              <div
                key={a.assumption_id}
                className="rounded-xl border overflow-hidden"
              >
                {/* Header row */}
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : a.assumption_id)}
                  className="w-full flex items-center justify-between px-5 py-3 text-left hover:bg-muted/30 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                      {idx + 1}/{flaggedAssumptions.length}
                    </span>
                    <span className={`w-2 h-2 rounded-full shrink-0 ${confidenceDot[a.confidence] ?? "bg-muted"}`} />
                    <span className="font-medium text-sm truncate">{a.name}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${confidenceBadge[a.confidence] ?? ""}`}>
                      {a.confidence}
                    </span>
                    <span className="text-[10px] text-muted-foreground shrink-0 capitalize hidden sm:inline">
                      {a.category.replace(/_/g, " ")}
                    </span>
                    {hasOverride && (
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium shrink-0">
                        ✓ overridden
                      </span>
                    )}
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-muted-foreground shrink-0 ml-2 transition-transform ${
                      isOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {isOpen && (
                  <div className="border-t px-5 py-4 space-y-4">
                    {/* Current value row */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="rounded-lg border bg-muted/20 px-4 py-3 space-y-1">
                        <div className="text-[10px] text-muted-foreground uppercase tracking-wide">
                          Current value (benchmark default)
                        </div>
                        <div className="font-semibold text-sm">{a.value}</div>
                      </div>
                      <div className="rounded-lg border bg-muted/20 px-4 py-3 space-y-1">
                        <div className="text-[10px] text-muted-foreground uppercase tracking-wide">
                          Provenance
                        </div>
                        <div className="font-mono text-sm">{a.provenance.replace(/_/g, " ")}</div>
                      </div>
                    </div>

                    {/* Rationale */}
                    <div className="rounded-lg border bg-amber-50/40 dark:bg-amber-950/10 border-amber-200/60 dark:border-amber-800/30 px-4 py-2.5 text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">Rationale: </span>
                      {a.rationale}
                    </div>

                    {a.source && (
                      <p className="text-[10px] text-muted-foreground">
                        Source: <span className="font-medium">{a.source}</span>
                      </p>
                    )}

                    {/* Override input */}
                    <div className="space-y-2">
                      <label className="text-xs font-medium">
                        Override value
                        <span className="ml-1 text-muted-foreground font-normal">
                          (leave blank to keep current)
                        </span>
                      </label>
                      <Textarea
                        rows={2}
                        placeholder={`e.g. "${a.value}" → enter your known value`}
                        value={overrides[a.assumption_id] ?? ""}
                        onChange={(e) =>
                          setOverrides((prev) => ({
                            ...prev,
                            [a.assumption_id]: e.target.value,
                          }))
                        }
                        className="resize-none text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
          No assumptions flagged for review — pipeline confidence is sufficient.
        </div>
      )}

      {/* Additional assumptions */}
      <div className="rounded-xl border bg-card p-5 space-y-3">
        <div>
          <h3 className="font-semibold text-sm">Additional Assumptions</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Any constraints, known values, or business context not in the original documents.
          </p>
        </div>
        <Textarea
          rows={4}
          placeholder="e.g. Peak season is Nov–Jan with 3× normal traffic. System targets 99.9% uptime. Primary region is APAC..."
          value={additionalAssumptions}
          onChange={(e) => setAdditionalAssumptions(e.target.value)}
          className="resize-y text-sm"
        />
      </div>

      {/* Save override & re-run */}
      {onReRun && (
        <div className="flex items-center justify-between rounded-xl border bg-card px-5 py-4">
          <div>
            <p className="text-sm font-medium">Save Override &amp; Re-run</p>
            <p className="text-xs text-muted-foreground">
              Re-runs the pipeline with all override values and additional assumptions merged into
              the context.
            </p>
          </div>
          <Button
            onClick={handleReRun}
            disabled={
              !Object.values(overrides).some((v) => v.trim()) &&
              !additionalAssumptions.trim()
            }
            className="bg-pink-600 hover:bg-pink-700 text-white shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            Re-run Pipeline
          </Button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Explainability Tab
// ---------------------------------------------------------------------------

function ExplainabilityView({ result }: { result: GreenfieldResult }) {
  const e = result.explainability;

  // When LLM is available the backend replaces justification/confidence/benchmark
  // with clean prose. Show LLM Narrative / LLM Assumptions Review only when they
  // contain real content (not the "not configured" placeholder).
  const isLlmContent = (s?: string) =>
    !!s && !s.startsWith("LLM not configured");

  const sections: Array<{ title: string; body?: string; accent?: boolean }> = [
    { title: "Workload Model Justification",  body: e.justification_narrative,  accent: true },
    ...(isLlmContent(e.llm_narrative)
      ? [{ title: "LLM Narrative",           body: e.llm_narrative }]
      : []),
    ...(isLlmContent(e.llm_assumptions_review)
      ? [{ title: "LLM Assumptions Review",  body: e.llm_assumptions_review }]
      : []),
    { title: "Confidence Explanation",        body: e.confidence_section,       accent: true },
    { title: "Benchmark Defaults Review",     body: e.benchmark_rationale },
  ];

  return (
    <div className="space-y-4">
      {sections
        .filter((s) => !!s.body)
        .map((s) => (
          <ExplainSection key={s.title} title={s.title} body={s.body!} accent={s.accent} />
        ))}
    </div>
  );
}

function ExplainSection({ title, body, accent }: { title: string; body: string; accent?: boolean }) {
  // Clean up any ASCII-formatted fallback text:
  // • Strip pure ruler lines (===..., ---...)
  // • Strip lines that are only spaces / dots
  // • Treat short ALL-CAPS lines as sub-headings
  // • Treat indented key: value lines as KV pairs
  // • Everything else is a paragraph or bullet
  const parts = body
    .split(/\n/)
    .map((l) => l.trimEnd())
    .filter((l) => {
      const t = l.trim();
      if (!t) return false;
      if (/^[=\-]{5,}$/.test(t)) return false;   // ruler lines
      if (/^[.\s]{5,}$/.test(t)) return false;    // dot/space filler
      return true;
    });

  type Part =
    | { kind: "heading"; text: string }
    | { kind: "kv"; key: string; value: string }
    | { kind: "bullet"; text: string }
    | { kind: "para"; text: string };

  const parsed: Part[] = parts.map((l) => {
    const t = l.trim();
    // ALL-CAPS heading (short, no colon after trimmed text)
    if (/^[A-Z][A-Z\s\-\/()0-9]{3,}$/.test(t) && t.length < 70 && !t.endsWith(":")) {
      return { kind: "heading", text: t };
    }
    // Key : Value pair
    const kvm = t.match(/^([A-Za-z][A-Za-z\s\-/()[\]]{1,40}?)\s*:\s+(.+)$/);
    if (kvm) return { kind: "kv", key: kvm[1].trim(), value: kvm[2].trim() };
    // Bullet
    if (/^[-*\u2022]/.test(t)) return { kind: "bullet", text: t.replace(/^[-*\u2022]\s*/, "") };
    return { kind: "para", text: t };
  });

  // Merge consecutive KV pairs for compact display
  type MergedBlock =
    | { type: "heading"; text: string }
    | { type: "kvGroup"; pairs: Array<{ key: string; value: string }> }
    | { type: "bullet"; text: string }
    | { type: "para"; text: string };

  const blocks: MergedBlock[] = [];
  for (const p of parsed) {
    if (p.kind === "kv") {
      const last = blocks[blocks.length - 1];
      if (last?.type === "kvGroup") { last.pairs.push({ key: p.key, value: p.value }); }
      else { blocks.push({ type: "kvGroup", pairs: [{ key: p.key, value: p.value }] }); }
    } else if (p.kind === "heading") {
      blocks.push({ type: "heading", text: p.text });
    } else if (p.kind === "bullet") {
      blocks.push({ type: "bullet", text: p.text });
    } else {
      blocks.push({ type: "para", text: p.text });
    }
  }

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <div className={`px-5 py-3 border-b ${accent ? "bg-pink-500/5" : "bg-muted/20"}`}>
        <h3 className={`font-semibold text-sm ${accent ? "text-pink-700 dark:text-pink-300" : ""}`}>
          {title}
        </h3>
      </div>
      <div className="px-5 py-4 space-y-3">
        {blocks.map((b, i) => {
          if (b.type === "heading") {
            return (
              <h4 key={i} className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest pt-2 border-t first:border-t-0 first:pt-0">
                {b.text.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}
              </h4>
            );
          }
          if (b.type === "kvGroup") {
            return (
              <div key={i} className="divide-y rounded-lg border overflow-hidden">
                {b.pairs.map((p, pi) => (
                  <div key={pi} className="flex items-baseline justify-between gap-6 px-4 py-2 text-xs">
                    <span className="text-muted-foreground shrink-0">{p.key}</span>
                    <span className="font-medium text-right">{p.value}</span>
                  </div>
                ))}
              </div>
            );
          }
          if (b.type === "bullet") {
            return (
              <div key={i} className="flex items-start gap-2 text-sm text-muted-foreground leading-relaxed">
                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-pink-400 shrink-0" />
                {b.text}
              </div>
            );
          }
          return <p key={i} className="text-sm text-muted-foreground leading-relaxed">{b.text}</p>;
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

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
        tone === "warn"
          ? "border-amber-400/40 bg-amber-50/50 dark:bg-amber-950/20"
          : "border-border"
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
    <div className="rounded-xl border bg-card overflow-hidden">
      <div className="px-5 py-3 border-b bg-pink-500/5 flex items-center gap-1.5">
        <Icon className="w-3.5 h-3.5 text-pink-500" />
        <h3 className="font-semibold text-sm">{title}</h3>
      </div>
      <div className="p-5 space-y-2 text-xs">{children}</div>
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
      <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">{label}</div>
      <div className="font-semibold text-sm">{value}</div>
    </div>
  );
}

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}k`;
  return n.toFixed(n < 10 ? 1 : 0);
}