"use client";

import { useState, useMemo } from "react";
import { Download, FileJson, FileSpreadsheet, ChevronDown, ChevronRight, Filter, FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import * as XLSX from "xlsx";
import type { CaseGeniResult, TestCase } from "../types";

interface ExportPanelProps {
  result: CaseGeniResult;
}

type FilterKey = "layer" | "type" | "automation" | "tags";

interface Filters {
  layer: string[];
  type: string[];
  automation: string[];
  tags: string[];
}

function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadCsv(rows: Record<string, unknown>[], filename: string) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]);
  const escape = (v: unknown) => {
    const s = Array.isArray(v) ? v.join(" | ") : String(v ?? "");
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [keys.join(","), ...rows.map((r) => keys.map((k) => escape(r[k])).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadExcel(rows: Record<string, unknown>[], filename: string) {
  if (!rows.length) return;
  const ws = XLSX.utils.json_to_sheet(
    rows.map((r) => {
      const flat: Record<string, string> = {};
      for (const [k, v] of Object.entries(r)) {
        flat[k] = Array.isArray(v) ? v.join(" | ") : String(v ?? "");
      }
      return flat;
    }),
  );
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Test Cases");
  XLSX.writeFile(wb, filename);
}

/** Extract unique sorted values for a filter field from test cases */
function extractOptions(testCases: TestCase[], key: FilterKey): string[] {
  const set = new Set<string>();
  for (const tc of testCases) {
    switch (key) {
      case "layer":
        if (tc.test_case_layer) set.add(tc.test_case_layer);
        break;
      case "type":
        if (tc.scenario_type) set.add(tc.scenario_type);
        if (tc.test_type) set.add(tc.test_type);
        if (tc.non_functional_type) set.add(tc.non_functional_type);
        break;
      case "automation":
        if (tc.automation_hint) set.add(tc.automation_hint);
        break;
      case "tags":
        if (tc.execution_tags) tc.execution_tags.forEach((t) => set.add(t));
        break;
    }
  }
  return Array.from(set).sort();
}

function matchesFilters(tc: TestCase, filters: Filters, allOptions: Record<FilterKey, string[]>): boolean {
  // Empty selection = no filter applied (show all for that dimension)
  // Layer filter
  if (filters.layer.length > 0 && !filters.layer.includes(tc.test_case_layer)) {
    return false;
  }
  // Type filter
  if (filters.type.length > 0) {
    const types = [tc.scenario_type, tc.test_type, tc.non_functional_type].filter(Boolean) as string[];
    if (!types.some((t) => filters.type.includes(t))) return false;
  }
  // Automation filter
  if (filters.automation.length > 0 && !filters.automation.includes(tc.automation_hint)) {
    return false;
  }
  // Tags filter
  if (filters.tags.length > 0) {
    const tcTags = tc.execution_tags ?? [];
    if (tcTags.length === 0 || !tcTags.some((t) => filters.tags.includes(t))) return false;
  }
  return true;
}

function MultiSelect({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: string[];
  selected: string[];
  onChange: (val: string[]) => void;
}) {
  const allSelected = selected.length === options.length;

  const toggleAll = () => {
    onChange(allSelected ? [] : [...options]);
  };

  const toggle = (opt: string) => {
    onChange(
      selected.includes(opt) ? selected.filter((s) => s !== opt) : [...selected, opt],
    );
  };

  if (options.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
          {label}
        </label>
        <button
          type="button"
          onClick={toggleAll}
          className="text-[11px] text-primary hover:underline"
        >
          {allSelected ? "Clear all" : "Select all"}
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const isSelected = selected.includes(opt);
          return (
            <button
              key={opt}
              type="button"
              onClick={() => toggle(opt)}
              className={cn(
                "px-2.5 py-1 rounded-md text-xs font-medium border transition-colors",
                isSelected
                  ? "bg-primary/10 border-primary/30 text-primary"
                  : "bg-muted/40 border-border text-muted-foreground hover:bg-muted",
              )}
            >
              {opt}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ExportPanel({ result }: ExportPanelProps) {
  const slug = `casegeni_${new Date().toISOString().slice(0, 10)}`;
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Derive filter options from actual test case data
  const allOptions = useMemo<Record<FilterKey, string[]>>(() => ({
    layer: extractOptions(result.test_cases, "layer"),
    type: extractOptions(result.test_cases, "type"),
    automation: extractOptions(result.test_cases, "automation"),
    tags: extractOptions(result.test_cases, "tags"),
  }), [result.test_cases]);

  // Initialize filters with nothing selected — user picks what they need
  const [filters, setFilters] = useState<Filters>(() => ({
    layer: [],
    type: [],
    automation: [],
    tags: [],
  }));

  const updateFilter = (key: FilterKey, value: string[]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  // Compute filtered test cases
  const filteredTestCases = useMemo(
    () => result.test_cases.filter((tc) => matchesFilters(tc, filters, allOptions)),
    [result.test_cases, filters, allOptions],
  );

  const isFiltered = Object.keys(allOptions).some(
    (k) => filters[k as FilterKey].length > 0,
  );

  const toExportRows = (cases: TestCase[]) =>
    cases.map((tc) => {
      const gw = tc.guidewire_metadata;
      return {
        test_case_id: tc.test_case_id,
        story_id: tc.story_id,
        ac_id: tc.ac_id,
        title: tc.title,
        layer: tc.test_case_layer,
        test_type: tc.test_type,
        scenario_type: tc.scenario_type,
        non_functional_type: tc.non_functional_type ?? "",
        priority: tc.priority,
        priority_reason: tc.priority_reason ?? "",
        automation_hint: tc.automation_hint,
        execution_tags: tc.execution_tags ?? [],
        reviewer_grade: tc.reviewer_grade ?? "",
        reviewer_score: tc.reviewer_score ?? "",
        preconditions: tc.preconditions,
        test_data: tc.test_data ?? [],
        steps: tc.steps,
        expected_result: tc.expected_result,
        // Guidewire metadata — emitted as discrete columns so the same export
        // template works for non-Guidewire runs (values fall back to "").
        gw_product: gw?.product ?? "",
        gw_functional_area: gw?.functional_area ?? "",
        gw_level: gw?.level ?? "",
        gw_transaction_type: gw?.transaction_type ?? "",
        gw_state: gw?.state ?? "",
      };
    });

  // Standard exports (unfiltered)
  const exportTestCasesJson = () => downloadJson(result.test_cases, `${slug}_test_cases.json`);
  const exportFullJson = () => downloadJson(result, `${slug}_full_result.json`);
  const exportTestCasesCsv = () => downloadCsv(toExportRows(result.test_cases), `${slug}_test_cases.csv`);
  const exportTraceCsv = () => {
    const rows = result.traceability.matrix.map((r) => ({
      story_id: r.story_id,
      story_title: r.story_title,
      ac_id: r.ac_id,
      ac_text: r.ac_text,
      test_count: Array.isArray(r.mapped_test_cases) ? r.mapped_test_cases.length : 0,
      coverage: r.coverage,
      mapped_test_cases: r.mapped_test_cases,
    }));
    downloadCsv(rows, `${slug}_traceability.csv`);
  };

  // Advanced filtered export (Excel only)
  const exportFilteredExcel = () => {
    const rows = toExportRows(filteredTestCases);
    const suffix = isFiltered ? "_filtered" : "";
    downloadExcel(rows, `${slug}_test_cases${suffix}.xlsx`);
  };

  const exports = [
    {
      label: "Test Cases (JSON)",
      description: `${result.test_cases.length} test cases`,
      icon: <FileJson className="w-5 h-5" />,
      action: exportTestCasesJson,
    },
    {
      label: "Test Cases (CSV)",
      description: "Spreadsheet-ready format",
      icon: <FileSpreadsheet className="w-5 h-5" />,
      action: exportTestCasesCsv,
    },
    {
      label: "Traceability Matrix (CSV)",
      description: `${result.traceability.matrix.length} AC rows`,
      icon: <FileSpreadsheet className="w-5 h-5" />,
      action: exportTraceCsv,
    },
    {
      label: "Full Result (JSON)",
      description: "Manifest + test cases + review + dashboard",
      icon: <FileJson className="w-5 h-5" />,
      action: exportFullJson,
    },
  ];

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Download your test suite in various formats for use in Zephyr, Xray, TestRail or mapping with your test management solution templates.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {exports.map(({ label, description, icon, action }) => (
          <button
            key={label}
            onClick={action}
            className="flex items-center gap-4 rounded-xl border border-border bg-card p-4 text-left hover:bg-muted/40 transition-colors group"
          >
            <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary transition-colors">
              {icon}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">{label}</p>
              <p className="text-xs text-muted-foreground">{description}</p>
            </div>
            <Download className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" />
          </button>
        ))}
      </div>

      {/* Advanced Export Options */}
      <div className="rounded-xl border border-border bg-card">
        <button
          type="button"
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="w-full flex items-center justify-between p-4 text-left hover:bg-muted/30 transition-colors rounded-xl"
        >
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-muted-foreground" />
            <span className="text-sm font-medium">Advanced Export Options</span>
            {isFiltered && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-primary/10 text-primary">
                Filtered
              </span>
            )}
          </div>
          {showAdvanced ? (
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          ) : (
            <ChevronRight className="w-4 h-4 text-muted-foreground" />
          )}
        </button>

        {showAdvanced && (
          <div className="px-4 pb-4 space-y-5 border-t border-border pt-4">
            <p className="text-xs text-muted-foreground">
              Filter test cases before exporting. Filtered export is available in <strong>Excel (.xlsx)</strong> format only.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <MultiSelect
                label="Test Layer"
                options={allOptions.layer}
                selected={filters.layer}
                onChange={(v) => updateFilter("layer", v)}
              />
              <MultiSelect
                label="Test Type"
                options={allOptions.type}
                selected={filters.type}
                onChange={(v) => updateFilter("type", v)}
              />
              <MultiSelect
                label="Automation"
                options={allOptions.automation}
                selected={filters.automation}
                onChange={(v) => updateFilter("automation", v)}
              />
              <MultiSelect
                label="Tags"
                options={allOptions.tags}
                selected={filters.tags}
                onChange={(v) => updateFilter("tags", v)}
              />
            </div>

            {/* Export action */}
            <div className="flex items-center justify-between pt-2 border-t border-border">
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{filteredTestCases.length}</span>{" "}
                of {result.test_cases.length} test cases match filters
              </p>
              <Button
                onClick={exportFilteredExcel}
                disabled={!isFiltered || filteredTestCases.length === 0}
                size="sm"
              >
                <FileDown className="w-4 h-4 mr-2" />
                Export Excel (.xlsx)
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
