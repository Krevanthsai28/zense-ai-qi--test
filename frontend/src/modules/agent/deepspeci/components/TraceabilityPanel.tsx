"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Search, CheckCircle2, XCircle, ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { IssueTrackerEntry, UserStory } from "../types";

interface TraceabilityPanelProps {
  issueTracker?: IssueTrackerEntry[];
  /** Used to resolve story_id → Jira key */
  userStories?: UserStory[];
  jiraSourceIssues?: string[];
}

const SEVERITY_CONFIG: Record<string, { bg: string; text: string }> = {
  high: { bg: "bg-red-100 dark:bg-red-900/30", text: "text-red-700 dark:text-red-300" },
  medium: { bg: "bg-amber-100 dark:bg-amber-900/30", text: "text-amber-700 dark:text-amber-300" },
  low: { bg: "bg-blue-100 dark:bg-blue-900/30", text: "text-blue-700 dark:text-blue-300" },
};

export function TraceabilityPanel({ issueTracker, userStories, jiraSourceIssues }: TraceabilityPanelProps) {
  const [filter, setFilter] = useState<"all" | "resolved" | "unresolved">("all");
  const [expanded, setExpanded] = useState(true);

  if (!issueTracker || issueTracker.length === 0) return null;

  // Build story_id → Jira key lookup
  const jiraKeyByStoryId = new Map<string, string>();
  (userStories ?? []).forEach((s, i) => {
    const key = jiraSourceIssues?.[i];
    if (key) jiraKeyByStoryId.set(s.story_id, key);
  });
  const resolved = issueTracker.filter((i) => i.fix_applied);
  const unresolved = issueTracker.filter((i) => !i.fix_applied);
  const totalImpact = resolved.reduce((sum, i) => sum + i.score_impact, 0);

  const filtered =
    filter === "resolved" ? resolved :
    filter === "unresolved" ? unresolved :
    issueTracker;

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      {/* Header */}
      <button
        type="button"
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-muted/30 transition-colors"
        onClick={() => setExpanded((v) => !v)}
      >
        <div className="flex items-center gap-2">
          <Search className="w-4 h-4 text-cyan-500" />
          <span className="text-sm font-semibold">Issue Traceability</span>
          <Badge variant="outline" className="text-[10px]">
            {resolved.length} resolved / {unresolved.length} remaining
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          {totalImpact > 0 && (
            <span className="text-xs font-semibold text-green-600">
              +{totalImpact.toFixed(1)} pts impact
            </span>
          )}
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </div>
      </button>

      {expanded && (
        <div className="px-4 pb-4 border-t border-border space-y-3">
          {/* Filters */}
          <div className="flex gap-2 pt-3">
            {(["all", "resolved", "unresolved"] as const).map((f) => (
              <button
                key={f}
                type="button"
                className={cn(
                  "text-xs px-3 py-1 rounded-full border transition-colors",
                  filter === f
                    ? "bg-cyan-50 border-cyan-300 text-cyan-700 dark:bg-cyan-950/30 dark:border-cyan-700 dark:text-cyan-300"
                    : "border-border text-muted-foreground hover:bg-muted/30"
                )}
                onClick={() => setFilter(f)}
              >
                {f === "all" ? `All (${issueTracker.length})` :
                 f === "resolved" ? `Resolved (${resolved.length})` :
                 `Remaining (${unresolved.length})`}
              </button>
            ))}
          </div>

          {/* Issue list */}
          <div className="space-y-2">
            {filtered.map((issue) => (
              <IssueRow key={issue.issue_id} issue={issue} jiraKey={jiraKeyByStoryId.get(issue.source)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function IssueRow({ issue, jiraKey }: { issue: IssueTrackerEntry; jiraKey?: string }) {
  const sevConfig = SEVERITY_CONFIG[issue.severity] || SEVERITY_CONFIG.medium;

  return (
    <div className={cn(
      "flex items-start gap-3 text-xs rounded-lg border px-3 py-2.5",
      issue.fix_applied
        ? "bg-green-50/50 dark:bg-green-950/10 border-green-200 dark:border-green-800"
        : "bg-slate-50 dark:bg-slate-900/20 border-slate-200 dark:border-slate-800"
    )}>
      {issue.fix_applied ? (
        <CheckCircle2 className="w-3.5 h-3.5 text-green-500 mt-0.5 shrink-0" />
      ) : (
        <XCircle className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
      )}
      <div className="flex-1 space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono text-[10px] text-muted-foreground">{issue.issue_id}</span>
          <Badge className={cn("text-[9px] px-1.5 py-0", sevConfig.bg, sevConfig.text)}>
            {issue.severity}
          </Badge>
          <span className="text-muted-foreground font-medium font-mono">{jiraKey || issue.source}</span>
        </div>
        <p className={cn(
          "leading-relaxed",
          issue.fix_applied ? "text-green-700 dark:text-green-300" : "text-slate-600 dark:text-slate-400"
        )}>
          {issue.description}
        </p>
        <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
          <span>{issue.detected_in}</span>
          {issue.fix_applied && (
            <>
              <ArrowRight className="w-3 h-3" />
              <span className="text-green-600">{issue.resolved_in}</span>
              {issue.score_impact > 0 && (
                <span className="font-semibold text-green-600">+{issue.score_impact.toFixed(1)} pts</span>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
