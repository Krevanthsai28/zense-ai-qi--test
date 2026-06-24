"use client";

import { useState } from "react";
import { Download, FileSpreadsheet, FileJson, FileText, Cloud, Send } from "lucide-react";
import ExcelJS from "exceljs";
import type { DeepSpecResult } from "../types";
import { PushToJiraModal } from "./PushToJiraModal";
import { pushStoriesToJira, getJiraConfig } from "../services/deepspeci.service";
import type { JiraPushResultEntry, JiraPushRow } from "../types";

interface ExportPanelProps {
  result: DeepSpecResult;
  onResultChange?: (result: DeepSpecResult) => void;
  /** When true, immediately opens the Push-to-Jira modal */
  openJiraModal?: boolean;
  onJiraModalClose?: () => void;
}

interface PushToJiraSelection {
  rows: JiraPushRow[];
  createRelatedLinks: boolean;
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

async function downloadExcel(result: DeepSpecResult, filename: string) {
  const workbook = new ExcelJS.Workbook();

  // Sheet 1: User Stories
  const storiesSheet = workbook.addWorksheet("User Stories");
  storiesSheet.columns = [
    { header: "S.No", key: "S.No", width: 5 },
    { header: "Story ID", key: "Story ID", width: 10 },
    { header: "Title", key: "Title", width: 40 },
    { header: "Description", key: "Description", width: 80 },
    { header: "Acceptance Criteria", key: "Acceptance Criteria", width: 100 },
    { header: "AC Count", key: "AC Count", width: 10 },
  ];
  storiesSheet.addRows(
    result.user_stories.map((story, index) => ({
      "S.No": index + 1,
      "Story ID": story.story_id,
      "Title": story.title,
      "Description": story.description,
      "Acceptance Criteria": (story.acceptance_criteria ?? []).join("\n"),
      "AC Count": (story.acceptance_criteria ?? []).length,
    })),
  );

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

  const summarySheet = workbook.addWorksheet("Analysis Summary");
  summarySheet.columns = [
    { header: "Metric", key: "Metric", width: 30 },
    { header: "Value", key: "Value", width: 40 },
  ];
  summarySheet.addRows(summaryData);

  if (result.rag_context) {
    const contextSheet = workbook.addWorksheet("KB Context");
    contextSheet.columns = [
      { header: "Knowledge Base Context Used", key: "Knowledge Base Context Used", width: 120 },
    ];
    contextSheet.addRow({ "Knowledge Base Context Used": result.rag_context });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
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

export function ExportPanel({ result, onResultChange, openJiraModal, onJiraModalClose }: ExportPanelProps) {
  const [showJiraModal, setShowJiraModal] = useState(false);

  // Allow external callers (e.g. ResultsDashboard Stories tab) to open the modal
  const isJiraModalVisible = showJiraModal || (openJiraModal ?? false);
  const closeJiraModal = () => {
    setShowJiraModal(false);
    onJiraModalClose?.();
  };
  const [pushResponse, setPushResponse] = useState<{
    results: JiraPushResultEntry[];
    summary: { total: number; created: number; failed: number };
    jiraBaseUrl: string;
  } | null>(null);
  const [pushError, setPushError] = useState<string | null>(null);

  const handlePushToJira = async ({ rows, createRelatedLinks }: PushToJiraSelection) => {
    try {
      console.log("[ExportPanel] Starting push to Jira");
      setPushError(null);
      console.log("[ExportPanel] Selected rows:", rows.length);
      
      const response = await pushStoriesToJira(
        rows,
        createRelatedLinks,
      );
      console.log("[ExportPanel] Push response:", response);
      
      // Get Jira config for base URL
      const jiraConfig = await getJiraConfig();
      const jiraBaseUrl = jiraConfig?.baseUrl || "https://your-jira-instance.atlassian.net";
      console.log("[ExportPanel] Jira base URL:", jiraBaseUrl);
      
      // Store response and show success banner
      setPushResponse({
        ...response,
        jiraBaseUrl,
      });
      if (onResultChange) {
        const successEvents = response.results
          .filter((entry) => entry.success && entry.key)
          .map((entry) => ({
            action: entry.mode ?? "create",
            sourceIssueKey: entry.sourceIssueKey,
            targetIssueKey: entry.key,
            linked: entry.linked === true,
            commentedOnSource: entry.commentedOnSource === true,
            descriptionTraceAdded: entry.descriptionTraceAdded === true,
          }));

        const improvementMessages = successEvents.map((event) => {
          const action = event.action.toUpperCase();
          const sourceText = event.sourceIssueKey ? ` from source ${event.sourceIssueKey}` : "";
          const linkedText = event.linked ? " and linked it back to the source" : "";
          return `Jira ${action}: generated ${event.targetIssueKey}${sourceText} by agent${linkedText}.`;
        });

        const issueMessages = response.results
          .filter((entry) => !entry.success && entry.error)
          .map((entry) => `Jira ${(entry.mode ?? "create").toUpperCase()} failed${entry.sourceIssueKey ? ` for ${entry.sourceIssueKey}` : ""}: ${entry.error}`);

        // Build storyId → new Jira key map (results are returned in the same order as rows)
        const jiraKeyByStoryId = new Map<string, string>();
        rows.forEach((row, i) => {
          const entry = response.results[i];
          if (entry?.success && entry.key) jiraKeyByStoryId.set(row.storyId, entry.key);
        });

        // Update jira_source_issues in-place: replace with pushed key where available
        const updatedSourceIssues = [...(result.jira_source_issues ?? [])];
        result.user_stories.forEach((s, i) => {
          const newKey = jiraKeyByStoryId.get(s.story_id);
          if (newKey) updatedSourceIssues[i] = newKey;
        });

        onResultChange({
          ...result,
          jira_source_issues: updatedSourceIssues,
          traceability: {
            improvements: [...(result.traceability?.improvements ?? []), ...improvementMessages],
            issues: [...(result.traceability?.issues ?? []), ...issueMessages],
            issues_detailed: result.traceability?.issues_detailed ?? [],
            issue_tracker: result.traceability?.issue_tracker ?? [],
            jira_push_events: [...(result.traceability?.jira_push_events ?? []), ...successEvents],
            golden_checklist_reasoning: result.traceability?.golden_checklist_reasoning ?? [],
            golden_checklist_adjustment: result.traceability?.golden_checklist_adjustment ?? 0,
            golden_checklist_dimensions: result.traceability?.golden_checklist_dimensions,
            gate_traceability: result.traceability?.gate_traceability,
            domain_routing: result.traceability?.domain_routing,
            classification: result.traceability?.classification,
          },
        });
      }

      return response;
    } catch (err) {
      console.error("[ExportPanel] Push error:", err);
      setPushError(err instanceof Error ? err.message : "Failed to push stories to Jira");
      throw err; // Re-throw so the modal can handle it
    }
  };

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

      {/* Jira Integration Card — only shown when analysis was sourced from Jira */}
      {(result.jira_source_issues?.length ?? 0) > 0 && (
        <button
          onClick={() => setShowJiraModal(true)}
          className="w-full rounded-xl border border-border bg-card overflow-hidden hover:bg-muted/40 transition-colors text-left"
        >
          {/* Header */}
          <div className="flex items-center gap-4 p-4">
            <div className="w-10 h-10 rounded-lg bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400">
              <Cloud className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">Push to Jira</p>
              <p className="text-xs text-muted-foreground">Create issues directly in your Jira project</p>
            </div>
            <Send className="w-4 h-4 text-muted-foreground" />
          </div>
        </button>
      )}

      {/* Success Message with Issue Keys */}
      {pushResponse && (
        <div className="flex items-start gap-3 p-4 rounded-lg bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800">
          <div className="w-5 h-5 text-green-600 dark:text-green-400 flex-shrink-0 mt-0.5">✓</div>
          <div className="flex-1">
            <p className="text-sm font-medium text-green-900 dark:text-green-200">Successfully Pushed to Jira</p>
            <p className="text-sm text-green-700 dark:text-green-300 mt-1">
              {pushResponse.summary.created} {pushResponse.summary.created === 1 ? "issue" : "issues"} created:
              {" "}
              <span className="font-mono font-semibold">
                {pushResponse.results.filter(r => r.success).map(r => r.key).join(", ")}
              </span>
            </p>
          </div>
        </div>
      )}

      {/* Error Message */}
      {pushError && (
        <div className="flex items-start gap-3 p-4 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800">
          <div className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5">✕</div>
          <div className="flex-1">
            <p className="text-sm font-medium text-red-900 dark:text-red-200">Error</p>
            <p className="text-sm text-red-700 dark:text-red-300 mt-1">{pushError}</p>
          </div>
        </div>
      )}

      {/* Push to Jira Modal */}
      {isJiraModalVisible && (
        <PushToJiraModal
          stories={result.user_stories}
          sourceIssueKeys={result.jira_source_issues}
          onClose={closeJiraModal}
          onPush={handlePushToJira}
        />
      )}
    </div>
  );
}
