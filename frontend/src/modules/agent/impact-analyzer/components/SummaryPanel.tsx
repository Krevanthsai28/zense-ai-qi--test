"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  AlertTriangle,
  CheckCircle2,
  Zap,
  TrendingUp,
  AlertCircle,
  Target,
} from "lucide-react";
import type { SummaryStats } from "../types";

interface SummaryPanelProps {
  stats: SummaryStats;
}

export function SummaryPanel({ stats }: SummaryPanelProps) {
  const impactPercentage = stats.high_impact_count
    ? (stats.high_impact_count / stats.total_impacted_test_cases) * 100
    : 0;
  const mediumPercentage = stats.total_impacted_test_cases
    ? (stats.medium_impact_count / stats.total_impacted_test_cases) * 100
    : 0;
  const exclusionsEstimate = Math.max(
    0,
    stats.total_impacted_test_cases - stats.high_impact_count - stats.medium_impact_count,
  );

  return (
    <div className="space-y-6">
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
              <p className="text-sm font-medium text-muted-foreground">High Impact</p>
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

        <Card className="border-green-200/50 bg-green-50/30 dark:bg-green-900/10">
          <CardContent className="pt-6">
            <div className="text-center space-y-2">
              <div className="flex justify-center mb-1">
                <CheckCircle2 className="w-5 h-5 text-green-600" />
              </div>
              <p className="text-sm font-medium text-muted-foreground">Coverage</p>
              <p className="text-3xl font-bold text-green-600">{stats.coverage_percentage.toFixed(1)}%</p>
              <p className="text-xs text-muted-foreground">estimated</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Key Findings & Priority Logic</CardTitle>
          <CardDescription>
            Plain-English summary of what this analysis means and how priorities are categorized.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2 text-sm text-foreground">
            <p>
              This change affects <span className="font-semibold">{stats.total_impacted_test_cases}</span> known tests. Most urgent
              regression focus is on <span className="font-semibold">High</span> impact tests ({stats.high_impact_count}, {impactPercentage.toFixed(0)}%),
              followed by <span className="font-semibold">Medium</span> impact tests ({stats.medium_impact_count}, {mediumPercentage.toFixed(0)}%).
            </p>
            <p>
              Estimated coverage is <span className="font-semibold">{stats.coverage_percentage.toFixed(1)}%</span>, with
              <span className="font-semibold"> {stats.coverage_gaps.length}</span> identified gap(s) to close using generated tests.
            </p>
          </div>

          <div className="rounded-md border bg-muted/30 p-3 text-sm space-y-2">
            <p className="font-semibold text-foreground">How categories are assigned</p>
            <ul className="space-y-1 text-muted-foreground">
              <li>
                <span className="font-semibold text-foreground">High:</span> Tests with strong and direct links to the changed flow,
                business rules, or known defect risk.
              </li>
              <li>
                <span className="font-semibold text-foreground">Medium:</span> Tests connected to nearby capabilities/criteria that
                should be retested after high-priority runs.
              </li>
              <li>
                <span className="font-semibold text-foreground">Exclusions:</span> Tests with weak or indirect linkage to the change
                scope and can be deferred unless risk increases (current estimate: {exclusionsEstimate}).
              </li>
            </ul>
          </div>
        </CardContent>
      </Card>

      {/* Coverage Gaps */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-orange-600" />
            Coverage Gaps ({stats.coverage_gaps.length})
          </CardTitle>
          <CardDescription>
            Areas where test coverage is incomplete or insufficient
          </CardDescription>
        </CardHeader>
        <CardContent>
          {stats.coverage_gaps.length === 0 ? (
            <p className="text-sm text-muted-foreground">No coverage gaps identified.</p>
          ) : (
            <div className="space-y-3">
              {stats.coverage_gaps.map((gap) => (
                <div key={gap.gap_id} className="border rounded-lg p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="font-semibold text-foreground">{gap.description}</h4>
                    <Badge
                      variant={gap.severity === "High" ? "destructive" : "secondary"}
                      className="flex-shrink-0"
                    >
                      {gap.severity}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-4 text-sm text-muted-foreground">
                    <span>
                      <span className="font-semibold text-foreground">{gap.affected_area}</span> area
                    </span>
                    <span className="flex items-center gap-1">
                      <Target className="w-4 h-4" />
                      {gap.suggested_test_count} tests suggested
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Optimization Opportunities */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Zap className="w-5 h-5 text-blue-600" />
            Optimization Opportunities ({stats.optimization_opportunities.length})
          </CardTitle>
          <CardDescription>
            Recommendations to improve test efficiency and coverage
          </CardDescription>
        </CardHeader>
        <CardContent>
          {stats.optimization_opportunities.length === 0 ? (
            <p className="text-sm text-muted-foreground">No optimization opportunities.</p>
          ) : (
            <ul className="space-y-2">
              {stats.optimization_opportunities.map((opportunity, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2 p-2 bg-blue-50/30 dark:bg-blue-900/10 rounded border border-blue-200/30 text-sm"
                >
                  <span className="text-blue-600 font-semibold flex-shrink-0 mt-0.5">✓</span>
                  <span className="text-foreground">{opportunity}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
