"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ChevronDown, ChevronRight, AlertCircle, CheckCircle2, TrendingUp } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { ImpactedTestCase } from "../types";

interface ImpactedTestCasesPanelProps {
  testCases: ImpactedTestCase[];
}

const priorityColors: Record<string, string> = {
  Mandatory: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
  High: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400",
  Medium: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400",
  Exclusions: "bg-slate-100 text-slate-800 dark:bg-slate-900/30 dark:text-slate-300",
};

const impactColors: Record<string, string> = {
  High: "text-red-600 dark:text-red-400",
  Medium: "text-amber-600 dark:text-amber-400",
  Low: "text-green-600 dark:text-green-400",
};

const impactIcons: Record<string, any> = {
  High: <AlertCircle className="w-4 h-4" />,
  Medium: <TrendingUp className="w-4 h-4" />,
  Low: <CheckCircle2 className="w-4 h-4" />,
};

const priorityOrder: Record<string, number> = { Mandatory: 0, High: 1, Medium: 2, Exclusions: 3 };
const impactOrder: Record<string, number> = { High: 0, Medium: 1, Low: 2 };

function normalizeImpactLevel(value: string): "High" | "Medium" | "Low" {
  const normalized = value.trim().toLowerCase();
  if (normalized === "high") return "High";
  if (normalized === "medium" || normalized === "medum") return "Medium";
  return "Low";
}

function displayTitleWithoutDuplicatedId(title: string, testCaseId: string): string {
  const escapedId = testCaseId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const startsWithId = new RegExp(`^\\[?${escapedId}\\]?[\\s|:_-]+`, "i");
  const withoutLeadingId = title.replace(startsWithId, "").trim();
  if (withoutLeadingId) {
    return withoutLeadingId;
  }

  const containsIdOnly = new RegExp(`^${escapedId}$`, "i");
  if (containsIdOnly.test(title.trim())) {
    return "Scenario derived from impacted change";
  }

  return title;
}

function buildTestCaseSummary(testCase: ImpactedTestCase): string {
  if (testCase.impact_reason?.trim()) {
    return testCase.impact_reason.trim();
  }

  return `${testCase.coverage_type} coverage · ${testCase.impact_level} impact`;
}

function getMandatoryRationale(): string {
  return "Mandatory tests are direct regression guards with strongest graph confidence and shortest trace distance to the requested change.";
}

function formatRelationship(value: string): string {
  return value
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function renderLinkedList(title: string, values: string[] | undefined, variant: "outline" | "secondary" | "destructive" = "outline") {
  const list = values ?? [];
  return (
    <div>
      <h4 className="font-semibold text-muted-foreground mb-1">
        {title} ({list.length})
      </h4>
      {list.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {list.map((value) => (
            <Badge
              key={`${title}-${value}`}
              variant={variant}
              className={cn("font-mono text-xs", variant === "secondary" && "bg-purple-100/50 dark:bg-purple-900/30")}
            >
              {value}
            </Badge>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">None linked</p>
      )}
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
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Impacted Test Cases ({sortedTestCases.length})</h3>
        <Badge variant="outline" className="font-mono">
          {sortedTestCases.length} total
        </Badge>
      </div>

      <div className="space-y-3">
        {orderedPriorities.map((priority) => {
          const tests = groupedByPriority[priority] ?? [];
          const priorityExpanded = expandedPriorities.has(priority);
          const highCount = tests.filter((test) => test.impact_level === "High").length;
          const mediumCount = tests.filter((test) => test.impact_level === "Medium").length;
          const lowCount = tests.filter((test) => test.impact_level === "Low").length;

          return (
            <Card key={priority} className="overflow-hidden">
              <button
                onClick={() => togglePriorityExpand(priority)}
                className="w-full text-left hover:bg-muted/50 transition-colors"
              >
                <div className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {priorityExpanded ? (
                      <ChevronDown className="w-5 h-5 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="w-5 h-5 text-muted-foreground" />
                    )}
                    <Badge className={cn("font-semibold", priorityColors[priority])}>{priority}</Badge>
                    <span className="font-semibold text-foreground">Test Cases</span>
                    <Badge variant="outline" className="font-mono">{tests.length}</Badge>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>H: {highCount}</span>
                    <span>M: {mediumCount}</span>
                    <span>L: {lowCount}</span>
                  </div>
                </div>
              </button>

              {priorityExpanded && (
                <CardContent className="pt-0 pb-4 px-3 bg-muted/10 border-t space-y-2">
                  {priority === "Mandatory" && tests.length > 0 && (
                    <div className="rounded-md border bg-background/70 px-3 py-2 text-xs text-muted-foreground">
                      {getMandatoryRationale()}
                    </div>
                  )}
                  {tests.map((testCase) => (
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
                            <div className="flex items-start gap-2 mb-1 flex-wrap">
                              <span className="font-semibold text-foreground truncate">
                                {displayTitleWithoutDuplicatedId(testCase.test_case_title, testCase.test_case_id)}
                              </span>
                              <Badge variant="outline" className="text-xs">{testCase.test_case_id}</Badge>
                              <span className="text-xs text-muted-foreground line-clamp-1">
                                {buildTestCaseSummary(testCase)}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 mt-2 flex-wrap">
                              <Badge variant="outline" className={cn("flex items-center gap-1", impactColors[testCase.impact_level])}>
                                {impactIcons[testCase.impact_level]}
                                {testCase.impact_level}
                              </Badge>
                              <Badge variant="secondary" className="text-xs">{testCase.coverage_type}</Badge>
                              {typeof testCase.priority_score === "number" && (
                                <Badge variant="outline" className="text-xs font-mono">Score {testCase.priority_score.toFixed(2)}</Badge>
                              )}
                            </div>
                          </div>
                        </div>
                      </button>

                      {expandedIds.has(testCase.test_case_id) && (
                        <CardContent className="pt-0 pb-4 px-4 bg-muted/20 border-t">
                          <div className="space-y-3 text-sm">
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

                            <div>
                              <h4 className="font-semibold text-muted-foreground mb-1">
                                Trace Links ({testCase.trace_path?.length ?? 0})
                              </h4>
                              {testCase.trace_path && testCase.trace_path.length > 0 ? (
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
                              ) : (
                                <p className="text-xs text-muted-foreground">No explicit graph links available for this test case.</p>
                              )}
                            </div>
                          </div>
                        </CardContent>
                      )}
                    </Card>
                  ))}
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
