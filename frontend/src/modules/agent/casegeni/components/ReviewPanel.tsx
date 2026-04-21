"use client";

import { cn } from "@/lib/utils";
import type { ReviewSummary, ReviewGrade } from "../types";

interface ReviewPanelProps {
  reviewSummary: ReviewSummary;
}

const GRADE_COLORS: Record<string, string> = {
  Excellent: "bg-green-100 text-green-700",
  Good: "bg-blue-100 text-blue-700",
  Acceptable: "bg-yellow-100 text-yellow-700",
  Poor: "bg-red-100 text-red-700",
};

function ScoreBar({ score, max = 5 }: { score: number; max?: number }) {
  const pct = (score / max) * 100;
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
        <div
          className={cn(
            "h-full rounded-full",
            pct >= 80 ? "bg-green-500" : pct >= 60 ? "bg-yellow-500" : "bg-red-500",
          )}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </div>
      <span className="text-xs font-medium w-8 text-right">{score.toFixed(1)}</span>
    </div>
  );
}

export function ReviewPanel({ reviewSummary }: ReviewPanelProps) {
  const {
    avg_reviewer_score = 0,
    grades = { Excellent: 0, Good: 0, Acceptable: 0, Poor: 0 },
    scores_by_layer = {},
    scores_by_profile = {},
    major_common_issues = [],
    reviewer_table = [],
    reviewer_mode_used = "",
    tests_needing_human_review = [],
  } = reviewSummary ?? {};

  const gradeEntries = (["Excellent", "Good", "Acceptable", "Poor"] as ReviewGrade[]).map(
    (g) => [g, grades[g] ?? 0] as [ReviewGrade, number],
  );
  const totalGraded = gradeEntries.reduce((s, [, n]) => s + n, 0);

  return (
    <div className="space-y-6">
      {/* Top KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="rounded-xl border border-border bg-card p-4 text-center">
          <p className={cn(
            "text-2xl font-semibold",
            avg_reviewer_score >= 4 ? "text-green-600" :
            avg_reviewer_score >= 3 ? "text-yellow-600" : "text-red-600",
          )}>
            {avg_reviewer_score.toFixed(1)} / 5
          </p>
          <p className="text-xs text-muted-foreground mt-1">Avg Score</p>
        </div>
        {gradeEntries.map(([grade, count]) => (
          <div key={grade} className="rounded-xl border border-border bg-card p-4 text-center">
            <p className="text-2xl font-semibold">{count}</p>
            <p className="text-xs text-muted-foreground mt-1">{grade}</p>
          </div>
        ))}
      </div>

      {/* Grade distribution bar */}
      {totalGraded > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Grade Distribution</p>
          <div className="flex h-6 rounded-full overflow-hidden gap-0.5">
            {gradeEntries.filter(([, n]) => n > 0).map(([grade, count]) => {
              const pct = (count / totalGraded) * 100;
              const colorMap: Record<ReviewGrade, string> = {
                Excellent: "bg-green-500", Good: "bg-blue-500",
                Acceptable: "bg-yellow-500", Poor: "bg-red-500",
              };
              return (
                <div
                  key={grade}
                  className={cn("flex items-center justify-center text-white text-xs font-medium", colorMap[grade])}
                  style={{ width: `${pct}%` }}
                  title={`${grade}: ${count}`}
                >
                  {pct >= 10 ? `${count}` : ""}
                </div>
              );
            })}
          </div>
          <div className="flex gap-4 flex-wrap">
            {gradeEntries.map(([grade, count]) => (
              <div key={grade} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className={cn("w-2.5 h-2.5 rounded-full", GRADE_COLORS[grade]?.split(" ")[0])} />
                {grade}: {count}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Scores by layer */}
      {Object.keys(scores_by_layer).length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <p className="text-sm font-medium">Scores by Layer</p>
          <div className="space-y-2">
            {Object.entries(scores_by_layer).map(([layer, score]) => (
              <div key={layer} className="grid grid-cols-[120px_1fr] gap-3 items-center">
                <span className="text-xs text-muted-foreground truncate">{layer}</span>
                <ScoreBar score={score} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Scores by profile */}
      {Object.keys(scores_by_profile).length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <p className="text-sm font-medium">Scores by Reviewer Profile</p>
          <div className="space-y-2">
            {Object.entries(scores_by_profile).map(([profile, score]) => (
              <div key={profile} className="grid grid-cols-[160px_1fr] gap-3 items-center">
                <span className="text-xs text-muted-foreground truncate">{profile}</span>
                <ScoreBar score={score} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Common issues */}
      {major_common_issues.length > 0 && (
        <div className="rounded-xl border border-yellow-200 bg-yellow-50 p-4 space-y-2">
          <p className="text-sm font-medium text-yellow-800">Common Issues</p>
          <ul className="space-y-1">
            {major_common_issues.map((issue, i) => (
              <li key={i} className="flex gap-2 text-sm text-yellow-700">
                <span className="shrink-0">•</span>{issue}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Human review needed */}
      {tests_needing_human_review.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-2">
          <p className="text-sm font-medium">
            Tests Needing Human Review
            <span className="ml-2 text-xs text-muted-foreground font-normal">
              ({tests_needing_human_review.length})
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            {tests_needing_human_review.map((id) => (
              <span key={id} className="px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 text-xs font-mono">
                {id}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Reviewer table */}
      {reviewer_table.length > 0 && (
        <div className="rounded-xl border border-border overflow-hidden">
          <div className="bg-muted/50 border-b border-border px-4 py-2.5 flex items-center justify-between">
            <p className="text-sm font-medium">Reviewer Scores</p>
            <span className="text-xs text-muted-foreground">Mode: {reviewer_mode_used}</span>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="px-3 py-2 text-left font-medium text-muted-foreground text-xs">Test ID</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground text-xs">AC</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground text-xs">Title</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground text-xs">Layer</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground text-xs">Grade</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground text-xs">Score</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground text-xs">Profile</th>
                <th className="px-3 py-2 text-left font-medium text-muted-foreground text-xs">Human Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {reviewer_table.slice(0, 50).map((row, i) => (
                <tr key={i} className="hover:bg-muted/20">
                  <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{row.testCaseId}</td>
                  <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{row.acId}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground max-w-[180px] truncate" title={row.title}>{row.title}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{row.layer}</td>
                  <td className="px-3 py-2">
                    <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium", GRADE_COLORS[row.grade] ?? "bg-gray-100 text-gray-600")}>
                      {row.grade}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-semibold text-xs">{row.score?.toFixed(1)} / 5</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{row.profile}</td>
                  <td className="px-3 py-2 text-xs">
                    <span className={cn(
                      "px-1.5 py-0.5 rounded text-xs",
                      row.humanReview === "Yes" ? "bg-orange-100 text-orange-700" : "text-muted-foreground",
                    )}>
                      {row.humanReview}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {reviewer_table.length > 50 && (
            <div className="px-4 py-2 text-xs text-muted-foreground border-t border-border">
              Showing 50 of {reviewer_table.length} rows
            </div>
          )}
        </div>
      )}
    </div>
  );
}
