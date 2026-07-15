"use client";

import { useMemo } from "react";
import { Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ImpactedTestCase, GeneratedTestCase } from "../types";

interface MinimumViableTestPackPanelProps {
  impactedTestCases: ImpactedTestCase[];
  generatedTestCases: GeneratedTestCase[];
}

interface TreeNode {
  nodeKey: string;
  testCaseId: string;
  title: string;
  priority: string;
  planPriorityRank?: number;
  planPriorityScore?: number;
  summary?: string;
  priorityReason?: string;
}

const PRIORITY_COLORS = {
  Mandatory: { bg: "bg-red-50", text: "text-red-800", border: "border-red-200", badge: "bg-red-100 text-red-700" },
  High:      { bg: "bg-orange-50", text: "text-orange-800", border: "border-orange-200", badge: "bg-orange-100 text-orange-700" },
  Medium:    { bg: "bg-amber-50", text: "text-amber-800", border: "border-amber-200", badge: "bg-amber-100 text-amber-700" },
  Low:       { bg: "bg-yellow-50", text: "text-yellow-800", border: "border-yellow-200", badge: "bg-yellow-100 text-yellow-700" },
} as const;

const IMPACTED_PRIORITY_ORDER = ["Mandatory", "High", "Medium"] as const;

const ORIGINAL_PRIORITY_SIGNAL: Record<string, number> = {
  Mandatory: 1,
  High: 0.75,
  Medium: 0.5,
};

function deriveDefectSignal(defectCount: number): number {
  if (defectCount <= 0) return 0;
  if (defectCount === 1) return 0.5;
  if (defectCount <= 3) return 0.8;
  return 1;
}

function deriveImpactClosenessSignal(testCase: ImpactedTestCase): number {
  if (typeof testCase.impact_score === "number" && Number.isFinite(testCase.impact_score)) {
    return Math.max(0, Math.min(1, testCase.impact_score));
  }
  if (testCase.impact_level === "High") return 0.85;
  if (testCase.impact_level === "Medium") return 0.6;
  return 0.35;
}

function computePlanPriorityScore(testCase: ImpactedTestCase): number {
  const originalPrioritySignal = ORIGINAL_PRIORITY_SIGNAL[testCase.priority] ?? 0;
  const defectSignal = deriveDefectSignal(testCase.linked_defect_ids?.length ?? 0);
  const impactClosenessSignal = deriveImpactClosenessSignal(testCase);

  const score =
    originalPrioritySignal * 0.55 +
    defectSignal * 0.2 +
    impactClosenessSignal * 0.25;

  return Number(score.toFixed(3));
}

function sortPrioritizedPlanCases(testCases: ImpactedTestCase[]): ImpactedTestCase[] {
  const priorityRank = new Map<string, number>(IMPACTED_PRIORITY_ORDER.map((value, index) => [value, index]));

  return [...testCases].sort((a, b) => {
    const tierDiff = (priorityRank.get(a.priority) ?? 999) - (priorityRank.get(b.priority) ?? 999);
    if (tierDiff !== 0) return tierDiff;

    const planPriorityScoreDiff = computePlanPriorityScore(b) - computePlanPriorityScore(a);
    if (planPriorityScoreDiff !== 0) return planPriorityScoreDiff;

    const priorityScoreDiff = (b.priority_score ?? 0) - (a.priority_score ?? 0);
    if (priorityScoreDiff !== 0) return priorityScoreDiff;

    const impactScoreDiff = (b.impact_score ?? 0) - (a.impact_score ?? 0);
    if (impactScoreDiff !== 0) return impactScoreDiff;

    return a.test_case_id.localeCompare(b.test_case_id);
  });
}

// ── Single test-case row ─────────────────────────────────────────────────────
function TestRow({ node }: { node: TreeNode }) {
  const colors = PRIORITY_COLORS[node.priority as keyof typeof PRIORITY_COLORS] ?? PRIORITY_COLORS.Low;
  return (
    <div
      className={cn(
        "flex items-start gap-2 px-2.5 py-1.5 rounded-md border transition-colors hover:bg-muted/40",
        colors.border,
      )}
    >
      <span className={cn("inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold flex-shrink-0 mt-0.5", colors.badge)}>
        {node.testCaseId}
      </span>
      {typeof node.planPriorityRank === "number" && (
        <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold flex-shrink-0 mt-0.5 border border-primary/30 bg-primary/10 text-primary">
          #{node.planPriorityRank}
        </span>
      )}
      <div className="flex-1 min-w-0">
        <span
          className="block text-xs text-foreground truncate"
          title={node.summary ? `${node.title}\n\n${node.summary}` : node.title}
        >
          {node.title}
        </span>
        {node.priorityReason && (
          <span className="block text-[11px] text-muted-foreground line-clamp-1 mt-0.5" title={node.priorityReason}>
            {node.priorityReason}
          </span>
        )}
      </div>
    </div>
  );
}


// ── Main component ────────────────────────────────────────────────────────────
export function MinimumViableTestPackPanel({
  impactedTestCases,
  generatedTestCases,
}: MinimumViableTestPackPanelProps) {
  const prioritizedPlanCases = useMemo(
    () =>
      sortPrioritizedPlanCases(
        impactedTestCases.filter(
        (tc) =>
          (tc.priority === "Mandatory" || tc.priority === "High" || tc.priority === "Medium") &&
          !tc.excluded_from_primary_regression
        )
      ),
    [impactedTestCases]
  );

  const impactedNodes = useMemo<TreeNode[]>(
    () =>
      prioritizedPlanCases.map((tc, index) => ({
        nodeKey: `impacted:${tc.test_case_id}`,
        testCaseId: tc.test_case_id,
        title: tc.test_case_title,
        priority: tc.priority,
        planPriorityRank: tc.priority_rank ?? index + 1,
        planPriorityScore: computePlanPriorityScore(tc),
        summary: tc.test_case_summary || tc.test_case_scenario || tc.test_case_description || tc.impact_reason,
        priorityReason: tc.priority_reason,
      })),
    [prioritizedPlanCases]
  );

  const generatedNodes = useMemo<TreeNode[]>(
    () =>
      generatedTestCases.map((tc) => ({
        nodeKey: `generated:${tc.test_case_id}`,
        testCaseId: tc.test_case_id,
        title: tc.test_case_title,
        priority: tc.priority,
        summary: tc.description || tc.expected_result,
        planPriorityRank: tc.priority_rank,
        priorityReason: tc.priority_reason,
      })),
    [generatedTestCases]
  );

  const impactedTotal = impactedNodes.length;
  const generatedTotal = generatedNodes.length;
  const totalTests = impactedTotal + generatedTotal;

  return (
    <div className="flex-1 min-w-0 flex flex-col gap-4">

      <div className="rounded-xl border bg-primary/5 px-4 py-3">
        <p className="text-sm font-semibold text-foreground mb-1">How this prioritized test plan is derived</p>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Tests are ranked for execution order using release risk, linked defects, existing test priority, change closeness, and quick-signal value.
          Impact score is kept separate; this plan focuses only on what should run first.
        </p>
      </div>

        {/* Root Node */}
      <div className="flex justify-center">
          <div className="flex items-center gap-2 px-5 py-2.5 rounded-xl border-2 border-primary/30 bg-gradient-to-r from-primary/5 to-violet-500/5 shadow-sm">
            <Zap className="w-4 h-4 text-primary" />
            <span className="font-bold text-sm text-foreground">Prioritized Test Plan</span>
            <Badge variant="secondary" className="text-xs ml-1">{totalTests} tests</Badge>
          </div>
      </div>

        {/* Y-Connector: root → two branches */}
      <div className="relative h-8">
          {/* Vertical from root center */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-px h-4 bg-border" />
          {/* Horizontal spread */}
          <div className="absolute top-4 left-[25%] right-[25%] h-px bg-border" />
          {/* Vertical down to left branch */}
          <div className="absolute top-4 left-[25%] w-px h-4 bg-red-300" />
          {/* Vertical down to right branch */}
          <div className="absolute top-4 right-[25%] w-px h-4 bg-green-400" />
      </div>

        {/* Two-column panels */}
      <div className="grid grid-cols-2 gap-4">

          {/* Left: Impacted Tests */}
          <div className="flex flex-col rounded-xl border-2 border-red-200 overflow-hidden">
            <div className="flex items-center gap-2 px-3 py-2 bg-gradient-to-r from-red-50 to-orange-50 border-b border-red-200">
              <span className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0" />
              <span className="text-sm font-semibold text-red-800">Impacted Tests</span>
              <span className="ml-auto text-xs text-red-600 font-medium">{impactedTotal}</span>
            </div>
            <div className="p-3 space-y-2 overflow-y-auto max-h-[520px] bg-white/50">
              {impactedNodes.length > 0 ? (
                impactedNodes.map((node) => <TestRow key={node.nodeKey} node={node} />)
              ) : (
                <p className="text-xs text-muted-foreground text-center py-8">No impacted tests in prioritized range</p>
              )}
            </div>
          </div>

          {/* Right: New Tests */}
          <div className="flex flex-col rounded-xl border-2 border-green-200 overflow-hidden">
            <div className="flex items-center gap-2 px-3 py-2 bg-gradient-to-r from-green-50 to-emerald-50 border-b border-green-200">
              <span className="w-2 h-2 rounded-full bg-green-500 flex-shrink-0" />
              <span className="text-sm font-semibold text-green-800">New Tests</span>
              <span className="ml-auto text-xs text-green-600 font-medium">{generatedTotal}</span>
            </div>
            <div className="p-3 space-y-1.5 overflow-y-auto max-h-[520px] bg-white/50">
              {generatedNodes.length > 0 ? (
                generatedNodes.map((node) => <TestRow key={node.nodeKey} node={node} />)
              ) : (
                <p className="text-xs text-muted-foreground text-center py-8">No new tests generated</p>
              )}
            </div>
          </div>
        </div>
    </div>
  );
}


