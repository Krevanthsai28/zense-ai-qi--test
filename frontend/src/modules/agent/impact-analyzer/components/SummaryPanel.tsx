"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  AlertTriangle,
  TrendingUp,
  Layers3,
  Sparkles,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { useState } from "react";
import type { ImpactedTestCase, SummaryStats } from "../types";

interface SummaryPanelProps {
  stats: SummaryStats;
  testCases?: ImpactedTestCase[];
}

export function SummaryPanel({ stats, testCases = [] }: SummaryPanelProps) {
  const [expandedScenarios, setExpandedScenarios] = useState<Set<string>>(new Set());
  const crSpecificScenarios =
    stats.cr_specific_scenarios && stats.cr_specific_scenarios.length > 0
      ? stats.cr_specific_scenarios
      : stats.coverage_gaps.filter((gap) => gap.is_cr_specific);

  const toggleScenario = (gapId: string) => {
    setExpandedScenarios((prev) => {
      const newSet = new Set(prev);
      newSet.has(gapId) ? newSet.delete(gapId) : newSet.add(gapId);
      return newSet;
    });
  };

  const impactPercentage = stats.high_impact_count
    ? (stats.high_impact_count / stats.total_impacted_test_cases) * 100
    : 0;
  const exclusionsEstimate = Math.max(
    0,
    stats.total_impacted_test_cases - stats.high_impact_count - stats.medium_impact_count,
  );
  const mandatoryCount = testCases.filter((testCase) => testCase.priority === "Mandatory").length;
  const highCount = testCases.filter((testCase) => testCase.priority === "High").length;
  const lowCount = testCases.filter((testCase) => testCase.priority === "Low").length || exclusionsEstimate;
  const keyFindings = (stats.key_findings ?? [])
    .map((finding) => finding.trim())
    .filter(Boolean);
  const fallbackFindings = [
    `This change currently impacts ${stats.total_impacted_test_cases} existing test cases.`,
    `${stats.high_impact_count} Mandatory/High test cases should be prioritized for immediate regression.`,
    `${stats.medium_impact_count} Medium-impact tests should run in the next validation wave.`,
    `${lowCount} Low-priority scenarios can be scheduled as deferred validation.`,
  ];
  const findingPoints = keyFindings.length > 0 ? keyFindings : fallbackFindings;

  return (
    <div className="space-y-6">
      <Card className="border-primary/10 bg-gradient-to-r from-primary/5 via-background to-violet-500/5">
        <CardContent className="flex flex-col gap-3 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-sm font-semibold text-foreground">Priority snapshot</p>
            <p className="text-sm text-muted-foreground">
              Summary uses the same Mandatory → High → Medium → Low model shown in the impacted-tests tab.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">Mandatory {mandatoryCount}</Badge>
            <Badge variant="outline" className="border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900/60 dark:bg-orange-950/30 dark:text-orange-300">High {highCount}</Badge>
            <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">Medium {stats.medium_impact_count}</Badge>
            <Badge variant="outline" className="border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-300">Low {lowCount}</Badge>
          </div>
        </CardContent>
      </Card>

      {/* Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-6">
            <div className="text-center space-y-2">
              <p className="text-sm font-medium text-muted-foreground">Total Impacted</p>
              <p className="text-3xl font-bold text-foreground">{stats.total_impacted_test_cases}</p>
              <p className="text-xs text-muted-foreground">test cases</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-red-200/50 bg-red-50/30 dark:bg-red-900/10">
          <CardContent className="pt-6">
            <div className="text-center space-y-2">
              <div className="flex justify-center mb-1">
                <AlertTriangle className="w-5 h-5 text-red-600" />
              </div>
              <p className="text-sm font-medium text-muted-foreground">Mandatory + High</p>
              <p className="text-3xl font-bold text-red-600">{stats.high_impact_count}</p>
              <p className="text-xs text-muted-foreground">{impactPercentage.toFixed(0)}%</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-amber-200/50 bg-amber-50/30 dark:bg-amber-900/10">
          <CardContent className="pt-6">
            <div className="text-center space-y-2">
              <div className="flex justify-center mb-1">
                <TrendingUp className="w-5 h-5 text-amber-600" />
              </div>
              <p className="text-sm font-medium text-muted-foreground">Medium Impact</p>
              <p className="text-3xl font-bold text-amber-600">{stats.medium_impact_count}</p>
              <p className="text-xs text-muted-foreground">(re-testing needed)</p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-sky-200/50 bg-sky-50/30 dark:bg-sky-900/10">
          <CardContent className="pt-6">
            <div className="text-center space-y-2">
              <div className="flex justify-center mb-1">
                <Layers3 className="w-5 h-5 text-sky-600" />
              </div>
              <p className="text-sm font-medium text-muted-foreground">Low / Deferred</p>
              <p className="text-3xl font-bold text-sky-600">{lowCount}</p>
              <p className="text-xs text-muted-foreground">run later / review separately</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Key Findings</CardTitle>
          <CardDescription>
            LLM-generated summary points for quick decision-making.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm text-foreground list-disc pl-5">
            {findingPoints.map((finding, index) => (
              <li key={`${finding}-${index}`}>{finding}</li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {/* CR-Specific Test Scenarios */}
      <Card className="border-violet-200/50 bg-violet-50/30 dark:bg-violet-900/10">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-violet-600" />
            CR-Specific Test Scenarios ({crSpecificScenarios.length})
          </CardTitle>
          <CardDescription>
            New test scenarios extracted from the change request using BDD format
          </CardDescription>
        </CardHeader>
        <CardContent>
          {crSpecificScenarios.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No CR-specific scenarios were generated for this run. Try a more detailed change request to produce scenario-level outputs.
            </p>
          ) : (
            <div className="space-y-3">
              {crSpecificScenarios.map((gap) => (
                <div key={gap.gap_id} className="border border-violet-200/40 dark:border-violet-800/40 rounded-lg overflow-hidden bg-white dark:bg-slate-950">
                  <button
                    onClick={() => toggleScenario(gap.gap_id)}
                    className="w-full px-4 py-3 flex items-center justify-between hover:bg-violet-50/50 dark:hover:bg-violet-950/20 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2 flex-1">
                      <h4 className="font-semibold text-foreground text-left">{gap.description}</h4>
                      <Badge
                        variant={gap.severity === "High" ? "destructive" : "secondary"}
                        className="flex-shrink-0"
                      >
                        {gap.severity}
                      </Badge>
                    </div>
                    {expandedScenarios.has(gap.gap_id) ? (
                      <ChevronUp className="w-4 h-4 text-muted-foreground self-center" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-muted-foreground self-center" />
                    )}
                  </button>

                  {expandedScenarios.has(gap.gap_id) && gap.bdd_scenarios && (
                    <div className="border-t border-violet-200/40 dark:border-violet-800/40 px-4 py-3 space-y-3 bg-violet-50/30 dark:bg-violet-950/10">
                      {gap.bdd_scenarios.map((scenario, idx) => (
                        <div key={idx} className="space-y-2 text-sm">
                          <div className="font-mono text-xs space-y-1">
                            <div>
                              <span className="font-semibold text-violet-700 dark:text-violet-300">Given</span>
                              <span className="text-foreground ml-2">{scenario.given}</span>
                            </div>
                            <div>
                              <span className="font-semibold text-violet-700 dark:text-violet-300">When</span>
                              <span className="text-foreground ml-2">{scenario.when}</span>
                            </div>
                            <div>
                              <span className="font-semibold text-violet-700 dark:text-violet-300">Then</span>
                              <div className="ml-2 space-y-1">
                                {scenario.then.map((outcome, outIdx) => (
                                  <div key={outIdx} className="text-foreground">
                                    {outcome}
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

    </div>
  );
}
