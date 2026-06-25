"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AlertCircle, Lightbulb, Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { GeneratedTestCase } from "../types";

interface GenerateTestCasesPanelProps {
  generatedTestCases: GeneratedTestCase[];
}

const priorityColors: Record<string, string> = {
  Mandatory: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400",
  High: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400",
  Medium: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400",
  Low: "bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300",
};

function displayTitleWithoutDuplicatedId(title: string, testCaseId: string): string {
  const escapedId = testCaseId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const startsWithId = new RegExp(`^\\[?${escapedId}\\]?[\\s|:_-]+`, "i");
  const withoutLeadingId = title.replace(startsWithId, "").trim();
  if (withoutLeadingId) {
    return withoutLeadingId;
  }

  const containsIdOnly = new RegExp(`^${escapedId}$`, "i");
  if (containsIdOnly.test(title.trim())) {
    return "Generated scenario for impacted change";
  }

  return title;
}

export function GenerateTestCasesPanel({ generatedTestCases }: GenerateTestCasesPanelProps) {
  const [copiedIds, setCopiedIds] = useState<Set<string>>(new Set());

  const copyToClipboard = (testCase: GeneratedTestCase) => {
    const text = `${testCase.test_case_title}\n\n${testCase.description}\n\nAcceptance Criteria:\n${testCase.acceptance_criteria
      .map((ac) => `• ${ac}`)
      .join("\n")}`;

    navigator.clipboard.writeText(text).then(() => {
      setCopiedIds((prev) => new Set(prev).add(testCase.test_case_id));
      setTimeout(() => {
        setCopiedIds((prev) => {
          const next = new Set(prev);
          next.delete(testCase.test_case_id);
          return next;
        });
      }, 2000);
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-xl border border-primary/20 bg-gradient-to-r from-primary/5 via-background to-violet-500/5 p-4 text-foreground">
        <Lightbulb className="w-5 h-5 mt-0.5 flex-shrink-0" />
        <p className="text-sm text-muted-foreground">
          These test cases are generated based on coverage gaps identified in the impact analysis. They complement
          DeepSpeci-derived requirements and can be further refined with CaseGeni.
        </p>
      </div>

      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Generated Test Cases ({generatedTestCases.length})</h3>
        <Badge variant="outline" className="font-mono">
          {generatedTestCases.length} total
        </Badge>
      </div>

      {generatedTestCases.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="pt-6 text-center py-12">
            <AlertCircle className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">No new test cases generated.</p>
            <p className="text-xs text-muted-foreground mt-1">
              All coverage gaps may already be addressed by existing test cases.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {generatedTestCases.map((testCase) => (
            <Card key={testCase.test_case_id} className="overflow-hidden border-border/80 shadow-sm">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <h4 className="font-semibold text-foreground">
                        {displayTitleWithoutDuplicatedId(testCase.test_case_title, testCase.test_case_id)}
                      </h4>
                      <Badge variant="outline" className="text-xs font-mono">
                        {testCase.test_case_id}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">{testCase.description}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => copyToClipboard(testCase)}
                    className="flex-shrink-0"
                  >
                    {copiedIds.has(testCase.test_case_id) ? (
                      <Check className="w-4 h-4 text-green-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </Button>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <Badge className={cn("font-semibold", priorityColors[testCase.priority])}>
                    {testCase.priority}
                  </Badge>
                  <Badge variant="secondary" className="text-xs">
                    Generated by <span className="ml-1 font-semibold">{testCase.generated_by}</span>
                  </Badge>
                </div>

                <div className="bg-muted/50 rounded p-3 text-sm space-y-2">
                  <p className="font-semibold text-foreground">Acceptance Criteria:</p>
                  <ul className="space-y-1">
                    {testCase.acceptance_criteria.map((ac, idx) => (
                      <li key={idx} className="text-muted-foreground flex gap-2">
                        <span className="flex-shrink-0">•</span>
                        <span>{ac}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
