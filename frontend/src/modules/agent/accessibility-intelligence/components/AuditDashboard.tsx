"use client";

import { useState } from "react";
import {
  Download,
  FileJson,
  FileText,
  Globe,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Accessibility,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AuditReport, PageAuditResult, Violation, ViolationSeverity, POURCategory } from "../types";
import { SEVERITY_COLORS, POUR_COLORS, WCAG_LEVEL_LABELS } from "../types";
import { getReportDownloadUrl } from "../services/accessibility.service";

interface AuditDashboardProps {
  report: AuditReport;
  onReset: () => void;
}

function StatCard({
  label,
  value,
  icon: Icon,
  color,
}: {
  label: string;
  value: string | number;
  icon: React.ElementType;
  color: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-3">
        <div className={`p-2 rounded-lg ${color}`}>
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <p className="text-2xl font-bold">{value}</p>
          <p className="text-xs text-muted-foreground">{label}</p>
        </div>
      </div>
    </div>
  );
}

function SeverityBar({ counts }: { counts: { critical: number; serious: number; moderate: number; minor: number } }) {
  const total = counts.critical + counts.serious + counts.moderate + counts.minor;
  if (total === 0) return null;

  return (
    <div className="space-y-2">
      <div className="flex h-4 rounded-full overflow-hidden">
        {counts.critical > 0 && (
          <div
            className="bg-red-500"
            style={{ width: `${(counts.critical / total) * 100}%` }}
            title={`Critical: ${counts.critical}`}
          />
        )}
        {counts.serious > 0 && (
          <div
            className="bg-orange-500"
            style={{ width: `${(counts.serious / total) * 100}%` }}
            title={`Serious: ${counts.serious}`}
          />
        )}
        {counts.moderate > 0 && (
          <div
            className="bg-yellow-500"
            style={{ width: `${(counts.moderate / total) * 100}%` }}
            title={`Moderate: ${counts.moderate}`}
          />
        )}
        {counts.minor > 0 && (
          <div
            className="bg-green-500"
            style={{ width: `${(counts.minor / total) * 100}%` }}
            title={`Minor: ${counts.minor}`}
          />
        )}
      </div>
      <div className="flex justify-between text-xs">
        <span className="text-red-600">Critical: {counts.critical}</span>
        <span className="text-orange-600">Serious: {counts.serious}</span>
        <span className="text-yellow-600">Moderate: {counts.moderate}</span>
        <span className="text-green-600">Minor: {counts.minor}</span>
      </div>
    </div>
  );
}

function POURChart({ counts }: { counts: { perceivable: number; operable: number; understandable: number; robust: number } }) {
  const max = Math.max(counts.perceivable, counts.operable, counts.understandable, counts.robust, 1);
  
  return (
    <div className="space-y-3">
      {(["perceivable", "operable", "understandable", "robust"] as const).map((cat) => (
        <div key={cat} className="space-y-1">
          <div className="flex justify-between text-sm">
            <span className="capitalize">{cat}</span>
            <span className="font-medium">{counts[cat]}</span>
          </div>
          <div className="h-2 bg-muted rounded-full overflow-hidden">
            <div
              className={`h-full ${cat === "perceivable" ? "bg-blue-500" : cat === "operable" ? "bg-purple-500" : cat === "understandable" ? "bg-teal-500" : "bg-pink-500"}`}
              style={{ width: `${(counts[cat] / max) * 100}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function ViolationCard({ violation }: { violation: Violation }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="border border-border rounded-lg overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-3 p-4 text-left hover:bg-muted/50 transition-colors"
      >
        {expanded ? (
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        ) : (
          <ChevronRight className="w-4 h-4 text-muted-foreground" />
        )}
        <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${SEVERITY_COLORS[violation.impact]}`}>
          {violation.impact}
        </span>
        <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${POUR_COLORS[violation.pourCategory]}`}>
          {violation.pourCategory}
        </span>
        <span className="flex-1 font-medium text-sm">{violation.help}</span>
        <span className="text-xs text-muted-foreground">{violation.nodeCount} element{violation.nodeCount > 1 ? "s" : ""}</span>
      </button>

      {expanded && (
        <div className="px-4 pb-4 space-y-4 border-t">
          <div className="pt-4">
            <p className="text-sm text-muted-foreground">{violation.description}</p>
          </div>

          {violation.wcagTags.length > 0 && (
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-1">WCAG Criteria</p>
              <div className="flex flex-wrap gap-1">
                {violation.wcagTags.map((tag) => (
                  <span key={tag} className="px-2 py-0.5 bg-muted text-xs rounded">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {violation.nodes.length > 0 && (
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-2">Affected Elements</p>
              <div className="space-y-2">
                {violation.nodes.slice(0, 3).map((node, i) => (
                  <div key={i} className="p-2 bg-muted rounded text-xs font-mono overflow-x-auto">
                    <code>{node.html}</code>
                    {node.target && (
                      <p className="text-muted-foreground mt-1">Selector: {node.target}</p>
                    )}
                  </div>
                ))}
                {violation.nodes.length > 3 && (
                  <p className="text-xs text-muted-foreground">
                    And {violation.nodes.length - 3} more elements...
                  </p>
                )}
              </div>
            </div>
          )}

          {violation.remediation && (
            <div className="p-3 bg-green-50 dark:bg-green-900/20 rounded-lg">
              <p className="text-xs font-medium text-green-700 dark:text-green-400 mb-1">
                Recommended Fix
              </p>
              <p className="text-sm text-green-600 dark:text-green-300">{violation.remediation}</p>
            </div>
          )}

          <a
            href={violation.helpUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sm text-orange-500 hover:text-orange-600"
          >
            Learn more <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}
    </div>
  );
}

function PageResultCard({ page }: { page: PageAuditResult }) {
  const [expanded, setExpanded] = useState(false);
  const hasError = !!page.error;
  const hasViolations = page.violations.length > 0;

  return (
    <div className="border border-border rounded-lg overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-3 p-4 text-left hover:bg-muted/50 transition-colors"
      >
        {expanded ? (
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        ) : (
          <ChevronRight className="w-4 h-4 text-muted-foreground" />
        )}
        {hasError ? (
          <AlertTriangle className="w-5 h-5 text-red-500" />
        ) : hasViolations ? (
          <AlertTriangle className="w-5 h-5 text-orange-500" />
        ) : (
          <CheckCircle2 className="w-5 h-5 text-green-500" />
        )}
        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm truncate">{page.title || page.path}</p>
          <p className="text-xs text-muted-foreground truncate">{page.path}</p>
        </div>
        {!hasError && (
          <div className="flex items-center gap-4 text-xs">
            <span className={hasViolations ? "text-orange-500" : "text-green-500"}>
              {page.violations.length} issues
            </span>
            <span className="text-green-500">{page.passCount} passed</span>
          </div>
        )}
      </button>

      {expanded && (
        <div className="px-4 pb-4 border-t">
          {hasError ? (
            <div className="pt-4 p-3 bg-red-50 dark:bg-red-900/20 rounded-lg">
              <p className="text-sm text-red-600 dark:text-red-400">{page.error}</p>
            </div>
          ) : (
            <div className="pt-4 space-y-3">
              {page.violations.length === 0 ? (
                <p className="text-sm text-green-600 dark:text-green-400">
                  No accessibility issues found on this page!
                </p>
              ) : (
                page.violations.map((v, i) => (
                  <ViolationCard key={`${v.id}-${i}`} violation={v} />
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AuditDashboard({ report, onReset }: AuditDashboardProps) {
  const { summary, pages, websiteUrl, wcagLevel, projectName } = report;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-4 border-b">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Accessibility className="w-6 h-6 text-orange-500" />
            Accessibility Audit Report
          </h2>
          <p className="text-muted-foreground">
            {projectName} • {websiteUrl}
          </p>
          <p className="text-sm text-muted-foreground">
            {WCAG_LEVEL_LABELS[wcagLevel]} • Completed {new Date(report.completedAt).toLocaleString()}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.open(getReportDownloadUrl(report.projectId, "html"), "_blank")}
          >
            <FileText className="w-4 h-4 mr-2" />
            HTML
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.open(getReportDownloadUrl(report.projectId, "json"), "_blank")}
          >
            <FileJson className="w-4 h-4 mr-2" />
            JSON
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.open(getReportDownloadUrl(report.projectId, "markdown"), "_blank")}
          >
            <Download className="w-4 h-4 mr-2" />
            Markdown
          </Button>
          <Button variant="outline" size="sm" onClick={onReset}>
            New Audit
          </Button>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard
          label="Pages Audited"
          value={summary.totalPages}
          icon={Globe}
          color="bg-blue-100 dark:bg-blue-900/30 text-blue-600"
        />
        <StatCard
          label="Total Issues"
          value={summary.totalViolations}
          icon={AlertTriangle}
          color="bg-orange-100 dark:bg-orange-900/30 text-orange-600"
        />
        <StatCard
          label="Unique Issues"
          value={summary.uniqueViolations}
          icon={Eye}
          color="bg-purple-100 dark:bg-purple-900/30 text-purple-600"
        />
        <StatCard
          label="Pass Rate"
          value={`${summary.passRate.toFixed(0)}%`}
          icon={CheckCircle2}
          color={summary.passRate > 80 ? "bg-green-100 dark:bg-green-900/30 text-green-600" : "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-600"}
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-xl border border-border bg-card p-5">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-4">
            Issues by Severity
          </h3>
          <SeverityBar counts={summary.severityCounts} />
        </div>
        <div className="rounded-xl border border-border bg-card p-5">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-4">
            Issues by POUR Category
          </h3>
          <POURChart counts={summary.pourCounts} />
        </div>
      </div>

      {/* Top Issues */}
      {summary.topIssues.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-5">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-4">
            Most Common Issues
          </h3>
          <div className="space-y-2">
            {summary.topIssues.slice(0, 5).map((issue, i) => (
              <div key={issue.id} className="flex items-center gap-3 py-2 border-b border-border last:border-0">
                <span className="text-lg font-bold text-muted-foreground w-6">{i + 1}</span>
                <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${SEVERITY_COLORS[issue.severity]}`}>
                  {issue.severity}
                </span>
                <span className="flex-1 text-sm">{issue.description}</span>
                <span className="text-sm font-medium">{issue.count} occurrences</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Page Results */}
      <div>
        <h3 className="text-lg font-semibold mb-4">Page-by-Page Results</h3>
        <div className="space-y-3">
          {pages.map((page, i) => (
            <PageResultCard key={`${page.url}-${i}`} page={page} />
          ))}
        </div>
      </div>
    </div>
  );
}
