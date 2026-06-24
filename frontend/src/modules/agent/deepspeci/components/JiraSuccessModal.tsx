"use client";

import { CheckCircle, X, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";

interface JiraSuccessModalProps {
  results: Array<{ key: string; id: string; success: boolean; error?: string }>;
  summary: { total: number; created: number; failed: number };
  jiraBaseUrl: string;
  onClose: () => void;
}

export function JiraSuccessModal({ results, summary, jiraBaseUrl, onClose }: JiraSuccessModalProps) {
  const successfulIssues = results.filter(r => r.success);
  const failedIssues = results.filter(r => !r.success);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="relative w-full max-w-2xl max-h-[80vh] bg-card rounded-2xl shadow-2xl border border-border overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-border bg-green-50 dark:bg-green-900/20">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
              <CheckCircle className="w-6 h-6 text-green-600 dark:text-green-400" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-green-900 dark:text-green-100">
                Successfully Pushed to Jira
              </h2>
              <p className="text-sm text-green-700 dark:text-green-300">
                {summary.created} {summary.created === 1 ? "issue" : "issues"} created
                {summary.failed > 0 && `, ${summary.failed} failed`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Summary Stats */}
          <div className="grid grid-cols-3 gap-4">
            <div className="rounded-lg border border-border bg-muted/20 p-4 text-center">
              <p className="text-xs text-muted-foreground uppercase tracking-wide">Total</p>
              <p className="text-2xl font-bold mt-1">{summary.total}</p>
            </div>
            <div className="rounded-lg border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/20 p-4 text-center">
              <p className="text-xs text-green-600 dark:text-green-400 uppercase tracking-wide">Created</p>
              <p className="text-2xl font-bold mt-1 text-green-700 dark:text-green-300">{summary.created}</p>
            </div>
            {summary.failed > 0 && (
              <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-4 text-center">
                <p className="text-xs text-red-600 dark:text-red-400 uppercase tracking-wide">Failed</p>
                <p className="text-2xl font-bold mt-1 text-red-700 dark:text-red-300">{summary.failed}</p>
              </div>
            )}
          </div>

          {/* Successful Issues */}
          {successfulIssues.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-medium text-green-900 dark:text-green-100">
                Created Issues
              </h3>
              <div className="space-y-2">
                {successfulIssues.map((issue) => (
                  <a
                    key={issue.key}
                    href={`${jiraBaseUrl}/browse/${issue.key}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between p-3 rounded-lg border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/10 hover:bg-green-100 dark:hover:bg-green-900/20 transition-colors group"
                  >
                    <div className="flex items-center gap-3">
                      <CheckCircle className="w-4 h-4 text-green-600 dark:text-green-400" />
                      <span className="font-mono text-sm font-medium text-green-900 dark:text-green-100">
                        {issue.key}
                      </span>
                    </div>
                    <ExternalLink className="w-4 h-4 text-green-600 dark:text-green-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Failed Issues */}
          {failedIssues.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-medium text-red-900 dark:text-red-100">
                Failed Issues
              </h3>
              <div className="space-y-2">
                {failedIssues.map((issue, index) => (
                  <div
                    key={index}
                    className="p-3 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/10"
                  >
                    <p className="text-sm text-red-900 dark:text-red-100 font-medium">
                      Story {index + 1}
                    </p>
                    <p className="text-xs text-red-700 dark:text-red-300 mt-1 break-words">
                      {issue.error || "Unknown error"}
                    </p>
                  </div>
                ))}
              </div>
              <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/10 p-3">
                <p className="text-xs text-amber-900 dark:text-amber-100 font-medium">💡 Tip</p>
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
                  If you see "Specify a valid issue type" errors, the system will auto-retry with valid issue types from your project.
                </p>
              </div>
            </div>
          )}

          {/* Instructions */}
          <div className="rounded-lg border border-border bg-muted/20 p-4">
            <p className="text-xs text-muted-foreground">
              💡 Click on any issue key above to open it in Jira
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 p-6 border-t border-border bg-muted/30">
          <Button onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
