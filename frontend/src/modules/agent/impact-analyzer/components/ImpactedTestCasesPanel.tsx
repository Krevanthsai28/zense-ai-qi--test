"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ChevronDown, ChevronRight, AlertCircle, CheckCircle2, TrendingUp } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { ImpactedTestCase } from "../types";

interface ImpactedTestCasesPanelProps {
  testCases: ImpactedTestCase[];
}

const priorityColors: Record<string, string> = {
  P0: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
  P1: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400",
  P2: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400",
  P3: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400",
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

export function ImpactedTestCasesPanel({ testCases }: ImpactedTestCasesPanelProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const toggleExpand = (id: string) => {
    const newExpanded = new Set(expandedIds);
    if (newExpanded.has(id)) {
      newExpanded.delete(id);
    } else {
      newExpanded.add(id);
    }
    setExpandedIds(newExpanded);
  };

  // Sort by priority and impact level
  const sortedTestCases = [...testCases].sort((a, b) => {
    const priorityOrder: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };
    const impactOrder: Record<string, number> = { High: 0, Medium: 1, Low: 2 };

    const priorityDiff = (priorityOrder[a.priority] ?? 999) - (priorityOrder[b.priority] ?? 999);
    if (priorityDiff !== 0) return priorityDiff;

    return (impactOrder[a.impact_level] ?? 999) - (impactOrder[b.impact_level] ?? 999);
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Impacted Test Cases ({sortedTestCases.length})</h3>
        <Badge variant="outline" className="font-mono">
          {sortedTestCases.length} total
        </Badge>
      </div>

      <div className="space-y-2">
        {sortedTestCases.map((testCase) => (
          <Card key={testCase.test_case_id} className="overflow-hidden">
            <button
              onClick={() => toggleExpand(testCase.test_case_id)}
              className="w-full text-left hover:bg-muted/50 transition-colors"
            >
              <div className="p-4 flex items-start gap-3">
                {/* Expand Icon */}
                <div className="mt-0.5">
                  {expandedIds.has(testCase.test_case_id) ? (
                    <ChevronDown className="w-5 h-5 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="w-5 h-5 text-muted-foreground" />
                  )}
                </div>

                {/* Main Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start gap-2 mb-1 flex-wrap">
                    <span className="font-semibold text-foreground truncate">
                      {testCase.test_case_title}
                    </span>
                    <Badge variant="outline" className="text-xs">
                      {testCase.test_case_id}
                    </Badge>
                  </div>

                  <p className="text-sm text-muted-foreground line-clamp-1">
                    {testCase.impact_reason}
                  </p>

                  {testCase.trace_summary && (
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-1">
                      {testCase.trace_summary}
                    </p>
                  )}

                  {/* Badges Row */}
                  <div className="flex items-center gap-2 mt-2 flex-wrap">
                    <Badge className={cn("font-semibold", priorityColors[testCase.priority])}>
                      {testCase.priority}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={cn("flex items-center gap-1", impactColors[testCase.impact_level])}
                    >
                      {impactIcons[testCase.impact_level]}
                      {testCase.impact_level}
                    </Badge>
                    <Badge variant="secondary" className="text-xs">
                      {testCase.coverage_type}
                    </Badge>
                    {typeof testCase.impact_score === "number" && (
                      <Badge variant="outline" className="text-xs font-mono">
                        Score {testCase.impact_score.toFixed(2)}
                      </Badge>
                    )}
                    {testCase.source_project_id && (
                      <Badge variant="outline" className="text-xs">
                        {testCase.source_project_id}
                      </Badge>
                    )}
                  </div>
                </div>
              </div>
            </button>

            {/* Expanded Details */}
            {expandedIds.has(testCase.test_case_id) && (
              <CardContent className="pt-0 pb-4 px-4 bg-muted/20 border-t">
                <div className="space-y-3 text-sm">
                  {testCase.linked_requirement_id && (
                    <div>
                      <h4 className="font-semibold text-muted-foreground mb-1">Requirement</h4>
                      <div className="text-foreground">
                        <Badge variant="outline" className="mr-2 font-mono text-xs">
                          {testCase.linked_requirement_id}
                        </Badge>
                        <span>{testCase.linked_requirement_title}</span>
                      </div>
                    </div>
                  )}

                  {testCase.linked_user_story_ids && testCase.linked_user_story_ids.length > 0 && (
                    <div>
                      <h4 className="font-semibold text-muted-foreground mb-1">User Stories</h4>
                      <div className="flex flex-wrap gap-1">
                        {testCase.linked_user_story_ids.map((id) => (
                          <Badge key={id} variant="outline" className="font-mono text-xs">
                            {id}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  {testCase.linked_business_capabilities && testCase.linked_business_capabilities.length > 0 && (
                    <div>
                      <h4 className="font-semibold text-muted-foreground mb-1">Business Capabilities</h4>
                      <div className="flex flex-wrap gap-1">
                        {testCase.linked_business_capabilities.map((id) => (
                          <Badge key={id} variant="outline" className="font-mono text-xs">
                            {id}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  {testCase.linked_acceptance_criteria_ids && testCase.linked_acceptance_criteria_ids.length > 0 && (
                    <div>
                      <h4 className="font-semibold text-muted-foreground mb-1">Acceptance Criteria</h4>
                      <div className="flex flex-wrap gap-1">
                        {testCase.linked_acceptance_criteria_ids.map((id) => (
                          <Badge key={id} variant="outline" className="font-mono text-xs">
                            {id}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  {testCase.linked_defect_ids && testCase.linked_defect_ids.length > 0 && (
                    <div>
                      <h4 className="font-semibold text-muted-foreground mb-1">Defects</h4>
                      <div className="flex flex-wrap gap-1">
                        {testCase.linked_defect_ids.map((id) => (
                          <Badge key={id} variant="destructive" className="font-mono text-xs">
                            {id}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  {testCase.linked_system_operation_ids && testCase.linked_system_operation_ids.length > 0 && (
                    <div>
                      <h4 className="font-semibold text-muted-foreground mb-1">System Operations</h4>
                      <div className="flex flex-wrap gap-1">
                        {testCase.linked_system_operation_ids.map((id) => (
                          <Badge key={id} variant="outline" className="font-mono text-xs">
                            {id}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  {testCase.linked_business_rules && testCase.linked_business_rules.length > 0 && (
                    <div>
                      <h4 className="font-semibold text-muted-foreground mb-1">Business Rules</h4>
                      <div className="flex flex-wrap gap-1">
                        {testCase.linked_business_rules.map((rule) => (
                          <Badge
                            key={rule}
                            variant="secondary"
                            className="font-mono text-xs bg-purple-100/50 dark:bg-purple-900/30"
                          >
                            {rule}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  {testCase.trace_path && testCase.trace_path.length > 0 && (
                    <div>
                      <h4 className="font-semibold text-muted-foreground mb-1">Trace Path</h4>
                      <div className="space-y-1">
                        {testCase.trace_path.map((segment, index) => (
                          <div key={`${segment.fromId}-${segment.toId}-${segment.relationship}-${index}`} className="text-xs text-foreground/90">
                            <span className="font-medium">{segment.fromLabel}</span>
                            <span className="mx-2 text-muted-foreground">—[{segment.relationship}]→</span>
                            <span className="font-medium">{segment.toLabel}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
