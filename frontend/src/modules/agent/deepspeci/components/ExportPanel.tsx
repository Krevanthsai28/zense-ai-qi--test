"use client";

import { Download, FileSpreadsheet, FileJson, FileText, Cloud } from "lucide-react";
import * as XLSX from "xlsx";
import type { DeepSpecResult } from "../types";

interface ExportPanelProps {
  result: DeepSpecResult;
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

function downloadText(text: string, filename: string) {
  const blob = new Blob([text], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadExcel(result: DeepSpecResult, filename: string) {
  // Create a new workbook
  const workbook = XLSX.utils.book_new();

  // Sheet 1: User Stories
  const storiesData = result.user_stories.map((story, index) => ({
    "S.No": index + 1,
    "Story ID": story.story_id,
    "Title": story.title,
    "Description": story.description,
    "Acceptance Criteria": (story.acceptance_criteria ?? []).join("\n"),
    "AC Count": (story.acceptance_criteria ?? []).length,
  }));

  const storiesSheet = XLSX.utils.json_to_sheet(storiesData);
  
  // Set column widths for better readability
  storiesSheet["!cols"] = [
    { wch: 5 },   // S.No
    { wch: 10 },  // Story ID
    { wch: 40 },  // Title
    { wch: 80 },  // Description
    { wch: 100 }, // Acceptance Criteria
    { wch: 10 },  // AC Count
  ];

  XLSX.utils.book_append_sheet(workbook, storiesSheet, "User Stories");

  // Sheet 2: Analysis Summary
  const summaryData = [
    { "Metric": "Document Type", "Value": result.document_type },
    { "Metric": "Domain", "Value": result.domain },
    { "Metric": "Total User Stories", "Value": result.user_stories.length },
    { "Metric": "", "Value": "" },
    { "Metric": "=== Quality Scores ===", "Value": "" },
    { "Metric": "Pre-Refinement Score", "Value": `${result.llm_pre_score}/100` },
    { "Metric": "Post-Refinement Score", "Value": `${result.llm_post_score}/100` },
    { "Metric": "Improvement", "Value": `+${result.improvement_percentage.toFixed(1)}%` },
    { "Metric": "Overall Quality Score", "Value": `${result.overall_quality_score.toFixed(1)}/100` },
    { "Metric": "", "Value": "" },
    { "Metric": "=== Processing Info ===", "Value": "" },
    { "Metric": "Processing Time", "Value": `${result.total_time_seconds.toFixed(1)} seconds` },
    { "Metric": "Report Generated", "Value": new Date().toLocaleString() },
  ];

  // Add gate results if available
  if (result.pre_gate_results) {
    summaryData.push({ "Metric": "", "Value": "" });
    summaryData.push({ "Metric": "=== Quality Gate Results ===", "Value": "" });
    
    Object.entries(result.pre_gate_results).forEach(([gateId, gateResult]) => {
      const gate = gateResult as { gate_name?: string; score?: number; pass?: boolean };
      summaryData.push({
        "Metric": gate.gate_name || gateId,
        "Value": `${gate.score ?? "N/A"}/100 (${gate.pass ? "✓ Pass" : "✗ Fail"})`,
      });
    });
  }

  const summarySheet = XLSX.utils.json_to_sheet(summaryData);
  
  // Set column widths for summary
  summarySheet["!cols"] = [
    { wch: 30 },  // Metric
    { wch: 40 },  // Value
  ];

  XLSX.utils.book_append_sheet(workbook, summarySheet, "Analysis Summary");

  // Sheet 3: Knowledge Base Context (if available)
  if (result.rag_context) {
    const contextData = [{ "Knowledge Base Context Used": result.rag_context }];
    const contextSheet = XLSX.utils.json_to_sheet(contextData);
    contextSheet["!cols"] = [{ wch: 120 }];
    XLSX.utils.book_append_sheet(workbook, contextSheet, "KB Context");
  }

  // Generate and download the Excel file
  XLSX.writeFile(workbook, filename);
}

function buildTextReport(result: DeepSpecResult): string {
  const lines: string[] = [];
  lines.push("=== DeepSpeci Analysis Report ===");
  lines.push(`Document Type: ${result.document_type}`);
  lines.push(`Domain: ${result.domain}`);
  lines.push(`Pre-Score: ${result.llm_pre_score}/100`);
  lines.push(`Post-Score: ${result.llm_post_score}/100`);
  lines.push(`Improvement: +${result.improvement_percentage.toFixed(1)}%`);
  lines.push(`Overall Gate Score: ${result.overall_quality_score.toFixed(1)}/100`);
  lines.push(`Pipeline Time: ${result.total_time_seconds.toFixed(1)}s`);
  lines.push("");
  lines.push("=== User Stories ===");
  for (const s of result.user_stories) {
    lines.push(`\n[${s.story_id}] ${s.title}`);
    lines.push(s.description);
    if ((s.acceptance_criteria ?? []).length > 0) {
      lines.push("Acceptance Criteria:");
      (s.acceptance_criteria ?? []).forEach((ac) => lines.push(`  - ${ac}`));
    }
  }
  if (result.critique_feedback) {
    lines.push("\n=== AI Critique ===");
    lines.push(result.critique_feedback);
  }
  if (result.rag_context) {
    lines.push("\n=== Knowledge Base Context Used ===");
    lines.push(result.rag_context);
  }
  return lines.join("\n");
}

export function ExportPanel({ result }: ExportPanelProps) {
  // Jira integration state - disabled for now (Coming Soon)
  // const [jiraProject, setJiraProject] = useState("");
  // const [pushingIds, setPushingIds] = useState<Set<string>>(new Set());
  // const [pushedResults, setPushedResults] = useState<Record<string, { key: string; url: string }>>({});
  // const [pushError, setPushError] = useState<string | null>(null);
  // const [pushingAll, setPushingAll] = useState(false);

  const exports = [
    {
      label: "Text Report",
      description: "Human-readable summary",
      icon: <FileText className="w-5 h-5" />,
      action: () => downloadText(buildTextReport(result), "deepspeci-report.txt"),
    },
    {
      label: "Full Result (JSON)",
      description: "Complete analysis data",
      icon: <FileJson className="w-5 h-5" />,
      action: () => downloadJson(result, "deepspeci-full.json"),
    },
    {
      label: "User Stories (JSON)",
      description: `${result.user_stories.length} refined stories`,
      icon: <FileJson className="w-5 h-5" />,
      action: () => downloadJson(result.user_stories, "deepspeci-stories.json"),
    },
    {
      label: "Excel Report",
      description: "Stories + Summary sheets",
      icon: <FileSpreadsheet className="w-5 h-5" />,
      action: () => downloadExcel(result, "deepspeci-report.xlsx"),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Description */}
      <p className="text-sm text-muted-foreground">
        Download your refined user stories in various formats or push directly to Jira.
      </p>

      {/* Export Downloads Grid */}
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

      {/* Jira Integration Card - Coming Soon */}
      <div className="rounded-xl border border-border bg-card overflow-hidden opacity-60">
        {/* Header */}
        <div className="flex items-center gap-4 p-4 bg-muted/30">
          <div className="w-10 h-10 rounded-lg bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400">
            <Cloud className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm font-medium">Push to Jira</p>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                Coming Soon
              </span>
            </div>
            <p className="text-xs text-muted-foreground">Create issues directly in your Jira project</p>
          </div>
        </div>
      </div>
    </div>
  );
}
