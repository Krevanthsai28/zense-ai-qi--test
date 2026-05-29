"use client";

import { useMemo, useState } from "react";
import { GitMerge, GitBranch, X, ChevronDown, ChevronRight, AlertTriangle, CheckCircle2, Layers, Undo2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { findSimilarTestCases } from "../utils/testSimilarity";
import { useSimilarMerges } from "../hooks/useSimilarMerges";
import { toast } from "sonner";
import type { TraceabilityNode, SimilarTestGroup } from "../types";

interface SimilarTestsPanelProps {
  testCases: TraceabilityNode[];
  projectId: string;
  /** Fired after every persisted decision so the parent can refresh derived views. */
  onDecision?: (group: SimilarTestGroup, action: "merge" | "keep") => void;
}

export function SimilarTestsPanel({ testCases, projectId, onDecision }: SimilarTestsPanelProps) {
  const [threshold, setThreshold] = useState(0.75);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const merges = useSimilarMerges(projectId);

  const similarGroups = useMemo(() => findSimilarTestCases(testCases, threshold), [testCases, threshold]);

  const groupsWithStatus = useMemo(
    () =>
      similarGroups.map((g) => ({
        group: g,
        decision: merges.isHandled(g),
      })),
    [similarGroups, merges],
  );

  const pendingGroups = useMemo(
    () => groupsWithStatus.filter((g) => g.decision === null).map((g) => g.group),
    [groupsWithStatus],
  );

  const handledCount = groupsWithStatus.length - pendingGroups.length;

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const handleDecision = (group: SimilarTestGroup, action: "merge" | "keep") => {
    merges.decide(group, action);
    onDecision?.(group, action);
    if (action === "merge") {
      const n = group.testCaseIds.length - 1;
      toast.success(`Merged ${n} duplicate${n === 1 ? "" : "s"} into canonical TC`, {
        action: {
          label: "Undo",
          onClick: () => merges.undo(group),
        },
      });
    } else {
      toast.info("Kept as separate tests");
    }
  };

  const handleUndo = (group: SimilarTestGroup) => {
    merges.undo(group);
    toast.info("Decision reverted");
  };

  const getTestCase = (id: string) => testCases.find((tc) => tc.id === id);

  // Survivor heuristic — rank TCs in the group by suitability to be canonical.
  // 1. priority (P1 > P2 > P3 > P4)
  // 2. completeness (has steps + expectedResult)
  // 3. qualityScore
  // 4. number of approval (approved > pending)
  const rankSurvivor = (tc: TraceabilityNode): number => {
    const m = tc.metadata ?? {};
    let score = 0;
    const p = (m.priority ?? "").toUpperCase();
    if (p === "P1" || p === "CRITICAL" || p === "HIGH") score += 1000;
    else if (p === "P2" || p === "MEDIUM") score += 750;
    else if (p === "P3") score += 500;
    else if (p === "P4" || p === "LOW") score += 250;
    if (m.steps && m.steps.length > 0) score += 100;
    if (m.expectedResult) score += 50;
    if (typeof m.qualityScore === "number") score += m.qualityScore;
    if (m.approvalState === "approved") score += 75;
    return score;
  };

  const survivorReason = (tc: TraceabilityNode): string => {
    const m = tc.metadata ?? {};
    const reasons: string[] = [];
    if (m.priority) reasons.push(`Priority ${m.priority}`);
    if (m.steps && m.steps.length > 0) reasons.push(`${m.steps.length} steps`);
    if (typeof m.qualityScore === "number") reasons.push(`Quality ${m.qualityScore}`);
    if (m.approvalState === "approved") reasons.push("Approved");
    return reasons.length > 0 ? reasons.join(" · ") : "Most complete";
  };

  const potentialReduction = useMemo(() => {
    const totalDuplicates = pendingGroups.reduce((sum, g) => sum + g.testCaseIds.length - 1, 0);
    return {
      before: testCases.length,
      after: testCases.length - totalDuplicates,
      percentage: testCases.length > 0 ? Math.round((totalDuplicates / testCases.length) * 100) : 0,
    };
  }, [testCases.length, pendingGroups]);

  if (testCases.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center p-8">
        <Layers className="w-12 h-12 text-muted-foreground/30 mb-4" />
        <h3 className="text-lg font-medium">No test cases available</h3>
        <p className="text-sm text-muted-foreground mt-1">Run CaseGeni to generate test cases first</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-border">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-semibold flex items-center gap-2">
              <GitMerge className="w-5 h-5 text-primary" />
              Similar Test Detection
            </h3>
            <p className="text-sm text-muted-foreground mt-1">
              {similarGroups.length} groups • {pendingGroups.length} pending • {handledCount} decided
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="text-xs text-muted-foreground">Similarity: {Math.round(threshold * 100)}%</label>
            <input type="range" min={0.5} max={0.95} step={0.05} value={threshold} onChange={(e) => setThreshold(parseFloat(e.target.value))} className="w-24" />
            {Object.keys(merges.records).length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 h-7"
                onClick={() => {
                  merges.clearAll();
                  toast.info("All similarity decisions reset");
                }}
                title="Reset all merge decisions"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset all
              </Button>
            )}
          </div>
        </div>
        {similarGroups.length > 0 && (
          <div className="grid grid-cols-3 gap-4">
            <div className="rounded-lg border border-border bg-card p-3 text-center">
              <p className="text-2xl font-bold">{potentialReduction.before}</p>
              <p className="text-xs text-muted-foreground">Current Tests</p>
            </div>
            <div className="rounded-lg border border-border bg-card p-3 text-center">
              <p className="text-2xl font-bold text-green-600">{potentialReduction.after}</p>
              <p className="text-xs text-muted-foreground">After Pending Merges</p>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30 p-3 text-center">
              <p className="text-2xl font-bold text-amber-600">{potentialReduction.percentage}%</p>
              <p className="text-xs text-amber-600/70">Reduction</p>
            </div>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {similarGroups.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 text-center">
            <CheckCircle2 className="w-12 h-12 text-green-500/50 mb-4" />
            <h4 className="font-medium">No duplicates found</h4>
            <p className="text-sm text-muted-foreground mt-1">Your test cases are unique at {Math.round(threshold * 100)}% similarity</p>
          </div>
        ) : (
          groupsWithStatus.map(({ group, decision }) => {
            const isExpanded = expandedGroups.has(group.groupId);
            const groupTests = (group.testCaseIds.map((id) => getTestCase(id)).filter(Boolean) as TraceabilityNode[])
              .slice()
              .sort((a, b) => rankSurvivor(b) - rankSurvivor(a));

            return (
              <div
                key={group.groupId}
                className={cn(
                  "rounded-xl border transition-colors",
                  decision === "merge" && "border-green-200 bg-green-50/50 dark:border-green-800 dark:bg-green-950/20",
                  decision === "keep" && "border-blue-200 bg-blue-50/50 dark:border-blue-800 dark:bg-blue-950/20",
                  !decision && "border-border bg-card",
                )}
              >
                <div className="flex items-center gap-3 p-4 cursor-pointer" onClick={() => toggleGroup(group.groupId)}>
                  <button className="shrink-0">{isExpanded ? <ChevronDown className="w-5 h-5 text-muted-foreground" /> : <ChevronRight className="w-5 h-5 text-muted-foreground" />}</button>
                  <GitBranch className="w-5 h-5 text-primary shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{group.mergedTitle || "Similar Tests"}</span>
                      <span className={cn("text-xs px-2 py-0.5 rounded-full font-medium", group.similarityScore >= 0.9 ? "bg-red-100 text-red-700" : group.similarityScore >= 0.8 ? "bg-amber-100 text-amber-700" : "bg-blue-100 text-blue-700")}>
                        {Math.round(group.similarityScore * 100)}% similar
                      </span>
                      {decision === "merge" && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-200 text-green-800 font-medium uppercase">Merged</span>
                      )}
                      {decision === "keep" && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-200 text-blue-800 font-medium uppercase">Kept</span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">{group.testCaseIds.length} tests</p>
                  </div>
                  {decision ? <CheckCircle2 className="w-5 h-5 text-green-500" /> : <AlertTriangle className="w-5 h-5 text-amber-500" />}
                </div>

                {isExpanded && (
                  <div className="px-4 pb-4 border-t border-border/50">
                    <div className="space-y-2 py-3">
                      {groupTests.map((tc, i) => (
                        <div key={tc.id} className={cn("flex items-start gap-3 p-3 rounded-lg", i === 0 ? "bg-primary/5 border border-primary/20" : "bg-muted/30")}>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-mono text-muted-foreground">{tc.id}</span>
                              {i === 0 && (
                                <>
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/20 text-primary font-medium">SURVIVOR</span>
                                  <span className="text-[10px] text-muted-foreground" title="Why this TC is recommended as the canonical">
                                    {survivorReason(tc)}
                                  </span>
                                </>
                              )}
                              {i > 0 && decision === "merge" && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground line-through">Hidden</span>
                              )}
                              {tc.metadata?.priority && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono">
                                  {tc.metadata.priority}
                                </span>
                              )}
                            </div>
                            <p className="text-sm mt-1">{tc.label}</p>
                            {tc.metadata?.steps && tc.metadata.steps.length > 0 && (
                              <p className="text-xs text-muted-foreground mt-1">
                                {tc.metadata.steps.length} step{tc.metadata.steps.length !== 1 ? "s" : ""}
                                {tc.metadata.expectedResult ? " · has expected result" : ""}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    {decision ? (
                      <div className="flex gap-2 mt-4 pt-3 border-t border-border/50">
                        <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); handleUndo(group); }} className="flex-1 gap-1.5">
                          <Undo2 className="w-4 h-4" />
                          Undo decision
                        </Button>
                      </div>
                    ) : (
                      <div className="flex gap-2 mt-4 pt-3 border-t border-border/50">
                        <Button size="sm" onClick={(e) => { e.stopPropagation(); handleDecision(group, "merge"); }} className="flex-1 gap-1.5">
                          <GitMerge className="w-4 h-4" />Merge
                        </Button>
                        <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); handleDecision(group, "keep"); }} className="flex-1 gap-1.5">
                          <X className="w-4 h-4" />Keep Separate
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {pendingGroups.length > 0 && (
        <div className="p-4 border-t border-border flex items-center justify-between bg-muted/30">
          <p className="text-sm text-muted-foreground">{pendingGroups.length} group(s) pending</p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                pendingGroups.forEach((g) => merges.decide(g, "keep"));
                toast.info(`Kept ${pendingGroups.length} group(s) as separate`);
              }}
            >
              Skip All
            </Button>
            <Button
              size="sm"
              onClick={() => {
                pendingGroups.forEach((g) => merges.decide(g, "merge"));
                toast.success(`Merged ${pendingGroups.length} group(s)`);
              }}
            >
              Apply All Merges
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
