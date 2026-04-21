"use client";

import { useState, useMemo } from "react";
import { GitMerge, GitBranch, Check, X, ChevronDown, ChevronRight, AlertTriangle, CheckCircle2, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { findSimilarTestCases } from "../utils/testSimilarity";
import type { TraceabilityNode, SimilarTestGroup } from "../types";

interface SimilarTestsPanelProps {
  testCases: TraceabilityNode[];
  onMerge?: (group: SimilarTestGroup, action: "merge" | "keep") => void;
  onMergeAll?: (groups: SimilarTestGroup[]) => void;
}

export function SimilarTestsPanel({ testCases, onMerge, onMergeAll }: SimilarTestsPanelProps) {
  const [threshold, setThreshold] = useState(0.75);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [handledGroups, setHandledGroups] = useState<Set<string>>(new Set());

  const similarGroups = useMemo(() => findSimilarTestCases(testCases, threshold), [testCases, threshold]);
  const pendingGroups = useMemo(() => similarGroups.filter(g => !handledGroups.has(g.groupId)), [similarGroups, handledGroups]);

  const toggleGroup = (groupId: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      next.has(groupId) ? next.delete(groupId) : next.add(groupId);
      return next;
    });
  };

  const handleDecision = (group: SimilarTestGroup, action: "merge" | "keep") => {
    setHandledGroups(prev => new Set(prev).add(group.groupId));
    onMerge?.(group, action);
  };

  const getTestCase = (id: string) => testCases.find(tc => tc.id === id);

  const potentialReduction = useMemo(() => {
    const totalDuplicates = similarGroups.reduce((sum, g) => sum + g.testCaseIds.length - 1, 0);
    return {
      before: testCases.length,
      after: testCases.length - totalDuplicates,
      percentage: testCases.length > 0 ? Math.round((totalDuplicates / testCases.length) * 100) : 0,
    };
  }, [testCases.length, similarGroups]);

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
            <p className="text-sm text-muted-foreground mt-1">Found {similarGroups.length} groups of similar tests</p>
          </div>
          <div className="flex items-center gap-3">
            <label className="text-xs text-muted-foreground">Similarity: {Math.round(threshold * 100)}%</label>
            <input type="range" min={0.5} max={0.95} step={0.05} value={threshold} onChange={(e) => setThreshold(parseFloat(e.target.value))} className="w-24" />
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
              <p className="text-xs text-muted-foreground">After Merge</p>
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
          similarGroups.map(group => {
            const isExpanded = expandedGroups.has(group.groupId);
            const isHandled = handledGroups.has(group.groupId);
            const groupTests = group.testCaseIds.map(id => getTestCase(id)).filter(Boolean) as TraceabilityNode[];

            return (
              <div key={group.groupId} className={cn("rounded-xl border transition-colors", isHandled ? "border-green-200 bg-green-50/50" : "border-border bg-card")}>
                <div className="flex items-center gap-3 p-4 cursor-pointer" onClick={() => toggleGroup(group.groupId)}>
                  <button className="shrink-0">{isExpanded ? <ChevronDown className="w-5 h-5 text-muted-foreground" /> : <ChevronRight className="w-5 h-5 text-muted-foreground" />}</button>
                  <GitBranch className="w-5 h-5 text-primary shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{group.mergedTitle || "Similar Tests"}</span>
                      <span className={cn("text-xs px-2 py-0.5 rounded-full font-medium", group.similarityScore >= 0.9 ? "bg-red-100 text-red-700" : group.similarityScore >= 0.8 ? "bg-amber-100 text-amber-700" : "bg-blue-100 text-blue-700")}>
                        {Math.round(group.similarityScore * 100)}% similar
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">{group.testCaseIds.length} tests</p>
                  </div>
                  {isHandled ? <CheckCircle2 className="w-5 h-5 text-green-500" /> : <AlertTriangle className="w-5 h-5 text-amber-500" />}
                </div>

                {isExpanded && (
                  <div className="px-4 pb-4 border-t border-border/50">
                    <div className="space-y-2 py-3">
                      {groupTests.map((tc, i) => (
                        <div key={tc.id} className={cn("flex items-start gap-3 p-3 rounded-lg", i === 0 ? "bg-primary/5 border border-primary/20" : "bg-muted/30")}>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-mono text-muted-foreground">{tc.id}</span>
                              {i === 0 && <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/20 text-primary font-medium">CANONICAL</span>}
                            </div>
                            <p className="text-sm mt-1">{tc.label}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                    {!isHandled && (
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
            <Button variant="outline" size="sm" onClick={() => pendingGroups.forEach(g => handleDecision(g, "keep"))}>Skip All</Button>
            <Button size="sm" onClick={() => { onMergeAll?.(pendingGroups); pendingGroups.forEach(g => setHandledGroups(prev => new Set(prev).add(g.groupId))); }}>Apply All Merges</Button>
          </div>
        </div>
      )}
    </div>
  );
}
