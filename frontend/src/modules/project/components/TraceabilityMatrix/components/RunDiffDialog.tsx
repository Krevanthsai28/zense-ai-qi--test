"use client";

import { useMemo, useState } from "react";
import { GitCompare, X, FileText, CheckSquare, Code2, ListChecks, Plus, Minus, Pencil, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { diffRuns, type NodeDiffEntry } from "../utils/runDiff";
import type { ProjectTraceability, TraceabilityNode } from "../types";

interface RunDiffDialogProps {
  open: boolean;
  onClose: () => void;
  data: ProjectTraceability;
}

const TYPE_ICON: Record<TraceabilityNode["type"], typeof FileText> = {
  requirement: FileText,
  user_story: FileText,
  acceptance_criteria: ListChecks,
  test_case: CheckSquare,
  test_script: Code2,
};

const TYPE_LABEL: Record<TraceabilityNode["type"], string> = {
  requirement: "Requirements",
  user_story: "User Stories",
  acceptance_criteria: "Acceptance Criteria",
  test_case: "Test Cases",
  test_script: "Test Scripts",
};

export function RunDiffDialog({ open, onClose, data }: RunDiffDialogProps) {
  const runs = useMemo(
    () => [...data.pipelineRuns].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()),
    [data.pipelineRuns],
  );

  const [runA, setRunA] = useState<string>(() => runs[1]?.pipelineRunId || runs[0]?.pipelineRunId || "");
  const [runB, setRunB] = useState<string>(() => runs[0]?.pipelineRunId || "");
  const [statusFilter, setStatusFilter] = useState<"all" | "added" | "removed" | "changed">("all");

  const diff = useMemo(() => (runA && runB ? diffRuns(data, runA, runB) : null), [data, runA, runB]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-border bg-gradient-to-r from-primary/5 to-transparent">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded bg-primary/10">
              <GitCompare className="w-4 h-4 text-primary" />
            </div>
            <div>
              <div className="font-semibold text-sm">Compare Pipeline Runs</div>
              <div className="text-[11px] text-muted-foreground">
                Diff stories, ACs, test cases, and scripts between two runs
              </div>
            </div>
          </div>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* Selectors */}
        <div className="flex items-end gap-3 px-5 py-3 border-b border-border bg-muted/20">
          <RunSelect label="Base (A)" value={runA} runs={runs} onChange={setRunA} />
          <ArrowRight className="w-4 h-4 text-muted-foreground mb-2" />
          <RunSelect label="Compare (B)" value={runB} runs={runs} onChange={setRunB} />
        </div>

        {!diff || runs.length < 2 ? (
          <div className="flex-1 flex items-center justify-center p-10 text-center">
            <div>
              <GitCompare className="w-12 h-12 mx-auto mb-3 text-muted-foreground/40" />
              <p className="text-sm font-medium mb-1">Need at least two runs to compare.</p>
              <p className="text-xs text-muted-foreground">
                Run the pipeline a second time to enable diff.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Totals */}
            <div className="grid grid-cols-4 gap-2 px-5 py-3 border-b border-border bg-muted/10">
              <TotalChip
                label="Added"
                value={diff.totals.added}
                icon={<Plus className="w-3.5 h-3.5" />}
                tone="ok"
                active={statusFilter === "added"}
                onClick={() => setStatusFilter(statusFilter === "added" ? "all" : "added")}
              />
              <TotalChip
                label="Removed"
                value={diff.totals.removed}
                icon={<Minus className="w-3.5 h-3.5" />}
                tone="bad"
                active={statusFilter === "removed"}
                onClick={() => setStatusFilter(statusFilter === "removed" ? "all" : "removed")}
              />
              <TotalChip
                label="Changed"
                value={diff.totals.changed}
                icon={<Pencil className="w-3.5 h-3.5" />}
                tone="warn"
                active={statusFilter === "changed"}
                onClick={() => setStatusFilter(statusFilter === "changed" ? "all" : "changed")}
              />
              <TotalChip
                label="Unchanged"
                value={diff.totals.unchanged}
                icon={<CheckSquare className="w-3.5 h-3.5" />}
                tone="muted"
                active={statusFilter === "all"}
                onClick={() => setStatusFilter("all")}
              />
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {(Object.keys(diff.byType) as TraceabilityNode["type"][]).map((t) => {
                const entries = diff.byType[t].filter((e) => statusFilter === "all" || e.status === statusFilter);
                if (entries.length === 0) return null;
                const Icon = TYPE_ICON[t];
                return (
                  <div key={t}>
                    <div className="flex items-center gap-2 mb-2">
                      <Icon className="w-3.5 h-3.5 text-muted-foreground" />
                      <span className="text-xs font-semibold uppercase tracking-wide">{TYPE_LABEL[t]}</span>
                      <span className="text-[10px] text-muted-foreground">({entries.length})</span>
                    </div>
                    <ul className="space-y-1">
                      {entries.map((e) => <DiffRow key={e.identity} entry={e} />)}
                    </ul>
                  </div>
                );
              })}
              {diff.totals.added + diff.totals.removed + diff.totals.changed === 0 && (
                <div className="rounded-lg border border-border bg-card/30 px-4 py-8 text-center">
                  <CheckSquare className="w-8 h-8 mx-auto mb-2 text-emerald-500" />
                  <p className="text-sm font-medium">No differences between these runs.</p>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function RunSelect({
  label, value, runs, onChange,
}: {
  label: string;
  value: string;
  runs: ProjectTraceability["pipelineRuns"];
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex-1 block">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full h-9 rounded border border-border bg-background px-2 text-sm"
      >
        <option value="">Choose a run…</option>
        {runs.map((r) => (
          <option key={r.pipelineRunId} value={r.pipelineRunId}>
            {(r.runCode || r.pipelineRunId.slice(0, 8))} · {r.agentType} · {new Date(r.timestamp).toLocaleString()}
          </option>
        ))}
      </select>
    </label>
  );
}

function TotalChip({
  label, value, icon, tone, active, onClick,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  tone: "ok" | "warn" | "bad" | "muted";
  active: boolean;
  onClick: () => void;
}) {
  const toneCls: Record<typeof tone, string> = {
    ok: "border-emerald-300 bg-emerald-50/60 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300",
    warn: "border-amber-300 bg-amber-50/60 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300",
    bad: "border-red-300 bg-red-50/60 text-red-700 dark:bg-red-900/20 dark:text-red-300",
    muted: "border-border bg-card/40 text-muted-foreground",
  };
  return (
    <button
      onClick={onClick}
      className={cn(
        "rounded border px-3 py-2 text-left transition-all",
        toneCls[tone],
        active && "ring-2 ring-primary ring-offset-1",
      )}
    >
      <div className="flex items-center gap-1 text-[10px] uppercase tracking-wide font-semibold">
        {icon}
        {label}
      </div>
      <div className="text-xl font-bold tabular-nums">{value}</div>
    </button>
  );
}

const STATUS_CLS: Record<NodeDiffEntry["status"], string> = {
  added: "border-emerald-300 bg-emerald-50/40 dark:bg-emerald-900/10",
  removed: "border-red-300 bg-red-50/40 dark:bg-red-900/10",
  changed: "border-amber-300 bg-amber-50/40 dark:bg-amber-900/10",
  unchanged: "border-border bg-card/30",
};

const STATUS_ICON: Record<NodeDiffEntry["status"], typeof Plus> = {
  added: Plus,
  removed: Minus,
  changed: Pencil,
  unchanged: CheckSquare,
};

function DiffRow({ entry }: { entry: NodeDiffEntry }) {
  const Icon = STATUS_ICON[entry.status];
  const label = (entry.after ?? entry.before)?.label ?? entry.identity;
  return (
    <li className={cn("flex items-center gap-2 px-2 py-1.5 rounded border text-xs", STATUS_CLS[entry.status])}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span className="flex-1 truncate">{label}</span>
      {entry.changedFields && entry.changedFields.length > 0 && (
        <span className="text-[10px] text-muted-foreground">
          {entry.changedFields.join(", ")}
        </span>
      )}
    </li>
  );
}
