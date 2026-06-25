"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { ImpactedTestCase } from "../types";

interface ImpactedTestCasesPanelProps {
  testCases: ImpactedTestCase[];
}

const priorityTitleColors: Record<string, string> = {
  Mandatory: "text-red-700 dark:text-red-400",
  High: "text-orange-700 dark:text-orange-400",
  Medium: "text-amber-700 dark:text-amber-400",
  Exclusions: "text-slate-700 dark:text-slate-300",
};

const priorityOrder: Record<string, number> = { Mandatory: 0, High: 1, Medium: 2, Exclusions: 3 };
const impactOrder: Record<string, number> = { High: 0, Medium: 1, Low: 2 };

function normalizeImpactLevel(value: string): "High" | "Medium" | "Low" {
  const normalized = value.trim().toLowerCase();
  if (normalized === "high") return "High";
  if (normalized === "medium" || normalized === "medum") return "Medium";
  return "Low";
}

function stripTestCaseId(text: string, testCaseId: string): string {
  if (!text?.trim()) return "";
  const escapedId = testCaseId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const idToken = new RegExp(`\\b${escapedId}\\b`, "ig");
  return text
    .replace(idToken, " ")
    .replace(/[|:_-]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function isGenericImpactReason(text: string): boolean {
  return /^(high|medium|low)\s+impact\s*:/i.test(text.trim());
}

function resolveTestCaseTitle(testCase: ImpactedTestCase): string {
  const id = testCase.test_case_id;
  const candidates = [
    testCase.test_case_title,
    testCase.test_case_summary,
    testCase.test_case_scenario,
    testCase.linked_requirement_title,
    testCase.trace_path?.find((segment) => segment.fromLabel && !new RegExp(`^${id}$`, "i").test(segment.fromLabel.trim()))?.fromLabel,
    testCase.trace_path?.find((segment) => segment.toLabel && !new RegExp(`^${id}$`, "i").test(segment.toLabel.trim()))?.toLabel,
  ];

  for (const rawCandidate of candidates) {
    const candidate = (rawCandidate ?? "").trim();
    if (!candidate) continue;
    const normalized = stripTestCaseId(candidate, id);
    if (!normalized) continue;
    if (isGenericImpactReason(normalized)) continue;
    return normalized;
  }

  return "Scenario title unavailable";
}

function resolveTestCaseSummary(testCase: ImpactedTestCase): string | null {
  const title = resolveTestCaseTitle(testCase);
  const candidates = [testCase.test_case_summary, testCase.test_case_scenario, testCase.test_case_description];

  for (const rawCandidate of candidates) {
    const candidate = rawCandidate?.trim();
    if (!candidate) continue;
    if (candidate === title) continue;
    return candidate;
  }

  return null;
}

function resolveTestCaseDescription(testCase: ImpactedTestCase): string | null {
  const description = testCase.test_case_description?.trim();
  return description ? description : null;
}

function getPriorityRationale(priority: string): string {
  if (priority === "Mandatory") {
    return "Direct regression guards with strongest graph confidence and shortest trace distance to the requested change.";
  }
  if (priority === "High") {
    return "Strongly connected tests that should run immediately after Mandatory to reduce change risk early.";
  }
  if (priority === "Medium") {
    return "Related tests with moderate linkage to changed behaviors and recommended for broader regression.";
  }
  return "Weak or indirect links to current scope; defer unless new risk signals appear.";
}

function formatRelationship(value: string): string {
  return value
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function renderLinkedList(title: string, values: string[] | undefined, variant: "outline" | "secondary" | "destructive" = "outline") {
  const list = values ?? [];
  if (list.length === 0) {
    return null;
  }

  return (
    <div>
      <h4 className="font-semibold text-muted-foreground mb-1">
        {title} ({list.length})
      </h4>
      <div className="flex flex-wrap gap-1">
        {list.map((value) => (
          <Badge
            key={`${title}-${value}`}
            variant={variant}
            className={cn(
              "font-mono text-xs",
              variant === "secondary" && "bg-purple-200 text-purple-900 border border-purple-300 dark:bg-purple-800/40 dark:text-purple-100 dark:border-purple-700"
            )}
          >
            {value}
          </Badge>
        ))}
      </div>
    </div>
  );
}

export function ImpactedTestCasesPanel({ testCases }: ImpactedTestCasesPanelProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [expandedPriorities, setExpandedPriorities] = useState<Set<string>>(
    new Set(["Mandatory", "High", "Medium", "Exclusions"]),
  );

  const toggleExpand = (id: string) => {
    const newExpanded = new Set(expandedIds);
    if (newExpanded.has(id)) {
      newExpanded.delete(id);
    } else {
      newExpanded.add(id);
    }
    setExpandedIds(newExpanded);
  };

  const togglePriorityExpand = (priority: string) => {
    const updated = new Set(expandedPriorities);
    if (updated.has(priority)) {
      updated.delete(priority);
    } else {
      updated.add(priority);
    }
    setExpandedPriorities(updated);
  };

  // Sort by priority and impact level
  const sortedTestCases = [...testCases]
    .map((testCase) => ({
      ...testCase,
      impact_level: normalizeImpactLevel(testCase.impact_level),
    }))
    .sort((a, b) => {
    const priorityDiff = (priorityOrder[a.priority] ?? 999) - (priorityOrder[b.priority] ?? 999);
    if (priorityDiff !== 0) return priorityDiff;

    return (impactOrder[a.impact_level] ?? 999) - (impactOrder[b.impact_level] ?? 999);
  });

  const groupedByPriority = sortedTestCases.reduce<Record<string, ImpactedTestCase[]>>((acc, testCase) => {
    if (!acc[testCase.priority]) {
      acc[testCase.priority] = [];
    }
    acc[testCase.priority].push(testCase);
    return acc;
  }, {});

  const orderedPriorities = Object.keys(groupedByPriority)
    .sort((left, right) => (priorityOrder[left] ?? 999) - (priorityOrder[right] ?? 999));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Priority logic: Mandatory → High → Medium → Exclusions, ordered by trace strength and change proximity.
        </p>
        <Badge variant="outline" className="font-mono">
          {sortedTestCases.length} total
        </Badge>
      </div>

      <div className="space-y-3">
        {orderedPriorities.map((priority) => {
          const tests = groupedByPriority[priority] ?? [];
          const priorityExpanded = expandedPriorities.has(priority);

          return (
            <Card key={priority} className="overflow-hidden">
              <button
                onClick={() => togglePriorityExpand(priority)}
                className="w-full text-left hover:bg-muted/50 transition-colors"
              >
                <div className="p-4 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {priorityExpanded ? (
                      <ChevronDown className="w-5 h-5 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="w-5 h-5 text-muted-foreground" />
                    )}

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={cn("text-lg font-bold", priorityTitleColors[priority])}>{priority}</span>
                        <span className="font-medium text-foreground">Test Cases</span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {getPriorityRationale(priority)}
                      </p>
                    </div>
                  </div>

                  <Badge variant="outline" className="font-mono shrink-0">{tests.length}</Badge>
                </div>
              </button>

              {priorityExpanded && (
                <CardContent className="pt-0 pb-4 px-3 bg-muted/10 border-t space-y-2">
                  {tests.map((testCase) => {
                    const title = resolveTestCaseTitle(testCase);
                    const summary = resolveTestCaseSummary(testCase);
                    const description = resolveTestCaseDescription(testCase);

                    return (
                      <Card key={testCase.test_case_id} className="overflow-hidden">
                        <button
                          onClick={() => toggleExpand(testCase.test_case_id)}
                          className="w-full text-left hover:bg-muted/50 transition-colors"
                        >
                          <div className="p-4 flex items-start gap-3">
                            <div className="mt-0.5">
                              {expandedIds.has(testCase.test_case_id) ? (
                                <ChevronDown className="w-5 h-5 text-muted-foreground" />
                              ) : (
                                <ChevronRight className="w-5 h-5 text-muted-foreground" />
                              )}
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="flex items-start justify-between gap-3 mb-1">
                                <div className="min-w-0 space-y-1">
                                  <div className="min-w-0 flex items-start gap-2">
                                    <span className="text-xs font-mono text-muted-foreground shrink-0">{testCase.test_case_id}</span>
                                    <span className="font-semibold text-foreground truncate">
                                      {title}
                                    </span>
                                  </div>
                                  {summary && (
                                    <p className="text-sm text-muted-foreground line-clamp-2 pl-[4.5rem]">
                                      {summary}
                                    </p>
                                  )}
                                </div>
                                {typeof testCase.priority_score === "number" && (
                                  <Badge variant="outline" className="text-xs font-mono shrink-0">Score {testCase.priority_score.toFixed(2)}</Badge>
                                )}
                              </div>
                            </div>
                          </div>
                        </button>

                        {expandedIds.has(testCase.test_case_id) && (
                          <CardContent className="pt-0 pb-4 px-4 bg-muted/20 border-t">
                            <div className="space-y-3 text-sm">
                              {testCase.test_case_scenario && (
                                <div>
                                  <h4 className="font-semibold text-muted-foreground mb-1">Scenario</h4>
                                  <p className="text-foreground">{testCase.test_case_scenario}</p>
                                </div>
                              )}

                              {description && (
                                <div>
                                  <h4 className="font-semibold text-muted-foreground mb-1">Description</h4>
                                  <p className="text-foreground whitespace-pre-wrap line-clamp-6">{description}</p>
                                </div>
                              )}

                            {testCase.linked_requirement_id && (
                              <div>
                                <h4 className="font-semibold text-muted-foreground mb-1">Requirement Link</h4>
                                <div className="text-foreground">
                                  <Badge variant="outline" className="mr-2 font-mono text-xs">
                                    {testCase.linked_requirement_id}
                                  </Badge>
                                  <span>{testCase.linked_requirement_title}</span>
                                </div>
                              </div>
                            )}

                            {renderLinkedList("User Story Links", testCase.linked_user_story_ids)}
                            {renderLinkedList("Business Capability Links", testCase.linked_business_capabilities)}
                            {renderLinkedList("Acceptance Criteria Links", testCase.linked_acceptance_criteria_ids)}
                            {renderLinkedList("Defect Links", testCase.linked_defect_ids, "destructive")}
                            {renderLinkedList("System Operation Links", testCase.linked_system_operation_ids)}
                            {renderLinkedList("Business Rule Links", testCase.linked_business_rules, "secondary")}

                            {testCase.trace_path && testCase.trace_path.length > 0 && (
                              <div>
                                <h4 className="font-semibold text-muted-foreground mb-1">
                                  Trace Links ({testCase.trace_path.length})
                                </h4>
                                <div className="space-y-1">
                                  {testCase.trace_path.map((segment, index) => (
                                    <div
                                      key={`${segment.fromId}-${segment.toId}-${segment.relationship}-${index}`}
                                      className="text-xs text-foreground/90"
                                    >
                                      {index + 1}. <span className="font-medium">{segment.fromLabel}</span>
                                      <span className="mx-1 text-muted-foreground">→</span>
                                      <span className="font-medium">{segment.toLabel}</span>
                                      <span className="ml-2 text-muted-foreground">({formatRelationship(segment.relationship)})</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                          </CardContent>
                        )}
                      </Card>
                    );
                  })}
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
