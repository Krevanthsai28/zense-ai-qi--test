"use client";

import { useMemo } from "react";
import { Activity, X, Target, FileText, CheckSquare, Code2, ListChecks, Sparkles, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { computeImpact, type ImpactReport, type ImpactedItem } from "../services/impactAnalysis.service";
import type { ProjectTraceability, TraceabilityNode } from "../types";

interface ImpactDialogProps {
  open: boolean;
  onClose: () => void;
  node: TraceabilityNode | null;
  data: ProjectTraceability;
  onJumpToNode?: (nodeId: string) => void;
}

const TYPE_LABEL: Record<TraceabilityNode["type"], string> = {
  requirement: "Requirement",
  user_story: "User Story",
  acceptance_criteria: "Acceptance Criterion",
  test_case: "Test Case",
  test_script: "Test Script",
};

const TYPE_ICON: Record<TraceabilityNode["type"], typeof FileText> = {
  requirement: FileText,
  user_story: FileText,
  acceptance_criteria: ListChecks,
  test_case: CheckSquare,
  test_script: Code2,
};

export function ImpactDialog({ open, onClose, node, data, onJumpToNode }: ImpactDialogProps) {
  const report: ImpactReport | null = useMemo(
    () => (open && node ? computeImpact(node.id, data) : null),
    [open, node, data],
  );

  if (!open || !node || !report) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-border bg-gradient-to-r from-primary/5 to-transparent">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded bg-primary/10">
              <Activity className="w-4 h-4 text-primary" />
            </div>
            <div>
              <div className="font-semibold text-sm">Impact Analysis</div>
              <div className="text-[11px] text-muted-foreground">
                {TYPE_LABEL[report.rootType]} · {report.rootLabel}
              </div>
            </div>
          </div>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* Summary */}
        <div className="grid grid-cols-5 gap-2 px-5 py-3 border-b border-border bg-muted/20">
          <SumStat label="Total" value={report.totalAffected} icon={<Target className="w-3.5 h-3.5" />} />
          <SumStat label="Stories" value={report.impactedStories.length} icon={<FileText className="w-3.5 h-3.5 text-blue-500" />} />
          <SumStat label="ACs" value={report.impactedAcs.length} icon={<ListChecks className="w-3.5 h-3.5 text-cyan-500" />} />
          <SumStat label="TCs" value={report.impactedTestCases.length} icon={<CheckSquare className="w-3.5 h-3.5 text-emerald-500" />} />
          <SumStat label="Scripts" value={report.impactedScripts.length} icon={<Code2 className="w-3.5 h-3.5 text-amber-500" />} />
        </div>

        {(report.defectsAffected > 0 || report.unautomatedAffected > 0) && (
          <div className="flex flex-wrap items-center gap-3 px-5 py-2 border-b border-border text-xs bg-amber-50/40 dark:bg-amber-900/10">
            {report.defectsAffected > 0 && (
              <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                <AlertTriangle className="w-3.5 h-3.5" /> {report.defectsAffected} open defect{report.defectsAffected === 1 ? "" : "s"} on impacted TCs
              </span>
            )}
            {report.unautomatedAffected > 0 && (
              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5" /> {report.unautomatedAffected} impacted TC{report.unautomatedAffected === 1 ? "" : "s"} not automated
              </span>
            )}
          </div>
        )}

        {/* Recommendations */}
        {report.recommendations.length > 0 && (
          <div className="px-5 py-3 border-b border-border">
            <div className="flex items-center gap-1.5 mb-1.5">
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              <span className="text-xs font-semibold uppercase tracking-wide">Recommendations</span>
            </div>
            <ul className="space-y-1 text-sm">
              {report.recommendations.map((r, i) => (
                <li key={i} className="text-foreground/90 leading-relaxed">• {r}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Buckets */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <Bucket title="Impacted User Stories" items={report.impactedStories} type="user_story" onJump={onJumpToNode} />
          <Bucket title="Impacted Acceptance Criteria" items={report.impactedAcs} type="acceptance_criteria" onJump={onJumpToNode} />
          <Bucket title="Impacted Test Cases" items={report.impactedTestCases} type="test_case" onJump={onJumpToNode} />
          <Bucket title="Impacted Test Scripts" items={report.impactedScripts} type="test_script" onJump={onJumpToNode} />
        </div>
      </div>
    </div>
  );
}

function SumStat({ label, value, icon }: { label: string; value: number; icon: React.ReactNode }) {
  return (
    <div className="rounded border border-border bg-background p-2 text-center">
      <div className="flex items-center justify-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="text-lg font-bold tabular-nums mt-0.5">{value}</div>
    </div>
  );
}

function Bucket({
  title, items, type, onJump,
}: {
  title: string;
  items: ImpactedItem[];
  type: TraceabilityNode["type"];
  onJump?: (id: string) => void;
}) {
  if (items.length === 0) return null;
  const Icon = TYPE_ICON[type];
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <Icon className="w-3.5 h-3.5 text-muted-foreground" />
        <span className="text-xs font-semibold uppercase tracking-wide">{title}</span>
        <span className="text-[10px] text-muted-foreground">({items.length})</span>
      </div>
      <ul className="space-y-1 max-h-44 overflow-y-auto pr-1">
        {items.map((it) => (
          <li
            key={it.node.id}
            className={cn(
              "flex items-center gap-2 px-2 py-1.5 rounded border border-border text-xs hover:bg-muted/30",
              it.source === "kb" && "border-purple-300/40 bg-purple-50/40 dark:bg-purple-900/10",
            )}
          >
            <span className="text-[10px] tabular-nums text-muted-foreground w-7">d{it.depth}</span>
            <span className="flex-1 truncate">{it.node.label}</span>
            <span className="text-[10px] text-muted-foreground">{it.reason}</span>
            {onJump && (
              <button
                onClick={() => onJump(it.node.id)}
                className="text-[10px] underline opacity-60 hover:opacity-100"
              >
                open
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
