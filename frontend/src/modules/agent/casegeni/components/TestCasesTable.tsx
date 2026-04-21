"use client";

import React, { useState, useMemo } from "react";
import { ChevronDown, ChevronUp, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TestCase, Priority, Layer, ScenarioType } from "../types";

interface TestCasesTableProps {
  testCases: TestCase[];
}

type SortKey = "test_case_id" | "priority" | "test_case_layer" | "scenario_type" | "reviewer_score";
type SortDir = "asc" | "desc";

const PRIORITY_ORDER: Record<Priority, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };

const PRIORITY_COLORS: Partial<Record<string, string>> = {
  P0: "bg-purple-100 text-purple-700",
  P1: "bg-red-100 text-red-700",
  P2: "bg-orange-100 text-orange-700",
  P3: "bg-yellow-100 text-yellow-700",
};

const LAYER_COLORS: Partial<Record<string, string>> = {
  UI: "bg-purple-100 text-purple-700",
  API: "bg-blue-100 text-blue-700",
  Database: "bg-green-100 text-green-700",
  ETL: "bg-teal-100 text-teal-700",
};

const SCENARIO_COLORS: Partial<Record<string, string>> = {
  Positive: "bg-green-100 text-green-700",
  Negative: "bg-red-100 text-red-700",
  "Edge Case": "bg-yellow-100 text-yellow-700",
  "Exception Handling": "bg-orange-100 text-orange-700",
  Security: "bg-rose-100 text-rose-700",
  Performance: "bg-sky-100 text-sky-700",
  Compatibility: "bg-indigo-100 text-indigo-700",
};

export function TestCasesTable({ testCases }: TestCasesTableProps) {
  const [search, setSearch] = useState("");
  const [filterLayer, setFilterLayer] = useState<string>("All");
  const [filterPriority, setFilterPriority] = useState<string>("All");
  const [sortKey, setSortKey] = useState<SortKey>("test_case_id");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 25;

  const layers = useMemo(() => {
    const s = new Set(testCases.map((tc) => tc.test_case_layer));
    return ["All", ...Array.from(s)];
  }, [testCases]);

  const priorities = useMemo(() => {
    const s = new Set(testCases.map((tc) => tc.priority));
    return ["All", ...Array.from(s).sort((a, b) => (PRIORITY_ORDER[a as Priority] ?? 99) - (PRIORITY_ORDER[b as Priority] ?? 99))];
  }, [testCases]);

  const filtered = useMemo(() => {
    let out = testCases;
    if (search.trim()) {
      const q = search.toLowerCase();
      out = out.filter(
        (tc) =>
          tc.title.toLowerCase().includes(q) ||
          tc.test_case_id.toLowerCase().includes(q) ||
          tc.ac_id?.toLowerCase().includes(q),
      );
    }
    if (filterLayer !== "All") out = out.filter((tc) => tc.test_case_layer === filterLayer);
    if (filterPriority !== "All") out = out.filter((tc) => tc.priority === filterPriority);

    out = [...out].sort((a, b) => {
      let va: string | number;
      let vb: string | number;
      if (sortKey === "priority") {
        va = PRIORITY_ORDER[a.priority as Priority] ?? 99;
        vb = PRIORITY_ORDER[b.priority as Priority] ?? 99;
      } else if (sortKey === "reviewer_score") {
        va = a.reviewer_score ?? 0;
        vb = b.reviewer_score ?? 0;
      } else {
        va = (a[sortKey] as string) ?? "";
        vb = (b[sortKey] as string) ?? "";
      }
      if (va < vb) return sortDir === "asc" ? -1 : 1;
      if (va > vb) return sortDir === "asc" ? 1 : -1;
      return 0;
    });

    return out;
  }, [testCases, search, filterLayer, filterPriority, sortKey, sortDir]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
    setPage(1);
  };

  const SortIcon = ({ k }: { k: SortKey }) => {
    if (sortKey !== k) return <ChevronDown className="w-3 h-3 opacity-30" />;
    return sortDir === "asc"
      ? <ChevronUp className="w-3 h-3 text-primary" />
      : <ChevronDown className="w-3 h-3 text-primary" />;
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search test cases…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-border bg-card text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
        </div>
        <select
          value={filterLayer}
          onChange={(e) => { setFilterLayer(e.target.value); setPage(1); }}
          className="rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
        >
          {layers.map((l) => <option key={l}>{l}</option>)}
        </select>
        <select
          value={filterPriority}
          onChange={(e) => { setFilterPriority(e.target.value); setPage(1); }}
          className="rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
        >
          {priorities.map((p) => <option key={p}>{p}</option>)}
        </select>
        <span className="text-sm text-muted-foreground ml-auto">
          {filtered.length} of {testCases.length} test cases
        </span>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-border overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-muted/50 border-b border-border">
              {(
                [
                  { key: "test_case_id", label: "ID" },
                  { key: "priority", label: "Priority" },
                  { key: "test_case_layer", label: "Layer" },
                  { key: "scenario_type", label: "Type" },
                  // { key: "reviewer_score", label: "Score" },
                ] as Array<{ key: SortKey; label: string }>
              ).map(({ key, label }) => (
                <th
                  key={key}
                  className="px-3 py-2.5 text-left font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none"
                  onClick={() => toggleSort(key)}
                >
                  <div className="flex items-center gap-1">
                    {label}
                    <SortIcon k={key} />
                  </div>
                </th>
              ))}
              <th className="px-3 py-2.5 text-left font-medium text-muted-foreground">Automation</th>
              <th className="px-3 py-2.5 text-left font-medium text-muted-foreground">Title</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {paginated.map((tc) => (
              <React.Fragment key={tc.test_case_id}>
                <tr
                  className="hover:bg-muted/30 cursor-pointer transition-colors"
                  onClick={() => setExpandedId(expandedId === tc.test_case_id ? null : tc.test_case_id)}
                >
                  <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">
                    {tc.test_case_id}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium", PRIORITY_COLORS[tc.priority as Priority] ?? "bg-gray-100 text-gray-600")}>
                      {tc.priority}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium", LAYER_COLORS[tc.test_case_layer as Layer] ?? "bg-gray-100 text-gray-600")}>
                      {tc.test_case_layer}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium", SCENARIO_COLORS[tc.scenario_type as ScenarioType] ?? "bg-gray-100 text-gray-600")}>
                      {tc.scenario_type}
                    </span>
                  </td>
                  {/* <td className="px-3 py-2.5 text-center">
                    {tc.reviewer_score != null ? (
                      <span className={cn(
                        "text-xs font-semibold",
                        tc.reviewer_score >= 4 ? "text-green-600" :
                        tc.reviewer_score >= 3 ? "text-yellow-600" : "text-red-600",
                      )}>
                        {tc.reviewer_score.toFixed(1)}
                      </span>
                    ) : <span className="text-muted-foreground">—</span>}
                  </td> */}
                  <td className="px-3 py-2.5 text-center">
                    {tc.automation_hint ? (
                      <span className={cn(
                        "px-2 py-0.5 rounded-full text-xs font-medium",
                        tc.automation_hint === "Yes" ? "bg-green-100 text-green-700" :
                          tc.automation_hint === "No" ? "bg-red-100 text-red-700" : "bg-yellow-100 text-yellow-700",
                      )}>
                        {tc.automation_hint}
                      </span>
                    ) : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-3 py-2.5 max-w-xs truncate">{tc.title}</td>
                </tr>
                {expandedId === tc.test_case_id && (
                  <tr className="bg-muted/20">
                    <td colSpan={7} className="px-4 py-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                        {/* Meta info row */}
                        <div className="md:col-span-2 flex flex-wrap gap-4 text-xs pb-2 border-b border-border">
                          {tc.ac_text && (
                            <div className="flex-1 min-w-[200px]">
                              <span className="text-muted-foreground font-medium">AC: </span>
                              <span className="text-foreground">{tc.ac_text}</span>
                            </div>
                          )}
                          <div className="flex gap-4 shrink-0">
                            {tc.module && (
                              <span><span className="text-muted-foreground">Module: </span><span className="font-medium">{tc.module}</span></span>
                            )}
                            {tc.domain && (
                              <span><span className="text-muted-foreground">Domain: </span><span className="font-medium">{tc.domain}</span></span>
                            )}
                            {tc.reviewer_grade && (
                              <span><span className="text-muted-foreground">Grade: </span>
                                <span className={cn("font-medium", tc.reviewer_grade === "Excellent" ? "text-green-600" : tc.reviewer_grade === "Good" ? "text-blue-600" : tc.reviewer_grade === "Acceptable" ? "text-yellow-600" : "text-red-600")}>
                                  {tc.reviewer_grade}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                        {tc.preconditions?.length > 0 && (
                          <div>
                            <p className="font-medium mb-1">Preconditions</p>
                            <ul className="space-y-1">
                              {tc.preconditions.map((p, i) => (
                                <li key={i} className="flex gap-2 text-muted-foreground">
                                  <span className="shrink-0">•</span>{p}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {tc.steps?.length > 0 && (
                          <div>
                            <p className="font-medium mb-1">Steps</p>
                            <ol className="space-y-1">
                              {tc.steps.map((s, i) => (
                                <li key={i} className="flex gap-2 text-muted-foreground">
                                  <span className="shrink-0 font-mono text-xs">{i + 1}.</span>{s}
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}
                        {tc.expected_result && (
                          <div className="md:col-span-2">
                            <p className="font-medium mb-1">Expected Result</p>
                            <p className="text-muted-foreground">{tc.expected_result}</p>
                          </div>
                        )}
                        {tc.test_data?.length > 0 && (
                          <div>
                            <p className="font-medium mb-1">Test Data</p>
                            <ul className="space-y-1">
                              {tc.test_data.map((d, i) => (
                                <li key={i} className="flex gap-2 text-muted-foreground">
                                  <span className="shrink-0">•</span>{d}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {/* Test type + NF subtype */}
                        {tc.test_type && (
                          <div>
                            <p className="font-medium mb-1">Test Type</p>
                            <div className="flex flex-wrap gap-1.5">
                              <span className={cn(
                                "px-2 py-0.5 rounded-full text-xs font-medium",
                                tc.test_type === "Non-Functional"
                                  ? "bg-orange-100 text-orange-700"
                                  : "bg-blue-100 text-blue-700",
                              )}>
                                {tc.test_type}
                              </span>
                              {tc.non_functional_type && (
                                <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-700">
                                  {tc.non_functional_type}
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Execution tags */}
                        {tc.execution_tags && tc.execution_tags.filter(Boolean).length > 0 && (
                          <div>
                            <p className="font-medium mb-1">Execution Tags</p>
                            <div className="flex flex-wrap gap-1.5">
                              {tc.execution_tags.filter(Boolean).map((tag, i) => (
                                <span key={i} className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-700 text-xs font-medium">{tag}</span>
                              ))}
                            </div>
                          </div>
                        )}

                        {tc.tags && tc.tags.filter(Boolean).length > 0 && (
                          <div>
                            <p className="font-medium mb-1">Tags</p>
                            <div className="flex flex-wrap gap-1.5">
                              {tc.tags.filter(Boolean).map((tag, i) => (
                                <span key={i} className="px-2 py-0.5 rounded-full bg-muted text-muted-foreground text-xs">{tag}</span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="px-3 py-1.5 rounded-lg border border-border disabled:opacity-40 hover:bg-muted transition-colors"
            >
              Previous
            </button>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="px-3 py-1.5 rounded-lg border border-border disabled:opacity-40 hover:bg-muted transition-colors"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
