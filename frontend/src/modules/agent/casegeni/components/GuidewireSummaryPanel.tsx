"use client";

import { useMemo } from "react";
import { cn } from "@/lib/utils";
import type { TestCase } from "../types";

interface GuidewireSummaryPanelProps {
  testCases: TestCase[];
}

const PRODUCT_COLORS: Record<string, { badge: string; header: string }> = {
  PolicyCenter:   { badge: "bg-indigo-100 text-indigo-700",  header: "border-indigo-200 bg-indigo-50/60 dark:border-indigo-800 dark:bg-indigo-950/30" },
  BillingCenter:  { badge: "bg-emerald-100 text-emerald-700", header: "border-emerald-200 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30" },
  ClaimCenter:    { badge: "bg-amber-100 text-amber-700",     header: "border-amber-200 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30" },
  ContactManager: { badge: "bg-sky-100 text-sky-700",         header: "border-sky-200 bg-sky-50/60 dark:border-sky-800 dark:bg-sky-950/30" },
};

const POS_NEG_COLORS: Record<string, string> = {
  Positive:            "bg-green-100 text-green-700",
  Negative:            "bg-red-100 text-red-700",
  "Edge Case":         "bg-yellow-100 text-yellow-700",
  "Exception Handling":"bg-orange-100 text-orange-700",
};

function getScenarioId(tc: TestCase): string {
  const gw = tc.guidewire_metadata;
  if (gw?.scenario_prefix) return gw.scenario_prefix;
  const prefix = gw?.product === "BillingCenter" ? "BC"
    : gw?.product === "ClaimCenter" ? "CC"
    : gw?.product === "ContactManager" ? "CM"
    : "PC";
  return `${prefix}-${tc.test_case_id}`;
}

function getReqIds(tc: TestCase): string {
  const gw = tc.guidewire_metadata;
  if (gw?.requirement_ids?.length) return gw.requirement_ids.join(", ");
  return tc.ac_id ?? "";
}

export function GuidewireSummaryPanel({ testCases }: GuidewireSummaryPanelProps) {
  const gwTestCases = useMemo(
    () => testCases.filter((tc) => !!tc.guidewire_metadata),
    [testCases],
  );

  // Count per product
  const productCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const tc of gwTestCases) {
      const p = tc.guidewire_metadata!.product || "Unknown";
      counts[p] = (counts[p] ?? 0) + 1;
    }
    return counts;
  }, [gwTestCases]);

  // Group by product
  const byProduct = useMemo(() => {
    const groups: Record<string, TestCase[]> = {};
    for (const tc of gwTestCases) {
      const p = tc.guidewire_metadata!.product || "Unknown";
      if (!groups[p]) groups[p] = [];
      groups[p].push(tc);
    }
    return groups;
  }, [gwTestCases]);

  if (gwTestCases.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground text-sm">
        No Guidewire test cases found in this result.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Product count pills */}
      <div className="flex flex-wrap gap-3 items-center">
        <span className="text-sm text-muted-foreground font-medium">Products:</span>
        {Object.entries(productCounts).map(([product, count]) => {
          const colors = PRODUCT_COLORS[product] ?? { badge: "bg-gray-100 text-gray-700", header: "" };
          return (
            <span key={product} className={cn("px-3 py-1 rounded-full text-xs font-semibold", colors.badge)}>
              {product}: {count}
            </span>
          );
        })}
        <span className="ml-auto text-xs text-muted-foreground">
          {gwTestCases.length} Guidewire test case{gwTestCases.length !== 1 ? "s" : ""}
        </span>
      </div>

      {/* Per-product summary tables */}
      {Object.entries(byProduct).map(([product, tcs]) => {
        const colors = PRODUCT_COLORS[product] ?? { badge: "bg-gray-100 text-gray-700", header: "border-border bg-muted/30" };
        return (
          <div key={product} className={cn("rounded-xl border overflow-hidden", colors.header)}>
            {/* Product header */}
            <div className={cn("px-4 py-2.5 flex items-center gap-3 border-b border-inherit")}>
              <span className={cn("px-2.5 py-0.5 rounded-full text-xs font-bold", colors.badge)}>
                {product}
              </span>
              <span className="text-sm font-medium">{tcs.length} test case{tcs.length !== 1 ? "s" : ""}</span>
            </div>

            {/* Summary table */}
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-muted/30 border-b border-inherit">
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">Scenario ID</th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground">Description</th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">Functional Area</th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">Transaction Type</th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground">State</th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">Pos / Neg</th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">Requirement ID(s)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card/60">
                  {tcs.map((tc) => {
                    const gw = tc.guidewire_metadata!;
                    const posNeg = gw.test_type || tc.scenario_type || "Positive";
                    return (
                      <tr key={tc.test_case_id} className="hover:bg-muted/20 transition-colors">
                        <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          {getScenarioId(tc)}
                        </td>
                        <td className="px-3 py-2 min-w-[200px]">
                          <span className="line-clamp-2">{tc.title}</span>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {gw.functional_area && (
                            <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">
                              {gw.functional_area}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-foreground">{gw.transaction_type}</td>
                        <td className="px-3 py-2 text-muted-foreground">{gw.state || "—"}</td>
                        <td className="px-3 py-2">
                          <span className={cn(
                            "px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap",
                            POS_NEG_COLORS[posNeg] ?? "bg-gray-100 text-gray-600",
                          )}>
                            {posNeg}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-[10px] text-muted-foreground max-w-[160px]">
                          <span className="break-all">{getReqIds(tc)}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}
