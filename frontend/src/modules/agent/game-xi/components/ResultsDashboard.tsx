"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Shield,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  ListChecks,
  Timer,
  Brain,
  Cpu,
  Info,
} from "lucide-react";
import type {
  GameXiReport,
  Violation,
  InsufficientData,
  Severity,
  Category,
  Priority,
  AccessibilityStatus,
} from "../types";
import {
  SEVERITY_COLORS,
  CATEGORY_COLORS,
  PRIORITY_COLORS,
} from "../types";

/* ── Helpers ──────────────────────────────────────────────────────── */

const STATUS_CONFIG: Record<AccessibilityStatus, {
  label: string;
  icon: typeof ShieldCheck;
  border: string;
  bg: string;
  text: string;
}> = {
  good: {
    label: "Good",
    icon: ShieldCheck,
    border: "border-green-500/40",
    bg: "bg-green-50 dark:bg-green-950/20",
    text: "text-green-700 dark:text-green-300",
  },
  moderate_risk: {
    label: "Moderate Risk",
    icon: ShieldAlert,
    border: "border-yellow-500/40",
    bg: "bg-yellow-50 dark:bg-yellow-950/20",
    text: "text-yellow-700 dark:text-yellow-300",
  },
  needs_attention: {
    label: "Needs Attention",
    icon: AlertTriangle,
    border: "border-red-500/40",
    bg: "bg-red-50 dark:bg-red-950/20",
    text: "text-red-700 dark:text-red-300",
  },
};

/** Score→color class, consistent everywhere */
function scoreColor(score: number): string {
  if (score >= 75) return "text-green-600 dark:text-green-400";
  if (score >= 50) return "text-yellow-600 dark:text-yellow-400";
  return "text-red-600 dark:text-red-400";
}

/** Safe severity tag — never renders blank */
function severityTag(sev: string | undefined | null) {
  const safe = sev && (sev in SEVERITY_COLORS) ? sev as Severity : null;
  return (
    <span className={`text-[10px] px-1.5 py-0.5 rounded ${safe ? SEVERITY_COLORS[safe] : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400"}`}>
      {safe ?? "unknown"}
    </span>
  );
}

/** Safe category tag — never renders blank */
function categoryTag(cat: string | undefined | null) {
  const safe = cat && (cat in CATEGORY_COLORS) ? cat as Category : null;
  return (
    <span className={`text-[10px] px-1.5 py-0.5 rounded ${safe ? CATEGORY_COLORS[safe] : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400"}`}>
      {safe ?? "uncategorized"}
    </span>
  );
}

/** Safe priority tag — never renders blank */
function priorityTag(pri: string | undefined | null) {
  const safe = pri && (pri in PRIORITY_COLORS) ? pri as Priority : null;
  return (
    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${safe ? PRIORITY_COLORS[safe] : "bg-gray-400 text-white"}`}>
      {safe ?? "—"}
    </span>
  );
}

/* ── Main component ───────────────────────────────────────────────── */

interface ResultsDashboardProps {
  result: GameXiReport;
}

export function ResultsDashboard({ result }: ResultsDashboardProps) {
  const [expandedViolations, setExpandedViolations] = useState<Set<string>>(new Set());
  const [activeTab, setActiveTab] = useState<"violations" | "test-cases" | "coverage" | "insufficient">("violations");

  const insufficientCount = result.insufficient_data?.length ?? 0;

  const toggleViolation = (ruleId: string) => {
    setExpandedViolations((prev) => {
      const next = new Set(prev);
      if (next.has(ruleId)) next.delete(ruleId);
      else next.add(ruleId);
      return next;
    });
  };

  const status = result.accessibility_status ?? "needs_attention";
  const cfg = STATUS_CONFIG[status];
  const StatusIcon = cfg.icon;

  // Top 3 key issues sorted by priority then risk score
  const keyIssues = [...result.violations]
    .sort((a, b) => {
      const pri = (a.priority ?? "P3").localeCompare(b.priority ?? "P3");
      return pri !== 0 ? pri : (b.risk_score ?? 0) - (a.risk_score ?? 0);
    })
    .slice(0, 3);

  return (
    <div className="space-y-5">
      {/* ── Hero: Score (Option A) + Status ───────────────────────── */}
      <div className={`rounded-xl border-2 ${cfg.border} ${cfg.bg} p-6`}>
        <div className="flex items-center gap-6">
          {/* Score — large bold percentage, color-coded */}
          <div className="shrink-0 text-center">
            <p className={`text-5xl font-extrabold leading-none ${scoreColor(result.overall_score)}`}>
              {result.overall_score}%
            </p>
            <p className="text-[11px] font-medium text-muted-foreground mt-1.5 uppercase tracking-wide">
              Accessibility Score
            </p>
          </div>

          {/* Divider */}
          <div className="w-px h-14 bg-border/60 shrink-0 hidden sm:block" />

          {/* Status + summary */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <StatusIcon className={`w-5 h-5 ${cfg.text}`} />
              <h2 className={`text-lg font-bold ${cfg.text}`}>{cfg.label}</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              {result.summary.rules_violated} issue{result.summary.rules_violated !== 1 ? "s" : ""} across{" "}
              {result.summary.total_rules} rules — {result.summary.rules_passed} passed
              {insufficientCount > 0 && `, ${insufficientCount} unevaluated`}
            </p>
          </div>

          {/* Compact meta */}
          <div className="text-right shrink-0 hidden sm:block">
            <p className="text-xs text-muted-foreground">{result.total_time_seconds}s</p>
            {result.ai_only_mode && (
              <span className="text-[10px] font-medium bg-primary/10 text-primary px-2 py-0.5 rounded-full">
                AI-Only
              </span>
            )}
          </div>
        </div>
      </div>

      {/* ── Key Issues (top 3) ────────────────────────────────────── */}
      {keyIssues.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-muted-foreground" />
            Key Issues
          </h3>
          <div className="space-y-2">
            {keyIssues.map((v) => (
              <div key={v.rule_id} className="flex items-center gap-2.5 text-sm">
                {priorityTag(v.priority)}
                {severityTag(v.severity)}
                {categoryTag(v.category)}
                <span className="font-medium truncate">{v.title || v.rule_id}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Summary Stats ─────────────────────────────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <StatCard
          label="Total Rules"
          value={result.summary.total_rules}
          icon={<Shield className="w-4 h-4" />}
        />
        <StatCard
          label="Issues Found"
          value={result.summary.rules_violated}
          icon={<AlertTriangle className="w-4 h-4" />}
          accent="text-red-600"
        />
        <StatCard
          label="Insufficient Data"
          value={result.summary.rules_insufficient_data ?? (result.insufficient_data?.length ?? 0)}
          icon={<Info className="w-4 h-4" />}
          accent="text-yellow-600"
        />
        <StatCard
          label="Test Cases"
          value={result.test_case_count}
          icon={<ListChecks className="w-4 h-4" />}
        />
        <StatCard
          label="Analysis Time"
          value={`${result.total_time_seconds}s`}
          icon={<Timer className="w-4 h-4" />}
        />
      </div>

      {/* ── AI Metadata (compact) ─────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground px-1">
        <span className="flex items-center gap-1"><Cpu className="w-3 h-3" />{result.llm_provider_used ?? "unknown"}</span>
        <span className="flex items-center gap-1"><Brain className="w-3 h-3" />{result.llm_model_used ?? "unknown"}</span>
        {result.eval_llm_model && (
          <span className="flex items-center gap-1 text-violet-600 dark:text-violet-400">🔬 Eval: {result.eval_llm_model}</span>
        )}
        {result.input_confidence != null && (
          <span>
            Confidence:{" "}
            <span className={`font-medium ${
              result.input_confidence >= 0.7 ? "text-green-600"
              : result.input_confidence >= 0.4 ? "text-yellow-600"
              : "text-red-600"
            }`}>
              {(result.input_confidence * 100).toFixed(0)}%
            </span>
          </span>
        )}
      </div>

      {/* Severity breakdown bar */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-2">
        <h3 className="text-sm font-semibold">Violations by Severity</h3>
        <div className="flex h-4 rounded-full overflow-hidden bg-muted">
          {(["critical", "serious", "moderate", "minor"] as Severity[]).map((sev) => {
            const count = result.violations_by_severity[sev] ?? 0;
            const total = result.violations.length || 1;
            const pct = (count / total) * 100;
            if (pct === 0) return null;
            const colors: Record<Severity, string> = {
              critical: "bg-red-500",
              serious: "bg-orange-500",
              moderate: "bg-yellow-500",
              minor: "bg-blue-400",
            };
            return (
              <div
                key={sev}
                className={`${colors[sev]} transition-all`}
                style={{ width: `${pct}%` }}
                title={`${sev}: ${count}`}
              />
            );
          })}
        </div>
        <div className="flex gap-4 text-xs text-muted-foreground">
          {(["critical", "serious", "moderate", "minor"] as Severity[]).map((sev) => (
            <span key={sev}>
              {sev}: {result.violations_by_severity[sev] ?? 0}
            </span>
          ))}
        </div>
      </div>

      {/* Standards Coverage */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h3 className="text-sm font-semibold">Standards Coverage</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {Object.entries(result.standards_coverage).map(([std, data]) => (
            <div key={std} className="space-y-1">
              <div className="flex justify-between text-sm">
                <span className="font-medium">{std}</span>
                <span>{data.pass_rate}%</span>
              </div>
              <div className="h-2 bg-muted rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    data.pass_rate >= 80
                      ? "bg-green-500"
                      : data.pass_rate >= 50
                        ? "bg-yellow-500"
                        : "bg-red-500"
                  }`}
                  style={{ width: `${data.pass_rate}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {data.passed}/{data.total} rules passed
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Tabs */}
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="flex border-b border-border">
          {[
            { id: "violations" as const, label: `Violations (${result.violations.length})` },
            { id: "test-cases" as const, label: `Test Cases (${result.test_case_count})` },
            ...(insufficientCount > 0
              ? [{ id: "insufficient" as const, label: `Insufficient Data (${insufficientCount})` }]
              : []),
            { id: "coverage" as const, label: "Automation" },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors -mb-px ${
                activeTab === tab.id
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="p-4 max-h-[600px] overflow-y-auto">
          {activeTab === "violations" && (
            <ViolationsList
              violations={result.violations}
              expanded={expandedViolations}
              onToggle={toggleViolation}
            />
          )}

          {activeTab === "test-cases" && (
            <TestCasesList testCases={result.test_cases} />
          )}

          {activeTab === "insufficient" && (
            <InsufficientDataList items={result.insufficient_data ?? []} />
          )}

          {activeTab === "coverage" && (
            <AutomationSummary classification={result.automation_classification} />
          )}
        </div>
      </div>
    </div>
  );
}

/* Sub-components */

function StatCard({
  label,
  value,
  icon,
  accent,
}: {
  label: string;
  value: string | number;
  icon: React.ReactNode;
  accent?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-2 text-muted-foreground mb-1">
        {icon}
        <span className="text-xs">{label}</span>
      </div>
      <p className={`text-2xl font-bold ${accent ?? ""}`}>{value}</p>
    </div>
  );
}

function ViolationsList({
  violations,
  expanded,
  onToggle,
}: {
  violations: Violation[];
  expanded: Set<string>;
  onToggle: (id: string) => void;
}) {
  if (violations.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-green-500" />
        <p className="font-medium">No violations found</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {violations.map((v) => {
        const isOpen = expanded.has(v.rule_id);
        return (
          <div
            key={v.rule_id}
            className="rounded-lg border border-border overflow-hidden"
          >
            <button
              onClick={() => onToggle(v.rule_id)}
              className="w-full flex items-center gap-2.5 px-4 py-3 text-left hover:bg-muted/50 transition-colors"
            >
              {isOpen ? (
                <ChevronDown className="w-4 h-4 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 shrink-0" />
              )}
              {priorityTag(v.priority)}
              {severityTag(v.severity)}
              {categoryTag(v.category)}
              <span className="text-sm font-medium truncate">{v.title || v.rule_id}</span>
              {v.confidence != null && (
                <span
                  className={`ml-1 text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                    v.confidence >= 0.85
                      ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300"
                      : v.confidence >= 0.6
                        ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300"
                        : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300"
                  }`}
                >
                  {(v.confidence * 100).toFixed(0)}%
                </span>
              )}
              <span className="ml-auto text-xs text-muted-foreground shrink-0">
                {v.rule_id}
              </span>
            </button>

            {isOpen && (
              <div className="px-4 pb-4 pt-0 border-t border-border bg-muted/30 space-y-2">
                <div>
                  <span className="text-xs font-medium text-muted-foreground">Evidence:</span>
                  <p className="text-sm">{v.evidence}</p>
                </div>
                {v.reasoning && (
                  <div>
                    <span className="text-xs font-medium text-muted-foreground">AI Reasoning:</span>
                    <p className="text-sm">{v.reasoning}</p>
                  </div>
                )}
                <div>
                  <span className="text-xs font-medium text-muted-foreground">Recommendation:</span>
                  <p className="text-sm">{v.recommendation}</p>
                </div>
                {v.risk_reasoning && (
                  <div>
                    <span className="text-xs font-medium text-muted-foreground">Risk Reasoning:</span>
                    <p className="text-sm italic text-muted-foreground">{v.risk_reasoning}</p>
                  </div>
                )}
                {v.related_rules && v.related_rules.length > 0 && (
                  <div>
                    <span className="text-xs font-medium text-muted-foreground">Related Rules:</span>
                    <span className="ml-1 text-xs text-muted-foreground">
                      {v.related_rules.join(", ")}
                    </span>
                  </div>
                )}
                <div className="flex gap-4 text-xs text-muted-foreground">
                  <span>Risk score: {v.risk_score}</span>
                  <span>Automation: {v.automation_status}</span>
                  {v.confidence != null && (
                    <span>Confidence: {(v.confidence * 100).toFixed(0)}%</span>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function TestCasesList({
  testCases,
}: {
  testCases: GameXiReport["test_cases"];
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (testCases.length === 0) {
    return (
      <p className="text-center py-8 text-muted-foreground">
        No test cases generated.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {testCases.map((tc) => {
        const isOpen = expanded.has(tc.id);
        return (
          <div
            key={tc.id}
            className="rounded-lg border border-border overflow-hidden"
          >
            <button
              onClick={() => toggle(tc.id)}
              className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 transition-colors"
            >
              {isOpen ? (
                <ChevronDown className="w-4 h-4 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 shrink-0" />
              )}
              <span className="text-xs font-mono text-muted-foreground">
                {tc.id}
              </span>
              {categoryTag(tc.category)}
              <span className="text-sm font-medium truncate">{tc.title || tc.id}</span>
              <span className="ml-auto text-xs text-muted-foreground shrink-0">
                {tc.priority}
              </span>
            </button>

            {isOpen && (
              <div className="px-4 pb-4 pt-0 border-t border-border bg-muted/30 space-y-2 text-sm">
                <div>
                  <span className="text-xs font-medium text-muted-foreground">Rule:</span>
                  <span className="ml-1">{tc.rule_id}</span>
                </div>
                <div>
                  <span className="text-xs font-medium text-muted-foreground">Preconditions:</span>
                  <ul className="list-disc list-inside text-sm">
                    {tc.preconditions.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <span className="text-xs font-medium text-muted-foreground">Steps:</span>
                  <ol className="list-decimal list-inside text-sm">
                    {tc.steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </div>
                <div>
                  <span className="text-xs font-medium text-muted-foreground">Expected:</span>
                  <p>{tc.expected_result}</p>
                </div>
                <div className="flex gap-4 text-xs text-muted-foreground">
                  <span>Type: {tc.type}</span>
                  <span>Automation: {tc.automation_feasibility}</span>
                  {tc.confidence != null && (
                    <span>Confidence: {(tc.confidence * 100).toFixed(0)}%</span>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function AutomationSummary({
  classification,
}: {
  classification: GameXiReport["automation_classification"];
}) {
  const { summary } = classification;
  const total = summary.total || 1;

  const bars = [
    {
      label: "Fully Automatable",
      count: summary.fully_automatable,
      pct: Math.round((summary.fully_automatable / total) * 100),
      color: "bg-green-500",
    },
    {
      label: "Partially Automatable",
      count: summary.partially_automatable,
      pct: Math.round((summary.partially_automatable / total) * 100),
      color: "bg-yellow-500",
    },
    {
      label: "Manual Only",
      count: summary.manual_only,
      pct: Math.round((summary.manual_only / total) * 100),
      color: "bg-red-400",
    },
  ];

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Of {summary.total} rules evaluated, here is the automation breakdown:
      </p>
      {bars.map((b) => (
        <div key={b.label} className="space-y-1">
          <div className="flex justify-between text-sm">
            <span>{b.label}</span>
            <span>
              {b.count} ({b.pct}%)
            </span>
          </div>
          <div className="h-3 bg-muted rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${b.color}`}
              style={{ width: `${b.pct}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function InsufficientDataList({ items }: { items: InsufficientData[] }) {
  if (items.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-green-500" />
        <p className="font-medium">All rules had sufficient evidence</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground mb-3">
        These rules could not be evaluated because the input lacked the
        required evidence. They are <strong>not</strong> counted as violations.
      </p>
      {items.map((item) => (
        <div
          key={item.rule_id}
          className="rounded-lg border border-yellow-300/50 bg-yellow-50 dark:bg-yellow-950/20 px-4 py-3 flex items-start gap-3"
        >
          <AlertTriangle className="w-4 h-4 text-yellow-600 mt-0.5 shrink-0" />
          <div>
            <span className="text-sm font-medium">{item.rule_id}</span>
            <p className="text-sm text-muted-foreground">{item.reason}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
