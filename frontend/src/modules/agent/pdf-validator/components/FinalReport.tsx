"use client";

import { useState } from "react";
import {
  FileText, Download, CheckCircle2, AlertCircle, Table2, Shield,
  Brain, GitCompare, ChevronDown, ChevronUp, Plus, Minus, Equal,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface TextDiff { added: number; removed: number; unchanged: number; diff_lines: string[] }
interface TableIssue { page: number; issue: string }
export interface CompareResult {
  status: "IDENTICAL" | "DIFF_FOUND";
  match_level?: string;
  page_count: number;
  text_diff: TextDiff;
  table_issues: TableIssue[];
  ai_summary: string;
  exclusions_applied: string[];
}

interface FinalReportProps {
  result: CompareResult;
  baselineName: string;
  candidateName: string;
}

function downloadReport(result: CompareResult, baselineName: string, candidateName: string) {
  const lines: string[] = [
    "# DocuProof Comparison Report",
    `Generated: ${new Date().toLocaleString()}`,
    "",
    "## Summary",
    `Status: ${result.status}`,
    `Baseline: ${baselineName}`,
    `Candidate: ${candidateName}`,
    `Pages compared: ${result.page_count}`,
    "",
    "## Text Diff Statistics",
    `Lines added:   ${result.text_diff.added}`,
    `Lines removed: ${result.text_diff.removed}`,
    `Unchanged:     ${result.text_diff.unchanged}`,
    "",
  ];

  if (result.ai_summary) {
    lines.push("## AI Semantic Summary", result.ai_summary, "");
  }

  if (result.table_issues.length > 0) {
    lines.push("## Table Structure Issues");
    result.table_issues.forEach((i) => lines.push(`- Page ${i.page > 0 ? i.page : "?"}: ${i.issue}`));
    lines.push("");
  }

  if (result.exclusions_applied.length > 0) {
    lines.push("## Exclusion Rules Applied", result.exclusions_applied.join(", "), "");
  }

  if (result.text_diff.diff_lines.length > 0) {
    lines.push("## Text Diff", "```diff", ...result.text_diff.diff_lines, "```");
  }

  const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href     = url;
  a.download = `docuproof-report-${Date.now()}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

export function FinalReport({ result, baselineName, candidateName }: FinalReportProps) {
  const [diffOpen, setDiffOpen] = useState(false);
  const isIdentical = result.status === "IDENTICAL";

  return (
    <div className="space-y-5">
      {/* Status banner */}
      <div className={cn(
        "rounded-xl p-5 flex items-start justify-between gap-4",
        isIdentical
          ? "bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800"
          : "bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800",
      )}>
        <div className="flex items-center gap-3">
          {isIdentical
            ? <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
            : <AlertCircle  className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0" />}
          <div>
            <p className={cn("font-semibold text-base", isIdentical ? "text-emerald-800 dark:text-emerald-300" : "text-rose-800 dark:text-rose-300")}>
              {isIdentical ? "Documents are identical" : "Differences found"}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {baselineName} vs {candidateName} — {result.page_count} page{result.page_count !== 1 ? "s" : ""}
            </p>
          </div>
        </div>
        <Button size="sm" variant="outline" className="gap-1.5 shrink-0"
          onClick={() => downloadReport(result, baselineName, candidateName)}>
          <Download className="w-3.5 h-3.5" /> Export Report
        </Button>
      </div>

      {/* Metric cards */}
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-xl border border-border bg-card p-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 flex items-center justify-center shrink-0">
            <Plus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div>
            <p className="text-xl font-bold text-foreground">{result.text_diff.added}</p>
            <p className="text-xs text-muted-foreground">Lines added</p>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-red-50 dark:bg-red-950/30 flex items-center justify-center shrink-0">
            <Minus className="w-4 h-4 text-red-600 dark:text-red-400" />
          </div>
          <div>
            <p className="text-xl font-bold text-foreground">{result.text_diff.removed}</p>
            <p className="text-xs text-muted-foreground">Lines removed</p>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
            <Equal className="w-4 h-4 text-muted-foreground" />
          </div>
          <div>
            <p className="text-xl font-bold text-foreground">{result.text_diff.unchanged}</p>
            <p className="text-xs text-muted-foreground">Unchanged</p>
          </div>
        </div>
      </div>

      {/* AI Summary */}
      <div className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-center gap-2 mb-3">
          <Brain className="w-4 h-4 text-violet-600 dark:text-violet-400" />
          <h3 className="text-sm font-semibold text-foreground">AI Semantic Summary</h3>
        </div>
        {result.ai_summary ? (
          <div className="text-sm text-muted-foreground leading-relaxed space-y-2 [&_strong]:font-semibold [&_strong]:text-foreground [&_em]:italic [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-xs [&_a]:text-blue-600 [&_a]:underline [&_a]:underline-offset-2 dark:[&_a]:text-blue-400">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{result.ai_summary}</ReactMarkdown>
          </div>
        ) : result.match_level === "content" || result.match_level === "dynamic" ? (
          <p className="text-sm text-muted-foreground italic">No LLM provider configured — add an API key in Settings → Integrations.</p>
        ) : (
          <p className="text-sm text-muted-foreground italic">
            AI semantic analysis is not run for <strong>{result.match_level ?? "this"}</strong> comparison mode.
            Switch to <strong>Content</strong> or <strong>Dynamic</strong> mode to enable LLM narration.
          </p>
        )}
      </div>

      {/* Table validation */}
      <div className={cn(
        "rounded-xl border p-5",
        result.table_issues.length > 0
          ? "border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20"
          : "border-border bg-card",
      )}>
        <div className="flex items-center gap-2 mb-3">
          <Table2 className={cn("w-4 h-4", result.table_issues.length > 0 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")} />
          <h3 className="text-sm font-semibold text-foreground">
            Table Structure Validation
            {result.table_issues.length > 0 && (
              <span className="ml-2 text-xs font-normal text-amber-700 dark:text-amber-400">
                {result.table_issues.length} issue{result.table_issues.length !== 1 ? "s" : ""}
              </span>
            )}
          </h3>
        </div>
        {result.table_issues.length > 0 ? (
          <ul className="space-y-1.5">
            {result.table_issues.map((issue, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-200 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400 font-mono">
                  {issue.page > 0 ? `p${issue.page}` : "—"}
                </span>
                {issue.issue}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            No table structure issues detected.
          </p>
        )}
      </div>

      {/* Exclusions */}
      <div className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-center gap-2 mb-3">
          <Shield className="w-4 h-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold text-foreground">Smart Exclusion Rules Applied</h3>
        </div>
        {result.exclusions_applied.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {result.exclusions_applied.map((ex) => (
              <span key={ex} className="px-2.5 py-1 text-xs font-medium rounded-full border border-fuchsia-300 bg-fuchsia-50 text-fuchsia-700 dark:border-fuchsia-700 dark:bg-fuchsia-950/30 dark:text-fuchsia-400">
                ✓ {ex.replace(/_/g, " ")}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground italic">No exclusion presets active.</p>
        )}
      </div>

      {/* Collapsible text diff */}
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <button type="button" onClick={() => setDiffOpen((v) => !v)}
          className="w-full px-4 py-3 border-b border-border bg-muted/40 flex items-center gap-2 hover:bg-muted/60 transition-colors text-left">
          <GitCompare className="w-4 h-4 text-muted-foreground shrink-0" />
          <h3 className="text-sm font-semibold text-foreground">Text Diff</h3>
          <span className="text-xs text-muted-foreground ml-2">
            {result.text_diff.diff_lines.length > 0 ? `${result.text_diff.diff_lines.length} diff lines` : "no differences"}
          </span>
          <span className="ml-auto">
            {diffOpen ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
          </span>
        </button>
        {diffOpen && (
          result.text_diff.diff_lines.length > 0 ? (
            <div className="overflow-x-auto max-h-96 overflow-y-auto text-xs font-mono">
              {result.text_diff.diff_lines.map((line, i) => {
                const isAdd = line.startsWith("+") && !line.startsWith("+++");
                const isDel = line.startsWith("-") && !line.startsWith("---");
                const isCtx = line.startsWith("@@");
                return (
                  <div key={i} className={cn(
                    "px-3 py-0.5 whitespace-pre leading-5",
                    isAdd ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300" :
                    isDel ? "bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300" :
                    isCtx ? "bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 font-semibold" :
                    "text-muted-foreground",
                  )}>{line}</div>
                );
              })}
            </div>
          ) : (
            <div className="px-5 py-6 flex items-center gap-3 text-sm text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              Extracted text is identical after applying exclusion rules.
            </div>
          )
        )}
      </div>
    </div>
  );
}
