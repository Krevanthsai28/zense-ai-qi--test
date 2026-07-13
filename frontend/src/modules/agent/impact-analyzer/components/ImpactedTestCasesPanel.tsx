"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { AlertCircle, ChevronDown, ChevronRight, CircleOff, GitBranch, Plus, Search, ShieldAlert, Sparkles, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { ImpactPriority, ImpactedTestCase } from "../types";

interface ImpactedTestCasesPanelProps {
  testCases: ImpactedTestCase[];
  onChange?: (updated: ImpactedTestCase[]) => void;
}

const EDITABLE_PRIORITIES: ImpactPriority[] = ["Mandatory", "High", "Medium", "Low"];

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
const scoringLogicFactors = [
  { icon: GitBranch, label: "(1) knowledge match and trace strength", detail: "stronger KB/graph links and shorter trace paths increase impact confidence." },
  { icon: Sparkles, label: "(2) impact reasoning and evidence", detail: "linked requirements, rules, and acceptance context raise impact confidence." },
  { icon: ShieldAlert, label: "(3) regression and defect criticality", detail: "known defect links and critical business flow coverage increase impact urgency." },
  { icon: CircleOff, label: "(4) weaker or indirect evidence", detail: "indirect links and low-confidence retrieval reduce final score." },
];

function PillCount({ label, count, cls }: { label: string; count: number; cls: string }) {
  return (
    <span className={cn("px-2.5 py-0.5 rounded-full text-xs font-medium", cls)}>
      {label}: {count}
    </span>
  );
}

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

function isExpectedResultText(text: string): boolean {
  return /^expected\s*result\s*:/i.test(text.trim());
}

function resolveTestCaseTitle(testCase: ImpactedTestCase): string {
  const id = testCase.test_case_id;
  const expectedResult = testCase.expected_result?.trim().toLowerCase();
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
    if (isExpectedResultText(normalized)) continue;
    if (expectedResult && normalized.toLowerCase() === expectedResult) continue;
    return normalized;
  }

  return "Scenario title unavailable";
}

function resolveTestCaseSummary(testCase: ImpactedTestCase): string | null {
  const title = resolveTestCaseTitle(testCase);
  const expectedResult = testCase.expected_result?.trim().toLowerCase();
  const candidates = [testCase.test_case_summary, testCase.test_case_scenario, testCase.test_case_description];

  for (const rawCandidate of candidates) {
    const candidate = rawCandidate?.trim();
    if (!candidate) continue;
    if (candidate === title) continue;
    if (isExpectedResultText(candidate)) continue;
    if (expectedResult && candidate.toLowerCase() === expectedResult) continue;
    return candidate;
  }

  return null;
}

function resolveTestCaseDescription(testCase: ImpactedTestCase): string | null {
  const description = testCase.test_case_description?.trim();
  return description ? description : null;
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

function priorityChip(priority: string): string {
  return priority;
}

function formatPriorityBadge(testCase: ImpactedTestCase): string {
  return priorityChip(testCase.priority);
}

function getSuggestedPriority(testCase: ImpactedTestCase): ImpactPriority {
  if (EDITABLE_PRIORITIES.includes(testCase.priority)) {
    return testCase.priority;
  }
  if (testCase.impact_level === "High") return "High";
  if (testCase.impact_level === "Low") return "Low";
  return "Medium";
}

function sortTestCases(testCases: ImpactedTestCase[]): ImpactedTestCase[] {
  return [...testCases].sort((a, b) => {
    const priorityDiff = (priorityOrder[a.priority] ?? 999) - (priorityOrder[b.priority] ?? 999);
    if (priorityDiff !== 0) return priorityDiff;

    const impactDiff = (impactOrder[a.impact_level] ?? 999) - (impactOrder[b.impact_level] ?? 999);
    if (impactDiff !== 0) return impactDiff;

    const leftScore = typeof a.priority_score === "number" ? a.priority_score : -1;
    const rightScore = typeof b.priority_score === "number" ? b.priority_score : -1;
    if (leftScore !== rightScore) return rightScore - leftScore;

    return a.test_case_id.localeCompare(b.test_case_id);
  });
}

function buildImpactEvidence(testCase: ImpactedTestCase): string[] {
  const explicitEvidence = (testCase.impact_evidence ?? []).filter((item) => item?.trim());
  if (explicitEvidence.length > 0) return explicitEvidence;

  const derived: string[] = [];
  if (testCase.linked_requirement_title) {
    derived.push(`Linked requirement context: ${testCase.linked_requirement_title}`);
  }
  if (testCase.linked_business_rules?.length) {
    derived.push(`Business rules linked: ${testCase.linked_business_rules.length}`);
  }
  if (testCase.linked_acceptance_criteria_ids?.length) {
    derived.push(`Acceptance criteria linked: ${testCase.linked_acceptance_criteria_ids.length}`);
  }
  if (testCase.linked_defect_ids?.length) {
    derived.push(`Defect links considered: ${testCase.linked_defect_ids.length}`);
  }
  if (testCase.trace_path?.length) {
    derived.push(`Trace links evaluated: ${testCase.trace_path.length}`);
  }
  if (testCase.source_project_id) {
    derived.push(`Source project evidence: ${testCase.source_project_id}`);
  }
  return derived;
}

function resolveDisplayedScore(testCase: ImpactedTestCase): number | null {
  if (typeof testCase.priority_score === "number" && Number.isFinite(testCase.priority_score)) {
    return Math.max(0, Math.min(1, testCase.priority_score));
  }
  return null;
}

function buildPriorityScoreNarrative(testCase: ImpactedTestCase, score: number | null): string {
  if (score === null) {
    return "Score is computed from graph trace strength, change-match confidence, coverage alignment, defect risk, and path directness penalties/bonuses.";
  }

  const priority = testCase.priority || "Medium";
  const factorCount = testCase.priority_factors?.length ?? 0;
  return `Score ${score.toFixed(2)} produced '${priority}' priority using ${factorCount} scored factor${factorCount === 1 ? "" : "s"} (trace strength, confidence, coverage, risk, and path directness).`;
}

export function ImpactedTestCasesPanel({ testCases, onChange }: ImpactedTestCasesPanelProps) {
  const [search, setSearch] = useState("");
  const [filterPriority, setFilterPriority] = useState<string>("All");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [localCases, setLocalCases] = useState<ImpactedTestCase[]>(testCases);
  const [isExcludedDialogOpen, setIsExcludedDialogOpen] = useState(false);
  const [pendingAddCase, setPendingAddCase] = useState<ImpactedTestCase | null>(null);
  const [selectedImpact, setSelectedImpact] = useState<ImpactPriority>("Medium");
  const [excludedPrecedencePercent, setExcludedPrecedencePercent] = useState(60);
  const [excludedSearch, setExcludedSearch] = useState("");

  useEffect(() => {
    setLocalCases(testCases);
  }, [testCases]);

  const commit = (next: ImpactedTestCase[]) => {
    setLocalCases(next);
    onChange?.(next);
  };

  const normalizedTestCases = useMemo(
    () => sortTestCases(localCases.map((testCase) => ({
      ...testCase,
      impact_level: normalizeImpactLevel(testCase.impact_level),
    }))),
    [localCases],
  );

  const exclusionCandidates = useMemo(
    () => [...normalizedTestCases]
      .filter((testCase) => testCase.excluded_from_primary_regression)
      .sort((a, b) => {
        const leftPriority = typeof a.priority_score === "number" ? a.priority_score : -1;
        const rightPriority = typeof b.priority_score === "number" ? b.priority_score : -1;
        if (leftPriority !== rightPriority) return rightPriority - leftPriority;
        const leftImpact = typeof a.impact_score === "number" ? a.impact_score : -1;
        const rightImpact = typeof b.impact_score === "number" ? b.impact_score : -1;
        if (leftImpact !== rightImpact) return rightImpact - leftImpact;
        return a.test_case_id.localeCompare(b.test_case_id);
      }),
    [normalizedTestCases],
  );

  useEffect(() => {
    if (exclusionCandidates.length === 0) {
      setExcludedPrecedencePercent(60);
      return;
    }
    setExcludedPrecedencePercent((current) => Math.min(Math.max(current, 0), 100));
  }, [exclusionCandidates.length]);

  const filteredExclusionCandidates = useMemo(() => {
    if (!excludedSearch.trim()) return exclusionCandidates;
    const query = excludedSearch.toLowerCase();
    return exclusionCandidates.filter((testCase) => {
      const title = resolveTestCaseTitle(testCase).toLowerCase();
      const reason = (testCase.exclusion_reason ?? "").toLowerCase();
      return (
        testCase.test_case_id.toLowerCase().includes(query) ||
        title.includes(query) ||
        reason.includes(query)
      );
    });
  }, [excludedSearch, exclusionCandidates]);

  const commonExclusionReason =
    "Excluded when any condition matches: score < 0.42, average confidence < 0.46, hops >= 3 and confidence < 0.62, hops >= 2 and confidence < 0.5, or inferred edges >= 2 and confidence < 0.58.";

  const visibleTestCases = useMemo(
    () => normalizedTestCases.filter((testCase) => !testCase.excluded_from_primary_regression),
    [normalizedTestCases],
  );

  const filteredVisibleTestCases = useMemo(() => {
    return visibleTestCases.filter((testCase) => {
      if (filterPriority !== "All" && testCase.priority !== filterPriority) return false;
      if (!search) return true;
      const title = resolveTestCaseTitle(testCase).toLowerCase();
      const query = search.toLowerCase();
      return (
        testCase.test_case_id.toLowerCase().includes(query) ||
        title.includes(query) ||
        testCase.impact_reason.toLowerCase().includes(query)
      );
    });
  }, [filterPriority, search, visibleTestCases]);

  const visibleCounts = useMemo(() => ({
    mandatory: visibleTestCases.filter((tc) => tc.priority === "Mandatory").length,
    high: visibleTestCases.filter((tc) => tc.priority === "High").length,
    medium: visibleTestCases.filter((tc) => tc.priority === "Medium").length,
    low: visibleTestCases.filter((tc) => tc.priority === "Low").length,
  }), [visibleTestCases]);

  const shownExclusionCount = filteredExclusionCandidates.length === 0
    ? 0
    : Math.max(1, Math.ceil((excludedPrecedencePercent / 100) * filteredExclusionCandidates.length));

  const visibleExcludedCandidates = filteredExclusionCandidates.slice(0, shownExclusionCount);

  const handleRemoveCase = (testCaseId: string) => {
    const next = localCases.map((testCase) => {
      if (testCase.test_case_id !== testCaseId) return testCase;
      return {
        ...testCase,
        excluded_from_primary_regression: true,
        exclusion_reason: testCase.exclusion_reason || "Moved from impacted list by reviewer.",
      };
    });
    commit(next);
    if (expandedId === testCaseId) {
      setExpandedId(null);
    }
  };

  const handlePromptAddExcluded = (testCase: ImpactedTestCase) => {
    setPendingAddCase(testCase);
    setSelectedImpact(getSuggestedPriority(testCase));
  };

  const handleConfirmAddExcluded = () => {
    if (!pendingAddCase) return;
    const next = localCases.map((testCase) => {
      if (testCase.test_case_id !== pendingAddCase.test_case_id) return testCase;
      return {
        ...testCase,
        priority: selectedImpact,
        excluded_from_primary_regression: false,
        exclusion_reason: undefined,
      };
    });
    commit(next);
    setPendingAddCase(null);
    setIsExcludedDialogOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-gradient-to-r from-primary/5 via-background to-violet-500/5 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground shrink-0">Scoring logic</span>
          <div className="flex flex-wrap items-center gap-1.5 flex-1">
            {scoringLogicFactors.map(({ icon: Icon, label, detail }) => (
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

      <div className="rounded-xl border border-border bg-card p-3 flex flex-wrap items-center gap-3 text-xs">
        <span className="font-semibold text-sm">
          {visibleTestCases.length} impacted test case{visibleTestCases.length !== 1 ? "s" : ""}
        </span>
        <span className="text-muted-foreground">·</span>
        {visibleCounts.mandatory > 0 && <PillCount label="Mandatory" count={visibleCounts.mandatory} cls={priorityStyles.Mandatory.badge} />}
        {visibleCounts.high > 0 && <PillCount label="High" count={visibleCounts.high} cls={priorityStyles.High.badge} />}
        {visibleCounts.medium > 0 && <PillCount label="Medium" count={visibleCounts.medium} cls={priorityStyles.Medium.badge} />}
        {visibleCounts.low > 0 && <PillCount label="Low" count={visibleCounts.low} cls={priorityStyles.Low.badge} />}
      </div>

      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search impacted test cases…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-border bg-card text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
        </div>
        <select
          value={filterPriority}
          onChange={(e) => setFilterPriority(e.target.value)}
          className="rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
        >
          <option value="All">All impacted levels</option>
          {EDITABLE_PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>{priority}</option>
          ))}
        </select>
        {(search || filterPriority !== "All") && (
          <Button variant="ghost" size="sm" onClick={() => { setSearch(""); setFilterPriority("All"); }}>
            Clear filters
          </Button>
        )}
        <Button size="sm" onClick={() => setIsExcludedDialogOpen(true)} className="gap-2">
          <Plus className="w-3.5 h-3.5" />
          Excluded TestCases
          <Badge variant="secondary" className="font-mono text-[10px]">{exclusionCandidates.length}</Badge>
        </Button>
        <span className="text-xs text-muted-foreground ml-auto">{filteredVisibleTestCases.length} shown</span>
      </div>

      {visibleTestCases.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="pt-6 text-center py-12">
            <AlertCircle className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">No impacted test cases are currently in the active regression set.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="rounded-xl border border-border overflow-hidden">
          <div className="max-h-[720px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-muted/90 backdrop-blur-sm border-b border-border">
                <tr>
                  <th className="px-3 py-2.5 text-left font-medium text-muted-foreground w-28">TC ID</th>
                  <th className="px-3 py-2.5 text-left font-medium text-muted-foreground">Title</th>
                  <th className="px-3 py-2.5 text-left font-medium text-muted-foreground w-20">Score</th>
                  <th className="px-3 py-2.5 text-left font-medium text-muted-foreground w-40">Priority</th>
                  <th className="px-3 py-2.5 text-left font-medium text-muted-foreground w-24">Impact</th>
                  <th className="px-3 py-2.5 text-right font-medium text-muted-foreground w-24">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredVisibleTestCases.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground text-sm">
                      No impacted test cases match the current filters.
                    </td>
                  </tr>
                ) : (
                  filteredVisibleTestCases.map((testCase) => {
                    const title = resolveTestCaseTitle(testCase);
                    const summary = resolveTestCaseSummary(testCase);
                    const description = resolveTestCaseDescription(testCase);
                    const styles = priorityStyles[testCase.priority] ?? priorityStyles.Low;
                    const evidence = buildImpactEvidence(testCase);
                    const primaryReason = (testCase.impact_primary_reason || testCase.impact_reason || "").trim();
                    const displayedScore = resolveDisplayedScore(testCase);
                    const scoreNarrative = buildPriorityScoreNarrative(testCase, displayedScore);

                    return (
                      <Fragment key={testCase.test_case_id}>
                        <tr
                          className="hover:bg-muted/30 cursor-pointer transition-colors"
                          onClick={() => setExpandedId(expandedId === testCase.test_case_id ? null : testCase.test_case_id)}
                        >
                          <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground align-top">
                            <div className="flex items-center gap-2">
                              {expandedId === testCase.test_case_id ? (
                                <ChevronDown className="w-4 h-4 text-muted-foreground" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-muted-foreground" />
                              )}
                              <span>{testCase.test_case_id}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 min-w-0">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-medium text-foreground break-words">{title}</p>
                              </div>
                              {summary && (
                                <p className="text-xs text-muted-foreground line-clamp-2">{summary}</p>
                              )}
                              {testCase.priority_reason && (
                                <p className="text-[11px] text-muted-foreground line-clamp-1" title={testCase.priority_reason}>
                                  {testCase.priority_reason}
                                </p>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            {displayedScore !== null ? (
                              <Badge variant="outline" className="text-xs font-mono">
                                {displayedScore.toFixed(2)}
                              </Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap", styles.badge)}>
                                {formatPriorityBadge(testCase)}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap border bg-background text-foreground/80">
                                {testCase.impact_level}
                              </span>
                            </div>
                          </td>
                          <td className="px-2 py-2.5 align-top" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              <button
                                onClick={() => handleRemoveCase(testCase.test_case_id)}
                                className="p-1.5 rounded hover:bg-destructive/10 hover:text-destructive"
                                title="Remove from impacted list"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>

                        {expandedId === testCase.test_case_id && (
                          <tr className="bg-muted/20">
                            <td colSpan={6} className="px-5 py-4">
                              <div className="space-y-4 text-sm max-w-6xl">
                                <div className="space-y-3">
                                  {testCase.priority_reason && (
                                    <div className="rounded-xl border bg-primary/5 px-3 py-2">
                                      <h4 className="mb-1 font-semibold">Execution Priority</h4>
                                      <p className="text-sm text-foreground/90">
                                        {typeof testCase.priority_rank === "number" ? `#${testCase.priority_rank} · ` : ""}
                                        {testCase.priority_reason}
                                      </p>
                                    </div>
                                  )}

                                  <div className={cn("rounded-xl border p-3", styles.badge)}>
                                    <h4 className="mb-1 font-semibold">Scoring Rationale</h4>
                                    <p className="text-sm text-foreground/90">{scoreNarrative}</p>
                                  </div>

                                  <div className="rounded-xl border bg-background p-3">
                                    <h4 className="mb-2 font-semibold text-muted-foreground">Scoring Factors</h4>
                                    {testCase.priority_factors && testCase.priority_factors.length > 0 ? (
                                      <ul className="space-y-1 text-foreground/90 mb-3">
                                        {testCase.priority_factors.map((factor) => (
                                          <li key={factor} className="flex gap-2">
                                            <span className="text-muted-foreground">•</span>
                                            <span>{factor}</span>
                                          </li>
                                        ))}
                                      </ul>
                                    ) : (
                                      <div className="rounded-lg border border-dashed bg-muted/30 px-3 py-4 text-xs text-muted-foreground mb-3">
                                        No factorized scoring breakdown available.
                                      </div>
                                    )}

                                    <div className="grid gap-2 md:grid-cols-2">
                                      <div className="rounded-lg border bg-muted/40 px-3 py-2">
                                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Score Driver</p>
                                        <p className="text-sm font-medium text-foreground break-words">
                                          {testCase.priority_factors?.[0] || primaryReason || "Primary score driver unavailable."}
                                        </p>
                                      </div>
                                      <div className="rounded-lg border bg-muted/40 px-3 py-2">
                                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Score Constraint</p>
                                        <p className="text-sm font-medium text-foreground break-words">
                                          {testCase.priority_factors?.find((factor) => factor.includes("-") || factor.toLowerCase().includes("penalty")) || "No explicit penalty factor recorded."}
                                        </p>
                                      </div>
                                    </div>
                                  </div>
                                </div>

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
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Dialog open={isExcludedDialogOpen} onOpenChange={setIsExcludedDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-hidden">
          <DialogHeader>
            <DialogTitle>Excluded TestCases</DialogTitle>
            <DialogDescription>
              Review excluded candidates and add them back to the impacted regression set with the impact you choose.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 overflow-hidden">
            <div className="rounded-xl border bg-muted/20 p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">Default precedence</p>
                  <p className="text-xs text-muted-foreground">
                    Show the highest-ranked excluded candidates first. Move the slider to vary how many excluded test cases appear.
                  </p>
                </div>
                <Badge variant="outline" className="font-mono text-xs">
                  {excludedPrecedencePercent}%
                </Badge>
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Search excluded test cases…"
                  value={excludedSearch}
                  onChange={(e) => setExcludedSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-border bg-card text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              </div>

              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{shownExclusionCount}/{filteredExclusionCandidates.length} shown</span>
                {excludedSearch.trim() && <span>Filtered from {exclusionCandidates.length}</span>}
              </div>

              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={excludedPrecedencePercent}
                disabled={filteredExclusionCandidates.length === 0}
                onChange={(e) => setExcludedPrecedencePercent(Number(e.target.value))}
                className="w-full accent-primary"
              />
            </div>

            <div className="rounded-xl border bg-muted/10 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">Exclusion reason</p>
              <p className="text-sm text-foreground/90">{commonExclusionReason}</p>
            </div>

            <div className="rounded-xl border overflow-hidden">
              <div className="max-h-[420px] overflow-y-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-muted/90 backdrop-blur-sm border-b border-border">
                    <tr>
                      <th className="px-3 py-2.5 text-left font-medium text-muted-foreground w-28">TC ID</th>
                      <th className="px-3 py-2.5 text-left font-medium text-muted-foreground">Title</th>
                      <th className="px-3 py-2.5 text-right font-medium text-muted-foreground w-24">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visibleExcludedCandidates.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-4 py-10 text-center text-muted-foreground text-sm">
                          No excluded test cases available.
                        </td>
                      </tr>
                    ) : (
                      visibleExcludedCandidates.map((testCase) => (
                        <tr key={`excluded-${testCase.test_case_id}`} className="hover:bg-muted/20 transition-colors">
                          <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground align-top">{testCase.test_case_id}</td>
                          <td className="px-3 py-2.5 align-top">
                            <div className="space-y-1">
                              <p className="font-medium text-foreground break-words">{resolveTestCaseTitle(testCase)}</p>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right align-top">
                            <Button size="sm" variant="outline" onClick={() => handlePromptAddExcluded(testCase)} className="gap-1.5">
                              <Plus className="w-3.5 h-3.5" />
                              Add
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsExcludedDialogOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(pendingAddCase)} onOpenChange={(open) => { if (!open) setPendingAddCase(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Select Impact</DialogTitle>
            <DialogDescription>
              Choose the impact for {pendingAddCase?.test_case_id} before adding it back to the impacted test cases table.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="rounded-lg border bg-muted/20 px-3 py-2">
              <p className="text-xs font-mono text-muted-foreground">{pendingAddCase?.test_case_id}</p>
              <p className="text-sm font-medium text-foreground">{pendingAddCase ? resolveTestCaseTitle(pendingAddCase) : ""}</p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Impact</label>
              <select
                value={selectedImpact}
                onChange={(e) => setSelectedImpact(e.target.value as ImpactPriority)}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              >
                {EDITABLE_PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>{priority}</option>
                ))}
              </select>
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setPendingAddCase(null)}>Cancel</Button>
            <Button onClick={handleConfirmAddExcluded}>Add to impacted tests</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
