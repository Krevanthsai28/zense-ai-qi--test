"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertTriangle,
  TrendingUp,
  Layers3,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Loader2,
  Wand2,
  CheckSquare,
  Square,
  Pencil,
  Save,
  X,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import type { CoverageGap, ImpactedTestCase, SummaryStats } from "../types";

interface SummaryPanelProps {
  stats: SummaryStats;
  testCases?: ImpactedTestCase[];
  onGenerateFromBDD?: (selectedOrEditedGaps: CoverageGap[]) => void;
  isGeneratingBDD?: boolean;
}

export function SummaryPanel({ stats, testCases = [], onGenerateFromBDD, isGeneratingBDD = false }: SummaryPanelProps) {
  const [expandedScenarios, setExpandedScenarios] = useState<Set<string>>(new Set());
  const [selectedScenarios, setSelectedScenarios] = useState<Set<string>>(new Set());
  const [editingGapId, setEditingGapId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, CoverageGap>>({});
  const crSpecificScenarios =
    stats.cr_specific_scenarios && stats.cr_specific_scenarios.length > 0
      ? stats.cr_specific_scenarios
      : stats.coverage_gaps.filter((gap) => gap.is_cr_specific);

  const allSelected = crSpecificScenarios.length > 0 && selectedScenarios.size === crSpecificScenarios.length;
  const selectedCount = selectedScenarios.size;

  const toggleScenario = (gapId: string) => {
    setExpandedScenarios((prev) => {
      const newSet = new Set(prev);
      newSet.has(gapId) ? newSet.delete(gapId) : newSet.add(gapId);
      return newSet;
    });
  };

  const toggleScenarioSelection = (gapId: string) => {
    setSelectedScenarios((prev) => {
      const next = new Set(prev);
      if (next.has(gapId)) {
        next.delete(gapId);
      } else {
        next.add(gapId);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedScenarios(new Set());
      return;
    }
    setSelectedScenarios(new Set(crSpecificScenarios.map((g) => g.gap_id)));
  };

  const beginEditGap = (gap: CoverageGap) => {
    setDrafts((prev) => ({
      ...prev,
      [gap.gap_id]: JSON.parse(JSON.stringify(gap)) as CoverageGap,
    }));
    setEditingGapId(gap.gap_id);
    setExpandedScenarios((prev) => new Set(prev).add(gap.gap_id));
  };

  const cancelEditGap = (gapId: string) => {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[gapId];
      return next;
    });
    setEditingGapId((prev) => (prev === gapId ? null : prev));
  };

  const saveEditGap = (gapId: string) => {
    setEditingGapId((prev) => (prev === gapId ? null : prev));
  };

  const editableGap = (gap: CoverageGap): CoverageGap => drafts[gap.gap_id] ?? gap;

  const updateDraftField = (gapId: string, field: keyof CoverageGap, value: unknown) => {
    setDrafts((prev) => {
      const draft = prev[gapId];
      if (!draft) return prev;
      return {
        ...prev,
        [gapId]: {
          ...draft,
          [field]: value,
        },
      };
    });
  };

  const updateDraftScenario = (gapId: string, scenarioIndex: number, field: "title" | "given" | "when", value: string) => {
    setDrafts((prev) => {
      const draft = prev[gapId];
      if (!draft) return prev;
      const scenarios = [...(draft.bdd_scenarios ?? [])];
      if (!scenarios[scenarioIndex]) return prev;
      scenarios[scenarioIndex] = {
        ...scenarios[scenarioIndex],
        [field]: value,
      };
      return {
        ...prev,
        [gapId]: {
          ...draft,
          bdd_scenarios: scenarios,
        },
      };
    });
  };

  const updateDraftThen = (gapId: string, scenarioIndex: number, thenIndex: number, value: string) => {
    setDrafts((prev) => {
      const draft = prev[gapId];
      if (!draft) return prev;
      const scenarios = [...(draft.bdd_scenarios ?? [])];
      if (!scenarios[scenarioIndex]) return prev;
      const thenArr = [...(scenarios[scenarioIndex].then ?? [])];
      if (thenIndex < 0 || thenIndex >= thenArr.length) return prev;
      thenArr[thenIndex] = value;
      scenarios[scenarioIndex] = {
        ...scenarios[scenarioIndex],
        then: thenArr,
      };
      return {
        ...prev,
        [gapId]: {
          ...draft,
          bdd_scenarios: scenarios,
        },
      };
    });
  };

  const addDraftThen = (gapId: string, scenarioIndex: number) => {
    setDrafts((prev) => {
      const draft = prev[gapId];
      if (!draft) return prev;
      const scenarios = [...(draft.bdd_scenarios ?? [])];
      if (!scenarios[scenarioIndex]) return prev;
      scenarios[scenarioIndex] = {
        ...scenarios[scenarioIndex],
        then: [...(scenarios[scenarioIndex].then ?? []), ""],
      };
      return {
        ...prev,
        [gapId]: {
          ...draft,
          bdd_scenarios: scenarios,
        },
      };
    });
  };

  const removeDraftThen = (gapId: string, scenarioIndex: number, thenIndex: number) => {
    setDrafts((prev) => {
      const draft = prev[gapId];
      if (!draft) return prev;
      const scenarios = [...(draft.bdd_scenarios ?? [])];
      if (!scenarios[scenarioIndex]) return prev;
      const thenArr = [...(scenarios[scenarioIndex].then ?? [])].filter((_, idx) => idx !== thenIndex);
      scenarios[scenarioIndex] = {
        ...scenarios[scenarioIndex],
        then: thenArr,
      };
      return {
        ...prev,
        [gapId]: {
          ...draft,
          bdd_scenarios: scenarios,
        },
      };
    });
  };

  const getSelectedOrAllGaps = (): CoverageGap[] => {
    const selectedIds = selectedScenarios.size > 0
      ? selectedScenarios
      : new Set(crSpecificScenarios.map((g) => g.gap_id));

    return crSpecificScenarios
      .filter((gap) => selectedIds.has(gap.gap_id))
      .map((gap) => {
        const edited = drafts[gap.gap_id];
        return edited ?? gap;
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
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-violet-600" />
                CR-Specific Test Scenarios ({crSpecificScenarios.length})
              </CardTitle>
              <CardDescription>
                New test scenarios extracted from the change request using BDD format
              </CardDescription>
              {crSpecificScenarios.length > 0 && (
                <div className="flex items-center gap-3 text-xs text-muted-foreground pt-1">
                  <button
                    onClick={toggleSelectAll}
                    className="inline-flex items-center gap-1.5 hover:text-foreground"
                    type="button"
                  >
                    {allSelected ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                    {allSelected ? "Unselect all" : "Select all"}
                  </button>
                  <span>Selected: {selectedCount > 0 ? selectedCount : crSpecificScenarios.length}</span>
                </div>
              )}
            </div>
            {onGenerateFromBDD && crSpecificScenarios.length > 0 && (
              <Button
                size="sm"
                variant="default"
                onClick={() => onGenerateFromBDD(getSelectedOrAllGaps())}
                disabled={isGeneratingBDD}
                className="gap-2 bg-violet-600 hover:bg-violet-700 text-white shrink-0"
              >
                {isGeneratingBDD ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Generating…
                  </>
                ) : (
                  <>
                    <Wand2 className="w-3.5 h-3.5" />
                    Generate Test Cases
                  </>
                )}
              </Button>
            )}
          </div>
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
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleScenario(gap.gap_id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggleScenario(gap.gap_id);
                      }
                    }}
                    className="w-full px-4 py-3 flex items-center justify-between hover:bg-violet-50/50 dark:hover:bg-violet-950/20 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2 flex-1">
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleScenarioSelection(gap.gap_id);
                          }}
                          className="mt-0.5 text-violet-700 dark:text-violet-300"
                        >
                          {selectedScenarios.has(gap.gap_id)
                            ? <CheckSquare className="w-4 h-4" />
                            : <Square className="w-4 h-4" />}
                        </button>
                        <h4 className="font-semibold text-foreground text-left">{editableGap(gap).description}</h4>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={editableGap(gap).severity === "High" ? "destructive" : "secondary"}
                          className="flex-shrink-0"
                        >
                          {editableGap(gap).severity}
                        </Badge>
                        {editingGapId === gap.gap_id ? (
                          <>
                            <button
                              type="button"
                              className="p-1 rounded hover:bg-violet-100 dark:hover:bg-violet-900/30"
                              onClick={(e) => {
                                e.stopPropagation();
                                saveEditGap(gap.gap_id);
                              }}
                              title="Save scenario edits"
                            >
                              <Save className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              className="p-1 rounded hover:bg-violet-100 dark:hover:bg-violet-900/30"
                              onClick={(e) => {
                                e.stopPropagation();
                                cancelEditGap(gap.gap_id);
                              }}
                              title="Cancel scenario edits"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="p-1 rounded hover:bg-violet-100 dark:hover:bg-violet-900/30"
                            onClick={(e) => {
                              e.stopPropagation();
                              beginEditGap(gap);
                            }}
                            title="Edit scenario"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    {expandedScenarios.has(gap.gap_id) ? (
                      <ChevronUp className="w-4 h-4 text-muted-foreground self-center" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-muted-foreground self-center" />
                    )}
                  </div>

                  {expandedScenarios.has(gap.gap_id) && editableGap(gap).bdd_scenarios && (
                    <div className="border-t border-violet-200/40 dark:border-violet-800/40 px-4 py-3 space-y-3 bg-violet-50/30 dark:bg-violet-950/10">
                      {editingGapId === gap.gap_id && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 p-2 rounded border border-violet-200/50 dark:border-violet-800/50 bg-white/80 dark:bg-slate-950/80">
                          <div>
                            <label className="text-[11px] font-semibold text-muted-foreground">Scenario Group Title</label>
                            <input
                              type="text"
                              value={editableGap(gap).description}
                              onChange={(e) => updateDraftField(gap.gap_id, "description", e.target.value)}
                              className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-xs"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-semibold text-muted-foreground">Severity</label>
                            <select
                              value={editableGap(gap).severity}
                              onChange={(e) => updateDraftField(gap.gap_id, "severity", e.target.value as CoverageGap["severity"])}
                              className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-xs"
                            >
                              <option value="High">High</option>
                              <option value="Medium">Medium</option>
                              <option value="Low">Low</option>
                            </select>
                          </div>
                        </div>
                      )}
                      {editableGap(gap).bdd_scenarios!.map((scenario, idx) => (
                        <div key={idx} className="space-y-2 text-sm">
                          {editingGapId === gap.gap_id ? (
                            <div className="text-xs space-y-2 rounded border border-violet-200/50 dark:border-violet-800/50 bg-white/80 dark:bg-slate-950/80 p-2">
                              <div>
                                <label className="font-semibold text-muted-foreground">Scenario title</label>
                                <input
                                  type="text"
                                  value={scenario.title}
                                  onChange={(e) => updateDraftScenario(gap.gap_id, idx, "title", e.target.value)}
                                  className="mt-1 w-full rounded border border-border bg-background px-2 py-1"
                                />
                              </div>
                              <div>
                                <label className="font-semibold text-violet-700 dark:text-violet-300">Given</label>
                                <textarea
                                  value={scenario.given}
                                  onChange={(e) => updateDraftScenario(gap.gap_id, idx, "given", e.target.value)}
                                  rows={2}
                                  className="mt-1 w-full rounded border border-border bg-background px-2 py-1 resize-none"
                                />
                              </div>
                              <div>
                                <label className="font-semibold text-violet-700 dark:text-violet-300">When</label>
                                <textarea
                                  value={scenario.when}
                                  onChange={(e) => updateDraftScenario(gap.gap_id, idx, "when", e.target.value)}
                                  rows={2}
                                  className="mt-1 w-full rounded border border-border bg-background px-2 py-1 resize-none"
                                />
                              </div>
                              <div>
                                <div className="flex items-center justify-between">
                                  <label className="font-semibold text-violet-700 dark:text-violet-300">Then</label>
                                  <button
                                    type="button"
                                    onClick={() => addDraftThen(gap.gap_id, idx)}
                                    className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                                  >
                                    <Plus className="w-3 h-3" /> Add
                                  </button>
                                </div>
                                <div className="space-y-1 mt-1">
                                  {scenario.then.map((outcome, outIdx) => (
                                    <div key={outIdx} className="flex items-start gap-1">
                                      <textarea
                                        value={outcome}
                                        onChange={(e) => updateDraftThen(gap.gap_id, idx, outIdx, e.target.value)}
                                        rows={2}
                                        className="w-full rounded border border-border bg-background px-2 py-1 resize-none"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => removeDraftThen(gap.gap_id, idx, outIdx)}
                                        className="mt-1 p-1 rounded hover:bg-destructive/10 hover:text-destructive"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </div>
                          ) : (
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
                          )}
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
