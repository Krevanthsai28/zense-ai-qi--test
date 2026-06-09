"use client";

import { useMemo, useState } from "react";
import {
  Accessibility,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Info,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { AxeAuditResult, AxeImpact, AxeIncomplete, AxePass, AxeViolation } from "../types";

interface AxeAuditPanelProps {
  axe: AxeAuditResult;
}

const IMPACT_ORDER: Array<NonNullable<AxeImpact>> = [
  "critical",
  "serious",
  "moderate",
  "minor",
];

const IMPACT_STYLES: Record<
  NonNullable<AxeImpact>,
  { label: string; chip: string; row: string; icon: typeof XCircle }
> = {
  critical: {
    label: "Critical",
    chip: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300",
    row: "border-red-200 dark:border-red-900/40",
    icon: XCircle,
  },
  serious: {
    label: "Serious",
    chip: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300",
    row: "border-orange-200 dark:border-orange-900/40",
    icon: AlertCircle,
  },
  moderate: {
    label: "Moderate",
    chip: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300",
    row: "border-yellow-200 dark:border-yellow-900/40",
    icon: AlertTriangle,
  },
  minor: {
    label: "Minor",
    chip: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    row: "border-slate-200 dark:border-slate-800",
    icon: Info,
  },
};

export function AxeAuditPanel({ axe }: AxeAuditPanelProps) {
  const [filter, setFilter] = useState<NonNullable<AxeImpact> | "all">("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showPasses, setShowPasses] = useState(false);
  const [passExpanded, setPassExpanded] = useState<string | null>(null);
  const [showIncomplete, setShowIncomplete] = useState(false);
  const [incompleteExpanded, setIncompleteExpanded] = useState<string | null>(null);

  if (axe.status === "error") {
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4">
        <div className="flex items-center gap-2 mb-1">
          <XCircle className="w-4 h-4 text-destructive" />
          <h3 className="text-sm font-semibold text-destructive">
            Accessibility audit failed
          </h3>
        </div>
        <p className="text-xs text-muted-foreground">
          {axe.error ?? "axe-core did not complete for this run."}
        </p>
      </div>
    );
  }

  const violations = axe.violations ?? [];
  const passes = axe.passes ?? [];
  const incomplete = axe.incomplete ?? [];
  const totals = axe.totals ?? {
    violations: violations.length,
    passes: passes.length,
    incomplete: 0,
    inapplicable: 0,
    byImpact: {},
  };
  const byImpact = totals.byImpact ?? {};

  const filtered = useMemo(() => {
    if (filter === "all") return violations;
    return violations.filter((v) => (v.impact ?? "minor") === filter);
  }, [violations, filter]);

  const scoreColor =
    totals.violations === 0
      ? "border-green-400 text-green-700 bg-green-50 dark:bg-green-900/20"
      : (byImpact.critical || 0) + (byImpact.serious || 0) > 0
        ? "border-red-400 text-red-700 bg-red-50 dark:bg-red-900/20"
        : "border-yellow-400 text-yellow-700 bg-yellow-50 dark:bg-yellow-900/20";

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      {/* Header */}
      <div className="bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 px-4 py-3 flex items-center gap-2.5">
        <Accessibility className="w-5 h-5 text-white" />
        <h3 className="text-sm font-bold text-white">
          Accessibility — axe-core (DOM-based, deterministic)
        </h3>
        <Badge className="bg-white/25 text-white text-xs font-semibold border-0 px-2 py-0.5">
          {(axe.tags ?? []).join(", ") || "WCAG"}
        </Badge>
      </div>

      <div className="p-4 space-y-4 overflow-y-auto max-h-[600px]">
        {/* Summary card */}
        <div className="flex items-center gap-4 rounded-lg bg-muted/50 px-4 py-3">
          <div
            className={cn(
              "w-14 h-14 rounded-full flex items-center justify-center text-xl font-bold border-4",
              scoreColor,
            )}
          >
            {totals.violations}
          </div>
          <div className="flex-1">
            <div className="text-base font-bold text-foreground">
              {totals.violations === 0
                ? "No violations detected"
                : `${totals.violations} violation${totals.violations === 1 ? "" : "s"} found`}
            </div>
            <p className="text-xs font-medium text-foreground/80 mt-0.5">
              {totals.passes} passed checks · {totals.incomplete} incomplete ·{" "}
              {totals.inapplicable} not applicable
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 justify-end">
            {IMPACT_ORDER.map((impact) => {
              const count = byImpact[impact] ?? 0;
              if (!count) return null;
              const styles = IMPACT_STYLES[impact];
              return (
                <button
                  key={impact}
                  onClick={() => setFilter(filter === impact ? "all" : impact)}
                  className={cn(
                    "px-2.5 py-1 rounded-md text-xs font-semibold border transition-all",
                    styles.chip,
                    filter === impact && "ring-2 ring-offset-1 ring-current",
                  )}
                  title={`Filter to ${styles.label.toLowerCase()} only`}
                >
                  {count} {styles.label.toLowerCase()}
                </button>
              );
            })}
          </div>
        </div>

        {/* Filter chip when active */}
        {filter !== "all" && (
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-foreground/80">Filter:</span>
            <Badge className={cn("text-xs font-semibold px-2 py-0.5", IMPACT_STYLES[filter].chip)}>
              {IMPACT_STYLES[filter].label}
            </Badge>
            <button
              onClick={() => setFilter("all")}
              className="text-xs font-medium text-foreground/70 hover:text-foreground underline underline-offset-2"
            >
              clear
            </button>
          </div>
        )}

        {/* Violations list */}
        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed p-6 text-center">
            <CheckCircle2 className="w-9 h-9 text-green-500 mx-auto mb-2.5" />
            <p className="text-sm font-semibold text-foreground">
              {filter === "all"
                ? "No accessibility violations found"
                : `No ${IMPACT_STYLES[filter].label.toLowerCase()} violations`}
            </p>
            <p className="text-xs text-foreground/70 mt-1">
              Tested against{" "}
              {(axe.tags ?? []).join(", ") || "WCAG"} rules.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map((v) => (
              <AxeViolationRow
                key={v.id}
                violation={v}
                expanded={expanded === v.id}
                onToggle={() => setExpanded(expanded === v.id ? null : v.id)}
              />
            ))}
          </div>
        )}

        {/* Incomplete checks — axe ran the rule but couldn't determine
            pass/fail deterministically. Critical to surface for contrast
            checks on text-over-image (very common on fashion sites). */}
        {incomplete.length > 0 && (
          <div className="rounded-lg border border-amber-300 dark:border-amber-700/50 bg-amber-50/60 dark:bg-amber-900/10 overflow-hidden">
            <button
              onClick={() => setShowIncomplete((s) => !s)}
              className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-amber-100/60 dark:hover:bg-amber-900/20 transition-colors text-left"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="text-sm font-bold text-foreground">
                  Needs manual review ({incomplete.length})
                </span>
                <span className="text-xs font-medium text-foreground/70 truncate">
                  — axe couldn't decide deterministically (e.g. contrast on text-over-image)
                </span>
              </div>
              {showIncomplete ? (
                <ChevronDown className="w-4 h-4 shrink-0 text-foreground/70" />
              ) : (
                <ChevronRight className="w-4 h-4 shrink-0 text-foreground/70" />
              )}
            </button>
            {showIncomplete && (
              <div className="border-t border-amber-200 dark:border-amber-800/40 bg-background px-3 py-2.5 space-y-1.5 max-h-[480px] overflow-y-auto">
                {incomplete.map((inc) => (
                  <AxeIncompleteRow
                    key={inc.id}
                    incomplete={inc}
                    expanded={incompleteExpanded === inc.id}
                    onToggle={() =>
                      setIncompleteExpanded(
                        incompleteExpanded === inc.id ? null : inc.id,
                      )
                    }
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* Passed checks — collapsible. Filtered to "all" so the violations
            filter chips don't accidentally hide the green-path output. */}
        {passes.length > 0 && (
          <div className="rounded-lg border border-green-200 dark:border-green-900/40 bg-green-50/40 dark:bg-green-900/10 overflow-hidden">
            <button
              onClick={() => setShowPasses((s) => !s)}
              className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-green-100/50 dark:hover:bg-green-900/20 transition-colors text-left"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
                <span className="text-sm font-bold text-foreground">
                  Passed checks ({passes.length})
                </span>
                <span className="text-xs font-medium text-foreground/70 truncate">
                  — rules that passed deterministic WCAG validation
                </span>
              </div>
              {showPasses ? (
                <ChevronDown className="w-4 h-4 shrink-0 text-foreground/70" />
              ) : (
                <ChevronRight className="w-4 h-4 shrink-0 text-foreground/70" />
              )}
            </button>
            {showPasses && (
              <div className="border-t border-green-200 dark:border-green-900/40 bg-background px-3 py-2.5 space-y-1.5 max-h-[480px] overflow-y-auto">
                {passes.map((p) => (
                  <AxePassRow
                    key={p.id}
                    pass={p}
                    expanded={passExpanded === p.id}
                    onToggle={() =>
                      setPassExpanded(passExpanded === p.id ? null : p.id)
                    }
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function AxeViolationRow({
  violation,
  expanded,
  onToggle,
}: {
  violation: AxeViolation;
  expanded: boolean;
  onToggle: () => void;
}) {
  const impact = violation.impact ?? "minor";
  const styles = IMPACT_STYLES[impact];
  const Icon = styles.icon;

  return (
    <div className={cn("rounded-lg border overflow-hidden", styles.row)}>
      <button
        onClick={onToggle}
        className="w-full flex items-start gap-2.5 px-3 py-2.5 hover:bg-muted/30 transition-colors text-left"
      >
        <Icon className={cn("w-4 h-4 mt-0.5 shrink-0", {
          "text-red-600": impact === "critical",
          "text-orange-600": impact === "serious",
          "text-yellow-600": impact === "moderate",
          "text-slate-600": impact === "minor",
        })} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-sm font-bold text-foreground">{violation.help}</span>
            <Badge className={cn("text-[11px] font-semibold px-1.5 py-0.5", styles.chip)}>
              {styles.label}
            </Badge>
            <Badge variant="outline" className="text-[11px] font-mono font-semibold px-1.5 py-0.5">
              {violation.id}
            </Badge>
            <span className="text-xs font-semibold text-foreground/70">
              {violation.nodeCount} element{violation.nodeCount === 1 ? "" : "s"}
            </span>
          </div>
          <p className="text-xs text-foreground/80 mt-1 leading-relaxed">
            {violation.description}
          </p>
        </div>
        {expanded ? (
          <ChevronDown className="w-4 h-4 mt-0.5 shrink-0 text-foreground/70" />
        ) : (
          <ChevronRight className="w-4 h-4 mt-0.5 shrink-0 text-foreground/70" />
        )}
      </button>
      {expanded && (
        <div className="border-t bg-muted/30 px-3 py-2.5 space-y-2.5">
          <a
            href={violation.helpUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            View rule documentation
          </a>
          <div className="space-y-1.5">
            <p className="text-[11px] uppercase tracking-wide font-bold text-foreground/70">
              Affected elements ({violation.nodes.length}
              {violation.nodeCount > violation.nodes.length
                ? ` of ${violation.nodeCount}`
                : ""}
              )
            </p>
            {violation.nodes.map((node, i) => (
              <div key={i} className="rounded border bg-background p-2 space-y-1">
                <div className="text-xs font-mono font-medium text-foreground/80 break-all">
                  {node.target.join(" › ")}
                </div>
                {node.html && (
                  <pre className="text-xs font-mono bg-muted/60 rounded p-1.5 overflow-x-auto whitespace-pre-wrap break-all text-foreground">
                    {node.html}
                  </pre>
                )}
                {node.failureSummary && (
                  <p className="text-xs text-foreground/80 whitespace-pre-line">
                    {node.failureSummary}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function AxePassRow({
  pass,
  expanded,
  onToggle,
}: {
  pass: AxePass;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="rounded border bg-card overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-start gap-2.5 px-3 py-2 hover:bg-muted/40 transition-colors text-left"
      >
        <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-green-600" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-sm font-semibold text-foreground">{pass.help}</span>
            <Badge variant="outline" className="text-[11px] font-mono font-semibold px-1.5 py-0.5">
              {pass.id}
            </Badge>
            <span className="text-xs font-semibold text-foreground/70">
              {pass.nodeCount} element{pass.nodeCount === 1 ? "" : "s"}
            </span>
          </div>
          <p className="text-xs text-foreground/80 mt-1 leading-relaxed">
            {pass.description}
          </p>
        </div>
        {expanded ? (
          <ChevronDown className="w-4 h-4 mt-0.5 shrink-0 text-foreground/70" />
        ) : (
          <ChevronRight className="w-4 h-4 mt-0.5 shrink-0 text-foreground/70" />
        )}
      </button>
      {expanded && (
        <div className="border-t bg-muted/30 px-3 py-2.5 space-y-2">
          <a
            href={pass.helpUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            View rule documentation
          </a>
          {pass.sampleTargets.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] uppercase tracking-wide font-bold text-foreground/70">
                Sample passing elements ({pass.sampleTargets.length}
                {pass.nodeCount > pass.sampleTargets.length
                  ? ` of ${pass.nodeCount}`
                  : ""}
                )
              </p>
              {pass.sampleTargets.map((target, i) => (
                <div
                  key={i}
                  className="text-xs font-mono font-medium text-foreground/80 break-all bg-background border rounded px-2 py-1"
                >
                  {target.join(" › ")}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AxeIncompleteRow({
  incomplete,
  expanded,
  onToggle,
}: {
  incomplete: AxeIncomplete;
  expanded: boolean;
  onToggle: () => void;
}) {
  const sampleTargets = incomplete.sampleTargets ?? [];
  const helpText = incomplete.help ?? incomplete.description;
  return (
    <div className="rounded border border-amber-200 dark:border-amber-800/40 bg-card overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-start gap-2.5 px-3 py-2 hover:bg-amber-50/60 dark:hover:bg-amber-900/10 transition-colors text-left"
      >
        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-sm font-semibold text-foreground">{helpText}</span>
            <Badge
              variant="outline"
              className="text-[11px] font-mono font-semibold px-1.5 py-0.5"
            >
              {incomplete.id}
            </Badge>
            <Badge className="text-[11px] font-semibold px-1.5 py-0.5 bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
              Needs review
            </Badge>
            <span className="text-xs font-semibold text-foreground/70">
              {incomplete.nodeCount} element
              {incomplete.nodeCount === 1 ? "" : "s"}
            </span>
          </div>
          <p className="text-xs text-foreground/80 mt-1 leading-relaxed">
            {incomplete.description}
          </p>
        </div>
        {expanded ? (
          <ChevronDown className="w-4 h-4 mt-0.5 shrink-0 text-foreground/70" />
        ) : (
          <ChevronRight className="w-4 h-4 mt-0.5 shrink-0 text-foreground/70" />
        )}
      </button>
      {expanded && (
        <div className="border-t border-amber-200 dark:border-amber-800/40 bg-amber-50/40 dark:bg-amber-900/10 px-3 py-2.5 space-y-2">
          {incomplete.helpUrl && (
            <a
              href={incomplete.helpUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              View rule documentation
            </a>
          )}
          {sampleTargets.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-[11px] uppercase tracking-wide font-bold text-foreground/70">
                Elements requiring manual review ({sampleTargets.length}
                {incomplete.nodeCount > sampleTargets.length
                  ? ` of ${incomplete.nodeCount}`
                  : ""}
                )
              </p>
              {sampleTargets.map((target, i) => (
                <div
                  key={i}
                  className="text-xs font-mono font-medium text-foreground/80 break-all bg-background border rounded px-2 py-1"
                >
                  {target.join(" › ")}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-foreground/70">
              Re-run the comparison to see element-level details for this check
              (older runs only stored the rule-level summary).
            </p>
          )}
          {incomplete.id === "color-contrast" && (
            <p className="text-xs text-amber-700 dark:text-amber-400 leading-relaxed">
              <span className="font-semibold">Why this needs manual review:</span>{" "}
              axe couldn't compute the contrast ratio deterministically — usually
              because the text overlays a background image, gradient, or partially
              transparent element. Verify these elements meet the 4.5:1 (or 3:1
              for large text) WCAG AA threshold by inspecting them in DevTools.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
