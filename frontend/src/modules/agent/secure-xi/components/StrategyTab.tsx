"use client";

import { useState, useCallback } from "react";
import {
  ChevronDown, ChevronRight, FileText, FileSpreadsheet, FileDown,
  Download, ShieldCheck, BarChart3,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SmartValue } from "./SmartValueRenderer";

// ─── Types ────────────────────────────────────────────────────────────────────

interface StrategyTabProps {
  outputs: Record<string, unknown>;
}

type DocView = "strategy" | "plan";
type ExportFormat = "json" | "pdf" | "xlsx" | "docx";

// Fields shown inline as label-value summary (not collapsible)
const SUMMARY_FIELDS = new Set([
  "run_id",
  "risk_summary",
  "risk_assessment",
]);

// Fields to hide entirely
const HIDDEN_FIELDS = new Set([
  "metadata",
  "document_control",
  "table_of_contents",
]);

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatLabel(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function riskColor(risk: string): string {
  const r = risk?.toLowerCase?.() ?? "";
  if (r === "critical") return "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400";
  if (r === "high") return "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400";
  if (r === "medium") return "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-400";
  if (r === "low") return "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400";
  return "bg-muted text-muted-foreground";
}

// ─── Collapsible Section ──────────────────────────────────────────────────────

function CollapsibleSection({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-border last:border-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2 py-3 px-1 text-sm font-medium text-left hover:text-red-600 transition-colors"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        {title}
      </button>
      {open && <div className="pb-4 px-1 text-sm">{children}</div>}
    </div>
  );
}

// ─── Summary Analysis (inline label-value for run_id, risk_summary, risk_assessment) ──

function SummaryAnalysis({ doc }: { doc: Record<string, unknown> }) {
  const runId = doc.run_id as string | undefined;
  const riskSummary = doc.risk_summary as Record<string, unknown> | undefined;
  const riskAssessment = doc.risk_assessment as Record<string, unknown> | undefined;
  const dimensions = riskAssessment?.dimensions as Record<string, number> | undefined;

  if (!runId && !riskSummary && !riskAssessment) return null;

  const overallRisk = (riskSummary?.overall_risk ?? riskAssessment?.overall_risk ?? "—") as string;
  const overallScore = (riskSummary?.overall_score ?? riskAssessment?.overall_score ?? "—") as string | number;
  const scoringMethod = riskAssessment?.scoring_method as string | undefined;

  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-4">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <BarChart3 className="w-4 h-4 text-red-500" />
        Summary Analysis
      </div>

      {/* Top-level metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {runId && (
          <div className="rounded-lg bg-muted/40 p-3">
            <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">Run ID</p>
            <p className="text-xs font-mono mt-0.5">{runId}</p>
          </div>
        )}
        <div className="rounded-lg bg-muted/40 p-3">
          <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">Overall Risk</p>
          <Badge className={`mt-1 text-xs ${riskColor(overallRisk)}`}>
            {String(overallRisk).toUpperCase()}
          </Badge>
        </div>
        <div className="rounded-lg bg-muted/40 p-3">
          <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">Risk Score</p>
          <p className="text-lg font-bold mt-0.5">{overallScore}<span className="text-xs font-normal text-muted-foreground">/100</span></p>
        </div>
        {scoringMethod && (
          <div className="rounded-lg bg-muted/40 p-3 col-span-2 md:col-span-1">
            <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">Scoring Method</p>
            <p className="text-xs mt-0.5 text-muted-foreground">{scoringMethod}</p>
          </div>
        )}
      </div>

      {/* Risk dimensions */}
      {dimensions && Object.keys(dimensions).length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Risk Dimensions</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
            {Object.entries(dimensions).map(([key, val]) => (
              <div key={key} className="flex items-center gap-2 text-xs">
                <span className="text-muted-foreground min-w-[130px] capitalize">{formatLabel(key)}</span>
                <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full bg-red-500 transition-all"
                    style={{ width: `${Math.min(100, Number(val))}%` }}
                  />
                </div>
                <span className="font-medium w-8 text-right">{val}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Export / Download ────────────────────────────────────────────────────────

const FORMAT_META: Record<ExportFormat, { label: string; icon: React.ElementType; mime: string; ext: string }> = {
  json: { label: "JSON", icon: FileText, mime: "application/json", ext: "json" },
  pdf: { label: "PDF", icon: FileDown, mime: "application/pdf", ext: "pdf" },
  xlsx: { label: "Excel", icon: FileSpreadsheet, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" },
  docx: { label: "Word", icon: FileText, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" },
};

function useExport(strategyDoc: Record<string, unknown> | undefined, planDoc: Record<string, unknown> | undefined, exportedReports: Record<string, unknown> | undefined) {
  return useCallback((format: ExportFormat) => {
    // Check if backend already generated this format (in exported_reports)
    const docs = exportedReports?.documents as Record<string, Record<string, Record<string, string>>> | undefined;
    if (docs && format !== "json") {
      // Try to find pre-generated files
      const strategyPath = docs?.test_strategy?.formats?.[format === "xlsx" ? "xlsx" : format === "docx" ? "docx" : format];
      const planPath = docs?.test_plan?.formats?.[format === "xlsx" ? "xlsx" : format === "docx" ? "docx" : format];

      if (strategyPath || planPath) {
        // Backend generated files exist — download via API
        const paths = [strategyPath, planPath].filter(Boolean) as string[];
        for (const filePath of paths) {
          const filename = filePath.split("/").pop() ?? `security_report.${FORMAT_META[format].ext}`;
          // Use fetch to download from backend
          const reportUrl = `/api/agents/secure-xi/reports/download?path=${encodeURIComponent(filePath)}`;
          const a = document.createElement("a");
          a.href = reportUrl;
          a.download = filename;
          a.target = "_blank";
          a.click();
        }
        return;
      }
    }

    // Fallback: client-side JSON export (always available)
    const combined = {
      ...(strategyDoc ? { security_test_strategy: strategyDoc } : {}),
      ...(planDoc ? { security_test_plan: planDoc } : {}),
    };
    const content = JSON.stringify(combined, null, 2);
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `security_strategy_report.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [strategyDoc, planDoc, exportedReports]);
}

// ─── Document Content View ────────────────────────────────────────────────────

function DocumentContent({ doc }: { doc: Record<string, unknown> }) {
  const sections = Object.entries(doc).filter(
    ([k]) => !HIDDEN_FIELDS.has(k) && !SUMMARY_FIELDS.has(k),
  );

  // Executive summary first (always open)
  const executiveSummary = doc.executive_summary as string | undefined;
  const otherSections = sections.filter(([k]) => k !== "executive_summary");

  return (
    <div className="space-y-0">
      {executiveSummary && (
        <CollapsibleSection title="Executive Summary" defaultOpen>
          <SmartValue value={executiveSummary} />
        </CollapsibleSection>
      )}
      {otherSections.map(([key, value]) => (
        <CollapsibleSection key={key} title={formatLabel(key)}>
          <SmartValue value={value} />
        </CollapsibleSection>
      ))}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function StrategyTab({ outputs }: StrategyTabProps) {
  const strategyDoc = outputs.security_test_strategy_document as Record<string, unknown> | undefined;
  const planDoc = outputs.security_test_plan_document as Record<string, unknown> | undefined;
  const exportedReports = outputs.exported_reports as Record<string, unknown> | undefined;

  const [activeView, setActiveView] = useState<DocView>(strategyDoc ? "strategy" : "plan");
  const handleExport = useExport(strategyDoc, planDoc, exportedReports);

  if (!strategyDoc && !planDoc) {
    return (
      <p className="text-sm text-muted-foreground text-center py-8">
        No strategy documents were generated in this run.
      </p>
    );
  }

  const activeDoc = activeView === "strategy" ? strategyDoc : planDoc;

  return (
    <div className="space-y-4">
      {/* Header: Document selector + Export buttons */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        {/* Document toggle buttons */}
        <div className="flex rounded-lg border border-border overflow-hidden">
          {strategyDoc && (
            <button
              type="button"
              onClick={() => setActiveView("strategy")}
              className={`flex items-center gap-2 px-4 py-2 text-sm font-medium transition-colors ${
                activeView === "strategy"
                  ? "bg-red-600 text-white"
                  : "bg-card text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              Security Test Strategy
            </button>
          )}
          {planDoc && (
            <button
              type="button"
              onClick={() => setActiveView("plan")}
              className={`flex items-center gap-2 px-4 py-2 text-sm font-medium transition-colors border-l border-border ${
                activeView === "plan"
                  ? "bg-red-600 text-white"
                  : "bg-card text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              <FileText className="w-4 h-4" />
              Security Test Plan
            </button>
          )}
        </div>

        {/* Export buttons */}
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground mr-1">Export:</span>
          {(["json", "pdf", "xlsx", "docx"] as ExportFormat[]).map((fmt) => {
            const meta = FORMAT_META[fmt];
            const Icon = meta.icon;
            return (
              <Button
                key={fmt}
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs gap-1.5"
                onClick={() => handleExport(fmt)}
              >
                <Icon className="w-3.5 h-3.5" />
                {meta.label}
              </Button>
            );
          })}
        </div>
      </div>

      {/* Summary Analysis (run_id, risk_summary, risk_assessment) */}
      {activeDoc && <SummaryAnalysis doc={activeDoc} />}

      {/* Document content with collapsible sections */}
      {activeDoc && (
        <div className="rounded-xl border border-border bg-card">
          <div className="p-4">
            <DocumentContent doc={activeDoc} />
          </div>
        </div>
      )}
    </div>
  );
}
