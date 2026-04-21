"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import type { RemediationItem, RemediationPriority, FindingSeverity } from "../types";

const PRIORITY_LABEL: Record<RemediationPriority, string> = {
  p0: "P0 — Critical",
  p1: "P1 — High",
  p2: "P2 — Medium",
  p3: "P3 — Low",
};

const PRIORITY_COLOR: Record<RemediationPriority, string> = {
  p0: "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400 border-red-200 dark:border-red-800",
  p1: "bg-orange-100 text-orange-700 dark:bg-orange-950/40 dark:text-orange-400 border-orange-200 dark:border-orange-800",
  p2: "bg-yellow-100 text-yellow-700 dark:bg-yellow-950/40 dark:text-yellow-400 border-yellow-200 dark:border-yellow-800",
  p3: "bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400 border-blue-200 dark:border-blue-800",
};

const SEVERITY_DOT: Record<FindingSeverity, string> = {
  critical: "bg-red-500",
  high: "bg-orange-500",
  medium: "bg-yellow-500",
  low: "bg-blue-500",
  info: "bg-slate-400",
};

const PRIORITY_ORDER: RemediationPriority[] = ["p0", "p1", "p2", "p3"];

interface RemediationBacklogProps {
  items: RemediationItem[];
}

export function RemediationBacklog({ items }: RemediationBacklogProps) {
  const [activeTab, setActiveTab] = useState<RemediationPriority>("p0");

  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center py-8">
        No remediation items available.
      </p>
    );
  }

  const byPriority = PRIORITY_ORDER.reduce(
    (acc, p) => {
      acc[p] = items.filter((i) => i.priority === p);
      return acc;
    },
    {} as Record<RemediationPriority, RemediationItem[]>,
  );

  // Default to the first priority that has items
  const firstWithItems = PRIORITY_ORDER.find((p) => byPriority[p].length > 0) ?? "p0";
  const currentTab = byPriority[activeTab]?.length > 0 ? activeTab : firstWithItems;

  return (
    <div className="space-y-4">
      {/* Priority tabs */}
      <div className="flex gap-2 flex-wrap">
        {PRIORITY_ORDER.map((p) => {
          const count = byPriority[p].length;
          const isActive = currentTab === p;
          return (
            <button
              key={p}
              type="button"
              onClick={() => setActiveTab(p)}
              disabled={count === 0}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                count === 0
                  ? "opacity-40 cursor-not-allowed border-border text-muted-foreground"
                  : isActive
                  ? `${PRIORITY_COLOR[p]} border`
                  : "border-border text-muted-foreground hover:border-primary hover:text-foreground"
              }`}
            >
              {PRIORITY_LABEL[p]}
              {count > 0 && (
                <span className="ml-1.5 bg-current/20 rounded-full px-1.5 py-0.5">{count}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Item list */}
      <div className="space-y-3">
        {byPriority[currentTab].map((item) => (
          <div
            key={item.finding_id}
            className="rounded-xl border border-border bg-card p-4 space-y-2"
          >
            <div className="flex items-start gap-3">
              <Badge className={`text-xs border flex-shrink-0 mt-0.5 ${PRIORITY_COLOR[item.priority]}`}>
                {item.priority.toUpperCase()}
              </Badge>
              {item.severity && (
                <span
                  className={`mt-2 w-2 h-2 rounded-full flex-shrink-0 ${SEVERITY_DOT[item.severity as FindingSeverity] ?? "bg-slate-400"}`}
                />
              )}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold leading-snug">{item.title}</p>
                {item.category && (
                  <p className="text-xs text-muted-foreground capitalize mt-0.5">
                    {item.category.replace(/_/g, " ")}
                  </p>
                )}
              </div>
              {item.estimated_effort && (
                <span className="text-xs text-muted-foreground flex-shrink-0 bg-muted rounded px-2 py-0.5">
                  {item.estimated_effort}
                </span>
              )}
            </div>

            {item.remediation && (
              <div className="pl-12">
                <p className="text-xs font-medium text-muted-foreground mb-1">Remediation</p>
                <p className="text-sm text-foreground leading-relaxed">{item.remediation}</p>
              </div>
            )}

            {item.assigned_to && (
              <div className="pl-12">
                <span className="text-xs text-muted-foreground">
                  Assigned to: <span className="font-medium">{item.assigned_to}</span>
                </span>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
