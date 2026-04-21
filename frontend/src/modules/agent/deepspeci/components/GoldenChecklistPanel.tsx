"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, ClipboardCheck, CheckCircle2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ChecklistDimension, ChecklistRule } from "../types";

interface GoldenChecklistPanelProps {
  dimensions?: ChecklistDimension[];
  checklistScore?: number;
  adjustment?: number;
}

function scoreColor(score: number) {
  if (score >= 80) return "text-green-600";
  if (score >= 60) return "text-yellow-600";
  return "text-red-600";
}

function DimensionCard({ dimension }: { dimension: ChecklistDimension }) {
  const [expanded, setExpanded] = useState(false);
  const passCount = dimension.rules.filter((r) => r.status === "pass").length;
  const totalRules = dimension.rules.length;

  return (
    <div className="rounded-lg border border-border overflow-hidden">
      <button
        type="button"
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-muted/30 transition-colors"
        onClick={() => setExpanded((v) => !v)}
      >
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium">{dimension.dimension}</span>
          <Badge variant="outline" className="text-[10px]">
            {passCount}/{totalRules} rules pass
          </Badge>
          <span className="text-xs text-muted-foreground">
            Weight: {(dimension.weight * 100).toFixed(0)}%
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className={cn("text-sm font-semibold", scoreColor(dimension.score))}>
            {dimension.score.toFixed(1)}
          </span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </div>
      </button>

      {expanded && dimension.rules.length > 0 && (
        <div className="px-4 pb-3 border-t border-border bg-muted/20 space-y-1.5">
          {dimension.rules.map((rule) => (
            <RuleRow key={rule.rule} rule={rule} />
          ))}
          {/* Penalty/boost summary */}
          <div className="flex gap-4 pt-2 text-xs text-muted-foreground border-t border-border mt-2">
            {dimension.penalties > 0 && (
              <span className="text-red-500">-{dimension.penalties.toFixed(1)} penalties</span>
            )}
            {dimension.boosts > 0 && (
              <span className="text-green-500">+{dimension.boosts.toFixed(1)} boosts</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function RuleRow({ rule }: { rule: ChecklistRule }) {
  const isPass = rule.status === "pass";
  return (
    <div className={cn(
      "flex items-start gap-2 text-xs px-2 py-1.5 rounded",
      isPass ? "bg-green-50/50 dark:bg-green-950/10" : "bg-red-50/50 dark:bg-red-950/10"
    )}>
      {isPass ? (
        <CheckCircle2 className="w-3.5 h-3.5 text-green-500 mt-0.5 shrink-0" />
      ) : (
        <XCircle className="w-3.5 h-3.5 text-red-500 mt-0.5 shrink-0" />
      )}
      <div className="flex-1">
        <span className={cn("font-medium", isPass ? "text-green-700 dark:text-green-300" : "text-red-700 dark:text-red-300")}>
          {rule.rule}
        </span>
        <p className="text-muted-foreground mt-0.5">{rule.evidence}</p>
        {rule.impact !== 0 && (
          <span className={cn("text-[10px] font-semibold", rule.impact < 0 ? "text-red-500" : "text-green-500")}>
            Impact: {rule.impact > 0 ? "+" : ""}{rule.impact.toFixed(2)}
          </span>
        )}
      </div>
    </div>
  );
}

export function GoldenChecklistPanel({ dimensions, checklistScore, adjustment }: GoldenChecklistPanelProps) {
  if (!dimensions || dimensions.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="w-4 h-4 text-purple-500" />
          <h4 className="text-sm font-semibold">Golden Checklist Breakdown</h4>
        </div>
        <div className="flex items-center gap-3">
          {checklistScore != null && (
            <span className={cn("text-sm font-semibold", scoreColor(checklistScore))}>
              {checklistScore.toFixed(1)}/100
            </span>
          )}
          {adjustment != null && adjustment !== 0 && (
            <span className={cn(
              "text-xs font-semibold px-2 py-0.5 rounded-full",
              adjustment > 0 ? "bg-green-100 text-green-700" : "bg-red-100 text-red-600"
            )}>
              {adjustment > 0 ? "+" : ""}{adjustment.toFixed(1)} adj
            </span>
          )}
        </div>
      </div>

      <div className="space-y-2">
        {dimensions.map((dim) => (
          <DimensionCard key={dim.dimension} dimension={dim} />
        ))}
      </div>
    </div>
  );
}
