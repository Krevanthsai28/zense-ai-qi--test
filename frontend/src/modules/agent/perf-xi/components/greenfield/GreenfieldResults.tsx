"use client";

import React, { Fragment, useRef, useState } from "react";
import JSZip from "jszip";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Gauge,
  Layers,
  ListChecks,
  RefreshCw,
  Sparkles,
  TrendingUp,
  X,
  ZoomIn,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { ExplainabilityReportView } from "./GreenfieldExplainabilityReport";
import type {
  CpmConfidenceScore,
  GreenfieldFlaggedAssumption,
  GreenfieldGapEntry,
  GreenfieldResult,
  GreenfieldTestScenario,
} from "../../types";

interface GreenfieldResultsProps {
  result: GreenfieldResult;
  onReRun?: (additionalContext: string) => void;
  selectedTestTypes?: string[];
}

type Tab = "summary" | "explainability" | "gaps";

export function GreenfieldResults({ result, onReRun, selectedTestTypes }: GreenfieldResultsProps) {
  const [tab, setTab] = useState<Tab>("summary");
  const hasStructuredModel = !!result.workload_model.step0_domain_classification;

  const TABS: Array<{ id: Tab; label: string; Icon: typeof Activity }> = [
    { id: "summary",        label: "Executive Summary",    Icon: Sparkles },
    { id: "gaps",           label: "Gap Analysis",          Icon: AlertTriangle },
    { id: "explainability", label: "Explainability Report", Icon: FileText },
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

      {tab === "summary"        && <ExecutiveSummary          result={result} selectedTestTypes={selectedTestTypes} />}
      {tab === "explainability"  && <ExplainabilityReportView  result={result} selectedTestTypes={selectedTestTypes} />}
      {tab === "gaps"            && <GapAnalysisView           result={result} onReRun={onReRun} />}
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
    target: "â‰¤ 200 ms p95 response time",
    color: "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400",
    dot: "bg-rose-500",
    ring: "ring-rose-200 dark:ring-rose-800",
  },
  P2: {
    label: "High Priority",
    target: "â‰¤ 500 ms p95 response time",
    color: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
    dot: "bg-amber-500",
    ring: "ring-amber-200 dark:ring-amber-800",
  },
  P3: {
    label: "Standard",
    target: "â‰¤ 1 s p95 response time",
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
    `${j.journey} is a ${impact} user journey representing ${(j.share_pct ?? 0).toFixed(1)}% of total system traffic ` +
    `(${totalJourneys} journeys modelled). During peak load it sustains ${j.cu.toLocaleString()} concurrent users ` +
    `over a ${sessStr} average session, generating ${(j.tps_peak ?? 0).toFixed(3)} TPS at the system boundary.`,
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
                    <span className="text-xs font-mono text-muted-foreground shrink-0">{(row.share_pct ?? 0).toFixed(1)}%</span>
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
                    <div className="font-mono font-semibold text-foreground">{(row.tps_peak ?? 0).toFixed(3)}</div>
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
                      { label: "Traffic Share", value: `${(row.share_pct ?? 0).toFixed(1)}%` },
                      { label: "Concurrent Users", value: row.cu.toLocaleString() },
                      { label: "Avg Session", value: typeof row.sess_min === "number" ? `${row.sess_min.toFixed(1)} min` : `${row.sess_min} min` },
                      { label: "Peak TPS", value: (row.tps_peak ?? 0).toFixed(3) },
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
// Source badge helper (BRD / DERIVED / DEFAULT)
// ---------------------------------------------------------------------------

function SourceBadge({ src }: { src: string }) {
  const s = src?.toUpperCase() ?? "DEFAULT";
  const cls =
    s === "BRD"     ? "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-700"
    : s === "DERIVED" ? "bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950/40 dark:text-blue-400 dark:border-blue-700"
    : "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-700";
  return (
    <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold border ${cls}`}>{s}</span>
  );
}

function SlaBadge({ tier }: { tier: string }) {
  const cls =
    tier === "P1" ? "bg-rose-100 text-rose-700 border-rose-300 dark:bg-rose-900/30 dark:text-rose-400"
    : tier === "P2" ? "bg-amber-100 text-amber-700 border-amber-300 dark:bg-amber-900/30 dark:text-amber-400"
    : "bg-sky-100 text-sky-700 border-sky-300 dark:bg-sky-900/30 dark:text-sky-400";
  return <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${cls}`}>{tier}</span>;
}

function FlagBadge({ flag }: { flag: string }) {
  const isExtreme = flag.includes("EXTREME");
  return (
    <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold mr-1
      ${isExtreme ? "bg-rose-900 text-white dark:bg-rose-700" : "bg-amber-700 text-white dark:bg-amber-600"}`}>
      ⚠ {flag}
    </span>
  );
}

function CpmSectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <div className="px-5 py-3 border-b bg-pink-500/5 border-l-4 border-l-pink-500">
        <h3 className="font-semibold text-sm text-foreground">{title}</h3>
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

function CpmTable({
  headers, rows, totalRow,
}: {
  headers: string[];
  rows: (string | React.ReactNode)[][];
  totalRow?: (string | React.ReactNode)[];
}) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-[#0d1b4b] text-white">
            {headers.map((h, i) => (
              <th key={i} className={`px-3 py-2.5 font-semibold uppercase tracking-wide text-[10px] ${i === 0 ? "text-left" : "text-center"}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className={`border-b last:border-0 ${ri % 2 !== 0 ? "bg-muted/20" : ""}`}>
              {row.map((cell, ci) => (
                <td key={ci} className={`px-3 py-2 ${ci === 0 ? "font-medium text-left" : "text-center font-mono"}`}>{cell ?? "—"}</td>
              ))}
            </tr>
          ))}
          {totalRow && (
            <tr className="bg-[#0d1b4b] text-white font-bold">
              {totalRow.map((cell, ci) => (
                <td key={ci} className={`px-3 py-2.5 ${ci === 0 ? "text-left" : "text-center font-mono"}`}>{cell ?? "—"}</td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// KPI card for the KPI strip
// ---------------------------------------------------------------------------

function KpiCard({ label, value, burst }: { label: string; value: string; burst?: boolean }) {
  return (
    <div className={`rounded-xl p-4 text-center shadow-sm border-t-4 bg-card
      ${burst ? "border-t-rose-500" : "border-t-[#0d1b4b] dark:border-t-indigo-400"}`}>
      <div className={`text-2xl font-extrabold leading-none ${burst ? "text-rose-500" : "text-foreground"}`}>{value}</div>
      <div className="text-[10px] text-muted-foreground mt-1 uppercase tracking-wide">{label}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Parameter Confidence Card
// ---------------------------------------------------------------------------

function ParameterConfidenceCard({ confScore }: { confScore: CpmConfidenceScore }) {
  const pct = Math.round((confScore.score ?? 0) * 100);
  const zone = confScore.operating_zone ?? "LOW";
  const barColor = zone === "HIGH" ? "bg-emerald-500" : zone === "MODERATE" ? "bg-amber-500" : "bg-rose-500";
  const zoneBadge = zone === "HIGH"
    ? "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400"
    : zone === "MODERATE"
    ? "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400"
    : "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/40 dark:text-rose-400";

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <div className="px-5 py-3 border-b bg-pink-500/5 border-l-4 border-l-pink-500 flex items-center gap-2">
        <TrendingUp className="w-4 h-4 text-pink-500" />
        <h3 className="font-semibold text-sm">Model Reliability — CPM Confidence Score (ROC/AUC)</h3>
      </div>
      <div className="p-5 space-y-4">
        {/* Gauge */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground">
            <span>0.30 (LOW)</span><span>0.50</span><span>0.80</span><span>1.00 (HIGH)</span>
          </div>
          <div className="relative h-5 rounded-full bg-muted/40 overflow-hidden">
            <div className={`absolute inset-y-0 left-0 rounded-full ${barColor} flex items-center justify-end pr-2`}
              style={{ width: `${Math.max(pct, 4)}%` }}>
              <span className="text-[10px] font-bold text-white">{(confScore.score ?? 0).toFixed(3)}</span>
            </div>
            {[50, 80].map((t) => (
              <div key={t} className="absolute inset-y-0 w-px bg-background/60" style={{ left: `${t}%` }} />
            ))}
          </div>
        </div>
        {/* Zone badge + ROC row */}
        <div className="flex flex-wrap items-center gap-3">
          <span className={`px-3 py-1 rounded-full text-[11px] font-bold border ${zoneBadge}`}>
            {zone} CONFIDENCE — {(confScore.score ?? 0).toFixed(3)} / 1.00
          </span>
          {confScore.roc_point && (
            <span className="text-xs text-muted-foreground">
              <strong className="text-foreground">ROC Point:</strong> TPR ≈ {confScore.roc_point.tpr} | FPR ≈ {confScore.roc_point.fpr}
            </span>
          )}
        </div>

        {/* Parameter breakdown table */}
        {confScore.parameter_breakdown && confScore.parameter_breakdown.length > 0 && (
          <CpmTable
            headers={["Parameter", "Source", "Source Weight", "Importance", "Contribution"]}
            rows={confScore.parameter_breakdown.map((p) => [
              p.parameter,
              <SourceBadge key={p.parameter} src={p.source} />,
              (p.source_weight ?? 0).toFixed(1),
              (p.importance ?? 0).toFixed(2),
              <strong key="c">{(p.contribution ?? 0).toFixed(4)}</strong>,
            ])}
            totalRow={["TOTAL", "", "", "1.00", <strong key="t">{(confScore.score ?? 0).toFixed(3)}</strong>]}
          />
        )}

        {/* Validation priority */}
        {confScore.validation_priority && confScore.validation_priority.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-700 p-4">
            <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 mb-2">
              Validation Priority (upgrade these to improve confidence):
            </p>
            <ol className="space-y-1">
              {confScore.validation_priority.map((p, i) => (
                <li key={i} className="text-xs text-amber-800 dark:text-amber-300">
                  <span className="font-bold mr-1">{i + 1}.</span>
                  <strong>{p}</strong> — validate with business team and update BRD.
                </li>
              ))}
            </ol>
          </div>
        )}

        {confScore.interpretation && (
          <p className="text-xs text-muted-foreground italic">{confScore.interpretation}</p>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// WorkloadOutputDropdown — collapsible calculation log inside Executive Summary
// ---------------------------------------------------------------------------

function CalcStep({ num, title, children }: { num: number; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-muted/20 overflow-hidden">
      <div className="px-4 py-2.5 bg-pink-500/5 border-b flex items-center gap-2">
        <span className="w-5 h-5 rounded-full bg-pink-500 text-white text-[10px] font-bold flex items-center justify-center shrink-0">{num}</span>
        <span className="font-semibold text-xs text-pink-700 dark:text-pink-300">{title}</span>
      </div>
      <div className="px-4 py-3 space-y-1.5 text-xs">{children}</div>
    </div>
  );
}

function CalcRow({ label, value, formula, note, highlight }: {
  label: string; value: string; formula?: string; note?: string; highlight?: boolean;
}) {
  return (
    <div className="flex items-start gap-1.5 flex-wrap">
      <span className="text-muted-foreground min-w-[155px] shrink-0">{label}</span>
      <span className="text-muted-foreground">=</span>
      {formula && <span className="font-mono text-muted-foreground">{formula} =</span>}
      <span className={`font-mono font-bold ${highlight ? "text-pink-700 dark:text-pink-300" : "text-foreground"}`}>{value}</span>
      {note && <span className="text-muted-foreground italic">{note}</span>}
    </div>
  );
}

function WorkloadOutputDropdown({ result }: { result: GreenfieldResult }) {
  const [open, setOpen] = useState(false);

  const wl    = result.workload_model;
  const step0 = wl.step0_domain_classification;
  const step1 = wl.step1_parameter_block as Record<string, unknown> | undefined;
  const step2 = wl.step2_steady_state;
  const step3 = wl.step3_burst_workload;

  if (!step1 || !step2) return null;

  const isPathB    = !(step0?.routing_path?.includes("A") ?? false);
  const peakConc   = step0?.peak_concentration ?? 0.3;
  const peakPct    = Math.round(peakConc * 100);
  const mauRaw     = step1.mau as { low?: number; mid?: number; high?: number } | number | undefined;
  const mau        = typeof mauRaw === "object" && mauRaw !== null ? (mauRaw.mid ?? 0) : (typeof mauRaw === "number" ? mauRaw : 0);
  const dau        = Math.round(mau / 30);
  const sessionMinRaw = step1.session_min as number | undefined;
  const sessionMin = (sessionMinRaw != null && sessionMinRaw > 0) ? sessionMinRaw : 8;
  const sessionSec = sessionMin * 60;
  const peakUsers  = Math.round(dau * peakConc);
  const arrRate    = peakUsers / 3600;
  const cu         = Math.round(arrRate * sessionSec);
  const beCalls    = (step1.backend_calls as number | undefined) ?? 5;
  // Tool-level TPS via Little's Law: TPS = CU / (RT + ThinkTime) with RT=1s, ThinkTime=6s (3–8 sec standard)
  const LT_DENOM   = 7; // RT(1) + ThinkTime(6)
  const totalTps   = step2.total_system_cu != null && step2.total_system_cu > 0
    ? Math.round(step2.total_system_cu / LT_DENOM * 100) / 100
    : (step2.backend_tps ?? 0);
  const journeys   = (step2.journey_workload ?? []).filter(j => (j.split_pct ?? 0) > 0);
  const burstMult  = step3?.burst_multiplier ?? 3;
  const steadyCU   = Math.round(step3?.steady_cu ?? step2.total_applicant_cu ?? step2.total_system_cu ?? 0);
  const burstCU    = Math.round(step3?.burst_applicant_cu ?? step3?.total_burst_system_cu ?? step3?.active_burst_cu ?? Math.round(steadyCU * burstMult));
  const steadyTPS  = steadyCU > 0 ? Math.round(steadyCU / LT_DENOM * 100) / 100 : totalTps;
  const burstTPS   = burstCU  > 0 ? Math.round(burstCU  / LT_DENOM * 100) / 100 : 0;
  const burstModel = step3?.model ?? "FOMO Concurrency";
  const burstTrig  = step3?.burst_trigger ?? "FESTIVE / CAMPAIGN";
  const burstAmpCU = step3?.burst_amplification_cu ?? burstMult;
  const burstAmpTPS= step3?.burst_amplification_tps ?? (steadyTPS > 0 ? +(burstTPS / steadyTPS).toFixed(2) : burstMult);
  const pathLabel  = isPathB ? "B — Catalogue / Little's Law" : "A — Transactional (3A/3B/3C)";
  const domainLine = (step0?.domain ?? "retail").toUpperCase().padEnd(20);
  const geoLine    = (step0?.geography ?? "generic").padEnd(20);
  const dateLine   = wl.metadata?.model_date ?? new Date().toISOString().slice(0, 10);

  // PATH A — transactional variables
  const appsPerMinDictRaw = !isPathB ? (step1.apps_per_min as Record<string, unknown> | undefined) : undefined;
  const appsPerMinVals    = (appsPerMinDictRaw?.apps_per_min as { low?: number; mid?: number; high?: number } | undefined);
  const appsPerMinMid     = appsPerMinVals?.mid ?? 0;
  const beCallsPathA      = (step1.backend_calls_per_app as number | undefined) ?? 10;
  const totalApplicantCU  = Math.round(step2.total_applicant_cu ?? step2.total_system_cu ?? 0);

  const jTable = journeys.map(j =>
    `  â”‚ ${j.journey.padEnd(32)} â”‚  ${(j.split_pct ?? 0).toFixed(1).padStart(5)}%  â”‚  ${fmt(Math.round(j.concurrent_users)).padStart(10)}  â”‚  ${(j.concurrent_users / LT_DENOM).toFixed(3).padStart(7)}  â”‚`
  ).join("\n");

  const burstSection = [
    `â”â”â”  BURST / FESTIVE WORKLOAD  â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”`,
    `  Model   : ${burstModel}  |  Trigger : ${burstTrig}  |  Factor : ${burstMult}*`,
    `  Steady CU  = ${fmt(steadyCU).padStart(10)}  →  Burst CU  = ${fmt(burstCU).padStart(10)}  (*${burstAmpCU})`,
    `  Steady TPS = ${steadyTPS.toFixed(3).padStart(10)}  →  Burst TPS = ${burstTPS.toFixed(3).padStart(10)}  (*${burstAmpTPS})`,
  ];

  const calcLogHeader = [
    `â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”`,
    `â”‚  WORKLOAD MODEL — CALCULATION LOG                                           â”‚`,
    `â”‚  Domain   : ${domainLine}  Path : ${pathLabel.padEnd(30)}  â”‚`,
    `â”‚  Geography: ${geoLine}  Date : ${dateLine}                    â”‚`,
    `â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜`,
    ``,
  ];

  const calcLog = isPathB ? [
    ...calcLogHeader,
    `â”â”â”  STEP 1 — INCOMING TRAFFIC  â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”`,
    `  Source        : Monthly Active Users (MAU)`,
    `  MAU           = ${fmt(mau).padStart(10)}  (BRD / industry default)`,
    `  DAU           = MAU / 30  =  ${fmt(mau)} / 30  =  ${fmt(dau).padStart(10)}  users/day`,
    ``,
    `â”â”â”  STEP 2 — PEAK HOUR CONVERSION  â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”`,
    `  Peak Hour %   = ${peakPct.toString().padStart(10)}%  (industry default / BRD)`,
    `  Peak Users    = DAU * Peak Hour %  =  ${fmt(dau)} * ${peakConc.toFixed(2)}  =  ${fmt(peakUsers).padStart(10)}  users/peak-hour`,
    ``,
    `â”â”â”  STEP 3 — CONCURRENT USERS  (Little's Law: N = lambda * W)  â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”`,
    `  Arrival Rate  = ${fmt(peakUsers)} / 3600  =  ${arrRate.toFixed(4).padStart(10)}  users/sec`,
    `  Session Dur.  = ${sessionMin.toString().padStart(10)}  min  =  ${sessionSec} sec`,
    `  N (CU)        = ${arrRate.toFixed(4)} * ${sessionSec}  =  ${fmt(cu).padStart(10)}  Concurrent Users`,
    ``,
    `â”â”â”  STEP 4 — JOURNEY DISTRIBUTION  â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”`,
    `  Total CU = ${fmt(step2.total_system_cu)}  |  Funnel Split = DEFAULT % (industry benchmark)`,
    ``,
    `  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”`,
    `  â”‚ Journey                          â”‚ Funnel % â”‚  Conc. Users â”‚   TPS     â”‚`,
    `  â”œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¤`,
    jTable,
    `  â”œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¤`,
    `  â”‚ ${"TOTAL".padEnd(32)} â”‚  100.0%  â”‚  ${fmt(step2.total_system_cu).padStart(10)}  â”‚  ${totalTps.toFixed(3).padStart(7)}  â”‚`,
    `  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜`,
    ``,
    `â”â”â”  STEP 5 — TOOL-LEVEL TPS (Little's Law)  â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”`,
    `  Formula      : TPS = CU / (RT + Think Time)`,
    `  RT            =    1 sec  |  Think Time = 6 sec  (3–8 sec standard range)`,
    `  Total TPS     = ${fmt(step2.total_system_cu ?? 0)} / ${LT_DENOM}  =  ${totalTps.toFixed(3)}  req/s`,
    ``,
    ...burstSection,
  ].join("\n") : [
    ...calcLogHeader,
    `â”â”â”  STEP 1 — APPLICATION THROUGHPUT (Algorithm 3A)  â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”`,
    `  Source          : Applications / Encounters Per Minute (peak)`,
    `  Apps/min (peak) = ${fmt(appsPerMinMid).padStart(10)}  (BRD / industry default)`,
    `  Backend Calls   = ${beCallsPathA.toString().padStart(10)}  calls per application`,
    ``,
    `â”â”â”  STEP 2 — JOURNEY CONCURRENT USERS (Algorithm 3A)  â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”`,
    `  Formula: Journey CU = (Apps/min * Journey Split%) * Session_min / 60`,
    `  Total Applicant CU = ${fmt(totalApplicantCU)}`,
    ``,
    `  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”`,
    `  â”‚ Journey                          â”‚ Funnel % â”‚  Conc. Users â”‚   TPS     â”‚`,
    `  â”œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¤`,
    jTable,
    `  â”œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¤`,
    `  â”‚ ${"TOTAL".padEnd(32)} â”‚  100.0%  â”‚  ${fmt(totalApplicantCU).padStart(10)}  â”‚  ${totalTps.toFixed(3).padStart(7)}  â”‚`,
    `  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜`,
    ``,
    `â”â”â”  STEP 3 — TOOL-LEVEL TPS (Little's Law)  â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”â”`,
    `  Formula      : TPS = CU / (RT + Think Time)`,
    `  RT            =    1 sec  |  Think Time = 6 sec  (3–8 sec standard range)`,
    `  Total TPS     = ${fmt(totalApplicantCU)} / ${LT_DENOM}  =  ${totalTps.toFixed(3)}  req/s`,
    ``,
    ...burstSection,
  ].join("\n");

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      {/* Accordion header */}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2 px-5 py-3.5 bg-pink-500/5 hover:bg-pink-500/10 transition-colors text-left"
      >
        <Layers className="w-4 h-4 text-pink-500 flex-shrink-0" />
        <span className="font-semibold text-sm text-pink-700 dark:text-pink-300">
          Workload Calculation Detail
        </span>
        <span className="ml-2 text-[10px] font-mono text-muted-foreground uppercase tracking-wide hidden sm:inline">
          {pathLabel}
        </span>
        <ChevronDown className={`w-4 h-4 text-muted-foreground ml-auto transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="space-y-5 p-5">

          {/* Input Variables strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {(isPathB ? [
              { label: "DAU",          value: fmt(dau),                sub: `MAU (${fmt(mau)}) / 30` },
              { label: "Peak Hour %",  value: `${peakPct}%`,           sub: `${fmt(peakUsers)} peak-hour users` },
              { label: "Avg Session",  value: `${sessionMin} min`,     sub: `${sessionSec} sec` },
              { label: "Funnel Split", value: `${journeys.length} Journeys`, sub: "DEFAULT %" },
            ] : [
              { label: "Apps/min (peak)", value: fmt(appsPerMinMid),        sub: "BRD / industry default" },
              { label: "Peak Hour %",     value: `${peakPct}%`,             sub: "Industry default / BRD" },
              { label: "Backend Calls",   value: `${beCallsPathA}`,         sub: "calls per application" },
              { label: "Funnel Split",    value: `${journeys.length} Journeys`, sub: "DEFAULT %" },
            ]).map(({ label, value, sub }) => (
              <div key={label} className="rounded-lg border bg-muted/30 px-4 py-3">
                <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">{label}</div>
                <div className="text-base font-bold font-mono">{value}</div>
                <div className="text-[10px] text-muted-foreground">{sub}</div>
              </div>
            ))}
          </div>

          {/* Calculation Steps */}
          <div className="space-y-3">
              <div className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
                Detailed Calculation Log &mdash; {isPathB ? "Path B · Little’s Law" : "Path A · Transactional"}
              </div>

              {isPathB ? (
                <div className="space-y-2">
                  <CalcStep num={1} title="Incoming Traffic">
                    <CalcRow label="Source" value="Monthly Active Users (MAU)" />
                    <CalcRow label="MAU" value={fmt(mau)} note="BRD / industry default" />
                    <CalcRow label="DAU" value={`${fmt(dau)} users/day`} formula={`MAU / 30 = ${fmt(mau)} / 30`} highlight />
                  </CalcStep>

                  <CalcStep num={2} title="Peak Hour Conversion">
                    <CalcRow label="Peak Hour %" value={`${peakPct}%`} note="Industry default / BRD" />
                    <CalcRow label="Peak Users" value={`${fmt(peakUsers)} users/peak-hour`} formula={`DAU x Peak% = ${fmt(dau)} x ${peakConc.toFixed(2)}`} highlight />
                  </CalcStep>

                  <CalcStep num={3} title="Concurrent Users (Little's Law: N = Arrival Rate x Session Duration)">
                    <CalcRow label="Arrival Rate" value={`${arrRate.toFixed(4)} users/sec`} formula={`${fmt(peakUsers)} / 3,600`} />
                    <CalcRow label="Session Duration" value={`${sessionMin} min`} note={`= ${sessionSec} sec`} />
                    <CalcRow label="N (CU)" value={`${fmt(cu)} Concurrent Users`} formula={`${arrRate.toFixed(4)} x ${sessionSec}`} highlight />
                  </CalcStep>

                  <CalcStep num={4} title="Journey Distribution">
                    <div className="text-[10px] text-muted-foreground mb-2">
                      Total CU = <span className="font-semibold text-foreground">{fmt(step2.total_system_cu)}</span>
                      {" | "}
                      Funnel Split = DEFAULT % (industry benchmark)
                    </div>
                    <div className="overflow-x-auto rounded border">
                      <table className="w-full text-[11px] border-collapse">
                        <thead>
                          <tr className="bg-muted/40">
                            <th className="text-left px-3 py-2 font-semibold text-muted-foreground border-b border-r">Journey</th>
                            <th className="text-right px-3 py-2 font-semibold text-muted-foreground border-b border-r w-20">Funnel %</th>
                            <th className="text-right px-3 py-2 font-semibold text-muted-foreground border-b border-r w-28">Conc. Users</th>
                            <th className="text-right px-3 py-2 font-semibold text-muted-foreground border-b w-24">TPS</th>
                          </tr>
                        </thead>
                        <tbody>
                          {journeys.map((j, i) => (
                            <tr key={i} className="border-b last:border-b-0 hover:bg-muted/20">
                              <td className="px-3 py-2 border-r">{j.journey}</td>
                              <td className="px-3 py-2 text-right font-mono border-r">{(j.split_pct ?? 0).toFixed(1)}%</td>
                              <td className="px-3 py-2 text-right font-mono font-semibold border-r">{fmt(Math.round(j.concurrent_users))}</td>
                              <td className="px-3 py-2 text-right font-mono">{(j.concurrent_users / LT_DENOM).toFixed(3)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-pink-500/10 font-bold">
                            <td className="px-3 py-2 border-t border-r">TOTAL</td>
                            <td className="px-3 py-2 text-right font-mono border-t border-r">100.0%</td>
                            <td className="px-3 py-2 text-right font-mono border-t border-r text-pink-700 dark:text-pink-300">{fmt(step2.total_system_cu ?? 0)}</td>
                            <td className="px-3 py-2 text-right font-mono border-t text-pink-700 dark:text-pink-300">{totalTps.toFixed(3)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </CalcStep>

                  <CalcStep num={5} title="Tool-Level TPS (Little's Law)">
                    <CalcRow label="Formula" value="TPS = CU / (RT + Think Time)" />
                    <CalcRow label="RT" value="1 sec" note="| Think Time = 6 sec  (3-8 sec standard range)" />
                    <CalcRow label="Total TPS" value={`${totalTps.toFixed(3)} req/s`} formula={`${fmt(step2.total_system_cu ?? 0)} / ${LT_DENOM}`} highlight />
                  </CalcStep>
                </div>
              ) : (
                <div className="space-y-2">
                  <CalcStep num={1} title="Application Throughput (Algorithm 3A)">
                    <CalcRow label="Source" value="Applications / Encounters Per Minute (peak)" />
                    <CalcRow label="Apps/min (peak)" value={fmt(appsPerMinMid)} note="BRD / industry default" highlight />
                    <CalcRow label="Backend Calls" value={`${beCallsPathA} calls/application`} />
                  </CalcStep>

                  <CalcStep num={2} title="Journey Concurrent Users (Algorithm 3A)">
                    <CalcRow label="Formula" value="Journey CU = (Apps/min x Journey Split%) x Session_min / 60" />
                    <CalcRow label="Total Applicant CU" value={fmt(totalApplicantCU)} highlight />
                    <div className="overflow-x-auto rounded border mt-2">
                      <table className="w-full text-[11px] border-collapse">
                        <thead>
                          <tr className="bg-muted/40">
                            <th className="text-left px-3 py-2 font-semibold text-muted-foreground border-b border-r">Journey</th>
                            <th className="text-right px-3 py-2 font-semibold text-muted-foreground border-b border-r w-20">Funnel %</th>
                            <th className="text-right px-3 py-2 font-semibold text-muted-foreground border-b border-r w-28">Conc. Users</th>
                            <th className="text-right px-3 py-2 font-semibold text-muted-foreground border-b w-24">TPS</th>
                          </tr>
                        </thead>
                        <tbody>
                          {journeys.map((j, i) => (
                            <tr key={i} className="border-b last:border-b-0 hover:bg-muted/20">
                              <td className="px-3 py-2 border-r">{j.journey}</td>
                              <td className="px-3 py-2 text-right font-mono border-r">{(j.split_pct ?? 0).toFixed(1)}%</td>
                              <td className="px-3 py-2 text-right font-mono font-semibold border-r">{fmt(Math.round(j.concurrent_users))}</td>
                              <td className="px-3 py-2 text-right font-mono">{(j.concurrent_users / LT_DENOM).toFixed(3)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-pink-500/10 font-bold">
                            <td className="px-3 py-2 border-t border-r">TOTAL</td>
                            <td className="px-3 py-2 text-right font-mono border-t border-r">100.0%</td>
                            <td className="px-3 py-2 text-right font-mono border-t border-r text-pink-700 dark:text-pink-300">{fmt(totalApplicantCU)}</td>
                            <td className="px-3 py-2 text-right font-mono border-t text-pink-700 dark:text-pink-300">{totalTps.toFixed(3)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </CalcStep>

                  <CalcStep num={3} title="Tool-Level TPS (Little's Law)">
                    <CalcRow label="Formula" value="TPS = CU / (RT + Think Time)" />
                    <CalcRow label="RT" value="1 sec" note="| Think Time = 6 sec  (3-8 sec standard range)" />
                    <CalcRow label="Total TPS" value={`${totalTps.toFixed(3)} req/s`} formula={`${fmt(totalApplicantCU)} / ${LT_DENOM}`} highlight />
                  </CalcStep>
                </div>
              )}

              {/* Burst / Festive Workload */}
              {step3 && (
                <div className="rounded-lg border border-purple-200 bg-purple-50/50 dark:border-purple-800/60 dark:bg-purple-950/20 overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-purple-200 dark:border-purple-800 flex items-center gap-2">
                    <Zap className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                    <span className="font-semibold text-xs text-purple-800 dark:text-purple-300">Burst / Festive Workload</span>
                  </div>
                  <div className="px-4 py-3 space-y-3">
                    <div className="grid grid-cols-3 gap-3">
                      <div className="rounded border bg-background/60 px-3 py-2">
                        <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">Model</div>
                        <div className="text-xs font-semibold">{burstModel}</div>
                      </div>
                      <div className="rounded border bg-background/60 px-3 py-2">
                        <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">Trigger</div>
                        <div className="text-xs font-semibold">{burstTrig}</div>
                      </div>
                      <div className="rounded border bg-background/60 px-3 py-2">
                        <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">Factor</div>
                        <div className="text-xs font-semibold">{burstMult}x</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Concurrent Users</div>
                        <div className="flex items-center gap-2 font-mono">
                          <span>{fmt(steadyCU)}</span>
                          <span className="text-muted-foreground">-&gt;</span>
                          <span className="font-bold text-purple-700 dark:text-purple-300">{fmt(burstCU)}</span>
                          <span className="text-[10px] text-muted-foreground bg-purple-100 dark:bg-purple-900/40 px-1.5 py-0.5 rounded">x{burstAmpCU}</span>
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">TPS</div>
                        <div className="flex items-center gap-2 font-mono">
                          <span>{steadyTPS.toFixed(3)}</span>
                          <span className="text-muted-foreground">-&gt;</span>
                          <span className="font-bold text-purple-700 dark:text-purple-300">{burstTPS.toFixed(3)}</span>
                          <span className="text-[10px] text-muted-foreground bg-purple-100 dark:bg-purple-900/40 px-1.5 py-0.5 rounded">x{burstAmpTPS}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
          </div>

        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Performance Test Targets — Interactive Accordion Panel
// ---------------------------------------------------------------------------

interface PerfTestConfig {
  test_type:      string;
  vu:             number;
  tps:            number;
  rt:             number;   // Avg Response Time (sec), default 1
  thinkTime:      number;   // Think Time (sec), default 6
  rampUp:         number;
  steady:         number;
  rampDown:       number;
  acceptanceGate: string;
}

function getTestTypeStyle(testType: string) {
  const t = testType.toLowerCase();
  if (t.includes("baseline")) return { bg: "bg-emerald-50 dark:bg-emerald-950/20", badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400", accentBorder: "border-l-emerald-500", stroke: "#10b981" };
  if (t.includes("soak"))     return { bg: "bg-blue-50 dark:bg-blue-950/20",     badge: "bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-400",         accentBorder: "border-l-blue-500",    stroke: "#3b82f6" };
  if (t.includes("stress"))   return { bg: "bg-amber-50 dark:bg-amber-950/20",   badge: "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-400",     accentBorder: "border-l-amber-500",   stroke: "#f59e0b" };
  if (t.includes("spike"))    return { bg: "bg-purple-50 dark:bg-purple-950/20", badge: "bg-purple-100 text-purple-800 dark:bg-purple-950/40 dark:text-purple-400", accentBorder: "border-l-purple-500",  stroke: "#a855f7" };
  return                               { bg: "bg-rose-50 dark:bg-rose-950/20",    badge: "bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-400",         accentBorder: "border-l-rose-500",    stroke: "#f43f5e" };
}

function deriveRampSplit(testType: string, durationMin: number) {
  const t = testType.toLowerCase();
  if (t.includes("spike"))  { const r = Math.max(2, Math.round(durationMin * 0.1)); const d = Math.max(2, Math.round(durationMin * 0.1)); return { rampUp: r, steady: Math.max(durationMin - r - d, 5), rampDown: d }; }
  if (t.includes("soak"))   return { rampUp: 10, steady: Math.max(durationMin - 15, 30), rampDown: 5 };
  if (t.includes("stress")) { const r = Math.round(durationMin * 0.25); const d = Math.round(durationMin * 0.15); return { rampUp: r, steady: Math.max(durationMin - r - d, 10), rampDown: d }; }
  if (t.includes("peak") || t.includes("burst")) return { rampUp: 5, steady: Math.max(durationMin - 10, 10), rampDown: 5 };
  return { rampUp: 10, steady: Math.max(durationMin - 15, 15), rampDown: 5 };
}

// Little's Law: N = lambda * W  →  TPS = CU / (RT + ThinkTime) and CU = TPS * (RT + ThinkTime)
function calcTPS(vu: number, rt: number, thinkTime: number): number {
  const d = rt + thinkTime;
  if (d <= 0 || vu < 0) return 0;
  return Math.round((vu / d) * 100) / 100;
}
function calcVU(tps: number, rt: number, thinkTime: number): number {
  const d = rt + thinkTime;
  if (d <= 0 || tps < 0) return 0;
  return Math.round(tps * d);
}

function RampGraph({ rampUp, steady, rampDown, vu, testType }: {
  rampUp: number; steady: number; rampDown: number; vu: number; testType: string;
}) {
  const total = rampUp + steady + rampDown;
  if (total === 0) return null;
  const W = 280; const H = 90;
  const pl = 44; const pr = 10; const pt = 12; const pb = 22;
  const gw = W - pl - pr; const gh = H - pt - pb;
  const yBase = pt + gh; const yPeak = pt;
  const xOf = (v: number) => pl + (v / total) * gw;
  const x0 = xOf(0); const x1 = xOf(rampUp); const x2 = xOf(rampUp + steady); const x3 = xOf(total);
  const { stroke } = getTestTypeStyle(testType);
  const gradId = `rg-${testType.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ maxHeight: 90 }}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%"   stopColor={stroke} stopOpacity="0.30" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.03" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75, 1].map(f => (
        <line key={f} x1={pl} y1={pt + gh * (1 - f)} x2={x3} y2={pt + gh * (1 - f)} stroke="currentColor" strokeOpacity="0.07" strokeDasharray="3 4" />
      ))}
      <path d={`M${x0},${yBase} L${x1},${yPeak} L${x2},${yPeak} L${x3},${yBase} Z`} fill={`url(#${gradId})`} />
      <path d={`M${x0},${yBase} L${x1},${yPeak} L${x2},${yPeak} L${x3},${yBase}`}   fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <text x={pl - 4} y={yPeak + 4} textAnchor="end" fontSize="8" fill="currentColor" opacity="0.5">{fmt(vu)}</text>
      <text x={pl - 4} y={yBase}     textAnchor="end" fontSize="8" fill="currentColor" opacity="0.5">0</text>
      {[{ x: x0, l: "0" }, { x: x1, l: `${rampUp}m` }, { x: x2, l: `${rampUp + steady}m` }, { x: x3, l: `${total}m` }].map(({ x, l }) => (
        <g key={l}>
          <line x1={x} y1={yBase} x2={x} y2={yBase + 3} stroke="currentColor" strokeOpacity="0.3" />
          <text x={x} y={H - 2} textAnchor="middle" fontSize="8" fill="currentColor" opacity="0.5">{l}</text>
        </g>
      ))}
      {rampUp > 0   && <text x={(x0 + x1) / 2} y={yPeak + 14} textAnchor="middle" fontSize="7" fill={stroke} opacity="0.9">↑ Ramp</text>}
      {steady > 0   && <text x={(x1 + x2) / 2} y={yPeak + 14} textAnchor="middle" fontSize="7" fill={stroke} opacity="0.9">Plateau</text>}
      {rampDown > 0 && <text x={(x2 + x3) / 2} y={yPeak + 14} textAnchor="middle" fontSize="7" fill={stroke} opacity="0.9">↓ Ramp</text>}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// RampGraphLarge — full-size interactive graph for the zoom modal
// ---------------------------------------------------------------------------

function RampGraphLarge({ rampUp, steady, rampDown, vu, testType }: {
  rampUp: number; steady: number; rampDown: number; vu: number; testType: string;
}) {
  const [tooltip, setTooltip] = useState<{ pctX: number; pctY: number; time: number; users: number } | null>(null);

  const total = rampUp + steady + rampDown;
  if (total === 0) return null;

  const W = 580; const H = 300;
  const pl = 60; const pr = 24; const pt = 24; const pb = 48;
  const gw = W - pl - pr; const gh = H - pt - pb;
  const yBase = pt + gh; const yPeak = pt;
  const xOf = (t: number) => pl + (t / total) * gw;
  const yOf = (u: number) => u <= 0 ? yBase : pt + gh * (1 - u / Math.max(vu, 1));
  const x0 = xOf(0); const x1 = xOf(rampUp); const x2 = xOf(rampUp + steady); const x3 = xOf(total);
  const { stroke } = getTestTypeStyle(testType);
  const gradId = `rg-large-${testType.replace(/\W+/g, "-").toLowerCase()}`;

  const getUsersAtTime = (t: number): number => {
    if (rampUp > 0 && t <= rampUp) return (t / rampUp) * vu;
    if (t <= rampUp + steady) return vu;
    if (rampDown > 0) return vu * Math.max(0, 1 - (t - rampUp - steady) / rampDown);
    return 0;
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * W;
    const svgY = ((e.clientY - rect.top) / rect.height) * H;
    if (svgX >= pl && svgX <= pl + gw) {
      const t = ((svgX - pl) / gw) * total;
      const u = getUsersAtTime(Math.max(0, Math.min(total, t)));
      setTooltip({
        pctX: (svgX / W) * 100,
        pctY: (svgY / H) * 100,
        time: Math.round(t * 10) / 10,
        users: Math.round(u),
      });
    } else {
      setTooltip(null);
    }
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map(f => ({ y: pt + gh * (1 - f), label: Math.round(f * vu) }));
  const xTicks = [
    { t: 0,                    label: "0" },
    { t: rampUp,               label: `${rampUp}m` },
    { t: rampUp + steady,      label: `${rampUp + steady}m` },
    { t: total,                label: `${total}m` },
  ];

  // Phase regions (background shade)
  const phaseRegions = [
    { x: x0, w: x1 - x0,       color: stroke, label: "↑ Ramp-up",    xMid: (x0 + x1) / 2 },
    { x: x1, w: x2 - x1,       color: stroke, label: "Steady State",  xMid: (x1 + x2) / 2 },
    { x: x2, w: x3 - x2,       color: stroke, label: "↓ Ramp-down",   xMid: (x2 + x3) / 2 },
  ].filter(p => p.w > 0);

  // Live tooltip guides (SVG elements)
  const tooltipSvgX = tooltip ? pl + (tooltip.pctX / 100 * W - pl) : null;

  return (
    <div className="relative w-full select-none">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full cursor-crosshair"
        style={{ maxHeight: 300 }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setTooltip(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   stopColor={stroke} stopOpacity="0.25" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0.03" />
          </linearGradient>
        </defs>

        {/* Phase background tints */}
        {phaseRegions.map((p, i) => (
          <rect key={i} x={p.x} y={pt} width={p.w} height={gh} fill={p.color} fillOpacity={i === 1 ? 0.06 : 0.03} />
        ))}

        {/* Horizontal grid */}
        {yTicks.map(({ y, label }) => (
          <g key={label}>
            <line x1={pl} y1={y} x2={pl + gw} y2={y} stroke="currentColor" strokeOpacity="0.1" strokeDasharray="4 6" />
            <text x={pl - 8} y={y + 4} textAnchor="end" fontSize="10" fill="currentColor" fillOpacity="0.6">{label}</text>
          </g>
        ))}

        {/* Vertical grid at phase boundaries */}
        {[x1, x2].map((x, i) => (
          <line key={i} x1={x} y1={pt} x2={x} y2={yBase} stroke="currentColor" strokeOpacity="0.12" strokeDasharray="3 5" />
        ))}

        {/* Area fill */}
        <path d={`M${x0},${yBase} L${x1},${yPeak} L${x2},${yPeak} L${x3},${yBase} Z`} fill={`url(#${gradId})`} />
        {/* Profile line */}
        <path d={`M${x0},${yBase} L${x1},${yPeak} L${x2},${yPeak} L${x3},${yBase}`} fill="none" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

        {/* X-axis ticks + labels */}
        {xTicks.map(({ t, label }) => (
          <g key={t}>
            <line x1={xOf(t)} y1={yBase} x2={xOf(t)} y2={yBase + 5} stroke="currentColor" strokeOpacity="0.35" />
            <text x={xOf(t)} y={H - 6} textAnchor="middle" fontSize="10" fill="currentColor" fillOpacity="0.6">{label}</text>
          </g>
        ))}

        {/* Axis titles */}
        <text x={pl + gw / 2} y={H - 1} textAnchor="middle" fontSize="11" fill="currentColor" fillOpacity="0.5">Time (minutes)</text>
        <text x={12} y={pt + gh / 2} textAnchor="middle" fontSize="11" fill="currentColor" fillOpacity="0.5"
          transform={`rotate(-90, 12, ${pt + gh / 2})`}>Concurrent Users</text>

        {/* Phase labels */}
        {phaseRegions.map((p, i) => (
          <text key={i} x={p.xMid} y={yPeak - 6} textAnchor="middle" fontSize="11" fill={p.color} fillOpacity="0.85" fontWeight="500">{p.label}</text>
        ))}

        {/* Tooltip crosshair guide */}
        {tooltip && tooltipSvgX !== null && (
          <>
            <line x1={tooltipSvgX} y1={pt} x2={tooltipSvgX} y2={yBase} stroke={stroke} strokeOpacity="0.55" strokeDasharray="3 4" strokeWidth="1.5" />
            <circle cx={tooltipSvgX} cy={yOf(tooltip.users)} r="4.5" fill={stroke} stroke="white" strokeWidth="1.5" />
          </>
        )}
      </svg>

      {/* HTML tooltip */}
      {tooltip && (
        <div
          className="absolute pointer-events-none z-10 bg-gray-900 text-white text-xs rounded-lg px-2.5 py-1.5 shadow-xl border border-white/10"
          style={{
            left: `${Math.min(tooltip.pctX, 80)}%`,
            top:  `${Math.max(tooltip.pctY - 14, 4)}%`,
            transform: "translate(8px, -50%)",
          }}
        >
          <div className="text-[10px] text-gray-400 mb-0.5">T = {tooltip.time} min</div>
          <div className="font-semibold">{tooltip.users.toLocaleString()} users</div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// LoadShapeModal — zoomed overlay
// ---------------------------------------------------------------------------

function LoadShapeModal({ cfg, onClose }: {
  cfg: Pick<PerfTestConfig, "rampUp" | "steady" | "rampDown" | "vu" | "test_type">;
  onClose: () => void;
}) {
  const total = cfg.rampUp + cfg.steady + cfg.rampDown;
  const st = getTestTypeStyle(cfg.test_type);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative bg-background rounded-2xl shadow-2xl border w-full max-w-3xl mx-4 p-6 animate-in fade-in zoom-in-95 duration-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${st.badge}`}>{cfg.test_type}</span>
            <span className="text-sm font-semibold text-foreground">Load Shape</span>
            <span className="text-xs text-muted-foreground">— {total} min total</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 hover:bg-muted/60 transition-colors text-muted-foreground hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Large graph */}
        <div className="rounded-xl border bg-muted/20 p-4">
          <RampGraphLarge
            rampUp={cfg.rampUp}
            steady={cfg.steady}
            rampDown={cfg.rampDown}
            vu={cfg.vu}
            testType={cfg.test_type}
          />
        </div>

        {/* Phase summary */}
        <div className="grid grid-cols-3 gap-3 mt-4 text-center">
          {[
            { label: "↑ Ramp-up",   value: cfg.rampUp,   color: "text-emerald-600 dark:text-emerald-400" },
            { label: "Steady State", value: cfg.steady,   color: `${st.badge.split(" ")[1]} dark:opacity-80` },
            { label: "↓ Ramp-down", value: cfg.rampDown, color: "text-orange-500 dark:text-orange-400" },
          ].map(({ label, value, color }) => (
            <div key={label} className="rounded-lg border bg-background px-3 py-2">
              <div className="text-[10px] text-muted-foreground mb-0.5">{label}</div>
              <div className={`font-mono font-bold text-sm ${color}`}>{value} min</div>
            </div>
          ))}
        </div>
        <p className="text-[10px] text-muted-foreground mt-3 text-center">Hover over the graph to see exact values at any point in time. Click outside to close.</p>
      </div>
    </div>
  );
}

function FieldInput({ label, value, onChange, step = 1, unit, highlighted }: {
  label: string; value: number; onChange: (v: number) => void; step?: number; unit?: string; highlighted?: boolean;
}) {
  return (
    <div className={`rounded-lg border px-3 py-2 transition-all duration-500 ${highlighted ? "bg-pink-50 dark:bg-pink-950/20 border-pink-400 shadow-sm shadow-pink-200 dark:shadow-pink-900/30" : "bg-background"}`}>
      <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">{label}</div>
      <div className="flex items-center gap-1">
        <input
          type="number"
          value={value}
          step={step}
          min={0}
          onChange={e => onChange(parseFloat(e.target.value) || 0)}
          className="w-full bg-transparent font-mono font-semibold text-sm outline-none border-b border-transparent focus:border-pink-400 transition-colors"
        />
        {unit && <span className="text-[10px] text-muted-foreground flex-shrink-0">{unit}</span>}
      </div>
    </div>
  );
}

function TestConfigPanel({ cfg, onChangeDraft, onApply, onReset }: {
  cfg: PerfTestConfig;
  onChangeDraft: (field: keyof PerfTestConfig, value: number) => void;
  onApply: () => void;
  onReset: () => void;
}) {
  const totalDuration   = cfg.rampUp + cfg.steady + cfg.rampDown;
  const st              = getTestTypeStyle(cfg.test_type);
  const [lastEdited,     setLastEdited]     = useState<"vu" | "tps">("vu");
  const [highlightField, setHighlightField] = useState<string | null>(null);
  const [modalOpen,      setModalOpen]      = useState(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = (field: string) => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
    setHighlightField(field);
    flashTimer.current = setTimeout(() => setHighlightField(null), 900);
  };

  // --- Little's Law handlers ---
  const handleVUChange = (newVU: number) => {
    if (newVU < 0) return;
    setLastEdited("vu");
    onChangeDraft("vu", newVU);
    const newTPS = calcTPS(newVU, cfg.rt, cfg.thinkTime);
    onChangeDraft("tps", newTPS);
    flash("tps");
  };

  const handleTPSChange = (newTPS: number) => {
    if (newTPS < 0) return;
    setLastEdited("tps");
    onChangeDraft("tps", newTPS);
    const newVU = calcVU(newTPS, cfg.rt, cfg.thinkTime);
    onChangeDraft("vu", newVU);
    flash("vu");
  };

  const handleRTChange = (newRT: number) => {
    if (newRT <= 0) return;
    onChangeDraft("rt", newRT);
    const denom = newRT + cfg.thinkTime;
    if (denom > 0) {
      if (lastEdited === "vu") { onChangeDraft("tps", calcTPS(cfg.vu,  newRT, cfg.thinkTime)); flash("tps"); }
      else                     { onChangeDraft("vu",  calcVU(cfg.tps,  newRT, cfg.thinkTime)); flash("vu");  }
    }
  };

  const handleThinkTimeChange = (newTT: number) => {
    if (newTT < 0) return;
    onChangeDraft("thinkTime", newTT);
    const denom = cfg.rt + newTT;
    if (denom > 0) {
      if (lastEdited === "vu") { onChangeDraft("tps", calcTPS(cfg.vu,  cfg.rt, newTT)); flash("tps"); }
      else                     { onChangeDraft("vu",  calcVU(cfg.tps,  cfg.rt, newTT)); flash("vu");  }
    }
  };

  // --- Formula display ---
  const denom = cfg.rt + cfg.thinkTime;
  const formulaLines = lastEdited === "vu"
    ? [
        `TPS  = Users / (RT + Think Time)`,
        `     = ${cfg.vu} / (${cfg.rt} + ${cfg.thinkTime})`,
        `     = ${denom > 0 ? (cfg.vu / denom).toFixed(2) : "—"} req/s`,
      ]
    : [
        `Users = TPS * (RT + Think Time)`,
        `      = ${cfg.tps} * (${cfg.rt} + ${cfg.thinkTime})`,
        `      = ${Math.round(cfg.tps * denom)} concurrent users`,
      ];

  // --- Warning ---
  let warning: string | null = null;
  if (denom > 0 && cfg.vu > 0 && cfg.tps > 0) {
    const expectedTPS = cfg.vu / denom;
    if (cfg.tps > expectedTPS * 3)
      warning = `⚠ TPS (${cfg.tps.toFixed(2)}) is unrealistically high for ${cfg.vu} users — expected ≈${expectedTPS.toFixed(2)} req/s.`;
    else if (cfg.vu > cfg.tps * denom * 3)
      warning = `⚠ Concurrent users (${cfg.vu}) is unusually high for TPS of ${cfg.tps.toFixed(2)} — expected ≈${Math.round(cfg.tps * denom)} users.`;
  }
  if (cfg.rt <= 0)      warning = "⚠ Avg Response Time must be > 0 sec for Little's Law to apply.";
  if (denom <= 0)       warning = "⚠ RT + Think Time must be > 0 to compute TPS.";

  return (
    <>
      {modalOpen && (
        <LoadShapeModal
          cfg={cfg}
          onClose={() => setModalOpen(false)}
        />
      )}
      <div className={`border-t px-5 py-5 ${st.bg}`}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Left — editable fields */}
          <div className="space-y-4">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Configuration — {cfg.test_type}
            </div>

            {/* VU / TPS — bi-directional */}
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                Workload (Little&apos;s Law — bidirectional)
              </div>
              <div className="grid grid-cols-2 gap-3">
                <FieldInput label="Concurrent Users" value={cfg.vu}  step={1}    unit="users" highlighted={highlightField === "vu"}  onChange={handleVUChange} />
                <FieldInput label="Target TPS"        value={cfg.tps} step={0.01} unit="req/s" highlighted={highlightField === "tps"} onChange={handleTPSChange} />
              </div>
            </div>

            {/* RT / Think Time */}
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                Timing Parameters
              </div>
              <div className="grid grid-cols-2 gap-3">
                <FieldInput label="Avg Response Time" value={cfg.rt}        step={0.1} unit="sec" onChange={handleRTChange} />
                <FieldInput label="Think Time"         value={cfg.thinkTime} step={0.5} unit="sec" onChange={handleThinkTimeChange} />
              </div>
              <p className="text-[10px] text-muted-foreground mt-1">Think Time range: 5 – 8 sec recommended.</p>
            </div>

            {/* Formula display */}
            <div className="rounded-lg border bg-muted/30 px-3 py-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">Formula Used</div>
              <pre className="text-[10px] font-mono text-foreground/80 leading-relaxed whitespace-pre">{formulaLines.join("\n")}</pre>
            </div>

            {/* Warning */}
            {warning && (
              <div className="flex items-start gap-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-700 px-3 py-2">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
                <p className="text-[10px] text-amber-800 dark:text-amber-300">{warning}</p>
              </div>
            )}

            {/* Ramp times */}
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">Ramp Schedule</div>
              <div className="grid grid-cols-2 gap-3">
                <FieldInput label="Ramp-up"      value={cfg.rampUp}   step={1} unit="min" onChange={v => onChangeDraft("rampUp", v)} />
                <FieldInput label="Steady State" value={cfg.steady}   step={1} unit="min" onChange={v => onChangeDraft("steady", v)} />
                <FieldInput label="Ramp-down"    value={cfg.rampDown} step={1} unit="min" onChange={v => onChangeDraft("rampDown", v)} />
                <div className="rounded-lg border bg-background px-3 py-2 flex flex-col justify-center">
                  <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5">Total Duration</div>
                  <div className="font-bold font-mono text-sm">{totalDuration} min</div>
                </div>
              </div>
            </div>

            <div className="flex gap-2">
              <button type="button" onClick={onApply}
                className="px-4 py-1.5 rounded-md bg-pink-600 hover:bg-pink-700 text-white text-xs font-semibold transition-colors">
                Apply Changes
              </button>
              <button type="button" onClick={onReset}
                className="px-4 py-1.5 rounded-md border border-muted-foreground/30 text-muted-foreground hover:bg-muted/50 text-xs font-medium transition-colors">
                Reset to Default
              </button>
            </div>
            <p className="text-[10px] text-muted-foreground border-t pt-3">
              <span className="font-semibold text-foreground">Pass Gate:</span> {cfg.acceptanceGate}
            </p>
          </div>

          {/* Right — load shape graph with zoom */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Load Shape</div>
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground border rounded px-2 py-0.5 hover:bg-muted/50 transition-colors"
                title="Expand graph"
              >
                <ZoomIn className="w-3 h-3" />
                Expand
              </button>
            </div>
            <div
              className="rounded-lg border bg-background p-3 cursor-zoom-in hover:border-pink-400/50 transition-colors"
              onClick={() => setModalOpen(true)}
              title="Click to expand"
            >
              <RampGraph rampUp={cfg.rampUp} steady={cfg.steady} rampDown={cfg.rampDown} vu={cfg.vu} testType={cfg.test_type} />
            </div>
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div><div className="text-[10px] text-muted-foreground">Ramp-up</div><div className="font-mono font-semibold">{cfg.rampUp} min</div></div>
              <div><div className="text-[10px] text-muted-foreground">Plateau</div><div className="font-mono font-semibold">{cfg.steady} min</div></div>
              <div><div className="text-[10px] text-muted-foreground">Ramp-down</div><div className="font-mono font-semibold">{cfg.rampDown} min</div></div>
            </div>
            <p className="text-[10px] text-muted-foreground text-center">Click graph to zoom &amp; inspect</p>
          </div>
        </div>
      </div>
    </>
  );
}

function matchScenarioToTarget(
  scenarios: GreenfieldTestScenario[],
  testType: string,
): GreenfieldTestScenario | undefined {
  const tl = testType.toLowerCase();
  const keywords = ["baseline", "soak", "endurance", "stress", "spike", "peak", "load", "burst"];
  const direct = scenarios.find((s) => s.type.toLowerCase() === tl);
  if (direct) return direct;
  for (const kw of keywords) {
    if (tl.includes(kw)) {
      const found = scenarios.find(
        (s) => s.type.toLowerCase().includes(kw) || s.name.toLowerCase().includes(kw),
      );
      if (found) return found;
    }
  }
  return undefined;
}

function PerformanceTestTargetsPanel({
  targets,
  scenarios = [],
  ssCU = 0,
}: {
  targets: NonNullable<GreenfieldResult["workload_model"]["performance_test_targets"]>;
  scenarios?: GreenfieldTestScenario[];
  /** Steady-state concurrent users from the workload model — used to correctly scale load-test VUs. */
  ssCU?: number;
}) {
  const normalizeTarget = (t: typeof targets[number]) => {
    const isBaseline = t.test_type.toLowerCase().includes("baseline");
    return {
      displayType: isBaseline ? "Baseline Load" : t.test_type,
      durMin: isBaseline ? 60 : t.duration_min,
    };
  };

  // Scale backend CU values to match the correct steady-state CU (backend often
  // derives t.concurrent_users from its session-level TPS which may be too low).
  const backendBaselineCU = (targets.find(t => t.test_type.toLowerCase().includes("baseline")) ?? targets[0])?.concurrent_users ?? 0;
  const scaleFactor = ssCU > 0 && backendBaselineCU > 0 ? ssCU / backendBaselineCU : 1;

  const makeConfigs = (): PerfTestConfig[] =>
    targets.map(t => {
      const { displayType, durMin } = normalizeTarget(t);
      const s = deriveRampSplit(displayType, durMin);
      // Scale CU from backend using the correct SS CU anchor, then derive TPS via
      // Little's Law: TPS = VU / (RT + ThinkTime) with RT=1s, ThinkTime=6s (3–8 sec standard).
      const rt = 1; const thinkTime = 6;
      const vu = Math.round(t.concurrent_users * scaleFactor);
      const tps = calcTPS(vu, rt, thinkTime);
      return { test_type: displayType, vu, tps, rt, thinkTime, ...s, acceptanceGate: t.acceptance_gate };
    });

  const [committed, setCommitted] = useState<PerfTestConfig[]>(makeConfigs);
  const [drafts,    setDrafts]    = useState<PerfTestConfig[]>(makeConfigs);
  const [expanded,  setExpanded]  = useState<number | null>(null);

  const toggle = (i: number) => {
    setExpanded(prev => {
      if (prev === i) return null;
      setDrafts(d => { const n = [...d]; n[i] = { ...committed[i] }; return n; });
      return i;
    });
  };

  const apply = (i: number) => setCommitted(c => { const n = [...c]; n[i] = { ...drafts[i] }; return n; });

  const reset = (i: number) => {
    const t = targets[i];
    const { displayType, durMin } = normalizeTarget(t);
    const s = deriveRampSplit(displayType, durMin);
    const rt = 1; const thinkTime = 6;
    const vu = Math.round(t.concurrent_users * scaleFactor);
    const tps = calcTPS(vu, rt, thinkTime);
    const def: PerfTestConfig = { test_type: displayType, vu, tps, rt, thinkTime, ...s, acceptanceGate: t.acceptance_gate };
    setDrafts(d => { const n = [...d]; n[i] = def; return n; });
    setCommitted(c => { const n = [...c]; n[i] = def; return n; });
  };

  const updateDraft = (i: number, field: keyof PerfTestConfig, value: number) => {
    setDrafts(d => { const n = [...d]; n[i] = { ...n[i], [field]: value }; return n; });
  };

  return (
    <CpmSectionCard title="Performance Test Targets">
      <div className="rounded-lg border overflow-hidden">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-[#0d1b4b] text-white">
              <th className="px-4 py-3 text-left   font-semibold uppercase tracking-wide text-[10px] border-r border-white/10">Test Type</th>
              <th className="px-4 py-3 text-center font-semibold uppercase tracking-wide text-[10px] border-r border-white/10">Concurrent Users</th>
              <th className="px-4 py-3 text-center font-semibold uppercase tracking-wide text-[10px] border-r border-white/10">Target TPS</th>
              <th className="px-4 py-3 text-center font-semibold uppercase tracking-wide text-[10px] border-r border-white/10">Duration</th>
              <th className="px-4 py-3 text-left   font-semibold uppercase tracking-wide text-[10px] border-r border-white/10">Pass Gate</th>
              <th className="px-4 py-3 w-8"></th>
            </tr>
          </thead>
          <tbody>
            {committed.map((cfg, i) => {
              const st   = getTestTypeStyle(cfg.test_type);
              const isOpen   = expanded === i;
              const totalDur = cfg.rampUp + cfg.steady + cfg.rampDown;
              return (
                <Fragment key={i}>
                  <tr
                    className={`border-b cursor-pointer select-none transition-colors ${
                      isOpen
                        ? st.bg
                        : `hover:bg-muted/30${i % 2 !== 0 ? " bg-muted/10" : ""}`
                    }`}
                    onClick={() => toggle(i)}
                  >
                    <td className={`px-4 py-3 border-l-2 ${st.accentBorder}`}>
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${st.badge}`}>{cfg.test_type}</span>
                    </td>
                    <td className="px-4 py-3 text-center font-mono font-semibold">{fmt(cfg.vu)}</td>
                    <td className="px-4 py-3 text-center font-mono">{cfg.tps.toFixed(2)}</td>
                    <td className="px-4 py-3 text-center font-mono">{totalDur} min</td>
                    <td className="px-4 py-3 text-muted-foreground text-[10px] max-w-[200px] truncate">{cfg.acceptanceGate}</td>
                    <td className="px-4 py-3 text-center">
                      <ChevronDown className={`w-3.5 h-3.5 text-muted-foreground transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
                    </td>
                  </tr>
                  {isOpen && (() => {
                    const scenario = matchScenarioToTarget(scenarios, committed[i].test_type);
                    const hasScenarioDetail = scenario && (
                      scenario.rationale ||
                      (scenario.entry_criteria?.length ?? 0) > 0 ||
                      (scenario.exit_criteria?.length ?? 0) > 0
                    );
                    return (
                      <tr>
                        <td colSpan={6} className="p-0">
                          <TestConfigPanel
                            cfg={drafts[i]}
                            onChangeDraft={(f, v) => updateDraft(i, f, v)}
                            onApply={() => apply(i)}
                            onReset={() => reset(i)}
                          />
                          {hasScenarioDetail && (
                            <div className="border-t px-5 py-4 space-y-4 text-xs bg-muted/10">
                              {scenario!.rationale && (
                                <div>
                                  <p className="font-semibold mb-1 text-pink-600 dark:text-pink-400">Rationale</p>
                                  <p className="text-muted-foreground leading-relaxed">{scenario!.rationale}</p>
                                </div>
                              )}
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {(scenario!.entry_criteria?.length ?? 0) > 0 && (
                                  <div>
                                    <p className="font-semibold mb-2 text-pink-600 dark:text-pink-400">Entry Criteria</p>
                                    <ul className="space-y-1">
                                      {scenario!.entry_criteria!.map((c, ci) => (
                                        <li key={ci} className="flex items-start gap-2 text-muted-foreground">
                                          <span className="mt-0.5 w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                                          {c}
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                                {(scenario!.exit_criteria?.length ?? 0) > 0 && (
                                  <div>
                                    <p className="font-semibold mb-2 text-pink-600 dark:text-pink-400">Exit Criteria</p>
                                    <ul className="space-y-1">
                                      {scenario!.exit_criteria!.map((c, ci) => (
                                        <li key={ci} className="flex items-start gap-2 text-muted-foreground">
                                          <span className="mt-0.5 w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                                          {c}
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })()}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[10px] text-muted-foreground mt-2">
        Click any row to configure parameters. "Apply Changes" updates the table above.
      </p>
    </CpmSectionCard>
  );
}

// ---------------------------------------------------------------------------
// WorkloadModelReport — HTML-style structured CPM report for Executive Summary
// ---------------------------------------------------------------------------

function WorkloadModelReport({ result, selectedTestTypes }: { result: GreenfieldResult; selectedTestTypes?: string[] }) {
  const [criticalNoticesOpen, setCriticalNoticesOpen] = useState(false);
  const wl = result.workload_model;
  const step0 = wl.step0_domain_classification;
  const step1 = wl.step1_parameter_block as Record<string, unknown> & { confidence_score?: CpmConfidenceScore };
  const step2 = wl.step2_steady_state;
  const step3 = wl.step3_burst_workload;
  const step4 = wl.step4_master_workload_table;
  const rawTargets = wl.performance_test_targets;
  const targets = selectedTestTypes && selectedTestTypes.length > 0
    ? (rawTargets ?? []).filter(t => {
        const tl = t.test_type.toLowerCase();
        return selectedTestTypes.some(st => tl.includes(st.toLowerCase()) || st.toLowerCase().includes(tl));
      })
    : rawTargets;
  const confScore: CpmConfidenceScore | undefined =
    step1?.confidence_score ?? (wl.confidence_score as CpmConfidenceScore | undefined);

  if (!step0) return null;

  const ssCU         = Math.round(step2?.total_system_cu ?? 0);
  const ssApplicantCU = Math.round(step2?.total_applicant_cu ?? ssCU);
  // Tool-level TPS: CU / (RT + ThinkTime) with RT=1s, ThinkTime=6s (3–8 sec standard)
  const ssTPS   = ssApplicantCU > 0 ? Math.round(ssApplicantCU / 7 * 100) / 100 : 0;
  const burstCU          = step3?.active_burst_cu ?? step3?.total_burst_system_cu ?? step3?.burst_applicant_cu ?? 0;
  const burstApplicantCU  = step3?.burst_applicant_cu ?? burstCU;
  const burstTPS = step3?.burst_tps       ?? 0;
  const burstFactor = step3?.burst_amplification_cu ?? (ssApplicantCU > 0 ? +(burstApplicantCU / ssApplicantCU).toFixed(2) : 0);
  const notices  = confScore?.validation_priority ?? [];

  return (
    <div className="space-y-4">

      {/* â”€â”€ Critical Notices â”€â”€ */}
      {(notices.length > 0 || (confScore && confScore.score < 0.70)) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-700 overflow-hidden">
          <button
            type="button"
            onClick={() => setCriticalNoticesOpen((o) => !o)}
            className="w-full px-4 py-3 flex items-center gap-2 hover:bg-amber-100/60 dark:hover:bg-amber-900/30 transition-colors text-left"
          >
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <h3 className="font-semibold text-sm text-amber-800 dark:text-amber-300 flex-1">Critical Notices — Validate Before Procurement</h3>
            <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400 mr-1">
              {notices.length + (confScore && confScore.score < 0.70 ? 1 : 0)} item{notices.length + (confScore && confScore.score < 0.70 ? 1 : 0) !== 1 ? "s" : ""}
            </span>
            <ChevronDown className={`w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 transition-transform ${criticalNoticesOpen ? "rotate-180" : ""}`} />
          </button>
          {criticalNoticesOpen && (
            <div className="p-4 space-y-1.5 border-t border-amber-200 dark:border-amber-800">
              {notices.map((n: string, i: number) => (
                <div key={i} className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
                  <span className="font-bold mt-0.5 shrink-0">⚠</span>
                  <span><strong>{n}</strong> — parameter sourced from defaults/derived estimate. Validate with business team before infrastructure sizing.</span>
                </div>
              ))}
              {confScore && confScore.score < 0.70 && (
                <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
                  <span className="font-bold mt-0.5 shrink-0">⚠</span>
                  <span><strong>Confidence Score = {confScore.operating_zone} ({confScore.score.toFixed(3)}/1.00)</strong> — not recommended for infrastructure procurement without validating flagged parameters.</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* â”€â”€ Objective â”€â”€ */}
      <CpmSectionCard title="Objective">
        <p className="text-sm text-foreground leading-relaxed">
          {generateObjectiveText(result, step0, ssApplicantCU, ssTPS)}
        </p>
      </CpmSectionCard>

      {/* â”€â”€ KPI Strip â”€â”€ */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <KpiCard label="SS Concurrent Users"  value={fmt(ssApplicantCU)}    />
        <KpiCard label="SS Backend TPS"        value={ssTPS.toFixed(2)} />
        <KpiCard label="Peak Hour Conc."
          value={`${Math.round((step0.peak_concentration ?? 0.3) * 100)}%`} />
      </div>

      {/* â”€â”€ Step 0 — Domain & Location Classification â”€â”€ */}
      <CpmSectionCard title="Domain & Location Classification">
        <CpmTable
          headers={["Dimension", "Classification", "Routing / Notes"]}
          rows={[
            ["Portal Application Type", <strong key="pt">{step0.portal_type ? fmtSTitle(step0.portal_type.replace(/_/g, " ")) : "—"}</strong>, `CPM Algorithm ${step0.routing_path?.includes("A") ? "PATH A — Transactional (3A/3B/3C)" : "PATH B — Catalogue / Little's Law"}`],
            ["Domain", <strong key="d">{step0.domain ? fmtSTitle(step0.domain.replace(/_/g, " ")) : "—"}</strong>, "Detected from BRD text"],
            ["Geography / Timezone", <strong key="g">{step0.geography_display ?? step0.geography ?? "—"}</strong>, step0.geography_tz ?? "UTC"],
            ["Peak Concentration", `${Math.round((step0.peak_concentration ?? 0.3) * 100)}%`, "Fraction of daily traffic during peak hour"],
            ["Operational Users",
              (step0.operational_users?.length ?? 0) > 0
                ? step0.operational_users!.map((u) => `${fmtSTitle(u.role)}: ${u.concurrent} CU`).join(", ")
                : "None detected",
              "Background agent/admin tier (Algorithm 3B)"],
          ]}
        />
      </CpmSectionCard>

      { /* Workload Calculation Detail  collapsible dropdown â”€â”€ */ }
      <WorkloadOutputDropdown result={result} />

      {/* Step 2  Steady-State Workload â”€â”€ */}
      {step2 && (step2.journey_workload?.filter(j => (j.split_pct ?? 0) > 0).length ?? 0) > 0 && (
        <CpmSectionCard title={`Steady-State Workload (${step0.routing_path ?? ""})`}>
          <div className="space-y-3">
            {step2.algorithm && (
              <p className="text-xs text-muted-foreground font-mono bg-muted/20 rounded px-3 py-1.5">{step2.algorithm}</p>
            )}
            <CpmTable
              headers={["Journey", "Funnel %", "Concurrent Users", "Target TPS", "SLA"]}
              rows={step2.journey_workload.filter(j => (j.split_pct ?? 0) > 0).map((j) => [
                j.journey,
                `${j.split_pct ?? 0}%`,
                String(Math.round(j.concurrent_users)),
                (Math.round(j.concurrent_users / 7 * 100) / 100).toFixed(2),
                <SlaBadge key={j.journey} tier={j.sla_tier} />,
              ])}
              totalRow={["TOTAL", "100%", String(ssApplicantCU), ssTPS.toFixed(2), "—"]}
            />
          </div>
        </CpmSectionCard>
      )}

      {/* â”€â”€ Performance Test Targets â”€â”€ */}
      {(targets?.length ?? 0) > 0 && (
        <PerformanceTestTargetsPanel targets={targets!} scenarios={result.test_scenarios} ssCU={ssApplicantCU} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Executive Summary Tab
// ---------------------------------------------------------------------------

function ExecutiveSummary({ result, selectedTestTypes }: { result: GreenfieldResult; selectedTestTypes?: string[] }) {
  const [downloading, setDownloading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const conf         = result.explainability.confidence_scores?.overall;
  const confSections = result.explainability.confidence_scores?.sections;
  const summary      = result.gap_analysis.summary;
  const meta         = result.explainability.model_metadata;
  const wl           = result.workload_model;
  const parsedSecs   = parseRSections(result.explainability.executive_summary ?? "");
  // Use structured CPM report when Layer 4 dual-path data is available
  const hasStructuredModel = !!wl.step0_domain_classification;

  // Scripting Priority Matrix — group journey names from step2 by SLA tier
  const scriptingGroups = (() => {
    const journeys = result.workload_model.step2_steady_state?.journey_workload ?? [];
    const g: Record<string, string[]> = {};
    for (const jw of journeys) {
      const tier = (jw.sla_tier ?? "P3").toUpperCase();
      if (!g[tier]) g[tier] = [];
      g[tier].push(jw.journey);
    }
    return g;
  })();
  const scriptingTierConfig = [
    {
      key: "P1", label: "Must Test", tagline: "Revenue Critical",
      cardCls: "rounded-lg border border-rose-200 bg-rose-50/50 dark:border-rose-800/60 dark:bg-rose-950/20 p-4",
      badgeCls: "text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-900/40 dark:text-rose-400 dark:border-rose-800",
      labelCls: "text-xs font-semibold text-rose-700 dark:text-rose-400",
      dotCls: "bg-rose-500",
    },
    {
      key: "P2", label: "Should Test", tagline: "Operational",
      cardCls: "rounded-lg border border-amber-200 bg-amber-50/50 dark:border-amber-800/60 dark:bg-amber-950/20 p-4",
      badgeCls: "text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 border border-amber-200 dark:bg-amber-900/40 dark:text-amber-400 dark:border-amber-800",
      labelCls: "text-xs font-semibold text-amber-700 dark:text-amber-400",
      dotCls: "bg-amber-500",
    },
    {
      key: "P3", label: "Nice to Have", tagline: "Informational",
      cardCls: "rounded-lg border border-slate-200 bg-slate-50/50 dark:border-slate-700/60 dark:bg-slate-900/20 p-4",
      badgeCls: "text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700",
      labelCls: "text-xs font-semibold text-slate-600 dark:text-slate-400",
      dotCls: "bg-slate-400",
    },
  ];
  const activeScriptingTiers = scriptingTierConfig.filter(t => (scriptingGroups[t.key]?.length ?? 0) > 0);

  // Download handlers
  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      const blob = await buildExecutiveSummaryPdfBlob(result, { conf, summary, meta, wl, hasStructuredModel, activeScriptingTiers, scriptingGroups, parsedSecs, selectedTestTypes });
      const url  = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const modelDate = meta?.generated_at ? new Date(meta.generated_at).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
      const appType = result.application_type?.replace(/\s+/g, "-").toLowerCase() || "app";
      link.href     = url;
      link.download = `executive-summary-${appType}-${modelDate}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadDocx = async () => {
    setDownloading(true);
    try {
      const blob = await buildExecutiveSummaryDocxBlob(result, { conf, summary, meta, wl, hasStructuredModel, activeScriptingTiers, scriptingGroups, parsedSecs, selectedTestTypes });
      const url  = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const modelDate = meta?.generated_at ? new Date(meta.generated_at).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
      const appType = result.application_type?.replace(/\s+/g, "-").toLowerCase() || "app";
      link.href     = url;
      link.download = `executive-summary-${appType}-${modelDate}.docx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header with download buttons */}
      <div className="rounded-xl border bg-card p-4 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Sparkles className="w-4 h-4 text-pink-500" />
            <span className="font-semibold text-sm">Executive Summary</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {result.application_type || "Application"} | {meta?.generated_at ? new Date(meta.generated_at).toLocaleDateString() : ""}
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
            onClick={handleDownloadDocx}
            disabled={downloading}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0d1b4b] hover:bg-[#1a2d6b] text-white text-xs font-semibold transition-colors disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            {downloading ? "Generating…" : "Download Report (.docx)"}
          </button>
        </div>
      </div>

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

      {/* â”€â”€ Structured CPM report (new dual-path workload model) â”€â”€ */}
      {hasStructuredModel && <WorkloadModelReport result={result} selectedTestTypes={selectedTestTypes} />}

      {/* â”€â”€ Legacy sections — only shown when new structured data is absent â”€â”€ */}
      {!hasStructuredModel && (wl.tps_bands?.system_tps || wl.concurrency_model || wl.traffic_distribution) && (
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

      {/* Parsed report sections — legacy ASCII rendering */}
      {!hasStructuredModel && parsedSecs.map((s, i) => {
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
                    <div className="flex items-end justify-between">
                      <div>
                        <span className="text-4xl font-extrabold leading-none tracking-tight">{pct}</span>
                        <span className="text-lg font-semibold text-muted-foreground">%</span>
                      </div>
                      <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${badgeStyle}`}>
                        {zoneLabel}
                      </span>
                    </div>
                    <div className="relative h-4 rounded-full bg-muted/50 overflow-hidden">
                      <div
                        className={`absolute inset-y-0 left-0 rounded-full bg-gradient-to-r ${barColor} transition-all duration-700`}
                        style={{ width: `${pct}%` }}
                      />
                      <div className="absolute inset-y-0 w-px bg-background/60" style={{ left: "50%" }} />
                      <div className="absolute inset-y-0 w-px bg-background/60" style={{ left: "76%" }} />
                    </div>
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
        return <RSectionCard key={i} title={s.title} lines={s.lines} />;
      })}

      {/* Scripting Priority Matrix */}
      {activeScriptingTiers.length > 0 && (
        <div className="rounded-xl border bg-card overflow-hidden">
          <div className="px-5 py-3 border-b bg-pink-500/5 flex items-center gap-2">
            <ListChecks className="w-4 h-4 text-pink-500" />
            <h3 className="font-semibold text-sm text-pink-700 dark:text-pink-300">Scripting Priority Matrix</h3>
          </div>
          <div className={`p-4 grid gap-3 ${
            activeScriptingTiers.length === 1 ? "grid-cols-1 max-w-sm" :
            activeScriptingTiers.length === 2 ? "grid-cols-1 md:grid-cols-2" :
            "grid-cols-1 md:grid-cols-3"
          }`}>
            {activeScriptingTiers.map((tier) => (
              <div key={tier.key} className={tier.cardCls}>
                <div className="flex items-center gap-2 mb-3">
                  <span className={tier.badgeCls}>{tier.key}</span>
                  <div className="leading-tight">
                    <div className={tier.labelCls}>{tier.label}</div>
                    <div className="text-[10px] text-muted-foreground">{tier.tagline}</div>
                  </div>
                </div>
                <ul className="space-y-1.5">
                  {scriptingGroups[tier.key].map((item, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-foreground">
                      <span className={`mt-1 w-1.5 h-1.5 rounded-full shrink-0 ${tier.dotCls}`} />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Metadata footer */}
      {meta && (
        <div className="rounded-xl border bg-muted/20 px-5 py-3 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs text-muted-foreground">
          {result.application_type && <span><span className="font-medium text-foreground">Application:</span> {result.application_type}</span>}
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
                        âœ“ overridden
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
          No assumptions flagged for review pipeline confidence is sufficient.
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
          placeholder="e.g. Peak season is Nov“Jan with 3* normal traffic. System targets 99.9% uptime. Primary region is APAC..."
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
  // * Strip pure ruler lines (===..., ---...)
  // * Strip lines that are only spaces / dots
  // * Treat short ALL-CAPS lines as sub-headings
  // * Treat indented key: value lines as KV pairs
  // * Everything else is a paragraph or bullet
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

/**
 * Generate dynamic objective text based on BRD context
 */
function generateObjectiveText(
  result: GreenfieldResult,
  step0: NonNullable<GreenfieldResult["workload_model"]["step0_domain_classification"]>,
  concurrentUsers: number,
  tps: number
): string {
  const appType = result.application_type || "Application";
  const domain = step0.domain ? fmtSTitle(step0.domain.replace(/_/g, " ")) : "Business";
  const peakConcentration = Math.round((step0.peak_concentration ?? 0.3) * 100);
  const portalType = step0.portal_type ? fmtSTitle(step0.portal_type.replace(/_/g, " ")) : "Portal";
  
  // Customize based on domain
  const domainContext = getDomainSpecificContext(step0.domain);
  
  return `This workload model translates ${appType} business requirements into a predictive performance testing workload. ${domainContext} The analysis models end-to-end workflows from the BRD into concurrent user loads, transaction-per-second (TPS) targets, and workload distribution patterns. By simulating real-world peak conditions (${peakConcentration}% peak concentration, ${fmt(concurrentUsers)} concurrent users, ~${tps.toFixed(1)} TPS), this model ensures the system can maintain scalability, stability, and SLA compliance under anticipated production traffic. The workload targets derived here support performance test scenario design, including baseline, soak, and stress testing, enabling early validation of infrastructure sizing and system capacity.`;
}

/**
 * Get domain-specific context for objective
 */
function getDomainSpecificContext(domain?: string): string {
  if (!domain) return "The objective is to understand critical user journeys and translate them into measurable performance targets.";
  
  const domainLower = domain.toLowerCase();
  
  if (domainLower.includes("logistic") || domainLower.includes("supply")) {
    return "The objective is to understand end-to-end logistics workflows covering order processing, delivery tracking, returns management, and warehouse operations.";
  } else if (domainLower.includes("ecommerce") || domainLower.includes("retail")) {
    return "The objective is to understand customer-facing commerce workflows including product browsing, cart operations, checkout, and order fulfillment.";
  } else if (domainLower.includes("banking") || domainLower.includes("finance")) {
    return "The objective is to understand critical financial transaction flows including account operations, payments, transfers, and regulatory compliance workflows.";
  } else if (domainLower.includes("healthcare") || domainLower.includes("medical")) {
    return "The objective is to understand patient care workflows including appointments, medical records, prescriptions, and care coordination.";
  } else if (domainLower.includes("insurance")) {
    return "The objective is to understand insurance policy lifecycles including quotations, underwriting, claims processing, and policy administration.";
  } else if (domainLower.includes("telecom")) {
    return "The objective is to understand subscriber management workflows including activation, billing, service provisioning, and customer support.";
  } else if (domainLower.includes("travel") || domainLower.includes("hospitality")) {
    return "The objective is to understand booking and reservation workflows including search, availability, booking, payment, and itinerary management.";
  } else if (domainLower.includes("hr") || domainLower.includes("human")) {
    return "The objective is to understand employee lifecycle workflows including recruitment, onboarding, leave management, and performance tracking.";
  }
  
  return "The objective is to understand critical business workflows and translate them into measurable performance targets.";
}

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Executive Summary Download Helpers — .docx and .pdf generation
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

interface ExecutiveSummaryBuildParams {
  conf: any;
  summary: { completeness_score: number; overall_completeness: string; green: number; amber: number; red: number };
  meta: any;
  wl: any;
  hasStructuredModel: boolean;
  activeScriptingTiers: any[];
  scriptingGroups: Record<string, string[]>;
  parsedSecs: any[];
  selectedTestTypes?: string[];
}

// â”€â”€ DOCX Builder â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
async function buildExecutiveSummaryDocxBlob(
  result: GreenfieldResult,
  params: ExecutiveSummaryBuildParams,
): Promise<Blob> {
  const { conf, summary, meta, wl, hasStructuredModel, activeScriptingTiers, scriptingGroups, parsedSecs, selectedTestTypes } = params;
  
  const documentXml = buildExecutiveSummaryDocumentXml(result, params);
  const zip = new JSZip();
  
  // Standard DOCX structure with proper styles
  zip.file("[Content_Types].xml", EXEC_CONTENT_TYPES_XML);
  zip.file("_rels/.rels", EXEC_PACKAGE_RELS_XML);
  zip.file("word/document.xml", documentXml);
  zip.file("word/_rels/document.xml.rels", EXEC_DOCUMENT_RELS_XML);
  zip.file("word/styles.xml", EXEC_STYLES_XML);
  zip.file("word/settings.xml", EXEC_SETTINGS_XML);
  
  return zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

// Helper functions for DOCX generation
function xmlEsc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function wParagraphExec(text: string, opts?: { style?: string; bold?: boolean; fontSize?: number; color?: string }): string {
  const pParts: string[] = [];
  if (opts?.style) pParts.push(`<w:pStyle w:val="${opts.style}"/>`);
  const pPr = pParts.length ? `<w:pPr>${pParts.join("")}</w:pPr>` : "";

  const rParts: string[] = [];
  if (opts?.bold) rParts.push("<w:b/>");
  if (opts?.fontSize) rParts.push(`<w:sz w:val="${opts.fontSize}"/><w:szCs w:val="${opts.fontSize}"/>`);
  if (opts?.color) rParts.push(`<w:color w:val="${opts.color}"/>`);
  const rPr = rParts.length ? `<w:rPr>${rParts.join("")}</w:rPr>` : "";

  if (!text.trim()) return `<w:p>${pPr}</w:p>`;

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

function wTableExec(headers: string[], rows: string[][]): string {
  const numCols = headers.length;
  const colW = Math.floor(8640 / numCols);

  const borders = `<w:tblBorders>
    <w:top w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>
    <w:left w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>
    <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>
    <w:right w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>
    <w:insideH w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>
    <w:insideV w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>
  </w:tblBorders>`;

  const tblPr = `<w:tblPr>
    <w:tblW w:w="0" w:type="auto"/>
    ${borders}
    <w:tblCellMar>
      <w:top w:w="72" w:type="dxa"/>
      <w:left w:w="108" w:type="dxa"/>
      <w:bottom w:w="72" w:type="dxa"/>
      <w:right w:w="108" w:type="dxa"/>
    </w:tblCellMar>
  </w:tblPr>`;

  const tblGrid = Array.from({ length: numCols }, () => `<w:gridCol w:w="${colW}"/>`).join("");

  function cell(txt: string, isHdr: boolean, fill: string): string {
    const tcPr = `<w:tcPr><w:tcW w:w="${colW}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/></w:tcPr>`;
    const rPr = isHdr
      ? `<w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>`
      : `<w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>`;
    return `<w:tc>${tcPr}<w:p><w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(txt)}</w:t></w:r></w:p></w:tc>`;
  }

  const headerRow = `<w:tr>${headers.map((h) => cell(h, true, "0D1B4B")).join("")}</w:tr>`;
  const dataRows = rows.map((row, ri) =>
    `<w:tr>${row.map((c) => cell(String(c ?? ""), false, ri % 2 === 0 ? "FFFFFF" : "F5F5F5")).join("")}</w:tr>`,
  ).join("");

  return `<w:tbl>${tblPr}<w:tblGrid>${tblGrid}</w:tblGrid>${headerRow}${dataRows}</w:tbl>`;
}

function wSpaceExec(): string {
  return `<w:p><w:pPr><w:spacing w:before="0" w:after="120"/></w:pPr></w:p>`;
}

function buildExecutiveSummaryDocumentXml(result: GreenfieldResult, params: ExecutiveSummaryBuildParams): string {
  const { conf, summary, meta, wl, hasStructuredModel, activeScriptingTiers, scriptingGroups, parsedSecs, selectedTestTypes } = params;
  
  const elems: string[] = [];
  const h1 = (t: string) => wParagraphExec(t, { style: "Heading1" });
  const h2 = (t: string) => wParagraphExec(t, { style: "Heading2" });
  const body = (t: string) => wParagraphExec(t);
  const bold = (t: string) => wParagraphExec(t, { bold: true });
  const code = (t: string) => wParagraphExec(t, { style: "Code" });
  const sp = () => wSpaceExec();
  
  // Cover
  elems.push(wParagraphExec("Executive Summary Report", { style: "Title" }));
  elems.push(wParagraphExec(`${result.application_type || "Application"}  |  ${meta?.generated_at ? new Date(meta.generated_at).toLocaleDateString() : ""}`, { style: "Subtitle" }));
  elems.push(sp());
  
  // Model Confidence
  if (conf) {
    elems.push(h1("Model Confidence"));
    const confTable = [
      ["Metric", "Value"],
      ["Confidence Score", `${Math.round(conf.score * 100)}%`],
      ["Label", conf.label || "N/A"],
      ["BRD Coverage", `${(conf.brd_coverage_pct || 0).toFixed(0)}%`],
      ["Benchmark Defaults", `${(conf.benchmark_defaults_pct || 0).toFixed(0)}%`],
    ];
    if (conf.critical_gap_present) {
      confTable.push(["Critical Gap Present", "Yes"]);
    }
    elems.push(wTableExec(["Metric", "Value"], confTable));
    elems.push(sp());
  }
  
  // BRD Completeness
  elems.push(h1("BRD Completeness"));
  elems.push(wTableExec(
    ["Metric", "Value"],
    [
      ["Completeness Score", `${summary.completeness_score.toFixed(0)}%`],
      ["Overall Assessment", summary.overall_completeness],
      ["Green", String(summary.green)],
      ["Amber", String(summary.amber)],
      ["Red", String(summary.red)],
    ],
  ));
  elems.push(sp());
  
  // Structured Workload Model Section
  if (hasStructuredModel && wl.step0_domain_classification) {
    const step0 = wl.step0_domain_classification;
    const step1 = wl.step1_parameter_block as any;
    const step2 = wl.step2_steady_state;
    const step3 = wl.step3_burst_workload;
    const rawTargets = wl.performance_test_targets;
    const targets = selectedTestTypes && selectedTestTypes.length > 0
      ? (rawTargets ?? []).filter((t: any) => {
          const tl = t.test_type.toLowerCase();
          return selectedTestTypes.some(st => tl.includes(st.toLowerCase()) || st.toLowerCase().includes(tl));
        })
      : rawTargets;
    const confScore = step1?.confidence_score ?? wl.confidence_score;
    const ssApplicantCU = Math.round(step2?.total_applicant_cu ?? step2?.total_system_cu ?? 0);
    const ssTPS = ssApplicantCU > 0 ? Math.round(ssApplicantCU / 7 * 100) / 100 : 0;
    const burstCU = step3?.burst_applicant_cu ?? step3?.active_burst_cu ?? 0;
    const burstTPS = step3?.burst_tps ?? 0;
    const notices = confScore?.validation_priority ?? [];
    
    // Critical Notices
    if (notices.length > 0 || (confScore && confScore.score < 0.70)) {
      elems.push(h1("Critical Notices — Validate Before Procurement"));
      notices.forEach((n: string) => {
        elems.push(body(`⚠ ${n} — parameter sourced from defaults/derived estimate. Validate with business team before infrastructure sizing.`));
      });
      if (confScore && confScore.score < 0.70) {
        elems.push(body(`⚠ Confidence Score = ${confScore.operating_zone} (${confScore.score.toFixed(3)}/1.00) — not recommended for infrastructure procurement without validating flagged parameters.`));
      }
      elems.push(sp());
    }
    
    // Objective
    elems.push(h1("Objective"));
    const objectiveText = generateObjectiveText(result, step0, ssApplicantCU, ssTPS);
    elems.push(body(objectiveText));
    elems.push(sp());
    
    // KPI Strip
    elems.push(h1("Key Performance Indicators"));
    elems.push(wTableExec(
      ["Metric", "Value"],
      [
        ["SS Concurrent Users", fmt(ssApplicantCU)],
        ["SS Backend TPS", ssTPS.toFixed(2)],
        ["Peak Hour Concentration", `${Math.round((step0.peak_concentration ?? 0.3) * 100)}%`],
      ],
    ));
    elems.push(sp());
    
    // Domain & Location Classification
    elems.push(h1("Domain & Location Classification"));
    const domainRows: string[][] = [
      ["Portal Application Type", step0.portal_type ? fmtSTitle(step0.portal_type.replace(/_/g, " ")) : "—", `CPM Algorithm ${step0.routing_path?.includes("A") ? "PATH A — Transactional (3A/3B/3C)" : "PATH B — Catalogue / Little's Law"}`],
      ["Domain", step0.domain ? fmtSTitle(step0.domain.replace(/_/g, " ")) : "—", "Detected from BRD text"],
      ["Geography / Timezone", step0.geography_display ?? step0.geography ?? "—", step0.geography_tz ?? "UTC"],
      ["Peak Concentration", `${Math.round((step0.peak_concentration ?? 0.3) * 100)}%`, "Fraction of daily traffic during peak hour"],
    ];
    if (step0.operational_users && step0.operational_users.length > 0) {
      domainRows.push(["Operational Users", step0.operational_users.map((u: any) => `${fmtSTitle(u.role)}: ${u.concurrent} CU`).join(", "), "Background agent/admin tier (Algorithm 3B)"]);
    }
    elems.push(wTableExec(["Dimension", "Classification", "Routing / Notes"], domainRows));
    elems.push(sp());
    
    // Workload Calculation (code block)
    if (step2) {
      elems.push(h2("Workload Calculation"));
      const isPathB = !(step0.routing_path?.includes("A") ?? false);
      const sessionMin = (step1?.session_min as number | undefined) ?? 8;
      const sessionSec = sessionMin * 60;
      
      if (isPathB) {
        const mauRaw = step1?.mau as { low?: number; mid?: number; high?: number } | number | undefined;
        const mau = typeof mauRaw === "object" && mauRaw !== null ? (mauRaw.mid ?? 0) : (typeof mauRaw === "number" ? mauRaw : 0);
        const dau = Math.round(mau / 30);
        const peakConc = step0.peak_concentration ?? 0.3;
        const peakPct = Math.round(peakConc * 100);
        const peakUsersB = Math.round(dau * peakConc);
        const arrRate = peakUsersB / 3600;
        const beCalls = (step1?.backend_calls as number | undefined) ?? 5;
        
        const calcLines = [
          "Algorithm : PATH B — Little's Law  N = lambda * W",
          "",
          `Given:`,
          `  MAU (Monthly Active Users) = ${fmt(mau)}`,
          `  DAU = MAU / 30  = ${fmt(mau)} / 30  = ${fmt(dau)}  users/day`,
          `  Peak Hour %  = ${peakPct}%  → Peak Users = DAU * ${peakPct}%  = ${fmt(dau)} * ${peakConc.toFixed(2)} = ${fmt(peakUsersB)}`,
          `  Arrival Rate lambda = Peak Users / 3600  = ${fmt(peakUsersB)} / 3600  = ${arrRate.toFixed(4)} users/sec`,
          `  Session Duration W = ${sessionMin} min  = ${sessionSec} sec`,
          ``,
          `  N (Concurrent Users) = lambda * W`,
          `                       = ${arrRate.toFixed(4)} * ${sessionSec}`,
          `                       = ${fmt(ssApplicantCU)}`,
          ``,
          `  Backend TPS = Arrival Rate * Backend Calls/Txn`,
          `              = ${arrRate.toFixed(4)} * ${beCalls}  = ${ssTPS.toFixed(3)} TPS`,
        ];
        elems.push(code(calcLines.join("\n")));
      } else {
        const appsPerMinDictRaw = step1?.apps_per_min as Record<string, unknown> | undefined;
        const appsPerMinVals = appsPerMinDictRaw?.apps_per_min as { low?: number; mid?: number; high?: number } | undefined;
        const appsPerMinMid = appsPerMinVals?.mid ?? 0;
        const beCallsPathA = (step1?.backend_calls_per_app as number | undefined) ?? 10;
        
        const calcLines = [
          "Algorithm : PATH A — Transactional (3A/3B/3C)",
          "",
          "Given:",
          `  Applications / Encounters per minute (peak) = ${appsPerMinMid}`,
          `  Backend Calls per Application               = ${beCallsPathA}`,
          `  Session Duration                            = ${sessionMin} min`,
          "",
          "Journey CU Formula:",
          "  CU  = (Apps/min * Journey_Split%) * Session_min / 60",
          "  TPS = (Apps/min * Journey_Split%) / 60 * Backend_Calls_per_App",
          "",
          "Backend TPS (system total):",
          `  TPS = (${appsPerMinMid} / 60) * ${beCallsPathA}  = ${ssTPS.toFixed(3)} TPS`,
        ];
        elems.push(code(calcLines.join("\n")));
      }
      elems.push(sp());
    }
    
    // Steady-State Workload
    if (step2 && step2.journey_workload && step2.journey_workload.filter((j: any) => (j.split_pct ?? 0) > 0).length > 0) {
      elems.push(h1(`Steady-State Workload (${step0.routing_path ?? ""})`));
      if (step2.algorithm) {
        elems.push(body(`Algorithm: ${step2.algorithm}`));
      }
      const journeyRows = step2.journey_workload.filter((j: any) => (j.split_pct ?? 0) > 0).map((j: any) => {
        const cu = Math.round(j.concurrent_users);
        const tps = (cu / 7 * 100 / 100).toFixed(2);
        return [j.journey, `${j.split_pct}%`, String(cu), tps, j.sla_tier ?? "—"];
      });
      journeyRows.push(["TOTAL", "100%", String(ssApplicantCU), ssTPS.toFixed(2), "—"]);
      elems.push(wTableExec(["Journey", "Funnel %", "Concurrent Users", "Target TPS", "SLA"], journeyRows));
      elems.push(sp());
    }
    
    // Burst Workload
    if (step3 && burstCU > 0) {
      elems.push(h1("Burst Workload"));
      const burstRows: string[][] = [
        ["Metric", "Value"],
        ["Burst Concurrent Users", fmt(burstCU)],
        ["Burst Backend TPS", burstTPS.toFixed(3)],
      ];
      if (step3.burst_amplification_cu) {
        burstRows.push(["Burst Amplification Factor", `${step3.burst_amplification_cu}x`]);
      }
      if (step3.model) {
        burstRows.push(["Burst Model", step3.model]);
      }
      if (step3.burst_trigger) {
        burstRows.push(["Burst Trigger", step3.burst_trigger]);
      }
      elems.push(wTableExec(["Metric", "Value"], burstRows));
      elems.push(sp());
    }
    
    // Performance Test Targets
    if (targets && targets.length > 0) {
      elems.push(h1("Performance Test Targets"));
      targets.forEach((t: any) => {
        elems.push(h2(t.test_type));
        const targetRows: string[][] = [
          ["Metric", "Value"],
          ["Concurrent Users", String(t.concurrent_users)],
          ["TPS Target", String(t.tps_target)],
          ["Duration", `${t.duration_min} min`],
          ["Acceptance Gate", t.acceptance_gate || "N/A"],
        ];
        if (t.formula) {
          targetRows.push(["Formula", t.formula]);
        }
        elems.push(wTableExec(["Metric", "Value"], targetRows));
        elems.push(sp());
      });
    }
  }
  
  // Legacy Workload Metrics
  if (!hasStructuredModel && (wl.tps_bands?.system_tps || wl.concurrency_model || wl.traffic_distribution)) {
    elems.push(h1("Key Workload Metrics"));
    const legacyRows: string[][] = [];
    if (wl.tps_bands?.system_tps) {
      legacyRows.push(["TPS Avg", fmt(wl.tps_bands.system_tps.avg)]);
      legacyRows.push(["TPS Peak", fmt(wl.tps_bands.system_tps.peak)]);
    }
    if (wl.concurrency_model?.concurrent_sessions) {
      legacyRows.push(["Concurrent Sessions", `${fmt(wl.concurrency_model.concurrent_sessions.mid)} (peak ${fmt(wl.concurrency_model.concurrent_sessions.high)})`]);
    }
    if (wl.traffic_distribution?.monthly_visitors) {
      legacyRows.push(["Monthly Visitors", `${fmt(wl.traffic_distribution.monthly_visitors.low)} - ${fmt(wl.traffic_distribution.monthly_visitors.high)}`]);
    }
    if (wl.traffic_distribution?.peak_hour_users) {
      legacyRows.push(["Peak Hour Users", `${fmt(wl.traffic_distribution.peak_hour_users.low)} - ${fmt(wl.traffic_distribution.peak_hour_users.high)}`]);
    }
    if (legacyRows.length > 0) {
      elems.push(wTableExec(["Metric", "Value"], legacyRows));
      elems.push(sp());
    }
  }
  
  // Legacy Parsed Sections
  if (!hasStructuredModel && parsedSecs && parsedSecs.length > 0) {
    parsedSecs.forEach((s: any) => {
      if (!s.title.includes("CONFIDENCE SCORE")) {
        elems.push(h1(fmtSTitle(s.title)));
        if (s.lines && s.lines.length > 0) {
          s.lines.forEach((line: string) => {
            if (line.trim()) {
              elems.push(body(line));
            }
          });
        }
        elems.push(sp());
      }
    });
  }
  
  // Scripting Priority Matrix
  if (activeScriptingTiers.length > 0) {
    elems.push(h1("Scripting Priority Matrix"));
    activeScriptingTiers.forEach((tier) => {
      elems.push(h2(`${tier.key} - ${tier.label} (${tier.tagline})`));
      (scriptingGroups[tier.key] || []).forEach((item) => {
        elems.push(body(`  * ${item}`));
      });
      elems.push(sp());
    });
  }
  
  // Metadata
  if (meta) {
    elems.push(h1("Metadata"));
    const metaRows: string[][] = [];
    if (result.application_type) metaRows.push(["Application", result.application_type]);
    if (meta.primary_pattern) metaRows.push(["Pattern", meta.primary_pattern]);
    if (meta.llm_model_used) metaRows.push(["Model", meta.llm_model_used]);
    if (meta.generated_at) metaRows.push(["Generated", new Date(meta.generated_at).toLocaleString()]);
    if (metaRows.length > 0) {
      elems.push(wTableExec(["Field", "Value"], metaRows));
    }
  }
  
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>${elems.join("")}</w:body>
</w:document>`;
}

// â”€â”€ PDF Builder â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
async function buildExecutiveSummaryPdfBlob(
  result: GreenfieldResult,
  params: ExecutiveSummaryBuildParams,
): Promise<Blob> {
  const { default: jsPDF } = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");
  const { conf, summary, meta, wl, hasStructuredModel, activeScriptingTiers, scriptingGroups, parsedSecs, selectedTestTypes } = params;
  
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const marginL = 15;
  const marginR = 15;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const usableW = pageW - marginL - marginR;
  const marginBottom = 20;
  let y = 20;
  
  const NAVY: [number, number, number] = [13, 27, 75];
  const DARK: [number, number, number] = [30, 30, 30];
  const GRAY: [number, number, number] = [90, 90, 90];
  const ALT_ROW: [number, number, number] = [248, 249, 252];
  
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
  
  const drawH2 = (text: string) => {
    y += 3; checkPage(10);
    doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(225, 29, 72);
    doc.text(text, marginL, y);
    y += 6;
  };
  
  const drawBody = (text: string) => {
    checkPage(6);
    doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...DARK);
    const lines = doc.splitTextToSize(text, usableW);
    lines.forEach((line: string) => { checkPage(5); doc.text(line, marginL, y); y += 5; });
    y += 1;
  };
  
  const drawBold = (text: string) => {
    checkPage(7);
    doc.setFont("helvetica", "bold").setFontSize(8.5).setTextColor(...DARK);
    doc.text(text, marginL, y);
    y += 5;
  };
  
  const drawCode = (text: string) => {
    const lines = text.split("\n");
    const bH = lines.length * 4.5 + 5;
    checkPage(bH);
    doc.setFillColor(30, 37, 48).rect(marginL, y - 3, usableW, bH, "F");
    doc.setFont("courier", "normal").setFontSize(7.5).setTextColor(201, 209, 217);
    lines.forEach((l) => { doc.text(l, marginL + 3, y + 1); y += 4.5; });
    y += 4;
    doc.setTextColor(...DARK);
  };
  
  const drawTable = (headers: string[], rows: string[][]) => {
    checkPage(20);
    autoTable(doc, {
      head: [headers],
      body: rows,
      startY: y,
      margin: { left: marginL, right: marginR },
      styles: { fontSize: 7.5, cellPadding: 2, lineWidth: 0.1, lineColor: [210, 210, 210], textColor: DARK },
      headStyles: { fillColor: NAVY, textColor: [255, 255, 255] as [number, number, number], fontStyle: "bold", fontSize: 7.5 },
      alternateRowStyles: { fillColor: ALT_ROW },
      tableWidth: usableW,
    });
    y = (doc as any).lastAutoTable.finalY + 4;
  };
  
  // â”€â”€ Cover â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  doc.setFont("helvetica", "bold").setFontSize(18).setTextColor(...NAVY);
  doc.text("Executive Summary", marginL, y); y += 10;
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...GRAY);
  doc.text(`${result.application_type || "Application"}  |  ${meta?.generated_at ? new Date(meta.generated_at).toLocaleDateString() : ""}`, marginL, y);
  y += 8;
  
  // â”€â”€ Model Confidence â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (conf) {
    drawH1("Model Confidence");
    const confRows: string[][] = [
      ["Confidence Score", `${Math.round(conf.score * 100)}%`],
      ["Label", conf.label || "N/A"],
      ["BRD Coverage", `${(conf.brd_coverage_pct || 0).toFixed(0)}%`],
      ["Benchmark Defaults", `${(conf.benchmark_defaults_pct || 0).toFixed(0)}%`],
    ];
    if (conf.critical_gap_present) {
      confRows.push(["Critical Gap Present", "Yes"]);
    }
    drawTable(["Metric", "Value"], confRows);
  }
  
  // â”€â”€ BRD Completeness â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  drawH1("BRD Completeness");
  drawTable(
    ["Metric", "Value"],
    [
      ["Completeness Score", `${summary.completeness_score.toFixed(0)}%`],
      ["Overall Assessment", summary.overall_completeness],
      ["Green", String(summary.green)],
      ["Amber", String(summary.amber)],
      ["Red", String(summary.red)],
    ],
  );
  
  // â”€â”€ Structured Workload Model â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (hasStructuredModel && wl.step0_domain_classification) {
    const step0 = wl.step0_domain_classification;
    const step1 = wl.step1_parameter_block as any;
    const step2 = wl.step2_steady_state;
    const step3 = wl.step3_burst_workload;
    const rawTargets = wl.performance_test_targets;
    const targets = selectedTestTypes && selectedTestTypes.length > 0
      ? (rawTargets ?? []).filter((t: any) => {
          const tl = t.test_type.toLowerCase();
          return selectedTestTypes.some(st => tl.includes(st.toLowerCase()) || st.toLowerCase().includes(tl));
        })
      : rawTargets;
    const confScore = step1?.confidence_score ?? wl.confidence_score;
    const ssApplicantCU = Math.round(step2?.total_applicant_cu ?? step2?.total_system_cu ?? 0);
    const ssTPS = ssApplicantCU > 0 ? Math.round(ssApplicantCU / 7 * 100) / 100 : 0;
    const burstCU = step3?.burst_applicant_cu ?? step3?.active_burst_cu ?? 0;
    const burstTPS = step3?.burst_tps ?? 0;
    const notices = confScore?.validation_priority ?? [];
    
    // Critical Notices
    if (notices.length > 0 || (confScore && confScore.score < 0.70)) {
      drawH1("Critical Notices — Validate Before Procurement");
      notices.forEach((n: string) => {
        drawBody(`⚠ ${n} — parameter sourced from defaults/derived estimate. Validate with business team.`);
      });
      if (confScore && confScore.score < 0.70) {
        drawBody(`⚠ Confidence Score = ${confScore.operating_zone} (${confScore.score.toFixed(3)}/1.00) — not recommended for procurement.`);
      }
    }
    
    // Objective
    drawH1("Objective");
    const objectiveText = generateObjectiveText(result, step0, ssApplicantCU, ssTPS);
    drawBody(objectiveText);
    
    // KPI Strip
    drawH1("Key Performance Indicators");
    drawTable(
      ["Metric", "Value"],
      [
        ["SS Concurrent Users", fmt(ssApplicantCU)],
        ["SS Backend TPS", ssTPS.toFixed(2)],
        ["Peak Hour Concentration", `${Math.round((step0.peak_concentration ?? 0.3) * 100)}%`],
      ],
    );
    
    // Domain & Location Classification
    drawH1("Domain & Location Classification");
    const domainRows: string[][] = [
      ["Portal Application Type", step0.portal_type ? fmtSTitle(step0.portal_type.replace(/_/g, " ")) : "—", `CPM Algorithm ${step0.routing_path?.includes("A") ? "PATH A" : "PATH B"}`],
      ["Domain", step0.domain ? fmtSTitle(step0.domain.replace(/_/g, " ")) : "—", "Detected from BRD"],
      ["Geography / Timezone", step0.geography_display ?? step0.geography ?? "—", step0.geography_tz ?? "UTC"],
      ["Peak Concentration", `${Math.round((step0.peak_concentration ?? 0.3) * 100)}%`, "Peak hour traffic fraction"],
    ];
    if (step0.operational_users && step0.operational_users.length > 0) {
      domainRows.push(["Operational Users", step0.operational_users.map((u: any) => `${fmtSTitle(u.role)}: ${u.concurrent} CU`).join(", "), "Agent/admin tier"]);
    }
    drawTable(["Dimension", "Classification", "Notes"], domainRows);
    
    // Workload Calculation
    if (step2) {
      drawH2("Workload Calculation");
      const isPathB = !(step0.routing_path?.includes("A") ?? false);
      const sessionMin = (step1?.session_min as number | undefined) ?? 8;
      const sessionSec = sessionMin * 60;
      
      if (isPathB) {
        const mauRaw = step1?.mau as { low?: number; mid?: number; high?: number } | number | undefined;
        const mau = typeof mauRaw === "object" && mauRaw !== null ? (mauRaw.mid ?? 0) : (typeof mauRaw === "number" ? mauRaw : 0);
        const dau = Math.round(mau / 30);
        const peakConc = step0.peak_concentration ?? 0.3;
        const peakPct = Math.round(peakConc * 100);
        const peakUsersB = Math.round(dau * peakConc);
        const arrRate = peakUsersB / 3600;
        const beCalls = (step1?.backend_calls as number | undefined) ?? 5;
        
        const calcLines = [
          "Algorithm : PATH B — Little's Law  N = lambda * W",
          "",
          `Given:`,
          `  MAU (Monthly Active Users) = ${fmt(mau)}`,
          `  DAU = MAU / 30  = ${fmt(mau)} / 30  = ${fmt(dau)}  users/day`,
          `  Peak Hour %  = ${peakPct}%`,
          `    → Peak Users = DAU * ${peakPct}%  = ${fmt(dau)} * ${peakConc.toFixed(2)} = ${fmt(peakUsersB)}`,
          `  Arrival Rate lambda = Peak Users / 3600  = ${fmt(peakUsersB)} / 3600`,
          `                 = ${arrRate.toFixed(4)} users/sec`,
          `  Session Duration W = ${sessionMin} min  = ${sessionSec} sec`,
          ``,
          `  N (Concurrent Users) = lambda * W`,
          `                       = ${arrRate.toFixed(4)} * ${sessionSec}`,
          `                       = ${fmt(ssApplicantCU)}`,
          ``,
          `  Backend TPS = Arrival Rate * Backend Calls/Txn`,
          `              = ${arrRate.toFixed(4)} * ${beCalls}  = ${ssTPS.toFixed(3)} TPS`,
        ];
        drawCode(calcLines.join("\n"));
      } else {
        const appsPerMinDictRaw = step1?.apps_per_min as Record<string, unknown> | undefined;
        const appsPerMinVals = appsPerMinDictRaw?.apps_per_min as { low?: number; mid?: number; high?: number } | undefined;
        const appsPerMinMid = appsPerMinVals?.mid ?? 0;
        const beCallsPathA = (step1?.backend_calls_per_app as number | undefined) ?? 10;
        
        const calcLines = [
          "Algorithm : PATH A — Transactional (3A/3B/3C)",
          "",
          "Given:",
          `  Applications / Encounters per minute (peak) = ${appsPerMinMid}`,
          `  Backend Calls per Application               = ${beCallsPathA}`,
          `  Session Duration                            = ${sessionMin} min`,
          "",
          "Journey CU Formula:",
          "  CU  = (Apps/min * Journey_Split%) * Session_min / 60",
          "  TPS = (Apps/min * Journey_Split%) / 60 * Backend_Calls_per_App",
          "",
          "Backend TPS (system total):",
          `  TPS = (${appsPerMinMid} / 60) * ${beCallsPathA}  = ${ssTPS.toFixed(3)} TPS`,
        ];
        drawCode(calcLines.join("\n"));
      }
    }
    
    // Steady-State Workload
    if (step2 && step2.journey_workload && step2.journey_workload.filter((j: any) => (j.split_pct ?? 0) > 0).length > 0) {
      drawH1(`Steady-State Workload (${step0.routing_path ?? ""})`);
      if (step2.algorithm) {
        drawBody(`Algorithm: ${step2.algorithm}`);
      }
      const journeyRows = step2.journey_workload.filter((j: any) => (j.split_pct ?? 0) > 0).map((j: any) => {
        const cu = Math.round(j.concurrent_users);
        const tps = (cu / 7 * 100 / 100).toFixed(2);
        return [j.journey, `${j.split_pct}%`, String(cu), tps, j.sla_tier ?? "—"];
      });
      journeyRows.push(["TOTAL", "100%", String(ssApplicantCU), ssTPS.toFixed(2), "—"]);
      drawTable(["Journey", "Funnel %", "Concurrent Users", "Target TPS", "SLA"], journeyRows);
    }
    
    // Burst Workload
    if (step3 && burstCU > 0) {
      drawH1("Burst Workload");
      const burstRows: string[][] = [
        ["Burst Concurrent Users", fmt(burstCU)],
        ["Burst Backend TPS", burstTPS.toFixed(3)],
      ];
      if (step3.burst_amplification_cu) {
        burstRows.push(["Burst Amplification Factor", `${step3.burst_amplification_cu}x`]);
      }
      if (step3.model) {
        burstRows.push(["Burst Model", step3.model]);
      }
      if (step3.burst_trigger) {
        burstRows.push(["Burst Trigger", step3.burst_trigger]);
      }
      drawTable(["Metric", "Value"], burstRows);
    }
    
    // Performance Test Targets
    if (targets && targets.length > 0) {
      drawH1("Performance Test Targets");
      targets.forEach((t: any, idx: number) => {
        if (idx > 0) y += 2;
        drawH2(t.test_type);
        const targetRows: string[][] = [
          ["Concurrent Users", String(t.concurrent_users)],
          ["TPS Target", String(t.tps_target)],
          ["Duration", `${t.duration_min} min`],
          ["Acceptance Gate", t.acceptance_gate || "N/A"],
        ];
        if (t.formula) {
          targetRows.push(["Formula", t.formula]);
        }
        drawTable(["Metric", "Value"], targetRows);
      });
    }
  }
  
  // â”€â”€ Legacy Workload Metrics â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (!hasStructuredModel && (wl.tps_bands?.system_tps || wl.concurrency_model || wl.traffic_distribution)) {
    drawH1("Key Workload Metrics");
    const legacyRows: string[][] = [];
    if (wl.tps_bands?.system_tps) {
      legacyRows.push(["TPS Avg", fmt(wl.tps_bands.system_tps.avg)]);
      legacyRows.push(["TPS Peak", fmt(wl.tps_bands.system_tps.peak)]);
    }
    if (wl.concurrency_model?.concurrent_sessions) {
      legacyRows.push(["Concurrent Sessions", `${fmt(wl.concurrency_model.concurrent_sessions.mid)} (peak ${fmt(wl.concurrency_model.concurrent_sessions.high)})`]);
    }
    if (wl.traffic_distribution?.monthly_visitors) {
      legacyRows.push(["Monthly Visitors", `${fmt(wl.traffic_distribution.monthly_visitors.low)} - ${fmt(wl.traffic_distribution.monthly_visitors.high)}`]);
    }
    if (wl.traffic_distribution?.peak_hour_users) {
      legacyRows.push(["Peak Hour Users", `${fmt(wl.traffic_distribution.peak_hour_users.low)} - ${fmt(wl.traffic_distribution.peak_hour_users.high)}`]);
    }
    if (legacyRows.length > 0) {
      drawTable(["Metric", "Value"], legacyRows);
    }
  }
  
  // â”€â”€ Legacy Parsed Sections â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (!hasStructuredModel && parsedSecs && parsedSecs.length > 0) {
    parsedSecs.forEach((s: any) => {
      if (!s.title.includes("CONFIDENCE SCORE")) {
        drawH1(fmtSTitle(s.title));
        if (s.lines && s.lines.length > 0) {
          s.lines.forEach((line: string) => {
            if (line.trim()) {
              drawBody(line);
            }
          });
        }
      }
    });
  }
  
  // â”€â”€ Scripting Priority Matrix â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (activeScriptingTiers.length > 0) {
    drawH1("Scripting Priority Matrix");
    activeScriptingTiers.forEach((tier, idx) => {
      if (idx > 0) y += 2;
      drawH2(`${tier.key} - ${tier.label} (${tier.tagline})`);
      (scriptingGroups[tier.key] || []).forEach((item) => {
        drawBody(`  * ${item}`);
      });
    });
  }
  
  // â”€â”€ Metadata â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (meta) {
    drawH1("Metadata");
    const metaRows: string[][] = [];
    if (result.application_type) metaRows.push(["Application", result.application_type]);
    if (meta.primary_pattern) metaRows.push(["Pattern", meta.primary_pattern]);
    if (meta.llm_model_used) metaRows.push(["Model", meta.llm_model_used]);
    if (meta.generated_at) metaRows.push(["Generated", new Date(meta.generated_at).toLocaleString()]);
    if (metaRows.length > 0) {
      drawTable(["Field", "Value"], metaRows);
    }
  }
  
  return doc.output("blob");
}
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// DOCX XML Constants for Executive Summary
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const EXEC_CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
</Types>`;

const EXEC_PACKAGE_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const EXEC_DOCUMENT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
</Relationships>`;

const EXEC_SETTINGS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:defaultTabStop w:val="708"/>
  <w:compat>
    <w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>
  </w:compat>
</w:settings>`;

const EXEC_STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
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
    <w:pPr><w:spacing w:before="120" w:after="120"/></w:pPr>
    <w:rPr><w:color w:val="D97706"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>
  </w:style>
</w:styles>`;
