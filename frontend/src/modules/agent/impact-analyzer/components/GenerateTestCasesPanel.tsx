"use client";

import React, { useState, useMemo } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  Pencil,
  Copy,
  Check,
  CheckCircle2,
  XCircle,
  Search,
  X,
  Plus,
  Trash2,
  Wand2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { GeneratedTestCase, ImpactPriority } from "../types";
import { formatPriorityLabel } from "../utils/priority-labels";

interface GenerateTestCasesPanelProps {
  generatedTestCases: GeneratedTestCase[];
  onChange?: (updated: GeneratedTestCase[]) => void;
}

// ── Priority colours (mirror CaseGeni priority scale) ──────────────────────

const PRIORITY_LABEL: Record<string, { label: string; cls: string }> = {
  Mandatory: { label: "P0 Must Have", cls: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300" },
  High:      { label: "P1 Should Have", cls: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300" },
  Medium:    { label: "P2 Could Have", cls: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300" },
  Low:       { label: "P3 Nice to Have", cls: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300" },
};

const SOURCE_LABEL: Record<string, { label: string; cls: string }> = {
  bdd_generated: { label: "BDD Generated",  cls: "bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300" },
  coverage_gap:  { label: "Coverage Gap",   cls: "bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300" },
};

const SCENARIO_COLORS: Record<string, string> = {
  Positive:           "bg-green-100 text-green-700",
  Negative:           "bg-red-100 text-red-700",
  "Edge Case":        "bg-yellow-100 text-yellow-800",
  "Exception Handling":"bg-orange-100 text-orange-700",
  Security:           "bg-rose-100 text-rose-700",
  Performance:        "bg-sky-100 text-sky-700",
  Compatibility:      "bg-indigo-100 text-indigo-700",
};

const LAYER_COLORS: Record<string, string> = {
  UI:       "bg-purple-100 text-purple-700",
  API:      "bg-blue-100 text-blue-700",
  Database: "bg-green-100 text-green-700",
  ETL:      "bg-teal-100 text-teal-700",
};

const APPROVAL_LABEL: Record<"approved" | "rejected" | "pending" | "unset", { label: string; cls: string }> = {
  approved: { label: "✓ Approved", cls: "bg-green-100 text-green-700" },
  rejected: { label: "✕ Rejected", cls: "bg-red-100 text-red-700" },
  pending: { label: "⏳ Pending", cls: "bg-yellow-100 text-yellow-700" },
  unset: { label: "• Untouched", cls: "bg-gray-100 text-gray-600" },
};

function formatPriorityBadge(priority: ImpactPriority): string {
  return PRIORITY_LABEL[priority]?.label ?? priority;
}

// ── Inline edit modal ────────────────────────────────────────────────────────

interface EditModalProps {
  tc: GeneratedTestCase;
  onSave: (updated: GeneratedTestCase) => void;
  onClose: () => void;
}

function EditModal({ tc, onSave, onClose }: EditModalProps) {
  const [title, setTitle] = useState(tc.test_case_title);
  const [description, setDescription] = useState(tc.description);
  const [priority, setPriority] = useState<ImpactPriority>(tc.priority);
  const [scenarioType, setScenarioType] = useState(tc.scenario_type ?? "Positive");
  const [layer, setLayer] = useState(tc.layer ?? "UI");
  const [criteria, setCriteria] = useState<string[]>([...tc.acceptance_criteria]);

  const updateCriterion = (idx: number, val: string) =>
    setCriteria((prev) => prev.map((c, i) => (i === idx ? val : c)));
  const removeCriterion = (idx: number) =>
    setCriteria((prev) => prev.filter((_, i) => i !== idx));
  const addCriterion = () => setCriteria((prev) => [...prev, ""]);

  const handleSave = () => {
    onSave({
      ...tc,
      test_case_title: title.trim() || tc.test_case_title,
      description: description.trim(),
      priority,
      scenario_type: scenarioType,
      layer,
      acceptance_criteria: criteria.filter((c) => c.trim()),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="bg-background rounded-xl border border-border shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div>
            <h2 className="text-base font-semibold">Edit Test Case</h2>
            <p className="text-xs text-muted-foreground font-mono">{tc.test_case_id}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded hover:bg-muted">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Title */}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
          </div>

          {/* Priority / Scenario / Layer row */}
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as ImpactPriority)}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              >
                {(["Mandatory", "High", "Medium", "Low"] as ImpactPriority[]).map((p) => (
                  <option key={p} value={p}>{formatPriorityLabel(p)}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Scenario</label>
              <select
                value={scenarioType}
                onChange={(e) => setScenarioType(e.target.value)}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              >
                {["Positive", "Negative", "Edge Case", "Exception Handling", "Security", "Performance", "Compatibility"].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Layer</label>
              <select
                value={layer}
                onChange={(e) => setLayer(e.target.value)}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              >
                {["UI", "API", "Database", "ETL"].map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Description */}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Description / Objective</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none"
            />
          </div>

          {/* Acceptance Criteria / Steps */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Steps / Acceptance Criteria
              </label>
              <button
                onClick={addCriterion}
                className="flex items-center gap-1 text-xs text-primary hover:underline"
              >
                <Plus className="w-3 h-3" /> Add step
              </button>
            </div>
            <div className="space-y-2">
              {criteria.map((c, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <span className="mt-2 text-xs text-muted-foreground min-w-[18px]">{idx + 1}.</span>
                  <textarea
                    value={c}
                    onChange={(e) => updateCriterion(idx, e.target.value)}
                    rows={2}
                    className="flex-1 rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none"
                  />
                  <button
                    onClick={() => removeCriterion(idx)}
                    className="mt-2 p-1 rounded hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {criteria.length === 0 && (
                <p className="text-xs text-muted-foreground italic">No steps yet — add one above.</p>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-border">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" onClick={handleSave}>Save Changes</Button>
        </div>
      </div>
    </div>
  );
}

// ── Counts helper ─────────────────────────────────────────────────────────────

function PillCount({ label, count, cls }: { label: string; count: number; cls: string }) {
  return (
    <span className={cn("px-2.5 py-0.5 rounded-full text-xs font-medium", cls)}>
      {label}: {count}
    </span>
  );
}

// ── Main panel ────────────────────────────────────────────────────────────────

export function GenerateTestCasesPanel({ generatedTestCases, onChange }: GenerateTestCasesPanelProps) {
  const [search, setSearch] = useState("");
  const [filterPriority, setFilterPriority] = useState("All");
  const [filterSource, setFilterSource] = useState("All");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [copiedIds, setCopiedIds] = useState<Set<string>>(new Set());
  const [localCases, setLocalCases] = useState<GeneratedTestCase[]>(generatedTestCases);

  // Sync external changes into local state
  React.useEffect(() => {
    setLocalCases(generatedTestCases);
  }, [generatedTestCases]);

  const commit = (next: GeneratedTestCase[]) => {
    setLocalCases(next);
    onChange?.(next);
  };

  const handleSave = (updated: GeneratedTestCase) => {
    commit(localCases.map((tc) => (tc.test_case_id === updated.test_case_id ? updated : tc)));
  };

  const nextGeneratedId = (cases: GeneratedTestCase[]): string => {
    const nums = cases
      .map((tc) => {
        const m = String(tc.test_case_id ?? "").match(/(\d+)(?!.*\d)/);
        return m ? Number(m[1]) : 0;
      })
      .filter((n) => Number.isFinite(n));
    const next = (nums.length ? Math.max(...nums) : 0) + 1;
    return `GEN-TC-${String(next).padStart(3, "0")}`;
  };

  const handleAddCase = () => {
    const newCase: GeneratedTestCase = {
      test_case_id: nextGeneratedId(localCases),
      test_case_title: "New test case",
      description: "",
      preconditions: [],
      test_data: [],
      expected_result: "",
      acceptance_criteria: [""],
      priority: "Medium",
      generated_by: "impact-analyzer",
      source: "coverage_gap",
      scenario_type: "Positive",
      layer: "UI",
    };
    const next = [...localCases, newCase];
    commit(next);
    setEditingId(newCase.test_case_id);
    setExpandedId(newCase.test_case_id);
  };

  const handleDeleteCase = (testCaseId: string) => {
    const next = localCases.filter((tc) => tc.test_case_id !== testCaseId);
    commit(next);
    if (expandedId === testCaseId) setExpandedId(null);
    if (editingId === testCaseId) setEditingId(null);
  };

  const copyToClipboard = (tc: GeneratedTestCase) => {
    const text =
      `[${tc.test_case_id}] ${tc.test_case_title}\n\n` +
      `Priority: ${tc.priority}\n` +
      (tc.preconditions && tc.preconditions.length > 0
        ? `Preconditions:\n${tc.preconditions.map((p, i) => `  ${i + 1}. ${p}`).join("\n")}\n\n`
        : "") +
      (tc.test_data && tc.test_data.length > 0
        ? `Test Data:\n${tc.test_data.map((d, i) => `  ${i + 1}. ${d}`).join("\n")}\n\n`
        : "") +
      (tc.description ? `Description: ${tc.description}\n\n` : "") +
      (tc.expected_result ? `Expected Result: ${tc.expected_result}\n\n` : "") +
      `Steps / Acceptance Criteria:\n` +
      tc.acceptance_criteria.map((ac, i) => `  ${i + 1}. ${ac}`).join("\n");
    navigator.clipboard.writeText(text).then(() => {
      setCopiedIds((prev) => new Set(prev).add(tc.test_case_id));
      setTimeout(() => {
        setCopiedIds((prev) => {
          const next = new Set(prev);
          next.delete(tc.test_case_id);
          return next;
        });
      }, 2000);
    });
  };

  const updateApprovalStatus = (testCaseId: string, status: "approved" | "rejected") => {
    commit(
      localCases.map((tc) => {
        if (tc.test_case_id !== testCaseId) return tc;
        return {
          ...tc,
          approval_status: status,
        };
      }),
    );
  };

  const priorities = useMemo(
    () => ["All", ...Array.from(new Set(localCases.map((tc) => tc.priority)))],
    [localCases],
  );

  const sources = useMemo(() => {
    const s = new Set(localCases.map((tc) => tc.source ?? "coverage_gap"));
    return ["All", ...Array.from(s)];
  }, [localCases]);

  const filtered = useMemo(() => {
    return localCases.filter((tc) => {
      if (filterPriority !== "All" && tc.priority !== filterPriority) return false;
      if (filterSource !== "All" && (tc.source ?? "coverage_gap") !== filterSource) return false;
      if (search) {
        const q = search.toLowerCase();
        return (
          tc.test_case_id.toLowerCase().includes(q) ||
          tc.test_case_title.toLowerCase().includes(q) ||
          tc.description?.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [localCases, filterPriority, filterSource, search]);

  const counts = useMemo(() => ({
    bdd: localCases.filter((tc) => tc.source === "bdd_generated").length,
    gap: localCases.filter((tc) => !tc.source || tc.source === "coverage_gap").length,
    mandatory: localCases.filter((tc) => tc.priority === "Mandatory").length,
    high: localCases.filter((tc) => tc.priority === "High").length,
    medium: localCases.filter((tc) => tc.priority === "Medium").length,
    low: localCases.filter((tc) => tc.priority === "Low").length,
    approved: localCases.filter((tc) => tc.approval_status === "approved").length,
    rejected: localCases.filter((tc) => tc.approval_status === "rejected").length,
  }), [localCases]);

  const editingTC = editingId ? localCases.find((tc) => tc.test_case_id === editingId) ?? null : null;

  if (localCases.length === 0) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-xl border border-primary/20 bg-gradient-to-r from-primary/5 via-background to-violet-500/5 p-4">
          <Wand2 className="w-5 h-5 mt-0.5 flex-shrink-0 text-violet-500" />
          <p className="text-sm text-muted-foreground">
            No new test cases generated yet. Use <strong>Generate Test Cases</strong> in the Summary tab
            to create tests from BDD scenarios, or run an analysis with KB coverage enabled.
          </p>
        </div>
        <Card className="border-dashed">
          <CardContent className="pt-6 text-center py-12">
            <AlertCircle className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">No generated test cases yet.</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Info banner */}
      <div className="flex items-start gap-2 rounded-xl border border-primary/20 bg-gradient-to-r from-primary/5 via-background to-violet-500/5 p-4">
        <Wand2 className="w-5 h-5 mt-0.5 flex-shrink-0 text-violet-500" />
        <p className="text-sm text-muted-foreground">
          Test cases below were generated by CaseGeni from BDD scenarios or coverage gaps identified in
          the impact analysis. Click any row to expand, or use the <Pencil className="inline w-3 h-3" /> edit button to refine.
        </p>
      </div>

      {/* Summary bar */}
      <div className="rounded-xl border border-border bg-card p-3 flex flex-wrap items-center gap-3 text-xs">
        <span className="font-semibold text-sm">{localCases.length} generated test case{localCases.length !== 1 ? "s" : ""}</span>
        <span className="text-muted-foreground">·</span>
        {counts.bdd > 0 && (
          <PillCount label="BDD Scenarios" count={counts.bdd} cls={SOURCE_LABEL.bdd_generated.cls} />
        )}
        {counts.gap > 0 && (
          <PillCount label="Coverage Gaps" count={counts.gap} cls={SOURCE_LABEL.coverage_gap.cls} />
        )}
        <span className="text-muted-foreground">·</span>
        {counts.mandatory > 0 && <PillCount label={formatPriorityLabel("Mandatory")} count={counts.mandatory} cls={PRIORITY_LABEL.Mandatory.cls} />}
        {counts.high > 0      && <PillCount label={formatPriorityLabel("High")} count={counts.high} cls={PRIORITY_LABEL.High.cls} />}
        {counts.medium > 0    && <PillCount label={formatPriorityLabel("Medium")} count={counts.medium} cls={PRIORITY_LABEL.Medium.cls} />}
        {counts.low > 0       && <PillCount label={formatPriorityLabel("Low")} count={counts.low} cls={PRIORITY_LABEL.Low.cls} />}
        {(counts.approved > 0 || counts.rejected > 0) && <span className="text-muted-foreground">·</span>}
        {counts.approved > 0 && <PillCount label="Approved" count={counts.approved} cls={APPROVAL_LABEL.approved.cls} />}
        {counts.rejected > 0 && <PillCount label="Rejected" count={counts.rejected} cls={APPROVAL_LABEL.rejected.cls} />}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search test cases…"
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
          {priorities.map((p) => <option key={p}>{p}</option>)}
        </select>
        {sources.length > 2 && (
          <select
            value={filterSource}
            onChange={(e) => setFilterSource(e.target.value)}
            className="rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
          >
            {sources.map((s) => (
              <option key={s} value={s}>
                {s === "All" ? "All sources" : s === "bdd_generated" ? "BDD Generated" : "Coverage Gap"}
              </option>
            ))}
          </select>
        )}
        {(search || filterPriority !== "All" || filterSource !== "All") && (
          <Button variant="ghost" size="sm" onClick={() => { setSearch(""); setFilterPriority("All"); setFilterSource("All"); }}>
            Clear filters
          </Button>
        )}
        <Button size="sm" onClick={handleAddCase} className="gap-1.5">
          <Plus className="w-3.5 h-3.5" />
          Add test case
        </Button>
        <span className="text-xs text-muted-foreground ml-auto">{filtered.length} shown</span>
      </div>

      {/* Scrollable test case table */}
      <div className="rounded-xl border border-border overflow-hidden">
        <div className="max-h-[680px] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-muted/90 backdrop-blur-sm border-b border-border">
              <tr>
                <th className="px-3 py-2.5 text-left font-medium text-muted-foreground w-28">ID</th>
                <th className="px-3 py-2.5 text-left font-medium text-muted-foreground w-28">Priority</th>
                <th className="px-3 py-2.5 text-left font-medium text-muted-foreground w-24">Layer</th>
                <th className="px-3 py-2.5 text-left font-medium text-muted-foreground w-32">Type</th>
                <th className="px-3 py-2.5 text-left font-medium text-muted-foreground w-28">Source</th>
                <th className="px-3 py-2.5 text-left font-medium text-muted-foreground">Title</th>
                <th className="px-3 py-2.5 text-left font-medium text-muted-foreground w-28">Status</th>
                <th className="px-3 py-2.5 text-right font-medium text-muted-foreground w-40">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground text-sm">
                    No test cases match the current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((tc) => (
                  <React.Fragment key={tc.test_case_id}>
                    {/* Row */}
                    <tr
                      className="hover:bg-muted/30 cursor-pointer transition-colors"
                      onClick={() => setExpandedId(expandedId === tc.test_case_id ? null : tc.test_case_id)}
                    >
                      <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">
                        {tc.test_case_id}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap",
                          PRIORITY_LABEL[tc.priority]?.cls ?? "bg-gray-100 text-gray-600")}>
                          {formatPriorityBadge(tc.priority)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {tc.layer ? (
                          <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium",
                            LAYER_COLORS[tc.layer] ?? "bg-gray-100 text-gray-600")}>
                            {tc.layer}
                          </span>
                        ) : <span className="text-muted-foreground text-xs">—</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        {tc.scenario_type ? (
                          <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap",
                            SCENARIO_COLORS[tc.scenario_type] ?? "bg-gray-100 text-gray-600")}>
                            {tc.scenario_type}
                          </span>
                        ) : <span className="text-muted-foreground text-xs">—</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        {(() => {
                          const src = tc.source ?? "coverage_gap";
                          const s = SOURCE_LABEL[src] ?? SOURCE_LABEL.coverage_gap;
                          return (
                            <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap", s.cls)}>
                              {s.label}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2.5 min-w-0 max-w-xs">
                        <div className="space-y-1">
                          <span className="block whitespace-normal break-words">{tc.test_case_title}</span>
                          {tc.priority_reason && (
                            <span className="block text-[11px] text-muted-foreground line-clamp-1" title={tc.priority_reason}>
                              {tc.priority_reason}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        {(() => {
                          const status = tc.approval_status ?? "unset";
                          const s = APPROVAL_LABEL[status];
                          return (
                            <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap", s.cls)}>
                              {s.label}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-0.5">
                          <button
                            onClick={() => updateApprovalStatus(tc.test_case_id, "approved")}
                            className={cn(
                              "p-1.5 rounded hover:bg-green-100",
                              (tc.approval_status ?? "pending") === "approved"
                                ? "bg-green-100"
                                : "",
                            )}
                            title="Approve"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
                          </button>
                          <button
                            onClick={() => updateApprovalStatus(tc.test_case_id, "rejected")}
                            className={cn(
                              "p-1.5 rounded hover:bg-red-100",
                              (tc.approval_status ?? "pending") === "rejected"
                                ? "bg-red-100"
                                : "",
                            )}
                            title="Reject"
                          >
                            <XCircle className="w-3.5 h-3.5 text-red-600" />
                          </button>
                          <button
                            onClick={() => setEditingId(tc.test_case_id)}
                            className="p-1.5 rounded hover:bg-muted"
                            title="Edit"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => copyToClipboard(tc)}
                            className="p-1.5 rounded hover:bg-muted"
                            title="Copy"
                          >
                            {copiedIds.has(tc.test_case_id)
                              ? <Check className="w-3.5 h-3.5 text-green-600" />
                              : <Copy className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            onClick={() => handleDeleteCase(tc.test_case_id)}
                            className="p-1.5 rounded hover:bg-destructive/10 hover:text-destructive"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* Expanded row */}
                    {expandedId === tc.test_case_id && (
                      <tr className="bg-muted/20">
                        <td colSpan={8} className="px-5 py-4">
                          <div className="space-y-3 text-sm max-w-4xl">
                            {tc.priority_reason && (
                              <div className="rounded-xl border bg-primary/5 px-3 py-2">
                                <p className="font-semibold text-foreground mb-1">Execution Priority</p>
                                <p className="text-muted-foreground">
                                  {typeof tc.priority_rank === "number" ? `#${tc.priority_rank} · ` : ""}
                                  {tc.priority_reason}
                                </p>
                              </div>
                            )}

                            {tc.preconditions && tc.preconditions.length > 0 && (
                              <div>
                                <p className="font-semibold text-foreground mb-1">Preconditions:</p>
                                <ul className="space-y-1 list-disc list-inside">
                                  {tc.preconditions.map((condition, idx) => (
                                    <li key={idx} className="text-muted-foreground">{condition}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {tc.test_data && tc.test_data.length > 0 && (
                              <div>
                                <p className="font-semibold text-foreground mb-1">Test Data:</p>
                                <ul className="space-y-1 list-disc list-inside">
                                  {tc.test_data.map((dataPoint, idx) => (
                                    <li key={idx} className="text-muted-foreground">{dataPoint}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {tc.acceptance_criteria.length > 0 && (
                              <div>
                                <p className="font-semibold text-foreground mb-1">
                                  {tc.source === "bdd_generated" ? "Test Steps:" : "Acceptance Criteria:"}
                                </p>
                                <ol className="space-y-1 list-decimal list-inside">
                                  {tc.acceptance_criteria.map((ac, idx) => (
                                    <li key={idx} className="text-muted-foreground">{ac}</li>
                                  ))}
                                </ol>
                              </div>
                            )}

                            {tc.expected_result && (
                              <p className="text-muted-foreground">
                                <span className="font-semibold text-foreground">Expected Result: </span>
                                {tc.expected_result}
                              </p>
                            )}

                            <p className="text-xs text-muted-foreground">
                              Generated by <span className="font-semibold">{tc.generated_by}</span>
                            </p>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit modal */}
      {editingTC && (
        <EditModal
          key={editingTC.test_case_id}
          tc={editingTC}
          onSave={handleSave}
          onClose={() => setEditingId(null)}
        />
      )}
    </div>
  );
}
