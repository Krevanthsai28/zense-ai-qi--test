"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ChevronDown, ChevronRight, ShieldAlert, Sparkles, GitBranch, CircleOff } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { ImpactedTestCase } from "../types";

interface ImpactedTestCasesPanelProps {
  testCases: ImpactedTestCase[];
}

const priorityStyles: Record<string, { title: string; badge: string; border: string; panel: string; icon: string }> = {
  Mandatory: {
    title: "text-rose-700 dark:text-rose-300",
    badge: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300",
    border: "border-l-4 border-l-rose-500",
    panel: "bg-gradient-to-r from-rose-50/90 via-background to-rose-100/40 dark:from-rose-950/20 dark:via-background dark:to-rose-900/10",
    icon: "text-rose-500",
  },
  High: {
    title: "text-orange-700 dark:text-orange-300",
    badge: "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900/60 dark:bg-orange-950/30 dark:text-orange-300",
    border: "border-l-4 border-l-orange-500",
    panel: "bg-gradient-to-r from-orange-50/90 via-background to-orange-100/40 dark:from-orange-950/20 dark:via-background dark:to-orange-900/10",
    icon: "text-orange-500",
  },
  Medium: {
    title: "text-amber-700 dark:text-amber-300",
    badge: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300",
    border: "border-l-4 border-l-amber-500",
    panel: "bg-gradient-to-r from-amber-50/90 via-background to-amber-100/40 dark:from-amber-950/20 dark:via-background dark:to-amber-900/10",
    icon: "text-amber-500",
  },
  Low: {
    title: "text-sky-700 dark:text-sky-300",
    badge: "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-300",
    border: "border-l-4 border-l-sky-500",
    panel: "bg-gradient-to-r from-sky-50/90 via-background to-sky-100/40 dark:from-sky-950/20 dark:via-background dark:to-sky-900/10",
    icon: "text-sky-500",
  },
  Exclusions: {
    title: "text-slate-700 dark:text-slate-300",
    badge: "border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-950/20 dark:text-slate-300",
    border: "border-l-4 border-l-slate-500",
    panel: "bg-gradient-to-r from-slate-50/90 via-background to-slate-100/40 dark:from-slate-950/20 dark:via-background dark:to-slate-900/10",
    icon: "text-slate-500",
  },
};

const priorityOrder: Record<string, number> = { Mandatory: 0, High: 1, Medium: 2, Low: 3, Exclusions: 4 };
const impactOrder: Record<string, number> = { High: 0, Medium: 1, Low: 2 };
const priorityLogicFactors = [
  { icon: GitBranch, label: "(1) + direct trace strength", detail: "shorter graph paths and stronger linked relationships move tests upward." },
  { icon: Sparkles, label: "(2) + confidence and business coverage", detail: "acceptance criteria, rules, capabilities, and clean graph confidence raise priority." },
  { icon: ShieldAlert, label: "(3) + defect and regression criticality", detail: "known defects and critical flows increase urgency." },
  { icon: CircleOff, label: "(4) - indirect or low-confidence paths", detail: "long, inferred, or weak links push items into Low and exclusion candidates." },
];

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
    return "Run first. These are the most direct regression guards for the requested change.";
  }
  if (priority === "High") {
    return "Run next. These keep strong graph evidence but are slightly less direct than Mandatory.";
  }
  if (priority === "Medium") {
    return "Run for broader confidence. These are related and still materially connected to the change.";
  }
  if (priority === "Exclusions") {
    return "Keep outside primary regression. These are weak, indirect, or low-confidence candidates.";
  }
  return "Defer unless you need wider regression confidence. This band may include exclusion candidates.";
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
  const [expandedPriorities, setExpandedPriorities] = useState<Set<string>>(new Set());
  const [exclusionsExpanded, setExclusionsExpanded] = useState(false);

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

  // Normalize and sort by priority and impact level
  const normalizedTestCases = [...testCases]
    .map((testCase) => ({
      ...testCase,
      impact_level: normalizeImpactLevel(testCase.impact_level),
    }))
    .sort((a, b) => {
    const priorityDiff = (priorityOrder[a.priority] ?? 999) - (priorityOrder[b.priority] ?? 999);
    if (priorityDiff !== 0) return priorityDiff;

    return (impactOrder[a.impact_level] ?? 999) - (impactOrder[b.impact_level] ?? 999);
  });

  const exclusionCandidates = normalizedTestCases.filter((testCase) => testCase.excluded_from_primary_regression);
  const visibleTestCases = normalizedTestCases.filter((testCase) => !testCase.excluded_from_primary_regression);

  const groupedByPriority = visibleTestCases.reduce<Record<string, ImpactedTestCase[]>>((acc, testCase) => {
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
      <div className="rounded-xl border bg-gradient-to-r from-primary/5 via-background to-violet-500/5 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground shrink-0">Priority logic</span>
          <div className="flex flex-wrap items-center gap-1.5 flex-1">
            {priorityLogicFactors.map(({ icon: Icon, label, detail }) => (
              <div
                key={label}
                title={detail}
                className="flex items-center gap-1 rounded-full border bg-background/90 px-2.5 py-1 cursor-default hover:bg-muted/60 transition-colors"
              >
                <Icon className="h-3 w-3 shrink-0 text-primary" />
                <span className="text-xs font-medium text-foreground whitespace-nowrap">{label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {orderedPriorities.map((priority) => {
          const tests = groupedByPriority[priority] ?? [];
          const priorityExpanded = expandedPriorities.has(priority);
          const styles = priorityStyles[priority] ?? priorityStyles.Low;

          return (
            <Card key={priority} className={cn("overflow-hidden", styles.border)}>
              <button
                onClick={() => togglePriorityExpand(priority)}
                className={cn("w-full text-left transition-colors hover:bg-muted/40", styles.panel)}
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
                        <span className={cn("text-lg font-bold leading-none", styles.title)}>{priority}</span>
                        <Badge variant="outline" className={cn("font-medium", styles.badge)}>
                          Test Cases
                        </Badge>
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
                <CardContent className="space-y-2 border-t bg-muted/10 px-3 pb-4 pt-3">
                  {tests.map((testCase) => {
                    const title = resolveTestCaseTitle(testCase);
                    const summary = resolveTestCaseSummary(testCase);
                    const description = resolveTestCaseDescription(testCase);

                    return (
                      <Card key={testCase.test_case_id} className="overflow-hidden border-border/80 bg-background/90 shadow-sm">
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
                                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                                  <Badge variant="outline" className={cn("text-xs font-medium", styles.badge)}>
                                    {testCase.impact_level} impact
                                  </Badge>
                                  {typeof testCase.priority_score === "number" && (
                                    <Badge variant="outline" className="text-xs font-mono shrink-0">Score {testCase.priority_score.toFixed(2)}</Badge>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        </button>

                        {expandedIds.has(testCase.test_case_id) && (
                          <CardContent className="pt-0 pb-4 px-4 bg-muted/20 border-t">
                            <div className="space-y-3 text-sm">
                              <div className={cn("rounded-xl border p-3", styles.badge)}>
                                <h4 className="mb-1 font-semibold">Why this priority</h4>
                                <p className="text-sm text-foreground/90">{testCase.impact_reason}</p>
                                {testCase.excluded_from_primary_regression && testCase.exclusion_reason && (
                                  <p className="mt-2 text-xs text-foreground/80">
                                    Exclusion note: {testCase.exclusion_reason}
                                  </p>
                                )}
                              </div>

                              {testCase.priority_factors && testCase.priority_factors.length > 0 && (
                                <div>
                                  <h4 className="font-semibold text-muted-foreground mb-1">Priority Factors</h4>
                                  <ul className="space-y-1 text-foreground/90">
                                    {testCase.priority_factors.map((factor) => (
                                      <li key={factor} className="flex gap-2">
                                        <span className="text-muted-foreground">•</span>
                                        <span>{factor}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}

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

      {exclusionCandidates.length > 0 && (
        <Card className="overflow-hidden border-dashed border-slate-300 dark:border-slate-700">
          <button
            onClick={() => setExclusionsExpanded((value) => !value)}
            className="w-full bg-slate-50/70 px-4 py-3 text-left transition-colors hover:bg-slate-100/80 dark:bg-slate-950/20 dark:hover:bg-slate-900/30"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                {exclusionsExpanded ? (
                  <ChevronDown className="h-5 w-5 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-5 w-5 text-muted-foreground" />
                )}
                <div>
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">Exclusions / unrelated candidates</p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Weak, indirect, or low-confidence traces kept outside the main regression run.
                  </p>
                </div>
              </div>
              <Badge variant="outline" className="shrink-0 font-mono text-xs">
                {exclusionCandidates.length}
              </Badge>
            </div>
          </button>

          {exclusionsExpanded && (
            <CardContent className="space-y-2 border-t bg-slate-50/50 px-4 py-3 text-xs text-slate-600 dark:bg-slate-950/10 dark:text-slate-300">
              {exclusionCandidates.map((testCase) => (
                <div key={`exclusion-${testCase.test_case_id}`}>
                  <span className="font-mono">{testCase.test_case_id}</span>
                  <span className="mx-2">—</span>
                  <span>{resolveTestCaseTitle(testCase)}</span>
                  {testCase.exclusion_reason && (
                    <span className="text-slate-500 dark:text-slate-400"> ({testCase.exclusion_reason})</span>
                  )}
                </div>
              ))}
            </CardContent>
          )}
        </Card>
      )}
    </div>
  );
}
