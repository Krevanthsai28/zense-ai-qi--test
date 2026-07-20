"use client";

import React, { useState, useMemo } from "react";
import {
  ChevronDown,
  ChevronUp,
  Search,
  Pencil,
  CheckCircle2,
  XCircle,
  Trash2,
  Plus,
  Copy,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { TestCase, Priority, Layer, ScenarioType, ApprovalStatus } from "../types";
import { TestCaseEditorDrawer } from "./TestCaseEditorDrawer";

interface TestCasesTableProps {
  testCases: TestCase[];
  /**
   * Optional: when provided, table renders edit/approve/reject/delete affordances
   * and calls this whenever the list changes. When omitted, table is read-only.
   */
  onChange?: (next: TestCase[]) => void;
}

const APPROVAL_PILL: Record<ApprovalStatus | "unset", { label: string; className: string }> = {
  approved: { label: "✓ Approved", className: "bg-green-100 text-green-700" },
  rejected: { label: "✕ Rejected", className: "bg-red-100 text-red-700" },
  pending: { label: "⏳ Pending", className: "bg-yellow-100 text-yellow-700" },
  unset: { label: "• Untouched", className: "bg-gray-100 text-gray-600" },
};

function getApprovalKey(tc: TestCase): ApprovalStatus | "unset" {
  return tc.approval_status ?? "unset";
}

function emptyTestCase(seedId: string, sample?: TestCase): TestCase {
  return {
    test_case_id: seedId,
    story_id: sample?.story_id ?? "",
    story_title: sample?.story_title ?? "",
    ac_id: sample?.ac_id ?? "",
    ac_text: sample?.ac_text ?? "",
    title: "New test case",
    domain: sample?.domain ?? "",
    module: sample?.module ?? "",
    test_case_layer: sample?.test_case_layer ?? "UI",
    test_type: "Functional",
    scenario_type: "Positive",
    execution_tags: [],
    priority: "P2",
    automation_hint: "Yes",
    preconditions: [],
    test_data: [],
    steps: [""],
    expected_result: "",
    approval_status: "pending",
    edited: true,
  };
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

export function TestCasesTable({ testCases, onChange }: TestCasesTableProps) {
  const [search, setSearch] = useState("");
  const [filterLayer, setFilterLayer] = useState<string>("All");
  const [filterPriority, setFilterPriority] = useState<string>("All");
  const [filterApproval, setFilterApproval] = useState<string>("All");
  const [sortKey, setSortKey] = useState<SortKey>("test_case_id");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 25;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [groupByProduct, setGroupByProduct] = useState(false);
  const [newlyAddedId, setNewlyAddedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const editable = !!onChange;

  // Whether any test cases have Guidewire metadata (enables the group-by-product toggle)
  const hasGwMetadata = useMemo(
    () => testCases.some((tc) => !!tc.guidewire_metadata),
    [testCases],
  );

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
    if (filterApproval !== "All") {
      if (filterApproval === "untouched") {
        out = out.filter((tc) => !tc.approval_status);
      } else {
        out = out.filter((tc) => tc.approval_status === filterApproval);
      }
    }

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
  }, [testCases, search, filterLayer, filterPriority, filterApproval, sortKey, sortDir]);

  const counts = useMemo(() => {
    const c = { approved: 0, rejected: 0, pending: 0, edited: 0, untouched: 0 };
    for (const tc of testCases) {
      if (tc.edited) c.edited++;
      if (tc.approval_status === "approved") c.approved++;
      else if (tc.approval_status === "rejected") c.rejected++;
      else if (tc.approval_status === "pending") c.pending++;
      else c.untouched++;
    }
    return c;
  }, [testCases]);

  // ─── Mutation helpers ──────────────────────────────────────────────────────
  const commit = (next: TestCase[]) => onChange?.(next);

  const upsertTestCase = (next: TestCase) => {
    const list = testCases.map((tc) => (tc.test_case_id === next.test_case_id ? next : tc));
    commit(list);
  };

  const setApproval = (id: string, status: ApprovalStatus) => {
    const list = testCases.map((tc) =>
      tc.test_case_id === id
        ? { ...tc, approval_status: status, approved_at: new Date().toISOString() }
        : tc,
    );
    commit(list);
  };

  const removeTestCase = (id: string) => {
    const deleted = testCases.find((tc) => tc.test_case_id === id);
    const remaining = testCases.filter((tc) => tc.test_case_id !== id);
    commit(remaining);
    setSelectedIds((s) => { const next = new Set(s); next.delete(id); return next; });
    setConfirmDeleteId(null);
    toast.error(`${id} deleted`, {
      description: deleted?.title ?? "",
      duration: 5000,
      action: {
        label: "Undo",
        onClick: () => {
          // Re-insert at original position
          if (deleted) commit([...remaining.slice(0, testCases.indexOf(deleted)), deleted, ...remaining.slice(testCases.indexOf(deleted))]);
        },
      },
    });
  };

  const duplicateTestCase = (tc: TestCase) => {
    // Derive next sequential ID from the highest numeric ID in the list
    const nextNum = testCases.reduce((max, t) => {
      const m = t.test_case_id.match(/(\d+)$/);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 0) + 1;
    // Match the padding width of the source ID (e.g. "TC00001" → 5 digits), default 5
    const srcMatch = tc.test_case_id.match(/^([A-Za-z-]*)(\d+)$/);
    const prefix = srcMatch ? srcMatch[1] : "TC";
    const padLen = srcMatch ? srcMatch[2].length : 5;
    const newId = `${prefix}${String(nextNum).padStart(padLen, "0")}`;
    const copy: TestCase = {
      ...tc,
      test_case_id: newId,
      title: `${tc.title} (copy)`,
      approval_status: "pending",
      approved_by: undefined,
      approved_at: undefined,
      edited: true,
    };
    // Append at the end
    commit([...testCases, copy]);
    // Jump to last page so user sees the new row
    setPage(Math.ceil((testCases.length + 1) / PAGE_SIZE));
    // Highlight the new row briefly
    setNewlyAddedId(newId);
    setTimeout(() => setNewlyAddedId(null), 2500);
    toast.success(`Duplicated as ${newId}`, {
      description: "Copy added at the bottom of the list.",
      duration: 3000,
    });
  };

  const addNewTestCase = () => {
    const sample = testCases[0];
    const newId = `TC-NEW-${Date.now().toString(36).slice(-5).toUpperCase()}`;
    const created = emptyTestCase(newId, sample);
    commit([created, ...testCases]);
    setEditingId(created.test_case_id);
  };

  const bulkSetApproval = (status: ApprovalStatus) => {
    if (selectedIds.size === 0) return;
    const now = new Date().toISOString();
    const list = testCases.map((tc) =>
      selectedIds.has(tc.test_case_id)
        ? { ...tc, approval_status: status, approved_at: now }
        : tc,
    );
    commit(list);
  };

  const approveAllPending = () => {
    const now = new Date().toISOString();
    const list = testCases.map((tc) =>
      !tc.approval_status || tc.approval_status === "pending"
        ? { ...tc, approval_status: "approved" as ApprovalStatus, approved_at: now }
        : tc,
    );
    commit(list);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllOnPage = (visibleIds: string[]) => {
    const allSelected = visibleIds.every((id) => selectedIds.has(id));
    setSelectedIds((s) => {
      const next = new Set(s);
      if (allSelected) visibleIds.forEach((id) => next.delete(id));
      else visibleIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const editingTC = editingId ? testCases.find((tc) => tc.test_case_id === editingId) ?? null : null;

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
      {/* Approval summary banner (only when editable) */}
      {editable && (
        <div className="rounded-xl border border-border bg-card p-3 flex flex-wrap items-center gap-3 text-xs">
          <span className="font-medium text-sm">
            {testCases.length} test case{testCases.length === 1 ? "" : "s"}
          </span>
          <span className="text-muted-foreground">·</span>
          <PillCount label="✓ Approved" count={counts.approved} className="bg-green-100 text-green-700" />
          <PillCount label="⏳ Pending" count={counts.pending} className="bg-yellow-100 text-yellow-700" />
          <PillCount label="✕ Rejected" count={counts.rejected} className="bg-red-100 text-red-700" />
          {counts.untouched > 0 && (
            <PillCount label="• Untouched" count={counts.untouched} className="bg-gray-100 text-gray-600" />
          )}
          {counts.edited > 0 && (
            <PillCount label="✏ Edited" count={counts.edited} className="bg-amber-100 text-amber-700" />
          )}
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={addNewTestCase} className="gap-1.5">
              <Plus className="w-3.5 h-3.5" /> New Test Case
            </Button>
            {(counts.pending + counts.untouched) > 0 && (
              <Button size="sm" variant="outline" onClick={approveAllPending} className="gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
                Approve all pending ({counts.pending + counts.untouched})
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Bulk action toolbar */}
      {editable && selectedIds.size > 0 && (
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-2 flex items-center gap-2 text-sm">
          <span className="font-medium px-2">{selectedIds.size} selected</span>
          <Button size="sm" variant="outline" onClick={() => bulkSetApproval("approved")} className="gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-green-600" /> Approve
          </Button>
          <Button size="sm" variant="outline" onClick={() => bulkSetApproval("rejected")} className="gap-1.5">
            <XCircle className="w-3.5 h-3.5 text-red-600" /> Reject
          </Button>
          <Button size="sm" variant="outline" onClick={() => bulkSetApproval("pending")}>
            Mark pending
          </Button>
          <button
            onClick={() => setSelectedIds(new Set())}
            className="ml-auto text-xs text-muted-foreground hover:text-foreground px-2"
          >
            Clear selection
          </button>
        </div>
      )}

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
        {editable && (
          <select
            value={filterApproval}
            onChange={(e) => { setFilterApproval(e.target.value); setPage(1); }}
            className="rounded-lg border border-border bg-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
          >
            <option value="All">All approvals</option>
            <option value="approved">✓ Approved</option>
            <option value="pending">⏳ Pending</option>
            <option value="rejected">✕ Rejected</option>
            <option value="untouched">• Untouched</option>
          </select>
        )}
        <span className="text-sm text-muted-foreground ml-auto">
          {filtered.length} of {testCases.length} test cases
        </span>
        {hasGwMetadata && (
          <button
            type="button"
            onClick={() => { setGroupByProduct((v) => !v); setPage(1); }}
            className={cn(
              "px-3 py-2 rounded-lg border text-xs font-medium transition-colors",
              groupByProduct
                ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300"
                : "border-border bg-card text-muted-foreground hover:bg-muted/40",
            )}
          >
            Group by Product
          </button>
        )}
      </div>

      {/* Grouped-by-product view (Guidewire only) */}
      {groupByProduct && hasGwMetadata ? (
        <div className="space-y-4">
          {(() => {
            // Build product → functional_area → testcase[] structure from filtered list
            const groups: Record<string, Record<string, TestCase[]>> = {};
            for (const tc of filtered) {
              const product = tc.guidewire_metadata?.product || "Other";
              const area = tc.guidewire_metadata?.functional_area || "General";
              if (!groups[product]) groups[product] = {};
              if (!groups[product][area]) groups[product][area] = [];
              groups[product][area].push(tc);
            }
            const PROD_BADGE: Record<string, string> = {
              PolicyCenter:   "bg-indigo-100 text-indigo-700",
              BillingCenter:  "bg-emerald-100 text-emerald-700",
              ClaimCenter:    "bg-amber-100 text-amber-700",
              ContactManager: "bg-sky-100 text-sky-700",
              Other:          "bg-gray-100 text-gray-700",
            };
            return Object.entries(groups).map(([product, areas]) => (
              <div key={product} className="rounded-xl border border-border overflow-hidden">
                {/* Product header */}
                <div className="flex items-center gap-3 px-4 py-2.5 bg-muted/40 border-b border-border">
                  <span className={cn("px-2.5 py-0.5 rounded-full text-xs font-bold", PROD_BADGE[product] ?? "bg-gray-100 text-gray-700")}>
                    {product}
                  </span>
                  <span className="text-sm font-medium text-muted-foreground">
                    {Object.values(areas).flat().length} test cases
                  </span>
                </div>
                {/* Functional area sub-groups */}
                {Object.entries(areas).map(([area, tcs]) => (
                  <div key={area}>
                    <div className="px-4 py-1.5 bg-muted/20 border-b border-border text-xs font-medium text-muted-foreground">
                      {area} ({tcs.length})
                    </div>
                    <div className="overflow-x-auto">
                    <table className="w-full min-w-[720px] table-fixed text-sm">
                      <tbody className="divide-y divide-border">
                        {tcs.map((tc) => (
                          <React.Fragment key={tc.test_case_id}>
                            <tr
                              className={cn(
                                "hover:bg-muted/30 cursor-pointer transition-colors",
                                tc.approval_status === "rejected" && "opacity-60",
                              )}
                              onClick={() => setExpandedId(expandedId === tc.test_case_id ? null : tc.test_case_id)}
                            >
                              <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground w-28">{tc.test_case_id}</td>
                              <td className="px-3 py-2.5 w-20">
                                <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium", PRIORITY_COLORS[tc.priority] ?? "bg-gray-100 text-gray-600")}>
                                  {tc.priority}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 w-36">
                                <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap", SCENARIO_COLORS[tc.scenario_type] ?? "bg-gray-100 text-gray-600")}>
                                  {tc.scenario_type}
                                </span>
                              </td>
                              <td className="px-3 py-2.5">
                                {tc.guidewire_metadata?.transaction_type && (
                                  <span className="text-xs text-muted-foreground">{tc.guidewire_metadata.transaction_type}</span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 min-w-0">{tc.title}</td>
                            </tr>
                            {expandedId === tc.test_case_id && (
                              <tr className="bg-muted/20">
                                <td colSpan={5} className="px-4 py-4">
                                  <div className="text-sm space-y-2">
                                    {tc.steps?.length > 0 && (
                                      <ol className="space-y-1 list-decimal list-inside">
                                        {tc.steps.map((s, i) => <li key={i} className="text-muted-foreground">{s}</li>)}
                                      </ol>
                                    )}
                                    {tc.expected_result && (
                                      <p className="text-muted-foreground"><span className="font-medium text-foreground">Expected: </span>{tc.expected_result}</p>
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
                  </div>
                ))}
              </div>
            ));
          })()}
        </div>
      ) : (
      <div className="rounded-xl border border-border overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] table-fixed text-sm">
          <thead>
            <tr className="bg-muted/50 border-b border-border">
              {editable && (
                <th className="px-2 py-2.5 w-8">
                  <input
                    type="checkbox"
                    checked={paginated.length > 0 && paginated.every((tc) => selectedIds.has(tc.test_case_id))}
                    onChange={() => toggleSelectAllOnPage(paginated.map((tc) => tc.test_case_id))}
                    className="cursor-pointer"
                    aria-label="Select all on page"
                  />
                </th>
              )}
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
              {editable && (
                <th className="px-3 py-2.5 text-left font-medium text-muted-foreground">Status</th>
              )}
              <th className="px-3 py-2.5 text-left font-medium text-muted-foreground">Title</th>
              {editable && (
                <th className="px-3 py-2.5 text-right font-medium text-muted-foreground w-32">Actions</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {paginated.map((tc) => (
              <React.Fragment key={tc.test_case_id}>
                <tr
                  className={cn(
                    "hover:bg-muted/30 cursor-pointer transition-colors",
                    tc.approval_status === "rejected" && "opacity-60",
                    newlyAddedId === tc.test_case_id && "animate-pulse bg-indigo-50 dark:bg-indigo-950/30",
                  )}
                  onClick={() => setExpandedId(expandedId === tc.test_case_id ? null : tc.test_case_id)}
                >
                  {editable && (
                    <td className="px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(tc.test_case_id)}
                        onChange={() => toggleSelect(tc.test_case_id)}
                        className="cursor-pointer"
                        aria-label={`Select ${tc.test_case_id}`}
                      />
                    </td>
                  )}
                  <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground whitespace-nowrap w-[100px] align-top">
                    {tc.test_case_id}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap w-[92px] align-top">
                    <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium", PRIORITY_COLORS[tc.priority as Priority] ?? "bg-gray-100 text-gray-600")}>
                      {tc.priority}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap w-[90px] align-top">
                    <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium", LAYER_COLORS[tc.test_case_layer as Layer] ?? "bg-gray-100 text-gray-600")}>
                      {tc.test_case_layer}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 w-[130px] align-top">
                    <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap", SCENARIO_COLORS[tc.scenario_type as ScenarioType] ?? "bg-gray-100 text-gray-600")}>
                      {tc.scenario_type}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-center whitespace-nowrap w-[100px] align-top">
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
                  {editable && (
                    <td className="px-3 py-2.5 whitespace-nowrap w-[180px] align-top">
                      <div className="flex items-center gap-1">
                        <span
                          className={cn(
                            "px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap",
                            APPROVAL_PILL[getApprovalKey(tc)].className,
                          )}
                        >
                          {APPROVAL_PILL[getApprovalKey(tc)].label}
                        </span>
                        {tc.edited && (
                          <span
                            title="Edited locally — requires re-approval"
                            className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-700"
                          >
                            ✏
                          </span>
                        )}
                      </div>
                    </td>
                  )}
                  <td className="px-3 py-2.5 min-w-0 break-words align-top">{tc.title}</td>
                  {editable && (
                    <td className="px-2 py-2.5 whitespace-nowrap w-[180px] align-top" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-0.5">
                        <button
                          onClick={() => setEditingId(tc.test_case_id)}
                          className="p-1.5 rounded hover:bg-muted"
                          title="Edit test case"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setApproval(tc.test_case_id, "approved")}
                          className={cn(
                            "p-1.5 rounded hover:bg-green-100",
                            tc.approval_status === "approved" && "bg-green-100",
                          )}
                          title="Approve"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
                        </button>
                        <button
                          onClick={() => setApproval(tc.test_case_id, "rejected")}
                          className={cn(
                            "p-1.5 rounded hover:bg-red-100",
                            tc.approval_status === "rejected" && "bg-red-100",
                          )}
                          title="Reject"
                        >
                          <XCircle className="w-3.5 h-3.5 text-red-600" />
                        </button>
                        <button
                          onClick={() => duplicateTestCase(tc)}
                          className="p-1.5 rounded hover:bg-muted"
                          title="Duplicate"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {confirmDeleteId === tc.test_case_id ? (
                          <div className="flex items-center gap-1 pl-1" onClick={(e) => e.stopPropagation()}>
                            <span className="text-xs text-destructive font-medium whitespace-nowrap">Delete?</span>
                            <button
                              onClick={() => removeTestCase(tc.test_case_id)}
                              className="px-1.5 py-0.5 rounded text-xs font-medium bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            >Yes</button>
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-0.5 rounded text-xs font-medium border border-border hover:bg-muted"
                            >No</button>
                          </div>
                        ) : (
                          <button
                            onClick={(e) => { e.stopPropagation(); setConfirmDeleteId(tc.test_case_id); }}
                            className="p-1.5 rounded hover:bg-destructive/10 hover:text-destructive"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
                {expandedId === tc.test_case_id && (
                  <tr className="bg-muted/20">
                    <td colSpan={editable ? 10 : 7} className="px-4 py-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                        {/* Guidewire metadata — shown above the AC line for Guidewire-connector runs */}
                        {tc.guidewire_metadata && (
                          <div className="md:col-span-2 pb-2 border-b border-border">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                              <span className="font-medium text-muted-foreground">Guidewire:</span>
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-100 text-indigo-700">
                                {tc.guidewire_metadata.product}
                              </span>
                              {tc.guidewire_metadata.functional_area && (
                                <span><span className="text-muted-foreground">Functional Area: </span><span className="font-medium">{tc.guidewire_metadata.functional_area}</span></span>
                              )}
                              {tc.guidewire_metadata.level && (
                                <span><span className="text-muted-foreground">Level: </span><span className="font-medium">{tc.guidewire_metadata.level}</span></span>
                              )}
                              {tc.guidewire_metadata.transaction_type && (
                                <span><span className="text-muted-foreground">Transaction Type: </span><span className="font-medium">{tc.guidewire_metadata.transaction_type}</span></span>
                              )}
                              {tc.guidewire_metadata.state && (
                                <span><span className="text-muted-foreground">State: </span><span className="font-medium">{tc.guidewire_metadata.state}</span></span>
                              )}
                            </div>
                          </div>
                        )}
                        {/* Meta info row — AC on left, Module/Domain/Grade on right */}
                        <div className="md:col-span-2 flex flex-wrap items-baseline gap-4 text-xs pb-2 border-b border-border">
                          {(tc.ac_id || tc.ac_text) && (
                            <div className="flex items-baseline gap-1.5 flex-1 min-w-0">
                              {tc.ac_id && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-violet-100 text-violet-700 shrink-0 whitespace-nowrap">
                                  {tc.ac_id}
                                </span>
                              )}
                              {tc.ac_text && (
                                <span className="text-foreground">{tc.ac_text}</span>
                              )}
                            </div>
                          )}
                          <div className="flex gap-4 shrink-0 ml-auto">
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

                        {/* tc.tags intentionally not rendered — internal lineage values; execution_tags is the user-facing tag set */}
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      )} {/* end groupByProduct ternary */}

      {/* Pagination — hidden when grouped view is active */}
      {!groupByProduct && totalPages > 1 && (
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

      {/* Editor drawer */}
      {editable && editingTC && (
        <TestCaseEditorDrawer
          key={editingTC.test_case_id}
          testCase={editingTC}
          onClose={() => setEditingId(null)}
          onSave={(next) => upsertTestCase(next)}
          onApprove={(next) => upsertTestCase(next)}
          onReject={(next) => upsertTestCase(next)}
        />
      )}
    </div>
  );
}

function PillCount({
  label,
  count,
  className,
}: {
  label: string;
  count: number;
  className?: string;
}) {
  return (
    <span className={cn("px-2 py-0.5 rounded-full font-medium whitespace-nowrap", className)}>
      {label}: {count}
    </span>
  );
}
