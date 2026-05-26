"use client";

import { useMemo, useState } from "react";
import {
  LayoutGrid, AlertTriangle, FileText, CheckSquare, Code2,
  Bug, ShieldAlert, Layers, ArrowRight, ArrowUp, ArrowDown,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { calculateCoverage, riskBucket, type CoverageGap, type ModuleCoverageRow } from "../utils/coverageCalculator";
import type { ProjectTraceability } from "../types";

type SortKey = "module" | "stories" | "acs" | "testCases" | "automationPct" | "openDefects" | "defectSeverityP1" | "riskScore";
type SortDir = "asc" | "desc";

interface CoveragePanelProps {
  data: ProjectTraceability;
  onJumpToNode?: (nodeId: string) => void;
}

const GAP_LABEL: Record<CoverageGap["type"], string> = {
  story_no_tc: "Stories without test cases",
  uncovered_ac: "Uncovered acceptance criteria",
  unautomated_tc: "Unautomated test cases",
  orphan_tc: "Orphan test cases",
};

const GAP_ICON: Record<CoverageGap["type"], typeof FileText> = {
  story_no_tc: FileText,
  uncovered_ac: AlertTriangle,
  unautomated_tc: Code2,
  orphan_tc: ShieldAlert,
};

export function CoveragePanel({ data, onJumpToNode }: CoveragePanelProps) {
  const summary = useMemo(() => calculateCoverage(data), [data]);
  const [gapFilter, setGapFilter] = useState<CoverageGap["type"] | "all">("all");
  const [moduleFilter, setModuleFilter] = useState<string>("all");
  const [sortKey, setSortKey] = useState<SortKey>("riskScore");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const sortedModules = useMemo(() => {
    const rows = summary.modules.slice();
    rows.sort((a, b) => {
      const va = a[sortKey] as number | string;
      const vb = b[sortKey] as number | string;
      let cmp: number;
      if (typeof va === "number" && typeof vb === "number") cmp = va - vb;
      else cmp = String(va).localeCompare(String(vb));
      return sortDir === "asc" ? cmp : -cmp;
    });
    return rows;
  }, [summary.modules, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "module" ? "asc" : "desc");
    }
  };

  const gapsByType = useMemo(() => {
    const counts: Record<CoverageGap["type"], number> = {
      story_no_tc: 0,
      uncovered_ac: 0,
      unautomated_tc: 0,
      orphan_tc: 0,
    };
    summary.gaps.forEach((g) => counts[g.type]++);
    return counts;
  }, [summary.gaps]);

  const visibleGaps = useMemo(() => {
    return summary.gaps.filter((g) => {
      if (gapFilter !== "all" && g.type !== gapFilter) return false;
      if (moduleFilter !== "all" && (g.module || "Unspecified") !== moduleFilter) return false;
      return true;
    });
  }, [summary.gaps, gapFilter, moduleFilter]);

  if (data.nodes.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center h-full p-8">
        <div className="text-center max-w-md">
          <LayoutGrid className="w-12 h-12 mx-auto mb-3 text-muted-foreground/40" />
          <h3 className="font-semibold mb-1">No coverage data yet</h3>
          <p className="text-sm text-muted-foreground">Run the pipeline to populate stories, test cases, and scripts.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi label="User Stories" value={summary.totalStories} icon={<FileText className="w-4 h-4 text-blue-500" />} />
        <Kpi label="Test Cases" value={summary.totalTestCases} icon={<CheckSquare className="w-4 h-4 text-emerald-500" />} />
        <Kpi
          label="Automation"
          value={`${summary.automationPct}%`}
          sub={`${summary.automatedTestCases}/${summary.totalTestCases}`}
          icon={<Code2 className="w-4 h-4 text-amber-500" />}
        />
        <Kpi
          label="Open Defects"
          value={summary.openDefects}
          sub={`${summary.totalDefects} total`}
          icon={<Bug className="w-4 h-4 text-red-500" />}
          tone={summary.openDefects > 0 ? "warn" : "ok"}
        />
      </div>

      {/* Heatmap */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <Layers className="w-4 h-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">Coverage by Module</h3>
          <span className="text-xs text-muted-foreground">({summary.modules.length})</span>
        </div>
        <div className="rounded-lg border border-border overflow-hidden">
          <div className="grid grid-cols-12 gap-2 px-3 py-2 bg-muted/30 text-[10px] uppercase tracking-wide text-muted-foreground font-semibold">
            <SortHeader className="col-span-3" label="Module" colKey="module" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
            <SortHeader className="col-span-1 justify-end" label="Stories" colKey="stories" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
            <SortHeader className="col-span-1 justify-end" label="ACs" colKey="acs" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
            <SortHeader className="col-span-1 justify-end" label="TCs" colKey="testCases" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
            <SortHeader className="col-span-2" label="Automation" colKey="automationPct" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
            <SortHeader className="col-span-1 justify-end" label="Defects" colKey="openDefects" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
            <SortHeader className="col-span-1 justify-end" label="P1" colKey="defectSeverityP1" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
            <SortHeader className="col-span-2" label="Risk" colKey="riskScore" sortKey={sortKey} sortDir={sortDir} onClick={toggleSort} />
          </div>
          <div className="divide-y divide-border">
            {sortedModules.length === 0 ? (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">No modules found</div>
            ) : (
              sortedModules.map((row) => {
                const bucket = riskBucket(row.riskScore);
                const riskTooltip = `Risk = 0.4 × automation gap + 0.6 × defect pressure
• Automation gap: ${100 - row.automationPct}% unautomated
• Open defects: ${row.openDefects} (${row.defectSeverityP1} P1)
• Score: ${row.riskScore}/100 (${bucket})`;
                return (
                  <button
                    key={row.module}
                    onClick={() => setModuleFilter(row.module === moduleFilter ? "all" : row.module)}
                    title={riskTooltip}
                    className={cn(
                      "w-full grid grid-cols-12 gap-2 px-3 py-2.5 text-sm items-center text-left hover:bg-muted/30 transition-colors",
                      moduleFilter === row.module && "bg-primary/5",
                    )}
                  >
                    <div className="col-span-3 font-medium truncate">{row.module}</div>
                    <div className="col-span-1 text-right tabular-nums text-muted-foreground">{row.stories}</div>
                    <div className="col-span-1 text-right tabular-nums text-muted-foreground">{row.acs}</div>
                    <div className="col-span-1 text-right tabular-nums">{row.testCases}</div>
                    <div className="col-span-2">
                      <ProgressBar pct={row.automationPct} tone={row.automationPct >= 70 ? "ok" : row.automationPct >= 40 ? "warn" : "bad"} />
                    </div>
                    <div className="col-span-1 text-right tabular-nums">
                      {row.openDefects > 0 ? (
                        <span className="text-red-600 dark:text-red-400">{row.openDefects}</span>
                      ) : (
                        <span className="text-muted-foreground">0</span>
                      )}
                    </div>
                    <div className="col-span-1 text-right tabular-nums">
                      {row.defectSeverityP1 > 0 ? (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">
                          {row.defectSeverityP1}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </div>
                    <div className="col-span-2">
                      <RiskPill bucket={bucket} score={row.riskScore} />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* Gaps */}
      <section>
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500" />
            <h3 className="text-sm font-semibold">Gaps</h3>
            <span className="text-xs text-muted-foreground">({summary.gaps.length} total)</span>
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            <FilterChip active={gapFilter === "all"} onClick={() => setGapFilter("all")}>
              All ({summary.gaps.length})
            </FilterChip>
            {(Object.keys(GAP_LABEL) as CoverageGap["type"][]).map((t) => (
              <FilterChip key={t} active={gapFilter === t} onClick={() => setGapFilter(t)}>
                {GAP_LABEL[t]} ({gapsByType[t]})
              </FilterChip>
            ))}
            {moduleFilter !== "all" && (
              <FilterChip active onClick={() => setModuleFilter("all")}>
                module: {moduleFilter} ✕
              </FilterChip>
            )}
          </div>
        </div>

        {visibleGaps.length === 0 ? (
          <div className="rounded-lg border border-border bg-card/30 px-4 py-8 text-center">
            <CheckSquare className="w-8 h-8 mx-auto mb-2 text-emerald-500" />
            <p className="text-sm font-medium">No gaps for the current filter.</p>
          </div>
        ) : (
          <div className="rounded-lg border border-border divide-y divide-border max-h-[420px] overflow-y-auto">
            {visibleGaps.map((g) => {
              const Icon = GAP_ICON[g.type];
              return (
                <div key={`${g.type}_${g.nodeId}`} className="flex items-start gap-3 px-3 py-2.5 hover:bg-muted/30">
                  <div className="shrink-0 mt-0.5">
                    <Icon className="w-3.5 h-3.5 text-amber-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{g.label}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {GAP_LABEL[g.type]}
                      {g.module ? ` • ${g.module}` : ""}
                    </div>
                  </div>
                  {onJumpToNode && (
                    <button
                      onClick={() => onJumpToNode(g.nodeId)}
                      className="opacity-60 hover:opacity-100 text-xs inline-flex items-center gap-0.5"
                      title="Open in Workspace"
                    >
                      Open <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

// ─── sub components ─────────────────────────────────────────────────────────

function Kpi({
  label, value, sub, icon, tone,
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: React.ReactNode;
  tone?: "ok" | "warn";
}) {
  return (
    <div className={cn(
      "rounded-lg border border-border p-3 bg-card/40",
      tone === "warn" && "border-amber-400/40 bg-amber-50/40 dark:bg-amber-900/10",
    )}>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
      {sub && <div className="text-[10px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

function ProgressBar({ pct, tone }: { pct: number; tone: "ok" | "warn" | "bad" }) {
  const color = tone === "ok" ? "bg-emerald-500" : tone === "warn" ? "bg-amber-500" : "bg-red-500";
  return (
    <div className="flex items-center gap-1.5">
      <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
        <div className={cn("h-full transition-all", color)} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-[10px] tabular-nums text-muted-foreground w-7 text-right">{pct}%</span>
    </div>
  );
}

function RiskPill({ bucket, score }: { bucket: "low" | "med" | "high" | "critical"; score: number }) {
  const classes: Record<typeof bucket, string> = {
    low: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
    med: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
    high: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400",
    critical: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  };
  return (
    <span className={cn("text-[10px] px-2 py-0.5 rounded font-semibold uppercase tracking-wide", classes[bucket])}>
      {bucket} · {score}
    </span>
  );
}

function FilterChip({
  active, onClick, children,
}: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "text-[10px] px-2 py-1 rounded border transition-colors",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-background hover:bg-muted/50 text-muted-foreground",
      )}
    >
      {children}
    </button>
  );
}

function SortHeader({
  label, colKey, sortKey, sortDir, onClick, className,
}: {
  label: string;
  colKey: SortKey;
  sortKey: SortKey;
  sortDir: SortDir;
  onClick: (key: SortKey) => void;
  className?: string;
}) {
  const active = sortKey === colKey;
  return (
    <button
      type="button"
      onClick={() => onClick(colKey)}
      className={cn(
        "flex items-center gap-1 hover:text-foreground transition-colors",
        active && "text-foreground",
        className,
      )}
    >
      <span>{label}</span>
      {active && (sortDir === "asc" ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
    </button>
  );
}
