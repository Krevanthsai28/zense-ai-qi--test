"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Traceability, TestCase } from "../types";

interface TraceabilityPanelProps {
  traceability: Traceability;
  testCases: TestCase[];
  sourceIssueKeys?: string[];
}

function priorityBadgeClass(priority: string) {
  if (priority === "P0") return "bg-purple-50 text-purple-600";
  if (priority === "P1") return "bg-red-50 text-red-600";
  if (priority === "P2") return "bg-amber-50 text-amber-600";
  if (priority === "P3") return "bg-yellow-50 text-yellow-600";
  return "bg-gray-50 text-gray-500";
}

export function TraceabilityPanel({ traceability, testCases, sourceIssueKeys }: TraceabilityPanelProps) {
  const { matrix, summary } = traceability;

  // Build story_id → Jira key map using first-appearance order in the matrix
  const jiraKeyByStoryId = useMemo<Map<string, string>>(() => {
    if (!sourceIssueKeys?.length) return new Map();
    const seen: string[] = [];
    for (const row of matrix) {
      if (row.story_id && !seen.includes(row.story_id)) seen.push(row.story_id);
    }
    const map = new Map<string, string>();
    seen.forEach((id, idx) => {
      if (sourceIssueKeys[idx]) map.set(id, sourceIssueKeys[idx]);
    });
    return map;
  }, [matrix, sourceIssueKeys]);
  const pct = summary?.traceability_coverage_percent ?? 0;
  const totalAcs = summary?.total_acs ?? 0;
  const coveredAcs = summary?.covered_acs ?? 0;
  const uncovered = summary?.uncovered_count ?? 0;

  // Track which AC row's popup is open (by index), null = closed
  const [openRow, setOpenRow] = useState<number | null>(null);
  // Track which test case is expanded inside the popup
  const [expandedTestId, setExpandedTestId] = useState<string | null>(null);
  // Toggle for showing removed (optimized-out) test cases
  const [showRemoved, setShowRemoved] = useState(false);
  // Ref to the container so the popup stays within the white space
  const containerRef = useRef<HTMLDivElement>(null);
  // Ref to the popup for outside-click detection
  const popupRef = useRef<HTMLDivElement>(null);

  // Resolve test case IDs to full test case objects.
  // Also includes any live testCases that share the row's ac_id (e.g. manually copied TCs).
  const getTestCasesForRow = (mappedIds: string[], acId?: string): TestCase[] => {
    if (!testCases?.length) return [];
    const idSet = new Set(mappedIds ?? []);
    return testCases.filter(
      (tc) => idSet.has(tc.test_case_id) || (acId && tc.ac_id === acId),
    );
  };

  const activeRow = openRow !== null ? matrix[openRow] : null;
  const activeTests = activeRow ? getTestCasesForRow(activeRow.mapped_test_cases ?? [], activeRow.ac_id) : [];
  const removedTests = activeRow?.removed_test_cases ?? [];

  const handleOpen = (rowIndex: number) => {
    if (openRow === rowIndex) {
      closePopup();
      return;
    }
    setOpenRow(rowIndex);
    setExpandedTestId(null);
    setShowRemoved(false);
  };

  const closePopup = useCallback(() => {
    setOpenRow(null);
    setExpandedTestId(null);
    setShowRemoved(false);
  }, []);

  // Close on Escape
  useEffect(() => {
    if (openRow === null) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePopup();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [openRow, closePopup]);

  return (
    <div ref={containerRef} className="relative space-y-6">
      {/* Summary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: "Total ACs", value: totalAcs, color: "text-foreground" },
          { label: "Covered", value: coveredAcs, color: "text-green-600" },
          { label: "Uncovered", value: uncovered, color: "text-red-600" },
          {
            label: "Coverage",
            value: `${pct.toFixed(1)}%`,
            color: pct >= 80 ? "text-green-600" : pct >= 60 ? "text-yellow-600" : "text-red-600",
          },
        ].map(({ label, value, color }) => (
          <div key={label} className="rounded-xl border border-border bg-card p-4 text-center">
            <p className={cn("text-2xl font-semibold", color)}>{value}</p>
            <p className="text-xs text-muted-foreground mt-1">{label}</p>
          </div>
        ))}
      </div>

      {/* Coverage bar */}
      <div className="space-y-2">
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">AC Coverage</span>
          <span className="font-medium">{pct.toFixed(1)}%</span>
        </div>
        <div className="h-3 rounded-full bg-muted overflow-hidden">
          <div
            className={cn(
              "h-full rounded-full transition-all duration-700",
              pct >= 80 ? "bg-green-500" : pct >= 60 ? "bg-yellow-500" : "bg-red-500",
            )}
            style={{ width: `${Math.min(pct, 100)}%` }}
          />
        </div>
      </div>

      {/* Matrix table */}
      <div className="rounded-xl border border-border overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted/50 border-b border-border">
              <th className="px-3 py-2.5 text-left font-medium text-muted-foreground">Jira Story</th>
              <th className="px-3 py-2.5 text-left font-medium text-muted-foreground">AC-ID</th>
              <th className="px-3 py-2.5 text-left font-medium text-muted-foreground">Acceptance Criteria</th>
              <th className="px-3 py-2.5 text-center font-medium text-muted-foreground">Tests</th>
              <th className="px-3 py-2.5 text-center font-medium text-muted-foreground">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {matrix.map((row, i) => {
              const isCovered = row.coverage === "Covered";
              // Count live TCs for this AC (includes copies/manually added TCs with same ac_id)
              const liveTests = getTestCasesForRow(row.mapped_test_cases ?? [], row.ac_id);
              const testCount = liveTests.length;
              const removedCount = Array.isArray(row.removed_test_cases) ? row.removed_test_cases.length : 0;

              return (
                <tr key={i} className={cn("hover:bg-muted/20 transition-colors", openRow === i && "bg-primary/5")}>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {jiraKeyByStoryId.has(row.story_id) ? (
                      <span className="font-mono text-xs font-semibold text-primary">
                        {jiraKeyByStoryId.get(row.story_id)}
                      </span>
                    ) : (
                      <span className="font-mono text-xs text-muted-foreground">{row.story_id}</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground whitespace-nowrap">
                    {row.ac_id}
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">
                    {row.ac_text}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    {testCount > 0 ? (
                      <button
                        onClick={() => handleOpen(i)}
                        className={cn(
                          "inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-sm font-medium transition-colors cursor-pointer",
                          openRow === i
                            ? "bg-primary text-primary-foreground"
                            : "bg-primary/10 text-primary hover:bg-primary/20",
                        )}
                      >
                        {testCount}
                        {removedCount > 0 && (
                          <span className={cn(
                            "text-[10px] opacity-70",
                            openRow === i ? "text-primary-foreground" : "text-muted-foreground",
                          )}>
                            +{removedCount}
                          </span>
                        )}
                      </button>
                    ) : (
                      <span className="text-muted-foreground font-medium">0</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <span
                      className={cn(
                        "px-2 py-0.5 rounded-full text-xs font-medium",
                        isCovered ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700",
                      )}
                    >
                      {row.coverage ?? "Gap"}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Floating popup — stays within the white content area */}
      {activeRow && (
        <>
          {/* Invisible click-away layer */}
          <div
            className="absolute inset-0 z-40"
            onClick={closePopup}
          />
          {/* Centered popup card */}
          <div
            ref={popupRef}
            className="absolute z-50 inset-x-6 top-1/2 -translate-y-1/2 flex flex-col bg-card border border-border rounded-xl shadow-2xl animate-in fade-in zoom-in-95 duration-200"
            style={{ maxHeight: "min(520px, 72%)" }}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2.5 border-b border-border shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-indigo-50 text-indigo-600 shrink-0">
                  {activeRow.ac_id}
                </span>
                <span className="text-sm font-medium">Test Cases</span>
                <span className="text-xs text-muted-foreground">
                  ({activeTests.length} kept
                  {removedTests.length > 0 ? `, ${removedTests.length} optimized out` : ""})
                </span>
              </div>
              <button
                onClick={closePopup}
                className="p-1.5 rounded-md hover:bg-muted transition-colors shrink-0"
                aria-label="Close"
              >
                <X className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>

            {/* AC description */}
            <div className="px-4 py-2 border-b border-border/50 shrink-0">
              <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">{activeRow.ac_text}</p>
            </div>

            {/* Scrollable test case list */}
            <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1.5">
              {/* Active test cases */}
              {activeTests.map((tc) => {
                const isExpanded = expandedTestId === tc.test_case_id;
                return (
                  <div
                    key={tc.test_case_id}
                    className={cn(
                      "rounded-lg border transition-colors",
                      isExpanded ? "border-primary/30 bg-primary/[0.02]" : "border-border",
                    )}
                  >
                    {/* Collapsed row */}
                    <button
                      onClick={() => setExpandedTestId(isExpanded ? null : tc.test_case_id)}
                      className="w-full flex items-center gap-2 p-2.5 text-left hover:bg-muted/30 transition-colors rounded-lg"
                    >
                      <ChevronRight className={cn(
                        "w-3 h-3 text-muted-foreground shrink-0 transition-transform",
                        isExpanded && "rotate-90",
                      )} />
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 shrink-0">
                        {tc.test_case_id}
                      </span>
                      <span className="text-xs truncate flex-1">{tc.title}</span>
                      <span className={cn("px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0", priorityBadgeClass(tc.priority))}>
                        {tc.priority}
                      </span>
                    </button>

                    {/* Expanded details */}
                    {isExpanded && (
                      <div className="px-3 pb-2.5 pt-0 ml-5 space-y-2 border-t border-border/50">
                        <div className="flex items-center gap-1 flex-wrap pt-2">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-50 text-blue-600">
                            {tc.test_case_layer}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-violet-50 text-violet-600">
                            {tc.scenario_type}
                          </span>
                          {tc.test_type === "Non-Functional" && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-orange-50 text-orange-600">
                              {tc.non_functional_type || "Non-Functional"}
                            </span>
                          )}
                          {tc.automation_hint && (
                            <span className={cn(
                              "px-1.5 py-0.5 rounded text-[10px] font-medium",
                              tc.automation_hint === "Yes" ? "bg-emerald-50 text-emerald-600" :
                                tc.automation_hint === "No" ? "bg-rose-50 text-rose-500" :
                                  "bg-amber-50 text-amber-600",
                            )}>
                              Auto: {tc.automation_hint}
                            </span>
                          )}
                          {tc.execution_tags?.filter(Boolean).map((tag) => (
                            <span key={tag} className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-teal-50 text-teal-600">
                              {tag}
                            </span>
                          ))}
                        </div>

                        {tc.preconditions?.length > 0 && (
                          <div className="text-xs">
                            <p className="font-medium text-muted-foreground mb-0.5">Preconditions</p>
                            <ul className="list-disc list-inside space-y-0.5 text-muted-foreground">
                              {tc.preconditions.map((p, pi) => <li key={pi}>{p}</li>)}
                            </ul>
                          </div>
                        )}

                        {tc.steps?.length > 0 && (
                          <div className="text-xs">
                            <p className="font-medium text-muted-foreground mb-0.5">Steps</p>
                            <ol className="list-decimal list-inside space-y-0.5 text-muted-foreground">
                              {tc.steps.map((step, si) => <li key={si}>{step}</li>)}
                            </ol>
                          </div>
                        )}

                        {tc.test_data?.length > 0 && (
                          <div className="text-xs">
                            <p className="font-medium text-muted-foreground mb-0.5">Test Data</p>
                            <ul className="list-disc list-inside space-y-0.5 text-muted-foreground">
                              {tc.test_data.map((d, di) => <li key={di}>{d}</li>)}
                            </ul>
                          </div>
                        )}

                        {tc.expected_result && (
                          <div className="text-xs">
                            <p className="font-medium text-muted-foreground mb-0.5">Expected Result</p>
                            <p className="text-muted-foreground">{tc.expected_result}</p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {activeTests.length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-3">
                  No test case details available.
                </p>
              )}

              {/* Optimized-out test cases (removed by A7) */}
              {removedTests.length > 0 && (
                <div className="mt-3 pt-3 border-t border-border/50">
                  <button
                    onClick={() => setShowRemoved(!showRemoved)}
                    className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors w-full"
                  >
                    <ChevronDown className={cn(
                      "w-3 h-3 transition-transform",
                      showRemoved && "rotate-180",
                    )} />
                    {removedTests.length} optimized out (dedup / priority cap)
                  </button>
                  {showRemoved && (
                    <div className="mt-2 space-y-1.5">
                      {removedTests.map((rtc) => (
                        <div
                          key={rtc.id}
                          className="rounded-lg border border-dashed border-border/60 p-2.5 opacity-70"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-400 shrink-0">
                              {rtc.id}
                            </span>
                            <span className="text-xs truncate flex-1 text-muted-foreground">{rtc.title}</span>
                            <span className={cn("px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0", priorityBadgeClass(rtc.priority))}>
                              {rtc.priority}
                            </span>
                            {rtc.layer && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-100 text-slate-500 shrink-0">
                                {rtc.layer}
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-muted-foreground/70 mt-1 ml-1 leading-relaxed">
                            {rtc.reason}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
